import type {
    Instance as SimplePeerInstance
} from 'simple-peer';
import _Peer from 'simple-peer';
import {
    ensureProcessNextTickIsSet,
    SimplePeerConfig,
    SimplePeerWrtc
} from './connection-handler-simple-peer.ts';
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

/**
 * WebRTC signaling over files in a shared folder.
 * Used by the replication plugins that sync to a file storage which cannot
 * notify its clients about changes (Google Drive, Microsoft OneDrive, WebDAV).
 * The clients write their signaling data into small message files, find each
 * other by reading the files of the other clients, and then ping each other
 * over the WebRTC connection when they have pushed a change.
 * So the file storage is used instead of a signaling server.
 */

export type FileSignalingOptions = {
    wrtc?: SimplePeerWrtc;
    config?: SimplePeerConfig;
};

export type FileSignalingMessage = {
    senderId: string;
    data: any;
};

/**
 * The part of the signaling that is different for each file storage.
 */
export type FileSignalingTransport = {
    writeMessage(fileName: string, data: any): Promise<void>;
    /**
     * Returns the content of the message files whose message id
     * is not in processedMessageIds, ordered by their creation,
     * and adds the ids of the returned messages to processedMessageIds.
     */
    readNewMessages(processedMessageIds: Set<string>): Promise<FileSignalingMessage[]>;
    /**
     * Deletes the message files that are too old to be useful.
     */
    cleanupOldMessages(): Promise<any>;
};

/**
 * Timings on when to check for new messages.
 */
export const FILE_SIGNALING_BACKOFF_STEPS = [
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
const MAX_BACKOFF_STEP_ID = FILE_SIGNALING_BACKOFF_STEPS.length - 1;

export const FILE_SIGNALING_DEFAULT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export type FILE_SIGNAL = 'RESYNC' | 'NEW_PEER';

/**
 * Message files have the name [sessionId]_[now()]_[messageId].json
 * where now() can contain a decimal point, so only the
 * .json ending is stripped before the name is split.
 */
export function parseFileSignalingMessageName(name: string): {
    senderId: string;
    time: number;
    messageId: string;
} {
    const fileName = name.endsWith('.json') ? name.slice(0, -5) : name;
    const parts = fileName.split('_');
    return {
        senderId: parts[0],
        time: parseFloat(parts[1]),
        messageId: ensureNotFalsy(lastOfArray(parts))
    };
}

export class FileSignalingState {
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
        private readonly transport: FileSignalingTransport,
        private readonly fileSignalingOptions: FileSignalingOptions
    ) {
        ensureProcessNextTickIsSet();
        this.transport.cleanupOldMessages().catch(() => { });

        this.sendMessage({ i: 'exist' }).catch(() => { });
        this.processNewMessages();

        if (typeof window !== 'undefined') {
            window.addEventListener('online', this.resetReaderFn);
            document.addEventListener('visibilitychange', this.resetReaderFn);
        }

        (async () => {
            while (!this.closed) {
                await this.processNewMessages();
                /**
                 * The backoff time is read after the messages are processed
                 * so that a reset by new messages affects the very next wait.
                 */
                const time = FILE_SIGNALING_BACKOFF_STEPS[this.backoffStepId];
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

        await this.transport.writeMessage(fileName, data);
    }

    async pingPeers(message: FILE_SIGNAL) {
        Array.from(this.peerBySenderId.values()).forEach(peer => {
            if (peer.connected) {
                peer.send(message);
            }
        });
    }

    /**
     * Notifies the other peers that something has changed so that they
     * pull from their checkpoints. Uses two channels:
     * - The WebRTC connection for the peers that are connected.
     * - A message file, so that peers without a WebRTC connection
     *   learn about the change when they read the messages the next time.
     */
    async notifyResync() {
        await this.pingPeers('RESYNC');
        await this.sendMessage({ i: 'resync' }).catch(() => { });
    }

    async resetReadLoop() {
        await this.processNewMessages();
        this.backoffStepId = 0;
        if (this.skipBackoffTime) {
            this.skipBackoffTime();
        }
    }

    async processNewMessages() {
        this.processQueue = this.processQueue.then(
            () => this._processNewMessages().catch(() => { })
        );
        return this.processQueue;
    }

    async _processNewMessages() {
        if (this.closed) {
            return;
        }
        const messages = await this.transport.readNewMessages(this.processedMessageIds);
        if (this.closed) {
            return;
        }
        if (messages.length > 0) {
            /**
             * New messages mean that a peer announced itself or pushed a change.
             * The messages are then read in short intervals again,
             * so that the peers also find each other fast.
             */
            this.backoffStepId = 0;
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
                        wrtc: this.fileSignalingOptions.wrtc,
                        config: this.fileSignalingOptions.config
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
                        switch (data) {
                            case 'NEW_PEER':
                                this.resetReadLoop();
                                break;
                            case 'RESYNC':
                                this._resync$.next();
                                break;
                            default:
                                console.error('Signaling UNKNOWN DATA ' + data);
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
        if (typeof window !== 'undefined') {
            window.removeEventListener('online', this.resetReaderFn);
            document.removeEventListener('visibilitychange', this.resetReaderFn);
        }
        Array.from(this.peerBySenderId.values()).forEach(peer => peer.destroy());
        this._resync$.complete();
    }
}
