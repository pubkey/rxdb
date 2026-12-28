import {
    Observable,
    Subject,
    defer,
    concatMap,
    distinctUntilChanged,
    filter,
    firstValueFrom,
    map,
    shareReplay
} from 'rxjs';
import {
    isBulkWriteConflictError,
    newRxError
} from '../../rx-error.ts';
import type {
    InternalStoreCollectionDocType,
    NumberFunctionMap,
    RxCollection,
    RxDatabase,
    RxDocumentData,
    RxError,
    RxReplicationWriteToMasterRow,
    RxStorageInstance,
    RxStorageInstanceReplicationState,
    RxTypeError
} from '../../types/index.d.ts';
import {
    MIGRATION_DEFAULT_BATCH_SIZE,
    MIGRATION_LEADER_TIMING,
    addMigrationStateToDatabase,
    getOldCollectionMeta,
    migrateDocumentData,
    mustMigrate
} from './migration-helpers.ts';
import {
    PROMISE_RESOLVE_TRUE,
    RXJS_SHARE_REPLAY_DEFAULTS,
    clone,
    deepEqual,
    ensureNotFalsy,
    errorToPlainJson,
    getDefaultRevision,
    getDefaultRxDocumentMeta,
    now,
    promiseWait
} from '../utils/index.ts';
import type {
    MigrationStatusUpdate,
    RxMigrationStatus,
    RxMigrationStatusDocument
} from './migration-types.ts';
import {
    getSingleDocument,
    hasEncryption,
    stripAttachmentsDataFromDocument,
    observeSingle,
    writeSingle
} from '../../rx-storage-helper.ts';
import {
    BroadcastChannel,
    createLeaderElection
} from 'broadcast-channel';
import {
    META_INSTANCE_SCHEMA_TITLE,
    awaitRxStorageReplicationFirstInSync,
    awaitRxStorageReplicationInSync,
    cancelRxStorageReplication,
    defaultConflictHandler,
    getRxReplicationMetaInstanceSchema,
    migratePushQueueDocData,
    PUSH_QUEUE_ITEM_ID,
    replicateRxStorageInstance,
    rxStorageInstanceToReplicationHandler
} from '../../replication-protocol/index.ts';
import { overwritable } from '../../overwritable.ts';
import {
    INTERNAL_CONTEXT_MIGRATION_STATUS,
    addConnectedStorageToCollection,
    getPrimaryKeyOfInternalDocument
} from '../../rx-database-internal-store.ts';
import { normalizeMangoQuery, prepareQuery } from '../../rx-query-helper.ts';



export class RxMigrationState {

    public database: RxDatabase;


    private startedMigration?: Promise<void>;
    /**
     * Resolves when the stored error of a previous migration run
     * has been removed from the status document.
     */
    private errorStatusReset?: Promise<void>;
    /**
     * True while this instance writes the documents of the migration itself.
     * With multiInstance: true, this is only the case on the leader instance.
     */
    private runsMigration: boolean = false;
    public readonly oldCollectionMeta: ReturnType<typeof getOldCollectionMeta>;
    public readonly mustMigrate: ReturnType<typeof mustMigrate>;
    public readonly statusDocId: string;
    public readonly $: Observable<RxMigrationStatus>;

    /**
     * Contains ALL replication states
     * that are ever used in this migration state.
     */
    public replicationStates = new Set<RxStorageInstanceReplicationState<any>>();
    /**
     * All storage instances that are opened by the migration itself.
     * They have to be closed when the migration is canceled,
     * otherwise they stay open forever when the migration is interrupted,
     * for example when the database is closed while the migration is running.
     */
    public openStorageInstances = new Set<RxStorageInstance<any, any, any>>();
    public canceled: boolean = false;
    private replicationsStopped: Promise<unknown> = PROMISE_RESOLVE_TRUE;
    private resolveCanceled: () => void = () => { };
    /**
     * Resolves when the migration is canceled,
     * so that waiting for something that never happens
     * on a canceled migration can be ended.
     */
    private readonly canceledPromise: Promise<void> = new Promise<void>(res => {
        this.resolveCanceled = res;
    });
    private resolveInterrupted: () => void = () => { };
    /**
     * Resolves when cancel() has stopped a migration that is not finished,
     * so that migratePromise() can reject instead of waiting forever
     * for a status that is never written.
     * In contrast to canceledPromise, it resolves after the running batch
     * has ended. The caller of migratePromise() closes the storage instance
     * of the collection on the rejection, and the running batch
     * still writes to that storage instance.
     */
    private readonly interruptedPromise: Promise<void> = new Promise<void>(res => {
        this.resolveInterrupted = res;
    });
    public broadcastChannel?: BroadcastChannel;
    public heartbeatInterval?: ReturnType<typeof setInterval>;
    private readonly cancelOnClose = () => this.cancel();
    constructor(
        public readonly collection: RxCollection,
        public readonly migrationStrategies: NumberFunctionMap,
        public readonly statusDocKey = [
            collection.name,
            'v',
            collection.schema.version
        ].join('-'),
    ) {
        this.database = collection.database;
        this.oldCollectionMeta = getOldCollectionMeta(this);
        this.mustMigrate = mustMigrate(this);
        this.statusDocId = getPrimaryKeyOfInternalDocument(
            this.statusDocKey,
            INTERNAL_CONTEXT_MIGRATION_STATUS
        );
        addMigrationStateToDatabase(this);

        /**
         * The status document is fetched when the observable is subscribed,
         * so that new subscribers start with the current status
         * and not with the status from the time when this state was created.
         */
        this.$ = defer(() => observeSingle<RxMigrationStatusDocument>(
            this.database.internalStore,
            this.statusDocId
        )).pipe(
            filter((d: RxMigrationStatusDocument | null) => !!d),
            map((d: RxMigrationStatusDocument | null) => ensureNotFalsy(d).data),
            /**
             * The heartbeat of the leader rewrites the status document
             * without changing its data, which must not emit here.
             */
            distinctUntilChanged((a, b) => deepEqual(a, b)),
            /**
             * The replay must be placed before the async concatMap(),
             * otherwise a new subscriber would get the previous status replayed
             * while the newer status still waits inside of the concatMap().
             */
            shareReplay(RXJS_SHARE_REPLAY_DEFAULTS),
            /**
             * When another instance has finished the migration,
             * the write block must be released before the DONE status
             * reaches any subscriber, so that writes directly after
             * migratePromise() or after the DONE emission do not throw.
             */
            concatMap(async (status) => {
                await this.releaseWriteBlockWhenDoneElsewhere(status);
                return status;
            })
        );
    }

    getStatus() {
        return firstValueFrom(this.$);
    }

    /**
     * Allows writes to the collection again when the given status is DONE
     * and the migration was run by another instance.
     * The instance that runs the migration releases the write block itself.
     */
    private async releaseWriteBlockWhenDoneElsewhere(status: RxMigrationStatus): Promise<void> {
        if (
            status.status === 'DONE' &&
            !this.runsMigration &&
            /**
             * The read fails when the database is closed in the meantime,
             * which must not end the status stream with an error.
             */
            !(await mustMigrate(this).catch(() => true))
        ) {
            this.collection.migrationInProgress = false;
        }
    }


    /**
     * Starts the migration.
     * Returns void so that people to not get the idea to await
     * this function.
     * Instead use migratePromise() if you want to await
     * the migration. This ensures it works even if the migration
     * is run on a different browser tab.
     */
    async startMigration(batchSize: number = MIGRATION_DEFAULT_BATCH_SIZE): Promise<void> {
        if (this.startedMigration) {
            throw newRxError('DM1');
        }
        /**
         * Block outside writes to the collection while the migration is running.
         * The migration replication fills the new storage and concurrent writes
         * could conflict with that process.
         * We set the flag synchronously (before the `mustMigrate` await) so that
         * any code calling `migratePromise()` and then immediately performing a
         * write will reliably observe the block.
         * If no migration is actually needed, the flag is cleared again below.
         */
        this.collection.migrationInProgress = true;

        /**
         * Ensure the migration is cleaned up when the collection or the
         * database is closed. Registering this here (instead of inside
         * migrateStorage()) guarantees the broadcastChannel / leader
         * election is released even if the migration throws before the
         * replication is set up.
         * This must be done before the first await, because close() only
         * calls the handlers that are registered at the time it is called.
         */
        this.collection.onClose.push(this.cancelOnClose);
        this.database.onClose.push(this.cancelOnClose);

        const must = await this.mustMigrate;
        if (!must) {
            this.collection.migrationInProgress = false;
            return;
        }
        if (!this.startedMigration) {
            this.startedMigration = this.runStartedMigration(batchSize);
        }
        return this.startedMigration;
    }

    private async runStartedMigration(batchSize: number): Promise<void> {
        try {
            this.errorStatusReset = this.resetErrorStatus();
            await this.errorStatusReset;
            await this.runMigration(batchSize);
        } catch (err) {
            /**
             * A canceled migration is not a failed migration.
             * The storages are closed while the migration still uses them,
             * so their errors are expected and must not reach the caller.
             */
            if (!this.canceled) {
                throw err;
            }
        } finally {
            this.stopHeartbeat();
            if (this.canceled) {
                await this.replicationsStopped;
                await this.closeOpenStorageInstances();
            }
            /**
             * Always close the broadcastChannel so that the tab does not
             * stay leader forever if the migration throws on any code path.
             * @link https://github.com/pubkey/rxdb/pull/7827
             */
            if (this.broadcastChannel) {
                await this.broadcastChannel.close();
                this.broadcastChannel = undefined;
            }
        }
    }

    /**
     * The status document is stored in the database,
     * so it can still contain the error of a migration run
     * that has failed before the database was opened this time.
     * A new run must start with the 'RUNNING' status, otherwise
     * migratePromise() rejects with the stored error
     * and the heartbeat does not refresh the status document.
     */
    private async resetErrorStatus(): Promise<void> {
        const statusDoc = await getSingleDocument<RxMigrationStatusDocument>(
            this.database.internalStore,
            this.statusDocId
        );
        if (!statusDoc || statusDoc.data.status !== 'ERROR') {
            return;
        }
        await this.updateStatus(s => {
            if (s.status === 'ERROR') {
                s.status = 'RUNNING';
                delete s.error;
            }
            return s;
        });
    }

    private async runMigration(batchSize: number): Promise<void> {
        /**
         * To ensure that multiple tabs do not migrate the same collection,
         * we use a new broadcastChannel/leaderElector for each collection.
         * This is required because collections can be added dynamically and
         * not all tabs might know about this collection.
         */
        if (this.database.multiInstance) {
            this.broadcastChannel = new BroadcastChannel([
                'rx-migration-state',
                this.database.name,
                this.collection.name,
                this.collection.schema.version
            ].join('|'));
            const leaderElector = createLeaderElection(this.broadcastChannel);
            const waitResult = await this.awaitLeadershipOrStalledLeader(
                () => leaderElector.awaitLeadership()
            );
            /**
             * The leadership can be acquired after the previous leader
             * has finished the migration. Then there is nothing left to migrate.
             */
            if (
                waitResult === 'DONE' ||
                this.canceled ||
                !(await mustMigrate(this))
            ) {
                this.collection.migrationInProgress = false;
                return;
            }
            this.startHeartbeat();
        }
        if (this.canceled) {
            return;
        }
        this.runsMigration = true;

        await this.migrateOldCollections(batchSize);
    }

    /**
     * Migrates the data of the old collection with the lowest version.
     * When a migration to a schema version in between was interrupted,
     * that version has its own collection meta document and a storage
     * that contains the documents which the interrupted migration had already handled.
     * These documents are marked as handled in the migration meta of the lowest version,
     * so the old collections of all previous versions have to be migrated,
     * one after another from the lowest version upwards.
     */
    private async migrateOldCollections(batchSize: number): Promise<void> {
        /**
         * Instead of writing a custom migration protocol,
         * we do a push-only replication from the old collection data to the new one.
         * This also ensure that restarting the replication works without problems.
         */
        const oldCollectionMeta = await getOldCollectionMeta(this);
        if (!oldCollectionMeta) {
            this.collection.migrationInProgress = false;
            await this.updateStatus(s => {
                s.status = 'DONE';
                return s;
            });
            return;
        }
        const oldStorageInstance = await this.database.storage.createStorageInstance({
            databaseName: this.database.name,
            collectionName: this.collection.name,
            databaseInstanceToken: this.database.token,
            multiInstance: this.database.multiInstance,
            options: {},
            schema: oldCollectionMeta.data.schema,
            password: this.database.password,
            devMode: overwritable.isDevMode()
        });
        this.openStorageInstances.add(oldStorageInstance);
        if (this.canceled) {
            return;
        }


        const connectedInstances = await this.getConnectedStorageInstances(oldCollectionMeta);


        /**
         * Initially write the migration status into a meta document.
         */
        const totalCount = await this.countAllDocuments(
            [oldStorageInstance].concat(connectedInstances.map(r => r.oldStorage))
        );
        const isLowestVersion = oldCollectionMeta.key === ensureNotFalsy(await this.oldCollectionMeta).key;
        await this.updateStatus(s => {
            /**
             * The storages of the versions in between only contain documents
             * that are also counted in the storage of the lowest version.
             */
            if (isLowestVersion) {
                s.count.total = totalCount;
            }
            return s;
        });


        try {
            /**
             * First migrate the connected storages,
             * afterwards migrate the normal collection.
            */
            await Promise.all(
                connectedInstances.map(async (connectedInstance) => {
                    await addConnectedStorageToCollection(
                        this.collection,
                        connectedInstance.newStorage.collectionName,
                        connectedInstance.newStorage.schema
                    );
                    await this.migrateStorage(
                        connectedInstance.oldStorage,
                        connectedInstance.newStorage,
                        batchSize
                    );
                    if (this.canceled) {
                        return;
                    }
                    this.openStorageInstances.delete(connectedInstance.newStorage);
                    await connectedInstance.newStorage.close();
                })
            );

            await this.migrateStorage(
                oldStorageInstance,
                /**
                 * Use the originalStorageInstance here
                 * so that the _meta.lwt time keeps the same
                 * and our replication checkpoints still point to the
                 * correct checkpoint.
                */
                this.collection.storageInstance.originalStorageInstance,
                batchSize
            );
        } catch (err) {
            this.openStorageInstances.delete(oldStorageInstance);
            await oldStorageInstance.close();
            this.collection.migrationInProgress = false;
            /**
             * When the collection or the database is closed during the migration,
             * the operations on the closed storages throw.
             * This must not be stored as a failed migration, because the
             * migration continues the next time the collection is created.
             */
            if (this.canceled) {
                return;
            }
            await this.updateStatus(s => {
                /**
                 * When a frozen leader was taken over by another tab
                 * and continues later, it can fail because the other tab
                 * has already finished the migration and removed the old storages.
                 * A finished migration must not be marked as failed.
                 */
                if (s.status === 'DONE') {
                    return s;
                }
                s.status = 'ERROR';
                s.error = errorToPlainJson(err as Error);
                return s;
            });
            return;
        }
        if (this.canceled) {
            return;
        }

        /**
         * Remove old collection meta doc with retry on conflict.
         * The _rev of the meta doc may have changed since we fetched it
         * at the start of migration (due to updateStatus() calls),
         * so we re-fetch before each deletion attempt.
         * @link https://github.com/pubkey/rxdb/issues/7791
         */
        while (true) {
            const currentMeta = await getOldCollectionMeta(this);
            if (!currentMeta) {
                break;
            }
            try {
                await writeSingle(
                    this.database.internalStore,
                    {
                        previous: currentMeta,
                        document: Object.assign(
                            {},
                            currentMeta,
                            {
                                _deleted: true
                            }
                        )
                    },
                    'rx-migration-remove-collection-meta'
                );
                break;
            } catch (error) {
                const isConflict = isBulkWriteConflictError<InternalStoreCollectionDocType>(error);
                if (isConflict && !!isConflict.documentInDb._deleted) {
                    break;
                } else if (isConflict) {
                    continue;
                } else {
                    throw error;
                }
            }
        }

        return this.migrateOldCollections(batchSize);
    }

    /**
     * Waits until this instance is the leader of the migration.
     * Returns 'STALLED' when the current leader did not write
     * the status document for longer than MIGRATION_LEADER_TIMING.timeout,
     * because then the leader is likely frozen, throttled or discarded
     * by the browser and this instance takes over the migration.
     * Returns 'DONE' when another instance has finished the migration.
     * Returns 'CANCELED' when the migration is canceled while waiting,
     * because cancel() closes the broadcastChannel and the leadership
     * can no longer be acquired then.
     * @link https://github.com/pubkey/rxdb/issues/9191
     */
    public async awaitLeadershipOrStalledLeader(
        awaitLeadership: () => Promise<any>
    ): Promise<'LEADER' | 'STALLED' | 'DONE' | 'CANCELED'> {
        let waiting = true;
        const startTime = now();
        const leadershipPromise = awaitLeadership().then(() => 'LEADER' as const);
        const donePromise = firstValueFrom(
            this.$.pipe(
                filter((d: RxMigrationStatus) => d.status === 'DONE')
            )
        ).then(
            /**
             * A DONE status only ends the waiting when the old collection is gone.
             * The status document can also be DONE while old data still has to be migrated,
             * for example when a previous migration to this version did not reach all documents.
             */
            async () => (await mustMigrate(this).catch(() => true)) ? new Promise<never>(() => { }) : 'DONE' as const,
            /**
             * The status stream ends without a DONE status when the database is closed,
             * then the other promises of the race decide the result.
             */
            () => new Promise<never>(() => { })
        );
        const stalledPromise = (async () => {
            while (waiting && !this.canceled) {
                await promiseWait(MIGRATION_LEADER_TIMING.heartbeatInterval);
                if (!waiting || this.canceled) {
                    break;
                }
                const statusDoc = await getSingleDocument<RxMigrationStatusDocument>(
                    this.database.internalStore,
                    this.statusDocId
                );
                if (statusDoc && statusDoc.data.status === 'DONE') {
                    return 'DONE' as const;
                }
                const lastActivity = Math.max(
                    startTime,
                    statusDoc ? statusDoc._meta.lwt : 0
                );
                if (now() - lastActivity > MIGRATION_LEADER_TIMING.timeout) {
                    return 'STALLED' as const;
                }
            }
            /**
             * Waiting has ended because of leadership or cancellation,
             * the other promise of the race decides the result.
             */
            return new Promise<never>(() => { });
        })();
        try {
            return await Promise.race([
                leadershipPromise,
                stalledPromise,
                donePromise,
                this.canceledPromise.then(() => 'CANCELED' as const)
            ]);
        } finally {
            waiting = false;
        }
    }

    /**
     * Regularly rewrites the status document while this instance
     * runs the migration, so that other instances can see that
     * the leader is still alive.
     * Frozen or discarded browser tabs do not run timers,
     * so the heartbeat stops when the leader stops working.
     */
    public startHeartbeat() {
        this.stopHeartbeat();
        this.heartbeatInterval = setInterval(() => {
            this.updateStatusQueue = this.updateStatusQueue.then(async () => {
                if (this.canceled) {
                    return;
                }
                try {
                    const previous = await getSingleDocument<RxMigrationStatusDocument>(
                        this.database.internalStore,
                        this.statusDocId
                    );
                    if (!previous || previous.data.status !== 'RUNNING') {
                        return;
                    }
                    const newDoc = clone(previous);
                    newDoc._meta.lwt = now();
                    await writeSingle<RxMigrationStatusDocument>(
                        this.database.internalStore,
                        {
                            previous,
                            document: newDoc
                        },
                        INTERNAL_CONTEXT_MIGRATION_STATUS
                    );
                } catch (_err) {
                    /**
                     * A failed heartbeat is not a problem,
                     * conflicts mean another write has refreshed the document anyway.
                     */
                }
            });
        }, MIGRATION_LEADER_TIMING.heartbeatInterval);
    }

    public stopHeartbeat() {
        if (this.heartbeatInterval) {
            clearInterval(this.heartbeatInterval);
            this.heartbeatInterval = undefined;
        }
    }

    public updateStatusHandlers: MigrationStatusUpdate[] = [];
    public updateStatusQueue: Promise<any> = PROMISE_RESOLVE_TRUE;
    public updateStatus(
        handler: MigrationStatusUpdate
    ) {
        this.updateStatusHandlers.push(handler);
        this.updateStatusQueue = this.updateStatusQueue.then(async () => {
            if (this.updateStatusHandlers.length === 0) {
                return;
            }
            // re-run until no conflict
            const useHandlers = this.updateStatusHandlers;
            this.updateStatusHandlers = [];
            while (true) {
                const previous = await getSingleDocument<RxMigrationStatusDocument>(
                    this.database.internalStore,
                    this.statusDocId
                );
                let newDoc = clone(previous);
                if (!previous) {
                    newDoc = {
                        id: this.statusDocId,
                        key: this.statusDocKey,
                        context: INTERNAL_CONTEXT_MIGRATION_STATUS,
                        data: {
                            collectionName: this.collection.name,
                            status: 'RUNNING',
                            count: {
                                total: 0,
                                handled: 0,
                                percent: 0
                            }
                        },
                        _deleted: false,
                        _meta: getDefaultRxDocumentMeta(),
                        _rev: getDefaultRevision(),
                        _attachments: {}
                    };
                }

                let status = ensureNotFalsy(newDoc).data;
                for (const oneHandler of useHandlers) {
                    status = oneHandler(status);
                }
                status.count.percent = status.count.total === 0 ? 100 : Math.round((status.count.handled / status.count.total) * 100);

                if (
                    newDoc && previous &&
                    deepEqual(newDoc.data, previous.data)
                ) {
                    break;
                }


                try {
                    await writeSingle<RxMigrationStatusDocument>(
                        this.database.internalStore,
                        {
                            previous,
                            document: ensureNotFalsy(newDoc)
                        },
                        INTERNAL_CONTEXT_MIGRATION_STATUS
                    );

                    // write successful
                    break;
                } catch (err) {
                    // ignore conflicts
                    if (!isBulkWriteConflictError(err)) {
                        throw err;
                    }
                }
            }
        });
        return this.updateStatusQueue;
    }


    public async migrateStorage(
        oldStorage: RxStorageInstance<any, any, any>,
        newStorage: RxStorageInstance<any, any, any>,
        batchSize: number
    ) {
        const replicationMetaStorageInstance = await this.database.storage.createStorageInstance({
            databaseName: this.database.name,
            collectionName: 'rx-migration-state-meta-' + oldStorage.collectionName + '-' + oldStorage.schema.version,
            databaseInstanceToken: this.database.token,
            multiInstance: this.database.multiInstance,
            options: {},
            schema: getRxReplicationMetaInstanceSchema(oldStorage.schema, hasEncryption(oldStorage.schema)),
            password: this.database.password,
            devMode: overwritable.isDevMode()
        });
        this.openStorageInstances.add(replicationMetaStorageInstance);
        if (this.canceled) {
            return;
        }

        const replicationHandlerBase = rxStorageInstanceToReplicationHandler(
            newStorage,
            /**
             * Ignore push-conflicts.
             * If this happens we drop the 'old' document state.
             */
            defaultConflictHandler,
            this.database.token,
            true
        );

        /**
         * The replication protocol stores the assumed master state
         * with attachment stubs without the attachment data,
         * or without the _attachments field when the collection has no attachments.
         * The migrated assumed master state must have the same shape
         * because it is sent to the push handler which might compare it
         * with the master document.
         */
        const toMetaDocData = (migratedDocData: any) => {
            if (this.collection.schema.jsonSchema.attachments) {
                return stripAttachmentsDataFromDocument(migratedDocData);
            }
            delete migratedDocData._attachments;
            return migratedDocData;
        };

        const replicationState = replicateRxStorageInstance({
            keepMeta: true,
            skipStoringPullMeta: false,
            identifier: [
                'rx-migration-state',
                oldStorage.collectionName,
                oldStorage.schema.version,
                this.collection.schema.version
            ].join('-'),
            replicationHandler: {
                masterChangesSince() {
                    return Promise.resolve({
                        checkpoint: null,
                        documents: []
                    });
                },
                masterWrite: async (rows) => {
                    let migratedRows = await Promise.all(
                        rows
                            .map(async (row) => {
                                let newDocData = row.newDocumentState;
                                if (newStorage.schema.title === META_INSTANCE_SCHEMA_TITLE) {
                                    newDocData = row.newDocumentState.docData;
                                    if (
                                        row.newDocumentState.isCheckpoint === '1' &&
                                        row.newDocumentState.itemId === PUSH_QUEUE_ITEM_ID
                                    ) {
                                        const migratedQueue = await migratePushQueueDocData(
                                            newDocData,
                                            async (docState) => {
                                                const migrated = await migrateDocumentData(
                                                    this.collection,
                                                    oldStorage.schema.version,
                                                    docState
                                                );
                                                return migrated ? toMetaDocData(migrated) : null;
                                            }
                                        );
                                        return {
                                            assumedMasterState: undefined,
                                            newDocumentState: Object.assign({}, row.newDocumentState, { docData: migratedQueue })
                                        };
                                    }
                                    if (row.newDocumentState.isCheckpoint === '1') {
                                        return {
                                            assumedMasterState: undefined,
                                            newDocumentState: row.newDocumentState
                                        };
                                    }
                                }
                                let migratedDocData = await migrateDocumentData(
                                    this.collection,
                                    oldStorage.schema.version,
                                    newDocData
                                );

                                /**
                                 * The migration strategy can return null
                                 * which means the document must be deleted during migration.
                                 */
                                if (migratedDocData === null) {
                                    return null;
                                }

                                if (newStorage.schema.title === META_INSTANCE_SCHEMA_TITLE) {
                                    migratedDocData = toMetaDocData(migratedDocData);
                                }

                                const newRow: RxReplicationWriteToMasterRow<any> = {
                                    // drop the assumed master state, we do not have to care about conflicts here.
                                    assumedMasterState: undefined,
                                    newDocumentState: newStorage.schema.title === META_INSTANCE_SCHEMA_TITLE
                                        ? Object.assign({}, row.newDocumentState, { docData: migratedDocData })
                                        : migratedDocData
                                };

                                return newRow;
                            })
                    );

                    // filter out the documents where the migration strategy returned null
                    migratedRows = migratedRows.filter(row => !!row && !!row.newDocumentState);

                    await replicationHandlerBase.masterWrite(migratedRows as any);

                    /**
                     * Push-conflicts are ignored on purpose,
                     * we keep what is already stored in the new storage
                     * and drop the 'old' document state.
                     *
                     * Reporting the conflicts to the upstream would make the migration
                     * run forever: The rows are pushed with `assumedMasterState: undefined`
                     * which the replication protocol handles as an insert, so every document
                     * that already exists in the new storage is a conflict. The upstream then
                     * resolves these conflicts by writing the master state back into the
                     * old storage, that write emits on the fork change stream, the same
                     * documents are read again and the cycle starts over.
                     * This happens whenever documents are already in the new storage before
                     * the migration runs, for example when a previous migration was
                     * interrupted after it has written some documents.
                     */
                    return [];
                },
                masterChangeStream$: new Subject<any>().asObservable()
            },
            forkInstance: oldStorage,
            metaInstance: replicationMetaStorageInstance,
            pushBatchSize: batchSize,
            pullBatchSize: 0,
            conflictHandler: defaultConflictHandler,
            hashFunction: this.database.hashFunction
        });
        this.replicationStates.add(replicationState);

        let hasError: RxError | RxTypeError | false = false;
        replicationState.events.error.subscribe((err: RxError | RxTypeError) => hasError = err);

        // update replication status on each change
        replicationState.events.processed.up.subscribe(() => {
            this.updateStatus(status => {
                status.count.handled = status.count.handled + 1;
                return status;
            });
        });

        /**
         * A canceled replication never reaches the in-sync state,
         * so waiting for it must end when the migration is canceled.
         */
        await Promise.race([
            awaitRxStorageReplicationFirstInSync(replicationState),
            firstValueFrom(
                replicationState.events.canceled.pipe(
                    filter((canceled: boolean) => !!canceled)
                )
            )
        ]);
        if (this.canceled) {
            return;
        }
        await awaitRxStorageReplicationInSync(replicationState);

        await this.updateStatusQueue;
        if (hasError) {
            await cancelRxStorageReplication(replicationState);
            this.openStorageInstances.delete(replicationMetaStorageInstance);
            await replicationMetaStorageInstance.close();
            throw hasError;
        }

        // cleanup old storages
        this.openStorageInstances.delete(oldStorage);
        this.openStorageInstances.delete(replicationMetaStorageInstance);
        /**
         * Remove the storages one after another, not in parallel.
         * Storages like SQLite share a single connection between all
         * storage instances of one database and can only run
         * one operation on it at the same time.
         */
        await oldStorage.remove();
        await replicationMetaStorageInstance.remove();

        await cancelRxStorageReplication(replicationState);
    }

    /**
     * Stops the migration.
     * Mostly used in tests to simulate what happens
     * when the user reloads the page during a migration.
     */
    public async cancel() {
        this.canceled = true;
        this.resolveCanceled();
        this.stopHeartbeat();
        const interrupted = this.collection.migrationInProgress;
        this.collection.migrationInProgress = false;
        this.replicationsStopped = Promise.all(
            Array.from(this.replicationStates.values())
                .map(async (state) => {
                    await cancelRxStorageReplication(state).catch(() => { });
                    /**
                     * The canceled replication still finishes the batch it is working on.
                     * Wait for that, so that it does not run operations
                     * on storage instances that are closed below.
                     */
                    while (true) {
                        const { up, down } = state.streamQueue;
                        const checkpointQueue = state.checkpointQueue;
                        await Promise.allSettled([up, down, checkpointQueue]);
                        if (
                            up === state.streamQueue.up &&
                            down === state.streamQueue.down &&
                            checkpointQueue === state.checkpointQueue
                        ) {
                            break;
                        }
                    }
                })
        );
        await this.replicationsStopped;
        [this.collection.onClose, this.database.onClose].forEach(onClose => {
            const index = onClose.indexOf(this.cancelOnClose);
            if (index !== -1) {
                onClose.splice(index, 1);
            }
        });
        await this.updateStatusQueue.catch(() => { });

        /**
         * Close the storage instances that were opened by the migration.
         * After the replications are canceled, migrateStorage() does not
         * continue and therefore never closes them on its own.
         */
        await this.closeOpenStorageInstances();
        if (interrupted) {
            this.resolveInterrupted();
        }

        if (this.broadcastChannel) {
            await this.broadcastChannel.close();
        }
    }

    private async closeOpenStorageInstances() {
        const openInstances = Array.from(this.openStorageInstances);
        this.openStorageInstances.clear();
        await Promise.all(
            openInstances.map(instance => instance.close().catch(() => { }))
        );
    }

    public async countAllDocuments(
        storageInstances: RxStorageInstance<any, any, any>[]
    ): Promise<number> {
        let ret = 0;
        await Promise.all(
            storageInstances.map(async (instance) => {

                const preparedQuery = prepareQuery(
                    instance.schema,
                    normalizeMangoQuery(
                        instance.schema,
                        {
                            selector: {}
                        }
                    )
                );
                const countResult = await instance.count(preparedQuery);
                ret += countResult.count;
            })
        );
        return ret;
    }

    public async getConnectedStorageInstances(
        useOldCollectionMeta?: RxDocumentData<InternalStoreCollectionDocType>
    ) {
        const oldCollectionMeta = useOldCollectionMeta ? useOldCollectionMeta : ensureNotFalsy(await this.oldCollectionMeta);
        const ret: {
            oldStorage: RxStorageInstance<any, any, any>;
            newStorage: RxStorageInstance<any, any, any>;
        }[] = [];

        await Promise.all(
            await Promise.all(
                oldCollectionMeta
                    .data
                    .connectedStorages
                    .map(async (connectedStorage) => {

                        // atm we can only migrate replication states.
                        if (connectedStorage.schema.title !== META_INSTANCE_SCHEMA_TITLE) {
                            throw new Error('unknown migration handling for schema');
                        }

                        const newSchema = getRxReplicationMetaInstanceSchema(
                            clone(this.collection.schema.jsonSchema),
                            hasEncryption(this.collection.schema.jsonSchema)
                        );
                        newSchema.version = this.collection.schema.version;

                        /**
                         * The stored schema can be from a RxDB version where the
                         * meta instance did not have attachments,
                         * but the push queue might have stored some.
                         */
                        const oldSchema = getRxReplicationMetaInstanceSchema(
                            clone(oldCollectionMeta.data.schema),
                            hasEncryption(oldCollectionMeta.data.schema)
                        );
                        const oldMetaSchema = oldSchema.attachments ?
                            Object.assign({}, connectedStorage.schema, { attachments: oldSchema.attachments }) :
                            connectedStorage.schema;
                        const [oldStorage, newStorage] = await Promise.all([
                            this.database.storage.createStorageInstance({
                                databaseInstanceToken: this.database.token,
                                databaseName: this.database.name,
                                devMode: overwritable.isDevMode(),
                                multiInstance: this.database.multiInstance,
                                options: {},
                                schema: oldMetaSchema,
                                password: this.database.password,
                                collectionName: connectedStorage.collectionName
                            }),
                            this.database.storage.createStorageInstance({
                                databaseInstanceToken: this.database.token,
                                databaseName: this.database.name,
                                devMode: overwritable.isDevMode(),
                                multiInstance: this.database.multiInstance,
                                options: {},
                                schema: newSchema,
                                password: this.database.password,
                                collectionName: connectedStorage.collectionName
                            })
                        ]);
                        this.openStorageInstances.add(oldStorage);
                        this.openStorageInstances.add(newStorage);
                        ret.push({ oldStorage, newStorage });
                    })
            )
        );

        return ret;
    }



    async migratePromise(batchSize?: number): Promise<RxMigrationStatus> {
        this.startMigration(batchSize).catch(() => { });
        const must = await this.mustMigrate;
        if (!must) {
            return {
                status: 'DONE',
                collectionName: this.collection.name,
                count: {
                    handled: 0,
                    percent: 100,
                    total: 0
                }
            };
        }

        /**
         * this.$ can replay the stored error of a previous run
         * to a new subscriber. To not get that error,
         * the status is observed from the point in time
         * after that error has been removed.
         */
        await this.errorStatusReset;
        const result = await Promise.race([
            firstValueFrom(
                observeSingle<RxMigrationStatusDocument>(
                    this.database.internalStore,
                    this.statusDocId
                ).pipe(
                    map(d => d.data),
                    filter((d: RxMigrationStatus) => d.status === 'DONE' || d.status === 'ERROR')
                )
            ),
            this.interruptedPromise.then(() => undefined)
        ]);

        if (!result) {
            throw newRxError('DM8', {
                collection: this.collection.name
            });
        } else if (result.status === 'ERROR') {
            throw newRxError('DM4', {
                collection: this.collection.name,
                error: result.error
            });
        } else {
            /**
             * The status document is observed directly here and not via this.$,
             * so the write block has to be released here too
             * before the promise resolves.
             */
            await this.releaseWriteBlockWhenDoneElsewhere(result);
            return result;
        }

    }
}
