import {
    asyncFilter,
    ensureNotFalsy,
    errorToPlainJson,
    flatClone,
    hasOwnProperty,
    lastOfArray,
    toArray
} from '../../plugins/utils/index.ts';

import {
    doc,
    query,
    where,
    orderBy,
    limit,
    getDocs,
    onSnapshot,
    runTransaction,
    serverTimestamp,
    deleteField,
    QueryDocumentSnapshot,
    waitForPendingWrites,
    documentId,
    FirestoreError,
    QueryConstraint
} from 'firebase/firestore';

import { RxDBLeaderElectionPlugin } from '../leader-election/index.ts';
import type {
    RxCollection,
    ReplicationPullOptions,
    ReplicationPushOptions,
    RxReplicationWriteToMasterRow,
    RxReplicationPullStreamItem
} from '../../types/index.d.ts';
import {
    RxReplicationState,
    startReplicationOnLeaderShip
} from '../replication/index.ts';
import { openStreamWhileStarted } from '../replication/replication-helper.ts';
import {
    addRxPlugin,
    ById,
    getSchemaByObjectPath,
    newRxError,
    WithDeleted
} from '../../index.ts';

import type {
    FirestoreCheckpointType,
    FirestoreOptions,
    SyncOptionsFirestore
} from './firestore-types.ts';
import { Subject } from 'rxjs';
import {
    firestoreRowToDocData,
    isoStringToServerTimestamp,
    serverTimestampToIsoString,
    stripPrimaryKey
} from './firestore-helper.ts';

export * from './firestore-helper.ts';
export * from './firestore-types.ts';

export class RxFirestoreReplicationState<RxDocType> extends RxReplicationState<RxDocType, FirestoreCheckpointType> {
    constructor(
        public readonly firestore: FirestoreOptions<RxDocType>,
        public readonly replicationIdentifierHash: string,
        public readonly collection: RxCollection<RxDocType>,
        public readonly pull?: ReplicationPullOptions<RxDocType, FirestoreCheckpointType>,
        public readonly push?: ReplicationPushOptions<RxDocType>,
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
}

/**
 * Documentation: https://rxdb.info/replication-firestore.html
 */
export function replicateFirestore<RxDocType>(
    options: SyncOptionsFirestore<RxDocType>
): RxFirestoreReplicationState<RxDocType> {
    const collection: RxCollection<RxDocType, any, any> = options.collection;
    addRxPlugin(RxDBLeaderElectionPlugin);
    const pullStream$: Subject<RxReplicationPullStreamItem<RxDocType, FirestoreCheckpointType>> = new Subject();
    let replicationPrimitivesPull: ReplicationPullOptions<RxDocType, FirestoreCheckpointType> | undefined;
    options.live = typeof options.live === 'undefined' ? true : options.live;
    options.waitForLeadership = typeof options.waitForLeadership === 'undefined' ? true : options.waitForLeadership;
    const serverTimestampField = typeof options.serverTimestampField === 'undefined' ? 'serverTimestamp' : options.serverTimestampField;
    options.serverTimestampField = serverTimestampField;
    const primaryPath = collection.schema.primaryPath;
    const schemaHasIdField = hasOwnProperty(collection.schema.jsonSchema.properties, 'id');

    /**
     * The serverTimestampField MUST NOT be part of the collections RxJsonSchema.
     */
    const schemaPart = getSchemaByObjectPath(collection.schema.jsonSchema, serverTimestampField);
    if (
        schemaPart ||
        // also must not be nested.
        serverTimestampField.includes('.')
    ) {
        throw newRxError('RC6', {
            field: serverTimestampField,
            schema: collection.schema.jsonSchema
        });
    }

    const pullFilters: QueryConstraint[] = options.pull?.filter !== undefined
        ? toArray(options.pull.filter) as QueryConstraint[]
        : [];

    const pullQuery = query(options.firestore.collection, ...pullFilters);

    if (options.pull) {
        replicationPrimitivesPull = {
            async handler(
                lastPulledCheckpoint: FirestoreCheckpointType | undefined,
                batchSize: number
            ) {
                let newerQuery: ReturnType<typeof query>;
                let sameTimeQuery: ReturnType<typeof query> | undefined;

                if (lastPulledCheckpoint) {
                    const lastServerTimestamp = isoStringToServerTimestamp(lastPulledCheckpoint.serverTimestamp);
                    newerQuery = query(pullQuery,
                        where(serverTimestampField, '>', lastServerTimestamp),
                        orderBy(serverTimestampField, 'asc'),
                        limit(batchSize)
                    );
                    sameTimeQuery = query(pullQuery,
                        where(serverTimestampField, '==', lastServerTimestamp),
                        where(documentId(), '>', lastPulledCheckpoint.id),
                        orderBy(documentId(), 'asc'),
                        limit(batchSize)
                    );
                } else {
                    newerQuery = query(pullQuery,
                        orderBy(serverTimestampField, 'asc'),
                        limit(batchSize)
                    );
                }

                let mustsReRun = true;
                let useDocs: QueryDocumentSnapshot<RxDocType>[] = [];
                while (mustsReRun) {
                    /**
                     * Local writes that have not been persisted to the server
                     * are in pending state and do not have a correct serverTimestamp set.
                     * We have to ensure we only use document states that are in sync with the server.
                     * @link https://medium.com/firebase-developers/the-secrets-of-firestore-fieldvalue-servertimestamp-revealed-29dd7a38a82b
                     */
                    await waitForPendingWrites(options.firestore.database);
                    await runTransaction(options.firestore.database, async (_tx: any) => {
                        useDocs = [];
                        const [
                            newerQueryResult,
                            sameTimeQueryResult
                        ] = await Promise.all([
                            getDocs(newerQuery),
                            sameTimeQuery ? getDocs(sameTimeQuery) : undefined
                        ]);

                        if (
                            newerQueryResult.metadata.hasPendingWrites ||
                            (sameTimeQuery && ensureNotFalsy(sameTimeQueryResult).metadata.hasPendingWrites)
                        ) {
                            return;
                        } else {
                            mustsReRun = false;

                            if (sameTimeQuery) {
                                useDocs = ensureNotFalsy(sameTimeQueryResult).docs as any;
                            }
                            const missingAmount = batchSize - useDocs.length;
                            if (missingAmount > 0) {
                                const additionalDocs = newerQueryResult.docs.slice(0, missingAmount).filter((x: any) => !!x);
                                useDocs = useDocs.concat(additionalDocs as any);
                            }
                        }
                    });
                }

                if (useDocs.length === 0) {
                    return {
                        checkpoint: lastPulledCheckpoint ?? undefined,
                        documents: []
                    };
                }
                const lastDoc = ensureNotFalsy(lastOfArray(useDocs));
                const documents: WithDeleted<RxDocType>[] = useDocs
                    .map(row => firestoreRowToDocData(
                        serverTimestampField,
                        primaryPath,
                        row,
                        schemaHasIdField
                    ));
                const newCheckpoint: FirestoreCheckpointType = {
                    id: lastDoc.id,
                    serverTimestamp: serverTimestampToIsoString(serverTimestampField, lastDoc.data())
                };
                const ret = {
                    documents: documents,
                    checkpoint: newCheckpoint
                };
                return ret;
            },
            batchSize: ensureNotFalsy(options.pull).batchSize,
            modifier: ensureNotFalsy(options.pull).modifier,
            stream$: pullStream$.asObservable(),
            initialCheckpoint: options.pull.initialCheckpoint
        };
    }

    let replicationPrimitivesPush: ReplicationPushOptions<RxDocType> | undefined;
    if (options.push) {
        const pushFilter = options.push?.filter;
        replicationPrimitivesPush = {
            async handler(
                rows: RxReplicationWriteToMasterRow<RxDocType>[]
            ) {
                if (pushFilter !== undefined) {
                    rows = await asyncFilter(rows, (row) => pushFilter(row.newDocumentState));
                }

                const writeRowsById: ById<RxReplicationWriteToMasterRow<RxDocType>> = Object.create(null);
                const docIds: string[] = rows.map(row => {
                    const docId = (row.newDocumentState as any)[primaryPath];
                    writeRowsById[docId] = row;
                    return docId;
                });
                await waitForPendingWrites(options.firestore.database);
                let conflicts: WithDeleted<RxDocType>[] = [];

                /**
                 * Everything must run INSIDE of the transaction
                 * because on tx-errors, firebase will re-run the transaction on some cases.
                 * @link https://firebase.google.com/docs/firestore/manage-data/transactions#transaction_failure
                 * @link https://firebase.google.com/docs/firestore/manage-data/transactions
                 */
                await runTransaction(options.firestore.database, async (tx: any) => {
                    conflicts = []; // reset in case the tx has re-run.

                    /**
                     * The documents must be read through the transaction.
                     * Firestore then re-runs the transaction when another client
                     * writes to one of these documents before the commit.
                     */
                    const docsInDbResult: any[] = await Promise.all(
                        docIds.map(docId => tx.get(doc(options.firestore.collection, docId)))
                    );
                    const docsInDbById: ById<RxDocType> = Object.create(null);
                    docsInDbResult
                        .filter(row => row.exists())
                        .forEach(row => {
                            docsInDbById[row.id] = firestoreRowToDocData(serverTimestampField, primaryPath, row, schemaHasIdField);
                        });

                    Object.entries(writeRowsById).forEach(([docId, writeRow]) => {
                        const docInDb: RxDocType | undefined = docsInDbById[docId];

                        if (
                            docInDb &&
                            (
                                !writeRow.assumedMasterState ||
                                collection.conflictHandler.isEqual(docInDb as any, writeRow.assumedMasterState, 'replication-firestore-push') === false
                            )
                        ) {
                            // conflict
                            conflicts.push(docInDb as any);
                        } else {
                            // no conflict
                            const docRef = doc(options.firestore.collection, docId);
                            const writeDocData = flatClone(writeRow.newDocumentState);
                            (writeDocData as any)[serverTimestampField] = serverTimestamp();
                            if (!docInDb) {
                                // insert
                                tx.set(docRef, stripPrimaryKey(primaryPath, writeDocData));
                            } else {
                                // update
                                const updateData = stripPrimaryKey(primaryPath, writeDocData);
                                Object.keys(ensureNotFalsy(writeRow.assumedMasterState)).forEach(key => {
                                    if (!hasOwnProperty(writeDocData, key)) {
                                        updateData[key] = deleteField();
                                    }
                                });
                                tx.update(docRef, updateData);
                            }
                        }
                    });
                });
                await waitForPendingWrites(options.firestore.database);
                return conflicts;
            },
            batchSize: options.push.batchSize,
            modifier: options.push.modifier
        };
    }


    const replicationState = new RxFirestoreReplicationState<RxDocType>(
        options.firestore,
        options.replicationIdentifier,
        collection,
        replicationPrimitivesPull,
        replicationPrimitivesPush,
        options.live,
        options.retryTime,
        options.autoStart
    );

    /**
     * Emit the documents that are written on the server to the pull.stream$.
     */
    if (options.live && options.pull) {
        openStreamWhileStarted(replicationState, async () => {
            /**
             * Only the documents that are written after the stream was opened
             * must be observed, so the listener starts at the serverTimestamp
             * of the latest document. Without that lower bound,
             * the first snapshot would load all documents of the collection.
             */
            await waitForPendingWrites(options.firestore.database);
            const latestDocResult = await getDocs(
                query(
                    pullQuery,
                    orderBy(serverTimestampField, 'desc'),
                    limit(1)
                )
            );
            const latestDoc: any = latestDocResult.docs[0];
            const latestTimestamp = latestDoc ? latestDoc.data()[serverTimestampField] : undefined;
            const changesQuery = latestTimestamp ?
                query(
                    pullQuery,
                    where(serverTimestampField, '>=', latestTimestamp),
                    orderBy(serverTimestampField, 'asc')
                ) :
                query(
                    pullQuery,
                    orderBy(serverTimestampField, 'asc')
                );

            let firstSnapshot = true;
            const unsubscribe = onSnapshot(
                changesQuery,
                (querySnapshot: any) => {
                    /**
                     * The first snapshot contains the documents that existed
                     * when the listener was attached. A RESYNC pulls them
                     * together with the writes that happened while the stream was closed.
                     */
                    if (firstSnapshot) {
                        firstSnapshot = false;
                        replicationState.reSync();
                        return;
                    }

                    /**
                     * A document with a pending write has no serverTimestamp yet.
                     * It is emitted by a later snapshot when the server has confirmed the write.
                     */
                    const rows: QueryDocumentSnapshot<RxDocType>[] = querySnapshot.docChanges()
                        .filter((change: any) => change.type !== 'removed' && !change.doc.metadata.hasPendingWrites)
                        .map((change: any) => change.doc);
                    if (rows.length === 0) {
                        return;
                    }
                    const sortedRows = rows
                        .map(row => ({
                            row,
                            serverTimestamp: serverTimestampToIsoString(serverTimestampField, row.data())
                        }))
                        .sort((x, y) => {
                            if (x.serverTimestamp === y.serverTimestamp) {
                                return x.row.id < y.row.id ? -1 : 1;
                            }
                            return x.serverTimestamp < y.serverTimestamp ? -1 : 1;
                        });
                    const lastRow = ensureNotFalsy(lastOfArray(sortedRows));
                    pullStream$.next({
                        documents: sortedRows.map(sortedRow => firestoreRowToDocData(
                            serverTimestampField,
                            primaryPath,
                            sortedRow.row,
                            schemaHasIdField
                        )),
                        checkpoint: {
                            id: lastRow.row.id,
                            serverTimestamp: lastRow.serverTimestamp
                        }
                    });
                },
                (error: FirestoreError) => {
                    replicationState.subjects.error.next(
                        newRxError('RC_STREAM', { error: errorToPlainJson(error) })
                    );
                }
            );
            return unsubscribe;
        });
    }

    startReplicationOnLeaderShip(options.waitForLeadership, replicationState);

    return replicationState;
}
