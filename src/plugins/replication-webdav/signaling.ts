import type {
    Instance as SimplePeerInstance
} from 'simple-peer';
import _Peer from 'simple-peer';
import {
    ensureProcessNextTickIsSet,
    SimplePeerConfig,
    SimplePeerWrtc
} from '../replication-webrtc/connection-handler-simple-peer';
import {
    ensureNotFalsy,
    getFromMapOrCreate,
    lastOfArray,
    now,
    PROMISE_RESOLVE_VOID,
    promiseWait,
    promiseWaitSkippable,
    randomToken
} from '../utils/index.ts';
import { Subject } from 'rxjs';
import {
    deletePath,
    listFolder,
    readJsonFile,
    runWithConcurrency,
    SIGNALING_FOLDER_NAME,
    writeJsonFile
} from './webdav-helper.ts';
import type { WebDAVOptionsWithDefaults } from './webdav-types.ts';

export type SignalingOptions = {
    wrtc?: SimplePeerWrtc;
    config?: SimplePeerConfig;
};

/**
 * Timings on when to list the signaling
 * folder to check for new messages.
 */
const BACKOFF_STEPS = [
    50,
    50,
    100,
    100,
    200,
    400,
    600,
    1_000,
    2_000,
    4_000,
    8_000,
    15_000,
    30_000,
    60_000,
    120_000
];
const MAX_BACKOFF_STEP_ID = BACKOFF_STEPS.length - 1;

export type SIGNAL = 'RESYNC' | 'NEW_PEER';

/**
 * WebDAV has no way to observe changes on the server.
 * The clients therefore connect to each other with WebRTC
 * and tell each other when they have pushed something.
 * The WebRTC signaling data is exchanged via files in the signaling folder,
 * so that no signaling server is required.
 */
export class SignalingState {
    public readonly sessionId = randomToken(12);
    public readonly processedMessageIds = new Set<string>();

    /**
     * Emits whenever a new connection is there
     * or some connection told us to RESYNC.
     */
    private _resync$ = new Subject<void>();
    public resync$ = this._resync$.asObservable();

    public peerBySenderId = new Map<string, SimplePeerInstance>();

    private processQueue: Promise<any> = PROMISE_RESOLVE_VOID;
    private backoffStepId = 0;
    private skipBackoffTime?: () => void;

    public closed = false;
    public resetReaderFn = () => {
        this.resetReadLoop();
    };

    constructor(
        private webdavOptions: WebDAVOptionsWithDefaults,
        private signalingOptions: SignalingOptions
    ) {
        ensureProcessNextTickIsSet();
        cleanupOldSignalingMessages(this.webdavOptions).catch(() => { });

        this.sendMessage({ i: 'exist' }).catch(() => { });

        if (typeof window !== 'undefined') {
            window.addEventListener('online', this.resetReaderFn);
            document.addEventListener('visibilitychange', this.resetReaderFn);
        }

        (async () => {
            while (!this.closed) {
                const time = BACKOFF_STEPS[this.backoffStepId];
                await this.processNewMessages();
                const skippable = promiseWaitSkippable(time);
                this.skipBackoffTime = skippable.skip;
                await skippable.promise;
                this.backoffStepId = this.backoffStepId + 1;
                if (this.backoffStepId > MAX_BACKOFF_STEP_ID) {
                    this.backoffStepId = MAX_BACKOFF_STEP_ID;
                }
            }
        })();
    }

    async sendMessage(data: any) {
        const messageId = randomToken(12);
        const fileName = [
            this.sessionId,
            now(),
            messageId
        ].join('_') + '.json';

        /**
         * Add the id here so that this
         * instance does not process its own message.
         */
        this.processedMessageIds.add(messageId);

        await writeJsonFile(
            this.webdavOptions,
            [SIGNALING_FOLDER_NAME, fileName],
            data
        );
    }

    pingPeers(message: SIGNAL) {
        Array.from(this.peerBySenderId.values()).forEach(peer => {
            if (peer.connected) {
                peer.send(message);
            }
        });
    }

    async resetReadLoop() {
        await this.processNewMessages();
        this.backoffStepId = 0;
        if (this.skipBackoffTime) {
            this.skipBackoffTime();
        }
    }

    processNewMessages() {
        this.processQueue = this.processQueue.then(
            () => this._processNewMessages().catch(() => { })
        );
        return this.processQueue;
    }

    async _processNewMessages() {
        if (this.closed) {
            return;
        }
        const messages = await readMessages(
            this.webdavOptions,
            this.processedMessageIds
        );
        if (this.closed) {
            return;
        }
        if (messages.length > 0) {
            this._resync$.next();
        }
        messages.forEach(message => {
            const senderId = message.senderId;
            if (senderId === this.sessionId) {
                return;
            }
            const peerInstance = getFromMapOrCreate(
                this.peerBySenderId,
                senderId,
                () => {
                    const initiator = senderId > this.sessionId;
                    if (!initiator) {
                        /**
                         * The other session only finds this session
                         * by its messages, which can have been cleaned up already.
                         */
                        this.sendMessage({ i: 'exist' }).catch(() => { });
                    }
                    const peer = new _Peer({
                        initiator,
                        trickle: true,
                        wrtc: this.signalingOptions.wrtc,
                        config: this.signalingOptions.config
                    });
                    peer.on('signal', (signalData: any) => {
                        this.sendMessage(Object.assign({ to: senderId }, signalData)).catch(() => { });
                    });
                    peer.on('connect', () => {
                        this._resync$.next();
                        peer.send('RESYNC');
                    });
                    peer.on('data', (dataBuffer: any) => {
                        const data = dataBuffer + '';
                        if (data === 'NEW_PEER') {
                            this.resetReadLoop();
                        } else if (data === 'RESYNC') {
                            this._resync$.next();
                        }
                    });
                    peer.on('error', () => {
                        this._resync$.next();
                    });
                    peer.on('close', () => {
                        this.peerBySenderId.delete(senderId);
                        this._resync$.next();
                    });

                    /**
                     * When a new peer is found,
                     * all other peers are told to look for it.
                     */
                    this.pingPeers('NEW_PEER');
                    promiseWait().then(() => this._resync$.next());
                    return peer;
                }
            );

            if (
                !message.data.i &&
                (!message.data.to || message.data.to === this.sessionId)
            ) {
                peerInstance.signal(message.data);
            }
        });
    }

    close() {
        this.closed = true;
        if (this.skipBackoffTime) {
            this.skipBackoffTime();
        }
        if (typeof window !== 'undefined') {
            window.removeEventListener('online', this.resetReaderFn);
            document.removeEventListener('visibilitychange', this.resetReaderFn);
        }
        Array.from(this.peerBySenderId.values()).forEach(peer => peer.destroy());
        this._resync$.complete();
    }
}

/**
 * File names have the format [sessionId]_[now()]_[messageId].json
 * where now() can contain a decimal point, so only the
 * .json ending is stripped before the name is split.
 */
function parseMessageFileName(name: string) {
    const fileName = name.endsWith('.json') ? name.slice(0, -5) : name;
    const parts = fileName.split('_');
    return {
        senderId: parts[0],
        time: parseFloat(parts[1]),
        messageId: ensureNotFalsy(lastOfArray(parts))
    };
}

export async function readMessages(
    webdavOptions: WebDAVOptionsWithDefaults,
    processedMessageIds: Set<string>
): Promise<{ senderId: string; data: any; }[]> {
    const listing = await listFolder(webdavOptions, [SIGNALING_FOLDER_NAME]);
    const useFiles = listing.entries
        .filter(entry => !entry.isFolder)
        .map(entry => Object.assign({ name: entry.name, lastModified: entry.lastModified }, parseMessageFileName(entry.name)))
        .filter(file => !processedMessageIds.has(file.messageId))
        /**
         * The modification time on the server only has a precision of one second.
         * Messages of the same second are ordered by the time of the sending client,
         * which is correct for the messages of the same sender.
         */
        .sort((a, b) => {
            if (a.lastModified !== b.lastModified) {
                return a.lastModified - b.lastModified;
            }
            return a.time - b.time;
        });

    const contents = await runWithConcurrency(
        useFiles,
        file => readJsonFile<any>(webdavOptions, [SIGNALING_FOLDER_NAME, file.name])
    );

    const messages: { senderId: string; data: any; }[] = [];
    useFiles.forEach((file, index) => {
        const content = contents[index];
        if (content && content.content) {
            messages.push({
                senderId: file.senderId,
                data: content.content
            });
        }
    });

    /**
     * Do this afterwards so that reading
     * can be retried on errors without losing messages.
     */
    useFiles.forEach(file => processedMessageIds.add(file.messageId));

    return messages;
}

const DEFAULT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function cleanupOldSignalingMessages(
    webdavOptions: WebDAVOptionsWithDefaults,
    maxAgeMs: number = DEFAULT_MAX_AGE_MS
): Promise<number> {
    const listing = await listFolder(webdavOptions, [SIGNALING_FOLDER_NAME]);
    const oldFiles = listing.entries.filter(
        entry => !entry.isFolder && listing.serverTime - entry.lastModified > maxAgeMs
    );
    await runWithConcurrency(
        oldFiles,
        file => deletePath(webdavOptions, [SIGNALING_FOLDER_NAME, file.name]).catch(() => false)
    );
    return oldFiles.length;
}
