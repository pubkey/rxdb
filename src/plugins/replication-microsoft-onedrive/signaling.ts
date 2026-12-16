import type {
    Instance as SimplePeerInstance
} from 'simple-peer';
import _Peer from 'simple-peer';
import {
    isProcessNextTickAvailable,
    isWebRTCAvailable,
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
import { DriveStructure } from './init.ts';
import type {
    OneDriveItem,
    OneDriveState
} from './microsoft-onedrive-types.ts';
import {
    deleteFile,
    listFilesInFolder,
    getDriveBaseUrl,
    readJsonFileContent
} from './microsoft-onedrive-helper.ts';
import { Subject } from 'rxjs';
import { newRxFetchError } from '../../rx-error.ts';


export type SignalingOptions = {
    wrtc?: SimplePeerWrtc;
    config?: SimplePeerConfig;
};

/**
 * Timings on when to call the api to check for new messages.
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

export class SignalingState {
    public readonly sessionId = randomToken(12);
    public readonly processedMessageIds = new Set<string>();

    /**
     * Emits whenever a new connection
     * is there or some connection
     * told us to RESYNC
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

    /**
     * Whether WebRTC peers can be created in this runtime. simple-peer
     * needs process.nextTick and an RTCPeerConnection implementation;
     * neither exists in every runtime (for example a SharedWorker
     * has no process shim and may have no RTCPeerConnection global).
     * When false, no peers are created, but the signaling-file
     * polling loop below still runs and every new message still
     * emits resync$, so live replication keeps converging through
     * polling alone. Only the instant peer-to-peer ping is lost.
     */
    public readonly webRtcEnabled: boolean;

    constructor(
        private oneDriveState: OneDriveState,
        private init: DriveStructure,
        private signalingOptions: SignalingOptions
    ) {
        this.webRtcEnabled =
            isProcessNextTickAvailable() &&
            isWebRTCAvailable(signalingOptions.wrtc);
        if (!this.webRtcEnabled) {
            console.warn(
                'RxDB Microsoft OneDrive replication: WebRTC is not available in this runtime ' +
                '(process.nextTick and/or RTCPeerConnection missing, e.g. in a SharedWorker). ' +
                'Continuing with signaling-file polling only; peers will resync via polling instead of WebRTC pings.'
            );
        }
        cleanupOldSignalingMessages(
            this.oneDriveState,
            this.init.signalingFolderId
        ).catch(() => { });

        // Send "i exist" message
        this.sendMessage({ i: 'exist' }).catch(() => { });
        this.processNewMessages();

        if (typeof window !== 'undefined') {
            window.addEventListener('online', this.resetReaderFn);
        } else if (typeof (globalThis as any).addEventListener === 'function') {
            // SharedWorker / DedicatedWorker global scope: no window,
            // but an 'online' listener can still be registered.
            (globalThis as any).addEventListener('online', this.resetReaderFn);
        }
        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', this.resetReaderFn);
        }

        // start processing loop
        (async () => {
            while (!this.closed) {
                await this.processNewMessages();
                /**
                 * Read the backoff AFTER processing the messages so that a
                 * reset triggered by newly arrived messages (see
                 * _processNewMessages) takes effect on the very next wait.
                 * When there is active signaling traffic we keep polling fast,
                 * when things are idle the backoff grows again.
                 */
                const time = BACKOFF_STEPS[this.backoffStepId];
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

        // add here so we skip these
        this.processedMessageIds.add(messageId);

        const baseUrl = getDriveBaseUrl(this.oneDriveState);
        const url = `${baseUrl}/items/${this.init.signalingFolderId}:/${encodeURIComponent(fileName)}:/content`;

        const res = await fetch(url, {
            method: 'PUT',
            headers: {
                Authorization: `Bearer ${this.oneDriveState.authToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(data)
        });

        if (!res.ok) {
            throw await newRxFetchError(res, { args: { fileName } });
        }
    }

    async pingPeers(message: SIGNAL) {
        Array.from(this.peerBySenderId.values()).forEach(peer => {
            if (peer.connected) {
                peer.send(message);
            }
        });
    }

    /**
     * Notify other peers that something changed so that they can pull
     * from their checkpoints. This uses two channels:
     * - The WebRTC datachannel for instant delivery to already connected peers.
     * - A durable signaling message so that peers which are not connected via
     *   WebRTC (handshake not finished yet or the connection dropped) still
     *   learn about the change on their next signaling poll and re-sync.
     *
     * Relying on the WebRTC ping alone is not reliable: a ping to a peer that
     * is momentarily not connected is silently dropped and there is no other
     * trigger that makes the peer pull again, so the change would be stuck
     * until the next unrelated write. The durable message closes that gap.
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
        const messages = await readMessages(
            this.oneDriveState,
            this.init,
            this.processedMessageIds
        );
        if (this.closed) {
            return;
        }
        if (messages.length > 0) {
            this._resync$.next();
            /**
             * New messages mean there is active signaling traffic: a peer
             * announced itself or pushed a change. Reset the backoff so we
             * keep polling fast while things are happening, which lets peers
             * converge quickly even when the WebRTC datachannel is not
             * connected. Once traffic stops, the backoff grows again.
             */
            this.backoffStepId = 0;
        }
        if (!this.webRtcEnabled) {
            // No WebRTC in this runtime: the resync above is the
            // whole notification. Creating simple-peer instances
            // would throw without RTCPeerConnection/process.nextTick.
            return;
        }
        messages.forEach(message => {
            const senderId = message.senderId;
            if (senderId === this.sessionId) {
                return;
            }
            let peerInstance: SimplePeerInstance;

            peerInstance = getFromMapOrCreate(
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
                    peer.on("signal", (signalData: any) => {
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
                     * If we find a new peer,
                     * we tell everyone else.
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
        // Abort a pending backoff wait so the polling loop wakes,
        // re-checks `closed` and exits instead of sleeping on.
        if (this.skipBackoffTime) {
            this.skipBackoffTime();
        }
        if (typeof window !== 'undefined') {
            window.removeEventListener('online', this.resetReaderFn);
        } else if (typeof (globalThis as any).removeEventListener === 'function') {
            (globalThis as any).removeEventListener('online', this.resetReaderFn);
        }
        if (typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', this.resetReaderFn);
        }
        Array.from(this.peerBySenderId.values()).forEach(peer => peer.destroy())
        this._resync$.complete();
    }
}


export async function readMessages(
    oneDriveState: OneDriveState,
    init: DriveStructure,
    processedMessageIds: Set<string>
): Promise<{ senderId: string; data: any }[]> {

    const baseUrl = getDriveBaseUrl(oneDriveState);
    const params = new URLSearchParams();
    params.set('$select', 'id,name,lastModifiedDateTime');
    params.set('$orderby', 'lastModifiedDateTime desc');
    params.set('$top', '1000');

    const listUrl = `${baseUrl}/items/${init.signalingFolderId}/children?${params.toString()}`;

    const listResponse = await fetch(listUrl, {
        method: 'GET',
        headers: {
            Authorization: 'Bearer ' + oneDriveState.authToken
        }
    });

    if (!listResponse.ok) {
        throw await newRxFetchError(listResponse);
    }

    const listData = await listResponse.json();
    let folderData: OneDriveItem[] = listData.value || [];
    folderData = folderData.reverse();

    const useFiles = folderData.filter(file => {
        const messageId = messageIdByFilename(file.name);
        return !processedMessageIds.has(messageId);
    });

    const filesContent = await Promise.all(
        useFiles.map(async (file) => {
            const fileContent = await readJsonFileContent<{ i?: string }>(
                oneDriveState,
                ensureNotFalsy(file.id) // Ensure TS is happy about string type for file id and string type return
            );
            const senderId = file.name.split('_')[0];
            return {
                senderId,
                data: fileContent.content
            };
        })
    );

    /**
     * Do this afterwards so we can retry on errors without losing messages.
     * (No need for async map here.)
     */
    useFiles.forEach((file) => {
        const messageId = messageIdByFilename(file.name);
        processedMessageIds.add(messageId);
    });

    return filesContent;
}

function messageIdByFilename(name: string): string {
    const fileName = name.endsWith('.json') ? name.slice(0, -5) : name;
    const messageId = ensureNotFalsy(lastOfArray(fileName.split('_')));
    return messageId;
}

const DEFAULT_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 1 day

export async function cleanupOldSignalingMessages(
    oneDriveState: OneDriveState,
    signalingFolderId: string,
    maxAgeMs: number = DEFAULT_MAX_AGE_MS
): Promise<number> {
    const cutoffTime = Date.now() - maxAgeMs;
    const files = await listFilesInFolder(oneDriveState, signalingFolderId);
    const oldFiles = files.filter(file => Date.parse(file.lastModifiedDateTime) < cutoffTime);
    await Promise.all(
        oldFiles.map(file =>
            deleteFile(oneDriveState, ensureNotFalsy(file.id)).catch(() => { })
        )
    );
    return oldFiles.length;
}
