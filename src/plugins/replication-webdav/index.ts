import {
    RxDBLeaderElectionPlugin
} from '../leader-election/index.ts';
import type {
    RxCollection,
    ReplicationPullOptions,
    ReplicationPushOptions,
    RxReplicationWriteToMasterRow,
    RxReplicationPullStreamItem,
    WithDeletedAndAttachments
} from '../../types/index.d.ts';
import {
    RxReplicationState,
    startReplicationOnLeaderShip
} from '../replication/index.ts';
import { openStreamWhileStarted } from '../replication/replication-helper.ts';
import {
    addRxPlugin
} from '../../index.ts';
import { Subject } from 'rxjs';
import { promiseWaitSkippable } from '../utils/index.ts';
import {
    ensureProcessNextTickIsSet
} from '../replication-webrtc/connection-handler-simple-peer.ts';

import type {
    SyncOptionsWebDAV,
    WebDAVCheckpointType,
    WebDAVOptionsWithDefaults
} from './webdav-types.ts';
import { initWebDAVStructure, STATE_FILE_NAME, WebDAVStructure } from './init.ts';
import { handleUpstreamBatch, WebDAVStateFileContent } from './upstream.ts';
import { fetchChanges, WebDAVListingCache } from './downstream.ts';
import { runInTransaction } from './transaction.ts';
import { SignalingOptions, SignalingState } from './signaling.ts';
import {
    deleteUnusedAttachments,
    downloadAttachments,
    uploadAttachments
} from './attachments.ts';
import { readJsonFile } from './webdav-helper.ts';

export * from './webdav-types.ts';
export * from './webdav-helper.ts';
export * from './propfind-parser.ts';
export * from './transaction.ts';
export * from './probe.ts';
export * from './init.ts';
export * from './downstream.ts';
export * from './upstream.ts';
export * from './attachments.ts';
export * from './signaling.ts';

export const DEFAULT_TRANSACTION_TIMEOUT = 60 * 1000;
export const DEFAULT_POLL_INTERVAL = 10 * 1000;

export class RxWebDAVReplicationState<RxDocType> extends RxReplicationState<RxDocType, WebDAVCheckpointType> {

    /**
     * Only exists on live replication
     */
    public signalingState?: SignalingState;

    public readonly listingCache: WebDAVListingCache = {};

    /**
     * Token of the state file after the last push of this instance,
     * when no other client has pushed since the last pull.
     */
    public ownStateToken?: string;

    constructor(
        public readonly webdav: WebDAVOptionsWithDefaults,
        public readonly webdavStructure: WebDAVStructure,
        public readonly replicationIdentifierHash: string,
        public readonly collection: RxCollection<RxDocType, any, any, any>,
        public readonly pull?: ReplicationPullOptions<RxDocType, WebDAVCheckpointType>,
        public readonly push?: ReplicationPushOptions<RxDocType>,
        public readonly signalingOptions?: SignalingOptions,
        public readonly live: boolean = true,
        public retryTime: number = 1000 * 5,
        public autoStart: boolean = true
    ) {
        super(
            replicationIdentifierHash,
            collection,
            '_deleted',
            pull,
            push,
            live,
            retryTime,
            autoStart
        );
    }

    /**
     * Notify the connected peers that something has or might
     * have changed so that they can pull from their checkpoints.
     */
    notifyPeers() {
        if (this.signalingState) {
            this.signalingState.pingPeers('RESYNC');
        }
    }

    /**
     * Reads the state file and runs a
     * pull when another client has pushed.
     * @returns true when a change was detected
     */
    async checkForRemoteChanges(): Promise<boolean> {
        const token = await readStateToken(this.webdav);
        if (
            token === this.listingCache.token ||
            token === this.ownStateToken
        ) {
            return false;
        }
        this.reSync();
        return true;
    }
}

export async function readStateToken(
    options: WebDAVOptionsWithDefaults
): Promise<string | undefined> {
    const stateFile = await readJsonFile<WebDAVStateFileContent>(options, [STATE_FILE_NAME]);
    return stateFile && stateFile.content ? stateFile.content.token : undefined;
}

function withoutAttachments<T>(doc: T): T {
    if (!doc || !(doc as any)._attachments) {
        return doc;
    }
    return Object.assign({}, doc, { _attachments: {} });
}

export async function replicateWebDAV<RxDocType>(
    options: SyncOptionsWebDAV<RxDocType>
): Promise<RxWebDAVReplicationState<RxDocType>> {
    const collection: RxCollection<RxDocType, any, any> = options.collection;
    addRxPlugin(RxDBLeaderElectionPlugin);

    const webdavOptions: WebDAVOptionsWithDefaults = Object.assign(
        {
            transactionTimeout: DEFAULT_TRANSACTION_TIMEOUT,
            pollInterval: DEFAULT_POLL_INTERVAL
        },
        options.webdav
    );
    const webdavStructure = await initWebDAVStructure(webdavOptions);
    const primaryPath = collection.schema.primaryPath as keyof WithDeletedAndAttachments<RxDocType>;

    /**
     * Attachments are stored as separate binary files.
     * Defaults to true only when the schema of the collection has attachments.
     */
    const replicateAttachments = options.attachments !== false && !!collection.schema.jsonSchema.attachments;

    let replicationState: RxWebDAVReplicationState<RxDocType>;

    const pullStream$: Subject<RxReplicationPullStreamItem<RxDocType, WebDAVCheckpointType>> = new Subject();
    let replicationPrimitivesPull: ReplicationPullOptions<RxDocType, WebDAVCheckpointType> | undefined;

    options.live = typeof options.live === 'undefined' ? true : options.live;
    options.waitForLeadership = typeof options.waitForLeadership === 'undefined' ? true : options.waitForLeadership;

    if (options.pull) {
        replicationPrimitivesPull = {
            handler(
                lastPulledCheckpoint: WebDAVCheckpointType | undefined,
                batchSize: number
            ) {
                return runInTransaction(
                    webdavOptions,
                    async () => {
                        const changes = await fetchChanges<RxDocType>(
                            webdavOptions,
                            replicationState.listingCache,
                            lastPulledCheckpoint,
                            batchSize
                        );
                        if (replicateAttachments) {
                            await downloadAttachments(webdavOptions, primaryPath, changes.documents);
                        }
                        return changes as any;
                    }
                );
            },
            batchSize: options.pull.batchSize,
            modifier: options.pull.modifier,
            stream$: pullStream$.asObservable(),
            initialCheckpoint: options.pull.initialCheckpoint
        };
    }

    let replicationPrimitivesPush: ReplicationPushOptions<RxDocType> | undefined;
    if (options.push) {
        replicationPrimitivesPush = {
            async handler(
                rows: RxReplicationWriteToMasterRow<RxDocType>[]
            ) {
                let useRows = rows;
                if (!replicateAttachments) {
                    /**
                     * The stored documents must not contain attachment stubs,
                     * because a pulling client would not get the data for them.
                     */
                    useRows = rows.map(row => ({
                        newDocumentState: withoutAttachments(row.newDocumentState),
                        assumedMasterState: withoutAttachments(row.assumedMasterState)
                    }));
                }
                const uploaded = replicateAttachments
                    ? await uploadAttachments(webdavOptions, primaryPath, useRows)
                    : [];

                const conflicts = await runInTransaction(
                    webdavOptions,
                    async () => {
                        const tokenBefore = await readStateToken(webdavOptions);
                        const result = await handleUpstreamBatch(
                            webdavOptions,
                            primaryPath,
                            useRows
                        );
                        if (replicateAttachments) {
                            await deleteUnusedAttachments(webdavOptions, result, uploaded, primaryPath);
                            await downloadAttachments(webdavOptions, primaryPath, result.conflicts);
                        }
                        if (
                            result.stateToken &&
                            (
                                tokenBefore === replicationState.listingCache.token ||
                                tokenBefore === replicationState.ownStateToken
                            )
                        ) {
                            replicationState.ownStateToken = result.stateToken;
                        }
                        return result.conflicts;
                    }
                );
                replicationState.notifyPeers();
                return conflicts as any;
            },
            batchSize: options.push.batchSize,
            modifier: options.push.modifier
        };
    }

    replicationState = new RxWebDAVReplicationState<RxDocType>(
        webdavOptions,
        webdavStructure,
        options.replicationIdentifier,
        collection,
        replicationPrimitivesPull,
        replicationPrimitivesPush,
        options.signalingOptions,
        options.live,
        options.retryTime,
        options.autoStart
    );

    /**
     * A WebDAV server cannot tell the clients about changes.
     * To detect changes of other clients, the small state file is polled
     * and the clients ping each other over WebRTC after they have pushed.
     */
    if (options.live) {
        ensureProcessNextTickIsSet();
        openStreamWhileStarted(replicationState, () => {
            const signalingState = new SignalingState(
                webdavOptions,
                options.signalingOptions ? options.signalingOptions : {}
            );
            replicationState.signalingState = signalingState;
            const sub = signalingState.resync$.subscribe(() => {
                replicationState.reSync();
            });

            let stopped = false;
            let skipWait: (() => void) | undefined;
            if (replicationPrimitivesPull) {
                (async () => {
                    while (!stopped) {
                        const skippable = promiseWaitSkippable(webdavOptions.pollInterval);
                        skipWait = skippable.skip;
                        await skippable.promise;
                        if (!stopped) {
                            await replicationState.checkForRemoteChanges().catch(() => { });
                        }
                    }
                })();
            }

            return () => {
                stopped = true;
                if (skipWait) {
                    skipWait();
                }
                sub.unsubscribe();
                signalingState.close();
            };
        });
    }

    startReplicationOnLeaderShip(options.waitForLeadership, replicationState);
    return replicationState;
}
