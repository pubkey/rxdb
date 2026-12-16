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
import {
    DriveFileMetadata,
    GoogleDriveOptionsWithDefaults
} from './google-drive-types.ts';
import {
    applyDriveSpace,
    deleteFile,
    insertMultipartFile,
    readJsonFileContent
} from './google-drive-helper.ts';
import { Subject } from 'rxjs';
import { newRxFetchError } from '../../rx-error.ts';


export type SignalingOptions = {
    wrtc?: SimplePeerWrtc;
    config?: SimplePeerConfig;
};

/**
 * Timings on when to call the google drive
 * api to check for new messages.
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

    /**
     * When this state was created, and whether its first poll has
     * primed the backlog: messages already standing when the state
     * started are marked processed from the folder listing alone
     * (see _processNewMessages), so a restarted replication does not
     * re-download the whole signaling history before it can poll.
     */
    private readonly bornAtMs = now();
    private backlogPrimed = false;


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
        private googleDriveOptions: GoogleDriveOptionsWithDefaults,
        private init: DriveStructure,
        private signalingOptions: SignalingOptions
    ) {
        this.webRtcEnabled =
            isProcessNextTickAvailable() &&
            isWebRTCAvailable(signalingOptions.wrtc);
        if (!this.webRtcEnabled) {
            console.warn(
                'RxDB Google Drive replication: WebRTC is not available in this runtime ' +
                '(process.nextTick and/or RTCPeerConnection missing, e.g. in a SharedWorker). ' +
                'Continuing with signaling-file polling only; peers will resync via polling instead of WebRTC pings.'
            );
        }
        cleanupOldSignalingMessages(
            this.googleDriveOptions,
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

        // add here so we skip these
        this.processedMessageIds.add(messageId);

        await insertMultipartFile(
            this.googleDriveOptions,
            this.init.signalingFolderId,
            fileName,
            data
        );
    }

    async pingPeers(message: SIGNAL) {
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
        if (!this.backlogPrimed && !this.webRtcEnabled) {
            /**
             * First poll of a fresh polling-only state: mark every
             * message that already stands in the folder processed.
             * The stamp comparison pits the local birth time against
             * Drive-server stamps, so under clock skew a message
             * created just after birth can read as standing before
             * it and be primed; the window is only the
             * construct-to-first-poll gap, and the next peer message
             * or runner cycle resyncs regardless. Marking happens
             * from the listing alone and without downloading contents
             * or emitting a resync. The replication this state
             * belongs to runs its initial pull when it starts, which
             * already covers the remote state those messages
             * announced, and polling-only mode never reads message
             * contents beyond the resync emit; re-downloading the
             * accumulated history (one file per peer push batch, kept
             * for a day) on every restart turned each restart into a
             * download storm. Messages created after this state was
             * born keep the normal download-and-resync path. A
             * refused listing throws before the flag flips, so the
             * next poll retries the priming. WebRTC mode keeps the
             * old path: peers signaled while this state was down can
             * only be connected from their backlog contents.
             */
            const standing = await listSignalingFiles(
                this.googleDriveOptions,
                this.init
            );
            if (this.closed) {
                return;
            }
            standing.forEach(file => {
                const createdMs = Date.parse(file.createdTime ?? '');
                /**
                 * Only a parseable stamp at or before this state's
                 * birth proves the message stood before it started.
                 * An unparseable stamp stays unprocessed, so the
                 * normal path downloads it and resyncs instead of
                 * silently dropping the update it announced.
                 */
                if (Number.isFinite(createdMs) && createdMs <= this.bornAtMs) {
                    this.processedMessageIds.add(messageIdByFilename(file.name));
                }
            });
            this.backlogPrimed = true;
            return;
        }
        const messages = await readMessages(
            this.googleDriveOptions,
            this.init,
            this.processedMessageIds
        );
        if (this.closed) {
            return;
        }
        if (messages.length > 0) {
            this._resync$.next();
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
                    })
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


/**
 * List the signaling folder's files newest-page-first, oldest in the
 * returned order. Shared by readMessages (which downloads the new
 * ones) and the SignalingState backlog priming (which only reads the
 * names). A refused listing throws its fetch error.
 */
export async function listSignalingFiles(
    googleDriveOptions: GoogleDriveOptionsWithDefaults,
    init: DriveStructure
): Promise<DriveFileMetadata[]> {
    // ----------------------------
    // INLINE: readFolderById logic
    // ----------------------------
    const query = [
        `'${init.signalingFolderId}' in parents`,
        `trashed = false`
        // If you want to restrict to json only:
        // `mimeType = 'application/json'`
        // If you prefix signaling files:
        // `name contains 'sig__'`
    ].join(' and ');

    const fields = 'files(id,name,mimeType,createdTime,parents),nextPageToken';

    const params = new URLSearchParams();
    params.set('q', query);
    params.set('fields', fields);
    /**
     * Only fetch the "newest" page.
     * Later invert the order.
     */
    params.set('orderBy', 'createdTime desc');
    params.set('pageSize', '1000');
    applyDriveSpace(googleDriveOptions, params);

    const listUrl =
        googleDriveOptions.apiEndpoint +
        '/drive/v3/files?' +
        params.toString();

    const listResponse = await fetch(listUrl, {
        method: 'GET',
        headers: {
            Authorization: 'Bearer ' + googleDriveOptions.authToken
        }
    });

    if (!listResponse.ok) {
        throw await newRxFetchError(listResponse);
    }

    const listData = await listResponse.json();
    const folderData: DriveFileMetadata[] = listData.files || [];
    return folderData.reverse();
}

export async function readMessages(
    googleDriveOptions: GoogleDriveOptionsWithDefaults,
    init: DriveStructure,
    processedMessageIds: Set<string>
): Promise<{ senderId: string; data: any }[]> {
    const folderData = await listSignalingFiles(googleDriveOptions, init);

    const useFiles = folderData.filter(file => {
        const messageId = messageIdByFilename(file.name);
        return !processedMessageIds.has(messageId);
    });

    const filesContent = await Promise.all(
        useFiles.map(async (file) => {
            const fileContent = await readJsonFileContent(
                googleDriveOptions,
                file.id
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



/**
 * File names have the format [sessionId]_[now()]_[messageId].json
 * where now() can contain a decimal point, so only the
 * .json ending is stripped before the name is split.
 */
function messageIdByFilename(name: string): string {
    const fileName = name.endsWith('.json') ? name.slice(0, -5) : name;
    const messageId = ensureNotFalsy(lastOfArray(fileName.split('_')));
    return messageId;
}

const DEFAULT_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 1 day

export async function cleanupOldSignalingMessages(
    googleDriveOptions: GoogleDriveOptionsWithDefaults,
    signalingFolderId: string,
    maxAgeMs: number = DEFAULT_MAX_AGE_MS
): Promise<number> {
    const cutoffDate = new Date(Date.now() - maxAgeMs).toISOString();

    // Hardcoded folderId + query parts (Drive will do the filtering server-side)
    const query = [
        `'${signalingFolderId}' in parents`,
        `trashed = false`,
        `mimeType = 'application/json'`,
        `modifiedTime < '${cutoffDate}'`
    ].join(' and ');

    // Hardcoded fields for cleanup
    const fields = 'files(id,name,modifiedTime),nextPageToken';

    const params = new URLSearchParams();
    params.set('q', query);
    params.set('fields', fields);
    params.set('orderBy', 'modifiedTime asc');
    params.set('pageSize', '1000');
    applyDriveSpace(googleDriveOptions, params);

    const url =
        googleDriveOptions.apiEndpoint +
        '/drive/v3/files?' +
        params.toString();

    const listResponse = await fetch(url, {
        method: 'GET',
        headers: {
            Authorization: 'Bearer ' + googleDriveOptions.authToken
        }
    });

    if (!listResponse.ok) {
        throw await newRxFetchError(listResponse);
    }

    const listData = await listResponse.json();
    const oldFiles: DriveFileMetadata[] = listData.files || [];

    if (!oldFiles.length) {
        return 0;
    }

    await Promise.all(
        oldFiles.map(file =>
            deleteFile(googleDriveOptions, file.id).catch(() => { })
        )
    );

    return oldFiles.length;
}
