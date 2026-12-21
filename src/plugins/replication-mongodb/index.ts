import {
    ensureNotFalsy,
    flatClone
} from '../../plugins/utils/index.ts';

import { RxDBLeaderElectionPlugin } from '../leader-election/index.ts';
import type {
    RxCollection,
    ReplicationPullOptions,
    ReplicationPushOptions,
    RxReplicationWriteToMasterRow,
    RxReplicationPullStreamItem,
    RxDocumentData
} from '../../types/index.d.ts';
import {
    RxReplicationState,
    startReplicationOnLeaderShip
} from '../replication/index.ts';
import { openStreamWhileStarted } from '../replication/replication-helper.ts';
import {
    addRxPlugin,
    WithDeleted
} from '../../index.ts';

import { Subject } from 'rxjs';
import type {
    MongoDbCheckpointType,
    SyncOptionsMongoDB
} from './mongodb-types.ts';

import {
    Db as MongoDatabase,
    Collection as MongoCollection,
    MongoClient,
    ClientSession
} from 'mongodb';
import { MONGO_OPTIONS_DRIVER_INFO } from '../storage-mongodb/mongodb-helper.ts';
import { iterateCheckpoint } from './mongodb-checkpoint.ts';
import { mongodbDocToRxDB, rxdbDocToMongo, startChangeStream } from './mongodb-helper.ts';

export * from './mongodb-helper.ts';
export * from './mongodb-checkpoint.ts';
export type * from './mongodb-types.ts';

export class RxMongoDBReplicationState<RxDocType> extends RxReplicationState<RxDocType, MongoDbCheckpointType> {

    constructor(
        public readonly mongoClient: MongoClient,
        public readonly mongoDatabase: MongoDatabase,
        public readonly mongoCollection: MongoCollection<RxDocumentData<RxDocType> | any>,
        public readonly options: SyncOptionsMongoDB<RxDocType>,
        public readonly replicationIdentifier: string,
        public readonly collection: RxCollection<RxDocType, any, any>,
        public readonly pull?: ReplicationPullOptions<RxDocType, MongoDbCheckpointType>,
        public readonly push?: ReplicationPushOptions<RxDocType>,
        public readonly live: boolean = true,
        public retryTime: number = 1000 * 5,
        public autoStart: boolean = true
    ) {

        super(
            replicationIdentifier,
            collection,
            '_deleted',
            pull,
            push,
            live,
            retryTime,
            autoStart
        );
    }
}

export function replicateMongoDB<RxDocType>(options: SyncOptionsMongoDB<RxDocType>) {
    addRxPlugin(RxDBLeaderElectionPlugin);
    const primaryPath = options.collection.schema.primaryPath;
    options.live = typeof options.live === 'undefined' ? true : options.live;
    options.waitForLeadership = typeof options.waitForLeadership === 'undefined' ? true : options.waitForLeadership;
    const pullStream$: Subject<RxReplicationPullStreamItem<RxDocType, MongoDbCheckpointType>> = new Subject();

    const mongoClient = new MongoClient(options.mongodb.connection, MONGO_OPTIONS_DRIVER_INFO);
    const mongoDatabase = mongoClient.db(options.mongodb.databaseName);
    const mongoCollection = mongoDatabase.collection(options.mongodb.collectionName);
    const deletedAtField = options.mongodb.deletedAtField;

    let replicationPrimitivesPull: ReplicationPullOptions<RxDocType, MongoDbCheckpointType> | undefined;
    if (options.pull) {
        replicationPrimitivesPull = {
            async handler(
                lastPulledCheckpoint: MongoDbCheckpointType | undefined,
                batchSize: number
            ) {
                const result = await iterateCheckpoint<RxDocType>(
                    primaryPath,
                    mongoCollection,
                    batchSize,
                    lastPulledCheckpoint,
                    deletedAtField
                );
                return {
                    documents: result.docs,
                    checkpoint: result.checkpoint
                };
            },
            batchSize: ensureNotFalsy(options.pull).batchSize,
            modifier: ensureNotFalsy(options.pull).modifier,
            stream$: pullStream$.asObservable()
        };
    }

    let replicationPrimitivesPush: ReplicationPushOptions<RxDocType> | undefined;
    if (options.push) {
        replicationPrimitivesPush = {
            async handler(
                rows: RxReplicationWriteToMasterRow<RxDocType>[]
            ) {
                let conflicts: WithDeleted<RxDocType>[] = [];
                const session: ClientSession = mongoClient.startSession();
                /**
                 * When another client writes to one of the documents at the same time,
                 * MongoDB aborts the transaction with a write conflict
                 * or with a duplicate key error for an insert into a unique index.
                 * The transaction is then run again so that it reads the new server state
                 * and returns it as conflict.
                 */
                const runTransaction = async () => {
                    conflicts = [];
                    session.startTransaction(options.mongodb.pushTransactionOptions);
                    const ids = rows.map(row => (row.newDocumentState as any)[primaryPath]);
                    const currentDocsArray = await mongoCollection.find(
                        { [primaryPath]: { $in: ids } },
                        { session }
                    ).toArray();
                    const currentDocsMap = new Map<any, any>();
                    currentDocsArray.forEach((doc: any) => {
                        currentDocsMap.set(doc[primaryPath], doc);
                    });
                    const promises: Promise<any>[] = [];
                    rows.forEach(row => {
                        const toMongoDoc = rxdbDocToMongo(row.newDocumentState as any);
                        const docId = (row.newDocumentState as any)[primaryPath];
                        const current = currentDocsMap.get(docId);
                        const remoteDocState: WithDeleted<RxDocType> | undefined = current ? mongodbDocToRxDB(primaryPath, current, deletedAtField) : undefined;

                        /**
                         * We do not want to require a deleted-flag or any RxDB specific stuff on the RxDB side.
                         * So for deletes we have to hack around this.
                         */
                        let assumedMaster = row.assumedMasterState;
                        if (row.newDocumentState._deleted && !deletedAtField) {
                            if (remoteDocState) {
                                if (!assumedMaster) {
                                    // remote exists but not assumed -> conflict
                                    conflicts.push(remoteDocState);
                                } else if (assumedMaster._deleted) {
                                    // remote exists but assumed as deleted -> conflict
                                    conflicts.push(remoteDocState);
                                } else {
                                    // remote exists and assumed to exist -> check for normal conflict or do the deletion-write
                                    if (options.collection.conflictHandler.isEqual(remoteDocState, assumedMaster, 'mongodb-pull-equal-check-deleted') === false) {
                                        // conflict
                                        conflicts.push(remoteDocState);
                                    } else {
                                        promises.push(
                                            mongoCollection.deleteOne(
                                                {
                                                    [primaryPath]: docId
                                                },
                                                {
                                                    session
                                                }
                                            )
                                        );
                                    }

                                }
                            } else {
                                if (!assumedMaster) {
                                    // no remote and no assumed master -> insertion of deleted -> do nothing
                                } else if (assumedMaster._deleted) {
                                    // no remote and assumed master also deleted -> insertion of deleted -> do nothing
                                }
                            }
                        } else {
                            /**
                             * Non-deleted are handled normally like in every other
                             * of the replication plugins.
                             */
                            if (
                                remoteDocState &&
                                (
                                    !row.assumedMasterState ||
                                    options.collection.conflictHandler.isEqual(remoteDocState, row.assumedMasterState, 'mongodb-pull-equal-check') === false
                                )
                            ) {
                                // conflict
                                conflicts.push(remoteDocState);
                            } else {
                                if (current) {
                                    if (row.newDocumentState._deleted && !deletedAtField) {
                                        promises.push(
                                            mongoCollection.deleteOne(
                                                {
                                                    [primaryPath]: docId
                                                },
                                                {
                                                    session
                                                }
                                            )
                                        );
                                    } else {
                                        const update: any = { $set: toMongoDoc };
                                        const removedFields = Object.keys(rxdbDocToMongo(row.assumedMasterState as any) as any)
                                            .filter(key => !Object.prototype.hasOwnProperty.call(toMongoDoc, key));
                                        if (removedFields.length > 0) {
                                            update.$unset = Object.fromEntries(removedFields.map(key => [key, '']));
                                        }
                                        if (deletedAtField) {
                                            if (row.newDocumentState._deleted) {
                                                update.$set = Object.assign({}, toMongoDoc, { [deletedAtField]: new Date() });
                                            } else {
                                                update.$unset = update.$unset || {};
                                                update.$unset[deletedAtField] = '';
                                            }
                                        }
                                        promises.push(
                                            mongoCollection.updateOne(
                                                { [primaryPath]: docId },
                                                update,
                                                {
                                                    upsert: true,
                                                    session
                                                }
                                            )
                                        );
                                    }
                                } else {
                                    /**
                                     * No current but has a non-deleted assumed.
                                     * Without soft deletes this means the server state
                                     * was deleted and we have a conflict.
                                     * With soft deletes, deleted documents stay in the collection,
                                     * so the document was purged and is written like an insert.
                                     */
                                    if (!deletedAtField && row.assumedMasterState && !row.assumedMasterState._deleted) {
                                        const conflicting = flatClone(row.assumedMasterState);
                                        conflicting._deleted = true;
                                        conflicts.push(conflicting);
                                    } else {
                                        if (row.newDocumentState._deleted && deletedAtField) {
                                            promises.push(
                                                mongoCollection.insertOne(
                                                    Object.assign({}, toMongoDoc, { [deletedAtField]: new Date() }),
                                                    { session }
                                                )
                                            );
                                        } else if (row.newDocumentState._deleted) {
                                            // inserting deleted -> do nothing
                                        } else {
                                            promises.push(
                                                mongoCollection.insertOne(toMongoDoc, { session })
                                            );
                                        }
                                    }
                                }
                            }
                        }
                    });
                    await Promise.all(promises);
                    await session.commitTransaction();
                };
                try {
                    while (true) {
                        try {
                            await runTransaction();
                            return conflicts;
                        } catch (err: any) {
                            if (session.inTransaction()) {
                                await session.abortTransaction();
                            }
                            const isWriteCollision = err && (
                                err.code === 11000 ||
                                (typeof err.hasErrorLabel === 'function' && err.hasErrorLabel('TransientTransactionError'))
                            );
                            if (!isWriteCollision) {
                                throw err;
                            }
                        }
                    }
                } finally {
                    await session.endSession();
                }
            },
            batchSize: options.push.batchSize,
            modifier: options.push.modifier
        };
    }


    const replicationState = new RxMongoDBReplicationState<RxDocType>(
        mongoClient,
        mongoDatabase,
        mongoCollection,
        options,
        options.replicationIdentifier,
        options.collection,
        replicationPrimitivesPull,
        replicationPrimitivesPush,
        options.live,
        options.retryTime,
        options.autoStart
    );

    /**
     * Subscribe to changes for the pull.stream$
     */
    if (options.live && options.pull) {
        openStreamWhileStarted(replicationState, async () => {
            const changestream = await startChangeStream(mongoCollection, undefined, replicationState.subjects.error);
            changestream.on('change', () => {
                // TODO use the documents data of the change instead of emitting the RESYNC flag
                pullStream$.next('RESYNC');
            });
            return () => changestream.close();
        });
    }

    replicationState.onCancel.push(() => mongoClient.close());

    startReplicationOnLeaderShip(options.waitForLeadership, replicationState);
    return replicationState;
}
