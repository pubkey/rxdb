/**
 * This plugin contains the primitives to create
 * a RxDB client-server replication.
 * It is used in the other replication plugins
 * but also can be used as standalone with a custom replication handler.
 */

import {
    BehaviorSubject,
    combineLatest,
    filter,
    firstValueFrom,
    concatMap,
    Observable,
    share,
    Subject,
    Subscription,
    take
} from 'rxjs';
import type {
    BulkWriteRow,
    ReplicationOptions,
    ReplicationPullHandlerResult,
    ReplicationPullOptions,
    ReplicationPushOptions,
    ReplicationAwaitOnCancel,
    RxCollection,
    RxDocumentData,
    RxError,
    RxDatabase,
    RxDocument,
    RxJsonSchema,
    RxReplicationConflict,
    RxReplicationPullStreamItem,
    RxReplicationWriteToMasterRow,
    RxStorageInstance,
    RxStorageInstanceReplicationState,
    RxStorageReplicationMeta,
    RxTypeError,
    WithDeleted
} from '../../types/index.d.ts';
import { RxDBLeaderElectionPlugin } from '../leader-election/index.ts';
import {
    arrayFilterNotEmpty,
    clone,
    createPromiseWithResolvers,
    ensureNotFalsy,
    errorToPlainJson,
    flatClone,
    getFromMapOrCreate,
    PROMISE_RESOLVE_FALSE,
    PROMISE_RESOLVE_TRUE,
    PROMISE_RESOLVE_VOID,
    toArray,
    toPromise
} from '../../plugins/utils/index.ts';
import {
    awaitRxStorageReplicationFirstInSync,
    awaitRxStorageReplicationInSync,
    cancelRxStorageReplication,
    getAssumedMasterState,
    getRxReplicationMetaInstanceSchema,
    MASTER_WRITE_NOT_SENT,
    replicateRxStorageInstance,
    writeDocToDocState
} from '../../replication-protocol/index.ts';
import { newRxError } from '../../rx-error.ts';
import {
    awaitRetry,
    DEFAULT_MODIFIER,
    swapDefaultDeletedTodeletedField,
    handlePulledDocuments,
    preventHibernateBrowserTab
} from './replication-helper.ts';
import {
    addConnectedStorageToCollection,
    removeConnectedStorageFromCollection
} from '../../rx-database-internal-store.ts';
import { addRxPlugin } from '../../plugin.ts';
import { hasEncryption } from '../../rx-storage-helper.ts';
import { overwritable } from '../../overwritable.ts';
import {
    runAsyncPluginHooks
} from '../../hooks.ts';


export const REPLICATION_STATE_BY_COLLECTION: WeakMap<RxCollection, RxReplicationState<any, any>[]> = new WeakMap();

/**
 * Cap for the exponential pull/push retry backoff: consecutive
 * rate-limited handler failures wait retryTime, 2x, 4x, ... up to this
 * bound, so a provider quota refusal is retried at most once a minute
 * per replication instead of every retryTime forever.
 */
const RETRY_MAX_MS = 60_000;

/**
 * Whether a handler failure is a provider rate limit: a FETCH error
 * with status 429, or status 403 whose recorded error text names a
 * quota reason (the regex matches `rateLimitExceeded` and
 * `quotaExceeded` case-insensitively, which also covers Drive's
 * `userRateLimitExceeded` spelling). Other failures keep the flat
 * retryTime wait, so ordinary transient errors recover as before.
 * Exported so downstream suites can pin the predicate directly.
 */
export function isRateLimitedHandlerError(err: unknown): boolean {
    const parameters = (err as RxError | undefined)?.parameters;
    const status: unknown = parameters?.status;
    if (status === 429) {
        return true;
    }
    if (status !== 403) {
        return false;
    }
    const errorText: unknown = parameters?.errorText;
    return typeof errorText === 'string' &&
        /rateLimitExceeded|quotaExceeded/i.test(errorText);
}

/**
 * The wait before the next handler attempt in the pull and push retry
 * loops: exponential across consecutive rate-limited failures (see
 * RETRY_MAX_MS), flat retryTime for every other failure.
 */
function handlerRetryDelayMs(retryTime: number, retryAttempt: number, rateLimited: boolean): number {
    return rateLimited
        ? Math.min(retryTime * Math.pow(2, retryAttempt), RETRY_MAX_MS)
        : retryTime;
}

export class RxReplicationState<RxDocType, CheckpointType> {
    public readonly subs: Subscription[] = [];
    public readonly subjects = {
        received: new Subject<RxDocumentData<RxDocType>>(), // all documents that are received from the endpoint
        sent: new Subject<WithDeleted<RxDocType>>(), // all documents that are sent to the endpoint
        error: new Subject<RxError | RxTypeError>(), // all errors that are received from the endpoint, emits new Error() objects
        canceled: new BehaviorSubject<boolean>(false), // true when the replication was canceled
        active: new BehaviorSubject<boolean>(false), // true when something is running, false when not
        conflict: new Subject<RxReplicationConflict<RxDocType>>() // all conflicts that are reported by the remote on pushes, together with the conflictHandler output
    };

    readonly received$: Observable<RxDocumentData<RxDocType>> = this.subjects.received.asObservable();
    readonly sent$: Observable<WithDeleted<RxDocType>> = this.subjects.sent.asObservable();
    readonly error$: Observable<RxError | RxTypeError> = this.subjects.error.asObservable();
    readonly canceled$: Observable<any> = this.subjects.canceled.asObservable();
    readonly active$: Observable<boolean> = this.subjects.active.asObservable();
    readonly conflict$: Observable<RxReplicationConflict<RxDocType>> = this.subjects.conflict.asObservable();

    wasStarted: boolean = false;

    readonly metaInfoPromise: Promise<{ collectionName: string, schema: RxJsonSchema<RxDocumentData<RxStorageReplicationMeta<RxDocType, any>>> }>;

    public startPromise: Promise<void>;

    /**
     * start/pause/cancel/remove must never run
     * in parallel to avoid a wide range of bugs.
     */
    public startQueue: Promise<any> = PROMISE_RESOLVE_VOID;

    public onCancel: (() => void)[] = [];

    /**
     * Amount of pause() calls that still wait in the startQueue.
     */
    private readonly pendingPauses$ = new BehaviorSubject<number>(0);

    constructor(
        /**
         * The identifier, used to flag revisions
         * and to identify which documents state came from the remote.
         */
        public readonly replicationIdentifier: string,
        public readonly collection: RxCollection<RxDocType, unknown, unknown, unknown>,
        public readonly deletedField: string,
        public readonly pull?: ReplicationPullOptions<RxDocType, CheckpointType>,
        public readonly push?: ReplicationPushOptions<RxDocType>,
        public readonly live?: boolean,
        public retryTime?: number,
        public autoStart?: boolean,
        public toggleOnDocumentVisible?: boolean
    ) {
        this.metaInfoPromise = (async () => {
            const metaInstanceCollectionName = 'rx-replication-meta-' + await collection.database.hashFunction([
                this.collection.name,
                this.replicationIdentifier
            ].join('-'));
            const metaInstanceSchema = getRxReplicationMetaInstanceSchema(
                this.collection.schema.jsonSchema,
                hasEncryption(this.collection.schema.jsonSchema)
            );
            return {
                collectionName: metaInstanceCollectionName,
                schema: metaInstanceSchema
            };
        })();
        const replicationStates = getFromMapOrCreate(
            REPLICATION_STATE_BY_COLLECTION,
            collection,
            () => []
        );
        replicationStates.push(this);

        // stop the replication when the collection gets closed
        this.collection.onClose.push(this.cancelOnCollectionClose);

        // create getters for the observables
        Object.keys(this.subjects).forEach(key => {
            Object.defineProperty(this, key + '$', {
                get: function () {
                    return this.subjects[key].asObservable();
                }
            });
        });
        const startPromiseWithResolvers = createPromiseWithResolvers<void>();
        this.callOnStart = startPromiseWithResolvers.resolve;
        this.startPromise = startPromiseWithResolvers.promise;
        const stopRequestedPromiseWithResolvers = createPromiseWithResolvers<void>();
        this.callOnStopRequested = stopRequestedPromiseWithResolvers.resolve;
        this.stopRequestedPromise = stopRequestedPromiseWithResolvers.promise;
    }

    private callOnStart: () => void = undefined as any;
    private cancelOnCollectionClose = () => this.cancel();

    /**
     * Resolves as soon as cancel() or remove() is called,
     * before these calls are processed in the startQueue.
     */
    private stopRequestedPromise: Promise<void>;
    private callOnStopRequested: () => void = undefined as any;

    public internalReplicationState?: RxStorageInstanceReplicationState<RxDocType>;
    public metaInstance?: RxStorageInstance<RxStorageReplicationMeta<RxDocType, CheckpointType>, any, {}, any>;
    public remoteEvents$: Subject<RxReplicationPullStreamItem<RxDocType, CheckpointType>> = new Subject();


    public start(): Promise<void> {
        /**
         * A canceled or removed replication state can never run again.
         * Reject so that the caller notices it has to create a new
         * replication state with replicateRxCollection() instead.
         * This only checks the state at call time. A start() that was queued
         * before a cancel() or before a non-live replication finished
         * resolves without running, see _start().
         */
        if (this.isStopped()) {
            return Promise.reject(newRxError('RC_START_CANCELED', {
                collection: this.collection.name,
                args: {
                    replicationIdentifier: this.replicationIdentifier
                }
            }));
        }
        const startPromise = this.startQueue.then(() => {
            return this._start();
        });
        /**
         * A failed start must not leave the startQueue rejected,
         * otherwise every later start(), pause() and remove() rejects
         * with the same error and the replication can never be started again.
         * The error is emitted on error$ instead.
         */
        this.startQueue = startPromise.catch((err: any) => {
            if (!this.internalReplicationState) {
                this.wasStarted = false;
            }
            this.subjects.error.next(newRxError('RC_START', {
                errors: toArray(err).map(er => errorToPlainJson(er))
            }));
        });
        return startPromise;
    }

    public async _start(): Promise<void> {
        if (this.isStopped()) {
            return;
        }

        if (this.internalReplicationState) {
            this.internalReplicationState.events.paused.next(false);
        }

        /**
         * If started after a pause,
         * just re-sync once and continue.
         */
        if (this.wasStarted) {
            const internalState = this.internalReplicationState;
            let resyncQueued: Promise<any> = PROMISE_RESOLVE_VOID;
            if (!this.live && internalState) {
                /**
                 * The RESYNC reaches the replication protocol asynchronously.
                 * The upstream gets it before the downstream, so when the downstream
                 * has added the task, both stream queues contain the resync run.
                 */
                const tasksBefore = internalState.stats.down.addNewTask;
                resyncQueued = firstValueFrom(
                    internalState.events.active.down.pipe(
                        filter(() => internalState.stats.down.addNewTask > tasksBefore)
                    )
                );
            }
            this.reSync();
            await this.awaitNonLiveDone(resyncQueued);
            return;
        }
        this.wasStarted = true;


        if (!this.toggleOnDocumentVisible) {
            preventHibernateBrowserTab(this);
        }

        // fill in defaults for pull & push
        const pullModifier = this.pull && this.pull.modifier ? this.pull.modifier : DEFAULT_MODIFIER;
        const userPushModifier = this.push && this.push.modifier;
        /**
         * The push modifier gets a deep clone of the document
         * because the replication protocol also stores the same object
         * as assumed master state. A modifier that mutates its input
         * must not change that stored state.
         */
        const pushModifier = userPushModifier ? (d: WithDeleted<RxDocType>) => userPushModifier(clone(d)) : DEFAULT_MODIFIER;

        /**
         * A throwing pull modifier stops the replication.
         * The returned empty list is never written
         * because the replication is already canceled at that point.
         */
        const runPullModifier = async (docs: WithDeleted<RxDocType>[]): Promise<WithDeleted<RxDocType>[]> => {
            try {
                return await Promise.all(docs.map(d => pullModifier(d)));
            } catch (err: any | Error | Error[]) {
                this.cancelOnModifierError(newRxError('RC_PULL', {
                    errors: toArray(err).map(er => errorToPlainJson(er)),
                    direction: 'pull'
                }));
                return [];
            }
        };

        const database = this.collection.database;
        const metaInfo = await this.metaInfoPromise;

        const [metaInstanceResult, connectedStorageResult] = await Promise.allSettled([
            this.collection.database.storage.createStorageInstance<RxStorageReplicationMeta<RxDocType, CheckpointType>>({
                databaseName: database.name,
                collectionName: metaInfo.collectionName,
                databaseInstanceToken: database.token,
                multiInstance: database.multiInstance,
                options: {},
                schema: metaInfo.schema,
                password: database.password,
                devMode: overwritable.isDevMode()
            }),
            addConnectedStorageToCollection(
                this.collection,
                metaInfo.collectionName,
                metaInfo.schema
            )
        ]);
        if (metaInstanceResult.status === 'rejected' || connectedStorageResult.status === 'rejected') {
            /**
             * Close the meta instance if only the other part failed,
             * so that a later start() can open it again.
             */
            if (metaInstanceResult.status === 'fulfilled') {
                await metaInstanceResult.value.close();
            }
            throw metaInstanceResult.status === 'rejected' ? metaInstanceResult.reason : (connectedStorageResult as PromiseRejectedResult).reason;
        }
        this.metaInstance = metaInstanceResult.value;

        this.internalReplicationState = replicateRxStorageInstance({
            pushBatchSize: this.push && this.push.batchSize ? this.push.batchSize : 100,
            pullBatchSize: this.pull && this.pull.batchSize ? this.pull.batchSize : 100,
            initialCheckpoint: {
                upstream: this.push ? this.push.initialCheckpoint : undefined,
                downstream: this.pull ? this.pull.initialCheckpoint : undefined
            },
            forkInstance: this.collection.storageInstance,
            metaInstance: this.metaInstance,
            hashFunction: database.hashFunction,
            skipStoringPullMeta: this.push ? false : true,
            identifier: 'rxdbreplication' + this.replicationIdentifier,
            conflictHandler: this.collection.conflictHandler,
            waitBeforePersist: this.push ? this.push.waitBeforePersist : undefined,
            replicationHandler: {
                masterChangeStream$: this.remoteEvents$.asObservable().pipe(
                    filter((_v: RxReplicationPullStreamItem<RxDocType, CheckpointType>) => !!this.pull || _v === 'RESYNC'),
                    concatMap(async (ev: RxReplicationPullStreamItem<RxDocType, CheckpointType>) => {
                        if (ev === 'RESYNC') {
                            return ev;
                        }
                        const useEv = flatClone(ev);
                        useEv.documents = handlePulledDocuments(this.collection, this.deletedField, useEv.documents);
                        useEv.documents = await runPullModifier(useEv.documents);
                        return useEv;
                    }),
                    /**
                     * The replication protocol subscribes multiple times,
                     * the pull modifier must only run once per event.
                     */
                    share()
                ),
                masterChangesSince: async (
                    checkpoint: CheckpointType | undefined,
                    batchSize: number
                ) => {
                    if (!this.pull) {
                        return {
                            checkpoint: null,
                            documents: []
                        };
                    }
                    /**
                     * Retries must be done here in the replication primitives plugin,
                     * because the replication protocol itself has no
                     * error handling.
                     */
                    let done = false;
                    let result: ReplicationPullHandlerResult<RxDocType, CheckpointType> = {} as any;
                    let retryAttempt = 0;
                    while (!done && !this.isStoppedOrPaused()) {
                        try {
                            result = await this.pull.handler(
                                checkpoint,
                                batchSize
                            );
                            done = true;
                        } catch (err: any | Error | Error[]) {
                            const emitError = newRxError('RC_PULL', {
                                checkpoint,
                                errors: toArray(err).map(er => errorToPlainJson(er)),
                                direction: 'pull'
                            });
                            this.subjects.error.next(emitError);
                            /**
                             * Rate-limited failures back off
                             * exponentially (see handlerRetryDelayMs)
                             * instead of re-issuing the whole pull
                             * every retryTime, so a quota refusal stops
                             * feeding itself with a fresh request round
                             * per collection; a success ends the loop,
                             * so the next pull starts from retryTime
                             * again. awaitRetry still wakes early when
                             * the browser comes back online.
                             */
                            const rateLimited = isRateLimitedHandlerError(err);
                            const retryDelay = handlerRetryDelayMs(
                                ensureNotFalsy(this.retryTime),
                                retryAttempt,
                                rateLimited
                            );
                            /**
                             * Only rate-limited failures advance the
                             * exponent, so the first quota refusal
                             * after flat failures still waits just
                             * retryTime, and interleaved flat failures
                             * do not inflate the next backoff.
                             */
                            if (rateLimited) {
                                retryAttempt++;
                            }
                            await awaitRetry(this.collection, retryDelay);
                        }
                    }

                    if (this.isStoppedOrPaused()) {
                        return {
                            checkpoint: null,
                            documents: []
                        };
                    }

                    const useResult = flatClone(result);
                    useResult.documents = handlePulledDocuments(this.collection, this.deletedField, useResult.documents);
                    useResult.documents = await runPullModifier(useResult.documents);
                    return useResult;
                },
                masterWrite: async (
                    rows: RxReplicationWriteToMasterRow<RxDocType>[]
                ) => {
                    if (!this.push) {
                        return [];
                    }
                    let done = false;

                    await runAsyncPluginHooks('preReplicationMasterWrite', {
                        rows,
                        collection: this.collection
                    });

                    /**
                     * A throwing push modifier stops the replication,
                     * the rows are not sent.
                     */
                    const useRowsOrNull = await Promise.all(
                        rows.map(async (row) => {
                            const newDocumentState = await pushModifier(row.newDocumentState);
                            if (newDocumentState === null) {
                                row.newDocumentState = null as any;
                                return null;
                            }
                            const assumedMasterState = row.assumedMasterState ? await pushModifier(row.assumedMasterState) : undefined;
                            /**
                             * The original row must not be mutated,
                             * because that row is later forwarded to processed.up
                             * which feeds sent$. sent$ is typed as
                             * Observable<WithDeleted<RxDocType>> and must always emit
                             * documents in the format of the collection,
                             * never the master format of the push modifier or the `deletedField`.
                             */
                            return {
                                ...row,
                                newDocumentState: swapDefaultDeletedTodeletedField(this.deletedField, newDocumentState) as any,
                                assumedMasterState: assumedMasterState
                                    ? swapDefaultDeletedTodeletedField(this.deletedField, assumedMasterState) as any
                                    : undefined
                            };
                        })
                    ).catch((err: any | Error | Error[]) => {
                        this.cancelOnModifierError(newRxError('RC_PUSH', {
                            pushRows: rows,
                            errors: toArray(err).map(er => errorToPlainJson(er)),
                            direction: 'push'
                        }));
                    });
                    if (!useRowsOrNull) {
                        return MASTER_WRITE_NOT_SENT;
                    }
                    const useRows: RxReplicationWriteToMasterRow<RxDocType>[] = useRowsOrNull.filter(arrayFilterNotEmpty);

                    let result: WithDeleted<RxDocType>[] = null as any;

                    // In case all the rows have been filtered and nothing has to be sent
                    if (useRows.length === 0) {
                        done = true;
                        result = [];
                    }

                    let retryAttempt = 0;
                    while (!done && !this.isStoppedOrPaused()) {
                        try {
                            result = await this.push.handler(useRows);
                            /**
                             * It is a common problem that people have wrongly behaving backend
                             * that do not return an array with the conflicts on push requests.
                             * So we run this check here to make it easier to debug.
                             * @link https://github.com/pubkey/rxdb/issues/4103
                             */
                            if (!Array.isArray(result)) {
                                throw newRxError(
                                    'RC_PUSH_NO_AR',
                                    {
                                        pushRows: rows,
                                        direction: 'push',
                                        args: { result }
                                    }
                                );
                            }
                            done = true;
                        } catch (err: any | Error | Error[] | RxError) {
                            const emitError = (err as RxError).rxdb ? err : newRxError('RC_PUSH', {
                                pushRows: rows,
                                errors: toArray(err).map(er => errorToPlainJson(er)),
                                direction: 'push'
                            });
                            this.subjects.error.next(emitError);
                            /**
                             * Same retry delay as the pull loop above:
                             * rate-limited pushes back off
                             * exponentially, other failures wait the
                             * flat retryTime.
                             */
                            const rateLimited = isRateLimitedHandlerError(err);
                            const retryDelay = handlerRetryDelayMs(
                                ensureNotFalsy(this.retryTime),
                                retryAttempt,
                                rateLimited
                            );
                            /**
                             * Only rate-limited failures advance the
                             * exponent, so the first quota refusal
                             * after flat failures still waits just
                             * retryTime, and interleaved flat failures
                             * do not inflate the next backoff.
                             */
                            if (rateLimited) {
                                retryAttempt++;
                            }
                            await awaitRetry(this.collection, retryDelay);
                        }
                    }
                    if (!done || this.isStopped()) {
                        return MASTER_WRITE_NOT_SENT;
                    }

                    await runAsyncPluginHooks('preReplicationMasterWriteDocumentsHandle', {
                        result,
                        collection: this.collection
                    });

                    /**
                     * The conflicts are document states of the master,
                     * so they run through the pull modifier
                     * like the documents from the pull handler and the pull stream.
                     */
                    const conflicts = handlePulledDocuments(this.collection, this.deletedField, ensureNotFalsy(result));
                    return runPullModifier(conflicts);
                }
            }
        });

        this.subs.push(
            this.internalReplicationState.events.error.subscribe((err: RxError | RxTypeError) => {
                this.subjects.error.next(err);
            }),
            this.internalReplicationState.events.processed.down
                .subscribe((row: BulkWriteRow<RxDocType>) => this.subjects.received.next(row.document as any)),
            this.internalReplicationState.events.processed.up
                .subscribe((writeToMasterRow: RxReplicationWriteToMasterRow<RxDocType>) => {
                    /**
                     * Without a push handler, masterWrite() does not send anything.
                     * The upstream still processes these rows to move its checkpoint,
                     * but they never reached the remote and must not show up in sent$.
                     */
                    if (this.push) {
                        this.subjects.sent.next(writeToMasterRow.newDocumentState);
                    }
                }),
            this.internalReplicationState.events.resolvedConflicts
                .subscribe((conflict: RxReplicationConflict<RxDocType>) => {
                    this.subjects.conflict.next(conflict);
                }),
            combineLatest([
                this.internalReplicationState.events.active.down,
                this.internalReplicationState.events.active.up
            ]).subscribe(([down, up]: [boolean, boolean]) => {
                const isActive = down || up;
                this.subjects.active.next(isActive);
            })
        );

        if (
            this.pull &&
            this.pull.stream$ &&
            this.live
        ) {
            this.subs.push(
                this.pull.stream$.subscribe({
                    next: (ev: RxReplicationPullStreamItem<RxDocType, CheckpointType>) => {
                        if (!this.isStoppedOrPaused()) {
                            this.remoteEvents$.next(ev);
                        }
                    },
                    error: (err: any) => {
                        this.subjects.error.next(err);
                    }
                })
            );
        }

        await this.awaitNonLiveDone(PROMISE_RESOLVE_VOID);
    }

    /**
     * Non-live replications run once
     * and then automatically get canceled.
     * The run blocks the startQueue, so a pause() call has to interrupt
     * the waiting, otherwise it would not resolve while a handler keeps failing.
     * A paused non-live replication is not canceled,
     * the run goes on when start() is called again.
     * cancel() and remove() are queued behind the run too,
     * so the waiting also ends when a stop is requested.
     * The queued cancel() or remove() then stops the replication.
     */
    private async awaitNonLiveDone(runQueued: Promise<any>): Promise<void> {
        const internalState = this.internalReplicationState;
        if (!this.live && internalState) {
            const hasFinished = await Promise.race([
                firstValueFrom(
                    this.pendingPauses$.pipe(filter(pending => pending > 0))
                ).then(() => false),
                this.stopRequestedPromise.then(() => false),
                runQueued
                    .then(() => awaitRxStorageReplicationFirstInSync(internalState))
                    .then(() => awaitRxStorageReplicationInSync(internalState))
                    .then(() => true)
            ]);
            if (!hasFinished) {
                return;
            }
            this.nonLiveRunFinished = true;
            await this._cancel();
        }
        this.callOnStart();
    }

    /**
     * Pull and push modifiers must not throw.
     * When one throws, the error is emitted once and the replication is canceled,
     * so that no document is skipped and no checkpoint is stored
     * behind the documents of the failed batch.
     * A new replication state with the same replicationIdentifier
     * continues from the last stored checkpoints.
     * cancel() runs in the startQueue, so the internal state is canceled
     * directly to ensure that nothing is written or sent in between.
     */
    private cancelOnModifierError(error: RxError | RxTypeError) {
        const internalState = ensureNotFalsy(this.internalReplicationState);
        if (internalState.events.canceled.getValue()) {
            return;
        }
        this.subjects.error.next(error);
        cancelRxStorageReplication(internalState);
        this.cancel();
    }

    pause() {
        this.pendingPauses$.next(this.pendingPauses$.getValue() + 1);
        this.startQueue = this.startQueue.then(() => {
            this.pendingPauses$.next(this.pendingPauses$.getValue() - 1);
            /**
             * It must be possible to .pause() the replication
             * at any time, even if it has not been started yet.
             */
            if (this.internalReplicationState) {
                this.internalReplicationState.events.paused.next(true);
            }
        });
        return this.startQueue;
    }

    isPaused(): boolean {
        return !!(this.internalReplicationState && this.internalReplicationState.events.paused.getValue());
    }

    isStopped(): boolean {
        return !!this.subjects.canceled.getValue();
    }

    isStoppedOrPaused() {
        return this.isPaused() || this.isStopped();
    }

    /**
     * Returns a promise that resolves when the initial replication is done.
     * When the initial replication was done before the replication
     * was canceled or removed, it resolves.
     * Otherwise onCancel defines what happens on cancel() or remove():
     * - 'pending' (default): the promise never resolves
     * - 'resolve': the promise resolves
     * - 'reject': the promise rejects with RC_CANCELED
     */
    awaitInitialReplication(onCancel: ReplicationAwaitOnCancel = 'pending'): Promise<void> {
        return this.awaitUnlessCanceled(
            (async () => {
                await this.startPromise;
                await awaitRxStorageReplicationFirstInSync(
                    ensureNotFalsy(this.internalReplicationState)
                );
            })(),
            () => {
                const internalState = this.internalReplicationState;
                return !!internalState &&
                    internalState.firstSyncDone.down.getValue() &&
                    internalState.firstSyncDone.up.getValue();
            },
            onCancel,
            undefined
        );
    }

    /**
     * Settles the promise of awaitInSync() and awaitInitialReplication()
     * depending on onCancel when cancel() or remove() was called
     * before the awaited state was reached.
     */
    private awaitUnlessCanceled<T>(
        awaited: Promise<T>,
        isReachedDespiteCancel: () => boolean,
        onCancel: ReplicationAwaitOnCancel,
        valueOnCancel: T
    ): Promise<T> {
        return new Promise<T>((resolve, reject) => {
            const isCanceled = () => this.stopRequested$.getValue() && !isReachedDespiteCancel();
            const sub = this.stopRequested$.pipe(
                filter(stopRequested => stopRequested),
                take(1)
            ).subscribe(() => {
                if (!isCanceled()) {
                    return;
                }
                if (onCancel === 'resolve') {
                    resolve(valueOnCancel);
                } else if (onCancel === 'reject') {
                    reject(newRxError('RC_CANCELED', {
                        collection: this.collection.name,
                        args: {
                            replicationIdentifier: this.replicationIdentifier
                        }
                    }));
                }
            });
            awaited.then(
                value => {
                    if (!isCanceled()) {
                        sub.unsubscribe();
                        resolve(value);
                    }
                },
                error => {
                    if (!isCanceled()) {
                        sub.unsubscribe();
                        reject(error);
                    }
                }
            );
        });
    }

    /**
     * Returns a promise that resolves when:
     * - All local data is replicated with the remote
     * - No replication cycle is running or in retry-state
     *
     * onCancel defines what happens when cancel() or remove()
     * is called before or while the promise is awaited:
     * - 'resolve': the promise resolves with true
     * - 'pending': the promise never resolves
     * - 'reject': the promise rejects with RC_CANCELED
     * Without onCancel, the promise resolves with true when the replication
     * had finished its initial replication before it was canceled,
     * otherwise it never resolves.
     * A non-live replication that has finished its run,
     * and was canceled automatically because of that, stays in sync.
     *
     * WARNING: Using this function directly in a multi-tab browser application
     * is dangerous because only the leading instance will ever be replicated,
     * so this promise will not resolve in the other tabs.
     * For multi-tab support you should set and observe a flag in a local document.
     */
    awaitInSync(onCancel?: ReplicationAwaitOnCancel): Promise<true> {
        if (!onCancel) {
            return this.awaitInSyncState();
        }
        return this.awaitUnlessCanceled<true>(
            this.awaitInSyncState(),
            () => this.nonLiveRunFinished,
            onCancel,
            true
        );
    }

    private async awaitInSyncState(): Promise<true> {
        await this.startPromise;
        await awaitRxStorageReplicationFirstInSync(ensureNotFalsy(this.internalReplicationState));

        /**
         * To reduce the amount of re-renders and make testing
         * and to make the whole behavior more predictable,
         * we await these things multiple times.
         * For example the state might be in sync already and at the
         * exact same time a pull.stream$ event comes in and we want to catch
         * that in the same call to awaitInSync() instead of resolving
         * while actually the state is not in sync.
         */
        let t = 2;
        while (t > 0) {
            t--;

            /**
             * Often awaitInSync() is called directly after a document write,
             * like in the unit tests.
             * So we first have to await the idleness to ensure that all RxChangeEvents
             * are processed already.
             */
            await this.collection.database.requestIdlePromise();
            await awaitRxStorageReplicationInSync(ensureNotFalsy(this.internalReplicationState));
        }

        return true;
    }

    /**
     * Returns a promise that resolves when the given RxDocument instance
     * was successfully pushed to the server.
     *
     * It resolves when the assumed master state in the replication meta
     * instance contains the given document state. This is checked when
     * the method is called and each time the document is emitted on sent$.
     *
     * If the document was overwritten by a newer local write before it could
     * be pushed, the promise resolves as soon as any later state of the
     * document has been pushed, because that also proves the given state
     * reached the server.
     */
    async awaitDocumentPushed(doc: RxDocument<RxDocType>): Promise<void> {
        if (!this.push) {
            throw newRxError('RC_PUSH_AWAIT', {
                id: doc.primary,
                args: { replicationIdentifier: this.replicationIdentifier }
            });
        }
        await this.startPromise;
        const internalReplicationState = ensureNotFalsy(this.internalReplicationState);
        const primaryPath = this.collection.schema.primaryPath;
        const docId: string = doc.primary;
        const docLwt: number = doc._data._meta.lwt;

        /**
         * Detects documents that were already pushed before
         * awaitDocumentPushed() was called, by comparing the given document
         * state with the assumed master state from the replication meta
         * instance. The meta instance stores the last document state that
         * was successfully written to the master, so this check works
         * independent of the storage specific checkpoint format.
         * (For example the sharding RxStorage stacks up partial checkpoints
         * that do not contain a top level lwt, so the checkpoint cannot
         * be used for this detection.)
         */
        const isAlreadyPushed = async (): Promise<boolean> => {
            /**
             * Await the upstream queue first because inside of a push cycle,
             * the meta instance write happens after the sent$ emission,
             * so without waiting we could miss the meta state
             * of a push that just completed.
             */
            await internalReplicationState.streamQueue.up;
            const assumedMasterState = await getAssumedMasterState(
                internalReplicationState,
                [docId]
            );
            const assumedMasterDoc = assumedMasterState[docId];
            if (!assumedMasterDoc) {
                return false;
            }
            const isEqual = internalReplicationState.input.conflictHandler.isEqual;
            const givenDocState = writeDocToDocState(
                doc._data,
                internalReplicationState.hasAttachments,
                !!internalReplicationState.input.keepMeta
            );
            if (isEqual(assumedMasterDoc.docData, givenDocState, 'replication-await-document-pushed')) {
                return true;
            }
            /**
             * If the document was overwritten by a newer local write
             * before it could be pushed, it is enough when a later state
             * of the document has reached the master.
             */
            const currentForkState = (
                await internalReplicationState.input.forkInstance.findDocumentsById([docId], true)
            )[0];
            if (
                currentForkState &&
                currentForkState._meta.lwt > docLwt
            ) {
                return isEqual(
                    assumedMasterDoc.docData,
                    writeDocToDocState(
                        currentForkState,
                        internalReplicationState.hasAttachments,
                        !!internalReplicationState.input.keepMeta
                    ),
                    'replication-await-document-pushed'
                );
            }
            return false;
        };

        return new Promise<void>((resolve, reject) => {
            /**
             * Unsubscribes and removes the cancel handler,
             * so that settled calls do not pile up in onCancel.
             */
            const cleanup = () => {
                sub.unsubscribe();
                const index = this.onCancel.indexOf(onCancel);
                if (index !== -1) {
                    this.onCancel.splice(index, 1);
                }
            };
            const resolveIfPushed = () => {
                isAlreadyPushed().then(pushed => {
                    if (pushed) {
                        cleanup();
                        resolve();
                    }
                }).catch((err: Error) => {
                    cleanup();
                    reject(err);
                });
            };
            /**
             * Every successfully pushed document is emitted on sent$.
             * An emission with our primary key only proves that some state
             * of the document reached the master, which can be an older state
             * than the given one. So the emission is only used as a signal
             * to compare the given state with the assumed master state again.
             */
            const sub = this.sent$.subscribe({
                next: (sentDocData) => {
                    if ((sentDocData as any)[primaryPath] === docId) {
                        resolveIfPushed();
                    }
                }
            });
            /**
             * Run a final check on cancel so that a document which was pushed
             * in the last cycle before a (non-live) cancel still resolves.
             * If it was not pushed before the cancel, the promise stays
             * pending, which matches the behavior of awaitInitialReplication().
             */
            const onCancel = () => {
                sub.unsubscribe();
                resolveIfPushed();
            };
            this.onCancel.push(onCancel);
            /**
             * Run the initial check after subscribing so that documents that
             * were already pushed resolve immediately, without missing a
             * sent$ emission that could happen between check and subscribe.
             */
            resolveIfPushed();
        });
    }

    reSync() {
        this.remoteEvents$.next('RESYNC');
    }
    emitEvent(ev: RxReplicationPullStreamItem<RxDocType, CheckpointType>) {
        this.remoteEvents$.next(ev);
    }


    async cancel() {
        this.stopRequested$.next(true);
        this.callOnStopRequested();
        this.startQueue = this.startQueue.catch(() => { }).then(async () => {
            await this._cancel(this.removeRequested);
        });
        await this.startQueue;
    }

    /**
     * True as soon as remove() was called.
     * The meta instance must then stay open until remove() has deleted its data.
     */
    private removeRequested = false;

    /**
     * True when a non-live replication has finished its run
     * and was canceled automatically because of that.
     */
    private nonLiveRunFinished = false;

    /**
     * True as soon as cancel() or remove() was called,
     * which is before isStopped() returns true.
     */
    private stopRequested$ = new BehaviorSubject<boolean>(false);

    async _cancel(doNotClose = false): Promise<any> {
        if (this.isStopped()) {
            return PROMISE_RESOLVE_FALSE;
        }

        const promises: Promise<any>[] = this.onCancel.map(fn => toPromise(fn()));

        if (this.internalReplicationState) {
            await cancelRxStorageReplication(this.internalReplicationState);
        }
        if (this.metaInstance && !doNotClose) {
            promises.push(
                ensureNotFalsy(this.internalReplicationState).checkpointQueue
                    .then(() => {
                        /**
                         * Unset the closed instance so that a later remove()
                         * creates a new one instead of using the closed one.
                         */
                        const metaInstance = ensureNotFalsy(this.metaInstance);
                        this.metaInstance = undefined;
                        return metaInstance.close();
                    })
            );
        }

        /**
         * A stopped replication state must no longer be
         * referenced by the collection.
         */
        const onCloseIndex = this.collection.onClose.indexOf(this.cancelOnCollectionClose);
        if (onCloseIndex !== -1) {
            this.collection.onClose.splice(onCloseIndex, 1);
        }

        this.subs.forEach(sub => sub.unsubscribe());
        this.subjects.canceled.next(true);

        this.subjects.active.complete();
        this.subjects.canceled.complete();
        this.subjects.error.complete();
        this.subjects.received.complete();
        this.subjects.sent.complete();
        this.subjects.conflict.complete();

        /**
         * Remove from the REPLICATION_STATE_BY_COLLECTION registry
         * so that the cleanup plugin does not try to access a stopped
         * replication's meta instance, and to prevent memory leaks
         * from accumulating canceled replication state objects.
         */
        const states = REPLICATION_STATE_BY_COLLECTION.get(this.collection as any);
        if (states) {
            const idx = states.indexOf(this);
            if (idx !== -1) {
                states.splice(idx, 1);
            }
        }

        return Promise.all(promises);
    }

    async remove() {
        /**
         * Replication plugins overwrite cancel() to release their own resources
         * like sockets or change streams, so remove() has to go through cancel().
         */
        this.removeRequested = true;
        await this.cancel();
        this.startQueue = this.startQueue.then(async () => {
            const metaInfo = await this.metaInfoPromise;
            await this._cancel(true);

            /**
             * If the replication was never started (e.g. autoStart: false
             * and start() was never called) or when it was already canceled
             * and its meta storage instance is closed, we still have to
             * create the meta storage instance and then remove its data.
             * This is required so that old meta data from a previous
             * replication with the same identifier is properly deleted.
             */
            if (!this.metaInstance) {
                const database = this.collection.database;
                this.metaInstance = await database.storage.createStorageInstance<RxStorageReplicationMeta<RxDocType, CheckpointType>>({
                    databaseName: database.name,
                    collectionName: metaInfo.collectionName,
                    databaseInstanceToken: database.token,
                    multiInstance: database.multiInstance,
                    options: {},
                    schema: metaInfo.schema,
                    password: database.password,
                    devMode: overwritable.isDevMode()
                });
            }

            if (this.internalReplicationState) {
                await this.internalReplicationState.checkpointQueue;
            }
            await ensureNotFalsy(this.metaInstance).remove();
            await removeConnectedStorageFromCollection(
                this.collection,
                metaInfo.collectionName,
                metaInfo.schema
            );
        });
        return this.startQueue;
    }
}


/**
 * Documentation: https://rxdb.info/replicate-rx-collection.html
 */
export function replicateRxCollection<RxDocType, CheckpointType>(
    {
        replicationIdentifier,
        collection,
        deletedField = '_deleted',
        pull,
        push,
        live = true,
        retryTime = 1000 * 5,
        waitForLeadership = true,
        autoStart = true,
        toggleOnDocumentVisible = true
    }: ReplicationOptions<RxDocType, CheckpointType>
): RxReplicationState<RxDocType, CheckpointType> {
    addRxPlugin(RxDBLeaderElectionPlugin);

    /**
     * It is a common error to forget to add these config
     * objects. So we check here because it makes no sense
     * to start a replication with neither push nor pull.
     */
    if (!pull && !push) {
        throw newRxError('UT3', {
            collection: collection.name,
            args: {
                replicationIdentifier
            }
        });
    }

    const replicationState = new RxReplicationState<RxDocType, CheckpointType>(
        replicationIdentifier,
        collection,
        deletedField,
        pull,
        push,
        live,
        retryTime,
        autoStart,
        toggleOnDocumentVisible
    );


    if (
        toggleOnDocumentVisible &&
        typeof document !== 'undefined' &&
        typeof document.addEventListener === 'function' &&
        typeof document.visibilityState === 'string'
    ) {
        const handler = () => {
            if (replicationState.isStopped()) {
                return;
            }
            const isVisible = document.visibilityState === 'visible';
            if (isVisible) {
                // errors of start() are emitted on error$
                replicationState.start().catch(() => { });
            } else {
                /**
                 * Only pause if not the current leader.
                 * If no tab is visible, the elected leader should still continue
                 * the replication.
                 */
                if (!collection.database.isLeader()) {
                    replicationState.pause();
                }
            }
        }
        document.addEventListener('visibilitychange', handler);
        replicationState.onCancel.push(
            () => document.removeEventListener('visibilitychange', handler)
        );
    }


    startReplicationOnLeaderShip(waitForLeadership, replicationState);
    return replicationState as any;
}


const WAITING_FOR_LEADERSHIP_BY_DATABASE: WeakMap<RxDatabase, Set<() => void>> = new WeakMap();
export function getWaitingForLeadership(database: RxDatabase): Set<() => void> {
    return getFromMapOrCreate(
        WAITING_FOR_LEADERSHIP_BY_DATABASE,
        database,
        () => {
            const callbacks = new Set<() => void>();
            database.waitForLeadership().then(() => {
                WAITING_FOR_LEADERSHIP_BY_DATABASE.delete(database);
                callbacks.forEach(fn => fn());
            });
            return callbacks;
        }
    );
}

export function startReplicationOnLeaderShip(
    waitForLeadership: boolean,
    replicationState: RxReplicationState<any, any>
) {
    /**
     * Always await this Promise to ensure that the current instance
     * is leader when waitForLeadership=true
     */
    const database = replicationState.collection.database;
    const mustWaitForLeadership = waitForLeadership && database.multiInstance;
    const waitTillRun: Promise<any> = mustWaitForLeadership ? new Promise<void>(res => {
        /**
         * The leadership promise of a non-leader can stay pending forever,
         * so the callback must be removable on cancel.
         */
        const waiting = getWaitingForLeadership(database);
        waiting.add(res);
        replicationState.onCancel.push(() => waiting.delete(res));
    }) : PROMISE_RESOLVE_TRUE;
    return waitTillRun.then(() => {
        if (replicationState.isStopped()) {
            return;
        }
        if (replicationState.autoStart) {
            // errors of start() are emitted on error$
            replicationState.start().catch(() => { });
        }
    });
}
