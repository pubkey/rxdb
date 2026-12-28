import { firstValueFrom, filter } from 'rxjs';
import {
    getChangedDocumentsSince,
    getWrittenDocumentsFromBulkWriteResponse,
    stackCheckpoints
} from '../rx-storage-helper.ts';
import type {
    BulkWriteRow,
    BulkWriteRowById,
    ById,
    EventBulk,
    RxDocumentData,
    RxError,
    RxReplicationWriteToMasterRow,
    RxStorageChangeEvent,
    RxStorageInstanceReplicationState,
    RxStorageReplicationMeta,
    WithDeleted
} from '../types/index.d.ts';
import {
    batchArray,
    clone,
    deepEqual,
    ensureNotFalsy,
    flatClone,
    getHeightOfRevision,
    PROMISE_RESOLVE_FALSE
} from '../plugins/utils/index.ts';
import {
    getLastCheckpointDoc,
    setCheckpoint
} from './checkpoint.ts';
import {
    resolveConflictError
} from './conflicts.ts';
import {
    MASTER_WRITE_NOT_SENT,
    stripAttachmentsDataFromMetaWriteRows,
    writeDocToDocState
} from './helper.ts';
import {
    getAssumedMasterState,
    getMetaWriteRow
} from './meta-instance.ts';
import {
    addToPushQueue,
    getPushQueueDocumentState,
    getPushQueueRows,
    removeFromPushQueue
} from './push-queue.ts';
import { fillWriteDataForAttachmentsChange } from '../plugins/attachments/index.ts';
import { newRxError } from '../rx-error.ts';

/**
 * Writes all document changes from the fork to the master.
 * The upstream runs on two modes:
 * - For initial replication, a checkpoint-iteration is used
 * - For ongoing local writes, we just subscribe to the changeStream of the fork.
 *   In contrast to the master, the fork can be assumed to never loose connection,
 *   so we do not have to prepare for missed out events.
 */
export async function startReplicationUpstream<RxDocType, CheckpointType>(
    state: RxStorageInstanceReplicationState<RxDocType>
) {
    if (
        state.input.initialCheckpoint &&
        state.input.initialCheckpoint.upstream
    ) {
        const checkpointDoc = await getLastCheckpointDoc(state, 'up');
        if (!checkpointDoc) {
            await setCheckpoint(
                state,
                'up',
                state.input.initialCheckpoint.upstream
            );
        }
    }

    const replicationHandler = state.input.replicationHandler;
    state.streamQueue.up = state.streamQueue.up.then(() => {
        return upstreamInitialSync().then(() => {
            return processTasks();
        });
    });

    // used to detect which tasks etc can in it at which order.
    let timer = 0;
    let initialSyncStartTime = -1;

    type Task = EventBulk<RxStorageChangeEvent<RxDocType>, any> | 'RESYNC';
    type TaskWithTime = {
        task: Task;
        time: number;
    };
    const openTasks: TaskWithTime[] = [];
    let persistenceQueue: Promise<boolean> = PROMISE_RESOLVE_FALSE;
    const nonPersistedFromMaster: {
        checkpoint?: CheckpointType;
        docs: ById<RxDocumentData<RxDocType>>;
    } = {
        docs: Object.create(null)
    };

    const sub = state.input.forkInstance.changeStream()
        .subscribe((eventBulk: EventBulk<RxStorageChangeEvent<RxDocType>, any>) => {
            if (state.events.paused.getValue()) {
                return;
            }


            state.stats.up.forkChangeStreamEmit = state.stats.up.forkChangeStreamEmit + 1;
            openTasks.push({
                task: eventBulk,
                time: timer++
            });
            if (!state.events.active.up.getValue()) {
                state.events.active.up.next(true);
            }
            if (state.input.waitBeforePersist) {
                return state.input.waitBeforePersist()
                    .then(() => processTasks());
            } else {
                return processTasks();
            }
        });
    const subResync = replicationHandler
        .masterChangeStream$
        .pipe(
            filter((ev: any) => ev === 'RESYNC')
        )
        .subscribe(() => {
            openTasks.push({
                task: 'RESYNC',
                time: timer++
            });
            processTasks();
        });

    // unsubscribe when replication is canceled
    firstValueFrom(
        state.events.canceled.pipe(
            filter((canceled: boolean) => !!canceled)
        )
    ).then(() => {
        sub.unsubscribe();
        subResync.unsubscribe();
    });


    async function upstreamInitialSync() {
        state.stats.up.upstreamInitialSync = state.stats.up.upstreamInitialSync + 1;
        if (state.events.canceled.getValue()) {
            return;
        }

        state.checkpointQueue = state.checkpointQueue.then(() => getLastCheckpointDoc(state, 'up'));
        let lastCheckpoint: CheckpointType = await state.checkpointQueue;

        /**
         * The rows of the push queue must also be sent again
         * when no document of the fork has to be pushed.
         */
        if (Object.keys(await getPushQueueRows(state)).length > 0) {
            await persistToMaster([], undefined as any);
        }

        const promises: Set<Promise<any>> = new Set();

        while (!state.events.canceled.getValue()) {
            initialSyncStartTime = timer++;

            /**
             * Throttle the calls to
             * forkInstance.getChangedDocumentsSince() so that
             * if the pushing to the remote is slower compared to the
             * pulling out of forkInstance, we do not block the UI too much
             * and have a big memory spike with all forkInstance documents.
             */
            if (promises.size > 3) {
                await Promise.race(Array.from(promises));
                /**
                 * The replication might have been canceled while we waited
                 * for the master, for example when a schema migration is interrupted.
                 * The forkInstance can already be closed at this point,
                 * so we must not read from it anymore.
                 */
                if (state.events.canceled.getValue()) {
                    break;
                }
            }
            const upResult = await getChangedDocumentsSince(
                state.input.forkInstance,
                state.input.pushBatchSize,
                lastCheckpoint
            );
            if (upResult.documents.length === 0) {
                break;
            }

            lastCheckpoint = stackCheckpoints([lastCheckpoint, upResult.checkpoint]);

            const promise = persistToMaster(
                upResult.documents,
                ensureNotFalsy(lastCheckpoint)
            );
            promises.add(promise);
            promise.catch().then(() => promises.delete(promise));
        }

        /**
         * If we had conflicts during the initial sync,
         * it means that we likely have new writes to the fork
         * and so we have to run the initial sync again to upstream these new writes.
         */
        const resolvedPromises = await Promise.all(promises);
        const hadConflicts = resolvedPromises.find(r => !!r);
        if (hadConflicts) {
            await upstreamInitialSync();
        } else if (
            !state.firstSyncDone.up.getValue() &&
            !state.events.canceled.getValue()
        ) {
            state.firstSyncDone.up.next(true);
        }
    }


    /**
     * Takes all open tasks an processes them at once.
     */
    function processTasks() {
        if (
            state.events.canceled.getValue() ||
            openTasks.length === 0
        ) {
            state.events.active.up.next(false);
            return;
        }
        state.stats.up.processTasks = state.stats.up.processTasks + 1;
        state.events.active.up.next(true);
        state.streamQueue.up = state.streamQueue.up.then(async () => {
            /**
             * Merge/filter all open tasks
             */
            let docs: RxDocumentData<RxDocType>[] = [];
            let checkpoint: CheckpointType | undefined;
            while (openTasks.length > 0) {
                const taskWithTime = ensureNotFalsy(openTasks.shift());
                /**
                 * If the task came in before the last time the initial sync fetching
                 * has run, we can ignore the task because the initial sync already processed
                 * these documents.
                 */
                if (taskWithTime.time < initialSyncStartTime) {
                    continue;
                }

                if (taskWithTime.task === 'RESYNC') {
                    /**
                     * The upstream must stay active while the checkpoint iteration
                     * pushes, so that the downstream delays the stream events
                     * of the pushed documents until their assumed master state is stored.
                     */
                    await upstreamInitialSync();
                    return processTasks();
                }

                /**
                 * If the task came from the downstream, we can ignore these documents
                 * because we know they are replicated already.
                 * But even if they can be ignored, we later have to call persistToMaster()
                 * to have the correct checkpoint set.
                 */
                if (taskWithTime.task.context !== await state.downstreamBulkWriteFlag) {
                    docs = docs.concat(taskWithTime.task.events.map(r => {
                        return r.documentData as any;
                    }));
                }
                checkpoint = stackCheckpoints([checkpoint, taskWithTime.task.checkpoint]);
            }

            await persistToMaster(
                docs,
                checkpoint as any
            );

            // might have got more tasks while running persistToMaster()
            if (openTasks.length === 0) {
                state.events.active.up.next(false);
            } else {
                return processTasks();
            }
        });
    }

    type PushResult = {
        hadConflictWrites: boolean;
        // ids of the documents for which the master has not answered.
        notSentDocIds: Set<string>;
    };

    /**
     * Sends the rows of the push queue to the master again.
     * The master might have stored them already while only its answer was lost.
     * This must be done before a newer state of the same documents is pushed,
     * otherwise the newer state conflicts with the own previous write.
     */
    async function resendPushQueue(): Promise<PushResult> {
        const queueRows = await getPushQueueRows(state);
        const docIds = Object.keys(queueRows);
        if (docIds.length === 0) {
            return { hadConflictWrites: false, notSentDocIds: new Set() };
        }
        const assumedMasterState = await getAssumedMasterState(state, docIds);
        const writeRowsToMaster: ById<RxReplicationWriteToMasterRow<RxDocType>> = Object.create(null);
        const forkRevisionById = new Map<string, string>();
        const answered = new Map<string, string>();
        await Promise.all(
            docIds.map(async (docId) => {
                const row = queueRows[docId];
                const assumedMasterDoc = assumedMasterState[docId];
                /**
                 * The answer was processed already,
                 * only the queue was not cleared.
                 */
                if (assumedMasterDoc && deepEqual(assumedMasterDoc.docData, row.newDocumentState)) {
                    answered.set(docId, row.forkRevision);
                    return;
                }
                let newDocumentState: WithDeleted<RxDocType>;
                try {
                    newDocumentState = await getPushQueueDocumentState(state, row);
                } catch (err) {
                    /**
                     * The attachments of this state no longer exist, for example because
                     * a schema migration has changed them. The state cannot be sent again,
                     * so only the current fork state is pushed.
                     */
                    answered.set(docId, row.forkRevision);
                    return;
                }
                forkRevisionById.set(docId, row.forkRevision);
                writeRowsToMaster[docId] = {
                    assumedMasterState: row.assumedMasterState,
                    newDocumentState
                };
            })
        );
        if (answered.size > 0) {
            await removeFromPushQueue(state, answered);
        }
        return pushRowsToMaster(
            writeRowsToMaster,
            assumedMasterState,
            forkRevisionById,
            true
        );
    }

    async function pushRowsToMaster(
        writeRowsToMaster: ById<RxReplicationWriteToMasterRow<RxDocType>>,
        assumedMasterState: Awaited<ReturnType<typeof getAssumedMasterState<RxDocType>>>,
        forkRevisionById: Map<string, string>,
        isInPushQueue: boolean
    ): Promise<PushResult> {
        const conflictsById: ById<WithDeleted<RxDocType>> = Object.create(null);
        /**
         * The replicationHandler.masterWrite() can change the rows.
         * The conflict handler must get the states of the fork.
         */
        const writeRowsBeforeMasterWrite: ById<RxReplicationWriteToMasterRow<RxDocType>> = Object.create(null);

        /**
         * To always respect the push.batchSize,
         * we have to split the write rows into batches
         * to ensure that replicationHandler.masterWrite() is never
         * called with more documents than what the batchSize limits.
         */
        const writeBatches = batchArray(Object.values(writeRowsToMaster), state.input.pushBatchSize);
        const notSentDocIds = new Set<string>();
        await Promise.all(
            writeBatches.map(async (writeBatch) => {

                // enhance docs with attachments
                if (state.hasAttachments) {
                    await Promise.all(
                        writeBatch.map(async (row) => {
                            row.newDocumentState = await fillWriteDataForAttachmentsChange(
                                state.primaryPath,
                                state.input.forkInstance,
                                clone(row.newDocumentState),
                                row.assumedMasterState
                            );
                        })
                    );
                }
                const batchDocIds = writeBatch.map(row => {
                    const docId: string = (row.newDocumentState as any)[state.primaryPath];
                    writeRowsBeforeMasterWrite[docId] = flatClone(row);
                    return docId;
                });
                const masterWriteResult = await replicationHandler.masterWrite(
                    writeBatch,
                    () => isInPushQueue ?
                        Promise.resolve(!state.events.canceled.getValue()) :
                        addToPushQueue(
                            state,
                            batchDocIds.map(docId => Object.assign(
                                { forkRevision: ensureNotFalsy(forkRevisionById.get(docId)) },
                                writeRowsBeforeMasterWrite[docId]
                            ))
                        )
                );
                if (masterWriteResult === MASTER_WRITE_NOT_SENT) {
                    batchDocIds.forEach(docId => notSentDocIds.add(docId));
                    return;
                }
                masterWriteResult.forEach(conflictDoc => {
                    conflictsById[(conflictDoc as any)[state.primaryPath]] = conflictDoc;
                });
            })
        );

        if (state.events.canceled.getValue()) {
            return { hadConflictWrites: false, notSentDocIds };
        }

        /**
         * The documents can have been changed while the push was running.
         * Conflicts must be resolved with the newest fork state.
         */
        const forkStateById = new Map<string, RxDocumentData<RxDocType>>();
        const returnedConflictIds = Object.keys(conflictsById);
        if (returnedConflictIds.length > 0) {
            const forkStates = await state.input.forkInstance.findDocumentsById(returnedConflictIds, true);
            forkStates.forEach(doc => forkStateById.set((doc as any)[state.primaryPath], doc));
        }

        // contains the rows for which the master has answered
        const answered = new Map<string, string>();
        const useWriteRowsToMeta: BulkWriteRow<RxStorageReplicationMeta<RxDocType, any>>[] = [];
        await Promise.all(
            Object.keys(writeRowsToMaster).map(async (docId) => {
                if (notSentDocIds.has(docId)) {
                    return;
                }
                const pushedState = writeRowsBeforeMasterWrite[docId].newDocumentState;
                const realMasterState = conflictsById[docId];
                /**
                 * When the response of a push gets lost after the master has stored the write,
                 * the retry returns the pushed state itself as conflict.
                 * The master already has the pushed state, so this is a successful write.
                 * Resolving it as a conflict would keep the old assumed master state,
                 * and newer local writes would then conflict with the client's own write.
                 */
                if (
                    realMasterState &&
                    !state.input.conflictHandler.isEqual(
                        realMasterState,
                        pushedState,
                        'upstream-check-if-conflict-is-own-write'
                    )
                ) {
                    return;
                }
                delete conflictsById[docId];
                answered.set(docId, ensureNotFalsy(forkRevisionById.get(docId)));
                /**
                 * Skip the processed.up emission for rows that were
                 * filtered out by the replicationHandler.masterWrite()
                 * wrapper (e.g. via a push modifier returning null).
                 * Such rows have their newDocumentState set to null to
                 * signal they were not actually sent to the master.
                 * We still persist their meta state so that the upstream
                 * does not keep retrying them.
                 */
                if (writeRowsToMaster[docId].newDocumentState !== null) {
                    state.events.processed.up.next(writeRowsToMaster[docId]);
                }
                const assumedMasterDoc = assumedMasterState[docId];
                useWriteRowsToMeta.push(
                    await getMetaWriteRow(
                        state,
                        realMasterState ? realMasterState : pushedState,
                        assumedMasterDoc ? assumedMasterDoc.metaDocument : undefined
                    )
                );
            })
        );
        await writeMetaAndClearQueue(useWriteRowsToMeta, answered, 'replication-up-write-meta');

        /**
         * Resolve conflicts by writing a new document
         * state to the fork instance and the 'real' master state
         * to the meta instance.
         * Non-409 errors will be detected by resolveConflictError()
         */
        const conflicts = Object.entries(conflictsById);
        if (conflicts.length === 0) {
            return { hadConflictWrites: false, notSentDocIds };
        }

        state.stats.up.persistToMasterHadConflicts = state.stats.up.persistToMasterHadConflicts + 1;
        const conflictWriteFork: BulkWriteRow<RxDocType>[] = [];
        const conflictWriteMeta: BulkWriteRowById<RxStorageReplicationMeta<RxDocType, any>> = Object.create(null);
        await Promise.all(
            conflicts.map(async ([docId, realMasterState]) => {
                const forkState = forkStateById.get(docId);
                if (!forkState) {
                    return;
                }
                const pushedRow = writeRowsBeforeMasterWrite[docId];
                const input = {
                    newDocumentState: forkState._rev === forkRevisionById.get(docId) ?
                        pushedRow.newDocumentState :
                        writeDocToDocState(forkState, state.hasAttachments, !!state.input.keepMeta),
                    assumedMasterState: pushedRow.assumedMasterState,
                    realMasterState
                };
                const resolved = await resolveConflictError(
                    state,
                    input,
                    forkState
                );
                if (resolved) {
                    state.events.resolvedConflicts.next({
                        input,
                        output: resolved
                    });
                    conflictWriteFork.push({
                        previous: forkState,
                        document: resolved
                    });
                    const assumedMasterDoc = assumedMasterState[docId];
                    conflictWriteMeta[docId] = await getMetaWriteRow(
                        state,
                        ensureNotFalsy(realMasterState),
                        assumedMasterDoc ? assumedMasterDoc.metaDocument : undefined,
                        resolved._rev
                    );
                }
            })
        );

        /**
         * The replication might have been canceled while the conflicts
         * were resolved. Then the storage instances might already be closed.
         */
        if (state.events.canceled.getValue() || conflictWriteFork.length === 0) {
            return { hadConflictWrites: false, notSentDocIds };
        }

        state.stats.up.persistToMasterConflictWrites = state.stats.up.persistToMasterConflictWrites + 1;
        const forkWriteResult = await state.input.forkInstance.bulkWrite(
            conflictWriteFork,
            'replication-up-write-conflict'
        );

        let mustThrow: RxError | undefined;
        forkWriteResult.error.forEach(error => {
            /**
             * Conflict-Errors in the forkWriteResult must not be handled
             * because they have been caused by a write to the forkInstance
             * in between which will anyway trigger a new upstream cycle
             * that will then resolved the conflict again.
             */
            if (error.status === 409) {
                return;
            }
            // other non-conflict errors must be handled
            const throwMe = newRxError('RC_PUSH', {
                writeError: error
            });
            state.events.error.next(throwMe);
            mustThrow = throwMe;
        });
        if (mustThrow) {
            throw mustThrow;
        }

        const resolvedIds = new Map<string, string>();
        const useMetaWrites = getWrittenDocumentsFromBulkWriteResponse(
            state.primaryPath,
            conflictWriteFork,
            forkWriteResult
        ).map(docData => {
            const docId: string = (docData as any)[state.primaryPath];
            resolvedIds.set(docId, ensureNotFalsy(forkRevisionById.get(docId)));
            return conflictWriteMeta[docId];
        });
        await writeMetaAndClearQueue(useMetaWrites, resolvedIds, 'replication-up-write-conflict-meta');
        // TODO what to do with conflicts while writing to the metaInstance?

        return { hadConflictWrites: true, notSentDocIds };
    }

    /**
     * Stores the new assumed master states
     * and removes the answered rows from the push queue in the same write.
     */
    async function writeMetaAndClearQueue(
        metaRows: BulkWriteRow<RxStorageReplicationMeta<RxDocType, any>>[],
        answered: Map<string, string>,
        context: string
    ): Promise<void> {
        if (state.skipStoringPullMeta || metaRows.length === 0 || state.events.canceled.getValue()) {
            return;
        }
        const useRows = stripAttachmentsDataFromMetaWriteRows(state, metaRows);
        const queueRows = await getPushQueueRows(state);
        if (Array.from(answered.keys()).some(docId => queueRows[docId])) {
            await removeFromPushQueue(state, answered, useRows);
        } else {
            await state.input.metaInstance.bulkWrite(useRows, context);
        }
    }

    /**
     * Returns true if had conflicts,
     * false if not.
     */
    function persistToMaster(
        docs: RxDocumentData<RxDocType>[],
        checkpoint: CheckpointType
    ): Promise<boolean> {
        state.stats.up.persistToMaster = state.stats.up.persistToMaster + 1;

        /**
         * Add the new docs to the non-persistent list
         */
        docs.forEach(docData => {
            const docId: string = (docData as any)[state.primaryPath];
            nonPersistedFromMaster.docs[docId] = docData;
        });
        nonPersistedFromMaster.checkpoint = checkpoint;

        let upDocsById: ById<RxDocumentData<RxDocType>> = Object.create(null);
        persistenceQueue = persistenceQueue.then(async () => {
            if (state.events.canceled.getValue()) {
                return false;
            }

            upDocsById = nonPersistedFromMaster.docs;
            nonPersistedFromMaster.docs = Object.create(null);
            const useCheckpoint = nonPersistedFromMaster.checkpoint;
            const docIds = Object.keys(upDocsById);
            /**
             * Even if we do not have anything to push,
             * we still have to store the up-checkpoint.
             * This ensures that when many documents have been pulled
             * from the remote (that do not have to be pushed again),
             * we continue at the correct position and do not have to load
             * these documents from the storage again when the replication is restarted.
             */
            function rememberCheckpointBeforeReturn() {
                return setCheckpoint(
                    state,
                    'up',
                    useCheckpoint
                );
            };


            const resendResult = await resendPushQueue();
            if (state.events.canceled.getValue() || resendResult.notSentDocIds.size > 0) {
                nonPersistedFromMaster.docs = Object.assign(upDocsById, nonPersistedFromMaster.docs);
                return false;
            }

            if (docIds.length === 0) {
                rememberCheckpointBeforeReturn();
                return resendResult.hadConflictWrites;
            }

            const [assumedMasterState, currentForkStates] = await Promise.all([
                getAssumedMasterState(
                    state,
                    docIds
                ),
                state.input.forkInstance.findDocumentsById(docIds, true)
            ]);
            /**
             * An earlier cycle can have written a resolved conflict to the fork
             * after these document states were read, so the current fork state is pushed.
             */
            currentForkStates.forEach(doc => {
                upDocsById[(doc as any)[state.primaryPath]] = doc;
            });

            const writeRowsToMaster: ById<RxReplicationWriteToMasterRow<RxDocType>> = Object.create(null);
            const writeRowsToMasterIds: string[] = [];
            const forkRevisionById = new Map<string, string>();

            docIds.forEach((docId) => {
                const fullDocData: RxDocumentData<RxDocType> = upDocsById[docId];
                forkRevisionById.set(docId, fullDocData._rev);
                const docData: WithDeleted<RxDocType> = writeDocToDocState(fullDocData, state.hasAttachments, !!state.input.keepMeta);
                const assumedMasterDoc = assumedMasterState[docId];

                /**
                 * If the master state is equal to the
                 * fork state, we can assume that the document state is already
                 * replicated.
                 */
                if (
                    (
                        assumedMasterDoc &&
                        // if the isResolvedConflict is correct, we do not have to compare the documents.
                        assumedMasterDoc.metaDocument.isResolvedConflict !== fullDocData._rev
                        &&
                        (
                            state.input.conflictHandler.isEqual(
                                assumedMasterDoc.docData,
                                docData,
                                'upstream-check-if-equal'
                            )
                        )
                    )
                    ||
                    /**
                     * If the master works with _rev fields,
                     * we use that to check if our current doc state
                     * is different from the assumedMasterDoc.
                     */
                    (
                        assumedMasterDoc &&
                        (assumedMasterDoc.docData as any)._rev &&
                        getHeightOfRevision(fullDocData._rev) === fullDocData._meta[state.input.identifier]
                    )
                ) {
                    return;
                }

                writeRowsToMasterIds.push(docId);

                writeRowsToMaster[docId] = {
                    assumedMasterState: assumedMasterDoc ? assumedMasterDoc.docData : undefined,
                    newDocumentState: docData
                };
            });

            if (writeRowsToMasterIds.length === 0) {
                rememberCheckpointBeforeReturn();
                return resendResult.hadConflictWrites;
            }


            const { hadConflictWrites, notSentDocIds } = await pushRowsToMaster(
                writeRowsToMaster,
                assumedMasterState,
                forkRevisionById,
                false
            );
            if (state.events.canceled.getValue()) {
                nonPersistedFromMaster.docs = Object.assign(upDocsById, nonPersistedFromMaster.docs);
                return false;
            }

            /**
             * When the replication is paused during a push retry,
             * masterWrite() returns MASTER_WRITE_NOT_SENT for the batches
             * that got no answer. Only the documents of these batches
             * must not be marked as pushed. They are put back into the
             * non-persisted list and no checkpoint is stored in this cycle,
             * so that a later cycle, which stores a checkpoint behind them, pushes them too.
             * The documents of the other batches have reached the master
             * and are processed like in every other cycle.
             */
            if (notSentDocIds.size > 0) {
                const notSentDocs: ById<RxDocumentData<RxDocType>> = Object.create(null);
                notSentDocIds.forEach(docId => {
                    notSentDocs[docId] = upDocsById[docId];
                });
                nonPersistedFromMaster.docs = Object.assign(notSentDocs, nonPersistedFromMaster.docs);
            }

            /**
             * For better performance we do not await checkpoint writes,
             * but to ensure order on parallel checkpoint writes,
             * we have to use a queue.
             */
            if (notSentDocIds.size === 0) {
                rememberCheckpointBeforeReturn();
            }

            return hadConflictWrites || resendResult.hadConflictWrites;
        }).catch(unhandledError => {
            /**
             * The documents of a failed cycle are not persisted to the master.
             * They are added back to the non-persisted list so that
             * the next cycle processes them together with its own documents
             * and no up-checkpoint is stored that skips them.
             */
            Object.entries(upDocsById).forEach(([docId, docData]) => {
                if (!nonPersistedFromMaster.docs[docId]) {
                    nonPersistedFromMaster.docs[docId] = docData;
                }
            });
            state.events.error.next(unhandledError);
            return false;
        });

        return persistenceQueue;
    }
}
