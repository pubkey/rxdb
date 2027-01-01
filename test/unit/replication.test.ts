/**
 * These tests are for the replication primitives plugin.
 * Notice that not all edge cases are tested because
 * we do that inside of the GraphQL replication plugin.
 */

import assert from 'assert';
import {
    clone,
    wait,
    waitUntil
} from 'async-test-util';

import config from './config.ts';
import {
    schemaObjects,
    schemas,
    humansCollection,
    isFastMode,
    ensureReplicationHasNoErrors,
    randomStringWithSpecialChars,
    isDeno,
    getPullHandler,
    getPushHandler,
    ensureEqualState,
    getPullStream
} from '../../plugins/test-utils/index.mjs';

import {
    wrappedValidateAjvStorage
} from '../../plugins/validate-ajv/index.mjs';
import {
    wrappedValidateZSchemaStorage
} from '../../plugins/validate-z-schema/index.mjs';

import {
    RxCollection,
    ensureNotFalsy,
    randomToken,
    normalizeMangoQuery,
    RxError,
    RxTypeError,
    createRxDatabase,
    RxReplicationPullStreamItem,
    lastOfArray,
    RxJsonSchema,
    createBlob,
    blobToString,
    RxAttachmentCreator,
    requestIdlePromise,
    prepareQuery,
    addRxPlugin,
    getLastCheckpointDoc,
    defaultConflictHandler
} from '../../plugins/core/index.mjs';

import {
    RxReplicationState,
    replicateRxCollection,
    REPLICATION_STATE_BY_COLLECTION,
    startReplicationOnLeaderShip
} from '../../plugins/replication/index.mjs';

import type {
    ReplicationAwaitOnCancel,
    ReplicationPullHandlerResult,
    RxConflictHandler,
    RxReplicationConflict,
    RxReplicationWriteToMasterRow,
    RxStorage,
    RxStorageDefaultCheckpoint,
    WithDeleted
} from '../../plugins/core/index.mjs';
import { filter, firstValueFrom, map, Subject, timer } from 'rxjs';
import type { HumanWithCompositePrimary, HumanWithTimestampDocumentType } from '../../src/plugins/test-utils/schema-objects.ts';
import { RxDBAttachmentsPlugin } from '../../plugins/attachments/index.mjs';
import { RxDBMigrationSchemaPlugin } from '../../plugins/migration-schema/index.mjs';
import { RxDBCleanupPlugin } from '../../plugins/cleanup/index.mjs';
import { replicateAppwrite } from '../../plugins/replication-appwrite/index.mjs';

type CheckpointType = any;
type TestDocType = HumanWithTimestampDocumentType;



export const REPLICATION_IDENTIFIER_TEST = 'replication-ident-tests';
describe('replication.test.ts', () => {
    addRxPlugin(RxDBAttachmentsPlugin);
    addRxPlugin(RxDBMigrationSchemaPlugin);
    addRxPlugin(RxDBCleanupPlugin);

    if (!config.storage.hasReplication) {
        return;
    }
    async function getTestCollections(docsAmount: { local: number; remote: number; }): Promise<{
        localCollection: RxCollection<TestDocType, {}, {}, {}>;
        remoteCollection: RxCollection<TestDocType, {}, {}, {}>;
    }> {
        const localCollection = await humansCollection.createHumanWithTimestamp(0, randomToken(10), false);
        const remoteCollection = await humansCollection.createHumanWithTimestamp(0, randomToken(10), false);

        if (docsAmount.local > 0) {
            await localCollection.bulkInsert(
                new Array(docsAmount.local)
                    .fill(0)
                    .map(() => schemaObjects.humanWithTimestampData({
                        id: randomStringWithSpecialChars(8, 12) + '-local'
                    }))
            );
        }
        if (docsAmount.remote > 0) {
            await remoteCollection.bulkInsert(
                new Array(docsAmount.remote)
                    .fill(0)
                    .map(() => schemaObjects.humanWithTimestampData({
                        id: randomStringWithSpecialChars(8, 12) + '-remote'
                    }))
            );
        }

        return {
            localCollection,
            remoteCollection
        };
    }

    let storageWithValidation: RxStorage<any, any>;
    describe('init', () => {
        it('create storage', () => {
            storageWithValidation = wrappedValidateAjvStorage({
                storage: config.storage.getStorage()
            });
        });
    });
    describe('non-live replication', () => {
        it('should replicate both sides', async () => {
            const docsPerSide = isFastMode() ? 5 : 15;
            const { localCollection, remoteCollection } = await getTestCollections({
                local: docsPerSide,
                remote: docsPerSide
            });


            const batchSize = 12;
            const pullHandler = getPullHandler(remoteCollection);
            const pushHandler = getPushHandler(remoteCollection);
            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: false,
                pull: {
                    batchSize,
                    handler: (lastPulledCheckpoint: CheckpointType, pullBatchSize: number) => {
                        // ensure the batchSize from the settings is respected
                        assert.strictEqual(pullBatchSize, batchSize);
                        return pullHandler(lastPulledCheckpoint, pullBatchSize);
                    }
                },
                push: {
                    batchSize,
                    handler: (docs) => {
                        if (docs.length > batchSize) {
                            throw new Error('push got more docs then the batch size');
                        }
                        return pushHandler(docs);
                    }
                }
            });
            ensureReplicationHasNoErrors(replicationState);

            await replicationState.awaitInitialReplication();

            const docsLocal = await localCollection.find().exec();
            const docsRemote = await remoteCollection.find().exec();

            assert.strictEqual(
                docsLocal.length,
                docsRemote.length
            );
            assert.strictEqual(
                docsLocal.length,
                docsPerSide * 2
            );

            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('pause() must resolve while the handlers keep failing and start() must finish the run', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({
                local: 2,
                remote: 3
            });
            const pullHandler = getPullHandler(remoteCollection);
            const pushHandler = getPushHandler(remoteCollection);
            let handlersFail = true;
            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: false,
                retryTime: 20,
                pull: {
                    handler: (lastPulledCheckpoint: CheckpointType, pullBatchSize: number) => {
                        if (handlersFail) {
                            throw new Error('pull handler failed');
                        }
                        return pullHandler(lastPulledCheckpoint, pullBatchSize);
                    }
                },
                push: {
                    handler: (rows) => {
                        if (handlersFail) {
                            throw new Error('push handler failed');
                        }
                        return pushHandler(rows);
                    }
                }
            });
            const errors: unknown[] = [];
            replicationState.error$.subscribe(err => errors.push(err));
            await waitUntil(() => errors.length > 0);

            const pauseResult = await Promise.race([
                replicationState.pause().then(() => 'paused'),
                wait(1000).then(() => 'timeout')
            ]);
            assert.strictEqual(pauseResult, 'paused');
            assert.strictEqual(replicationState.isPaused(), true);
            assert.strictEqual(replicationState.isStopped(), false);

            // the retries must stop while paused
            await wait(50);
            const errorsWhilePaused = errors.length;
            await wait(100);
            assert.strictEqual(errors.length, errorsWhilePaused);
            assert.strictEqual((await localCollection.find().exec()).length, 2);
            assert.strictEqual((await remoteCollection.find().exec()).length, 3);

            // start() continues the run and the non-live replication cancels itself afterwards
            handlersFail = false;
            await replicationState.start();
            assert.strictEqual(replicationState.isStopped(), true);
            assert.strictEqual((await localCollection.find().exec()).length, 5);
            assert.strictEqual((await remoteCollection.find().exec()).length, 5);

            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('should allow asynchronous push and pull modifiers', async () => {
            const docsPerSide = 5;
            const { localCollection, remoteCollection } = await getTestCollections({
                local: docsPerSide,
                remote: docsPerSide
            });

            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: false,
                pull: {
                    handler: getPullHandler(remoteCollection),
                    modifier: async (doc) => {
                        await wait(isFastMode() ? 10 : 100);
                        doc = clone(doc);
                        doc.name = 'pull-modified';
                        return doc;
                    }
                },
                push: {
                    handler: getPushHandler(remoteCollection),
                    modifier: async (doc) => {
                        await wait(isFastMode() ? 10 : 100);
                        doc = clone(doc);
                        doc.name = 'push-modified';
                        return doc;
                    }
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();
            await replicationState.awaitInSync();

            const docsLocal = await localCollection.find().exec();
            const docsRemote = await remoteCollection.find().exec();

            const pushModifiedRemote = docsRemote.filter(d => d.name === 'push-modified');
            assert.strictEqual(pushModifiedRemote.length, docsPerSide);

            const pullModifiedLocal = docsLocal.filter(d => d.name === 'pull-modified');

            /**
             * Pushed documents will be also pull modified
             * when they are fetched from the master again.
             * So here we just do a $gte check instead of a strict equal.
             */
            assert.ok(pullModifiedLocal.length >= docsPerSide);

            localCollection.database.close();
            remoteCollection.database.close();
        });
        it('should still pull newer master states when the push-modifier mutates its input document', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({
                local: 0,
                remote: 0
            });
            const replicationState = replicateRxCollection<HumanWithTimestampDocumentType, any>({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: getPullHandler(remoteCollection)
                },
                push: {
                    handler: getPushHandler(remoteCollection),
                    modifier: (doc) => {
                        doc.name = 'push-modified';
                        return doc;
                    }
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();

            const docData = schemaObjects.humanWithTimestampData({
                name: 'from-local',
                age: 1
            });
            await localCollection.insert(docData);
            await replicationState.awaitInSync();

            const remoteDoc = await remoteCollection.findOne(docData.id).exec(true);
            assert.strictEqual(remoteDoc.name, 'push-modified');

            // another client changes the document on the master
            await remoteDoc.incrementalPatch({ age: 2 });
            replicationState.reSync();
            await replicationState.awaitInSync();

            const localDoc = await localCollection.findOne(docData.id).exec(true);
            assert.strictEqual(localDoc.age, 2);

            // a second push also runs the modifier on the assumed master state
            await localDoc.incrementalPatch({ age: 3 });
            await replicationState.awaitInSync();
            const remoteDocAfter = await remoteCollection.findOne(docData.id).exec(true);
            assert.strictEqual(remoteDocAfter.age, 3);
            await remoteDocAfter.incrementalPatch({ age: 4 });
            replicationState.reSync();
            await replicationState.awaitInSync();
            const localDocAfter = await localCollection.findOne(docData.id).exec(true);
            assert.strictEqual(localDocAfter.age, 4);

            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('should run the pull modifier on the conflict documents that are returned by the push handler', async () => {
            const localCollection = await humansCollection.createHumanWithTimestamp(0, randomToken(10), false);
            await localCollection.insert(schemaObjects.humanWithTimestampData({
                id: 'conflict-doc',
                name: 'local'
            }));

            /**
             * The server stores the name with a prefix.
             * The push modifier transforms into the server format,
             * the pull modifier transforms back into the local format.
             */
            const SERVER_PREFIX = 'server:';
            let pushCalls = 0;
            const replicationState = replicateRxCollection<HumanWithTimestampDocumentType, any>({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: false,
                pull: {
                    handler: (lastPulledCheckpoint: CheckpointType) => Promise.resolve({
                        documents: [],
                        checkpoint: lastPulledCheckpoint
                    }),
                    modifier: (doc) => {
                        doc = clone(doc);
                        assert.ok(doc.name.startsWith(SERVER_PREFIX));
                        doc.name = doc.name.slice(SERVER_PREFIX.length);
                        return doc;
                    }
                },
                push: {
                    handler: (rows) => {
                        pushCalls++;
                        if (pushCalls > 1) {
                            return Promise.resolve([]);
                        }
                        // the first push conflicts with the document state of the server
                        return Promise.resolve(
                            rows.map(row => ({
                                ...row.newDocumentState,
                                name: SERVER_PREFIX + 'master'
                            }))
                        );
                    },
                    modifier: (doc) => {
                        doc = clone(doc);
                        doc.name = SERVER_PREFIX + doc.name;
                        return doc;
                    }
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();

            const localDoc = await localCollection.findOne('conflict-doc').exec(true);
            assert.strictEqual(localDoc.name, 'master');

            await localCollection.database.close();
        });
        it('should give the conflict handler the local document states and not the ones of the push modifier', async () => {
            const conflictInputs: { newName: string; assumedName?: string; }[] = [];
            const forkWinsConflictHandler: RxConflictHandler<HumanWithTimestampDocumentType> = {
                isEqual: defaultConflictHandler.isEqual,
                resolve(i) {
                    conflictInputs.push({
                        newName: i.newDocumentState.name,
                        assumedName: i.assumedMasterState ? i.assumedMasterState.name : undefined
                    });
                    return Promise.resolve(i.newDocumentState);
                }
            };
            const localCollection = await humansCollection.createHumanWithTimestamp(
                0,
                randomToken(10),
                false,
                config.storage.getStorage(),
                forkWinsConflictHandler
            );
            await localCollection.insert(schemaObjects.humanWithTimestampData({
                id: 'conflict-doc',
                name: 'local'
            }));

            const SERVER_PREFIX = 'server:';
            let pushCalls = 0;
            const replicationState = replicateRxCollection<HumanWithTimestampDocumentType, any>({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: false,
                pull: {
                    handler: (lastPulledCheckpoint: CheckpointType) => Promise.resolve({
                        documents: [],
                        checkpoint: lastPulledCheckpoint
                    }),
                    modifier: (doc) => {
                        doc = clone(doc);
                        doc.name = doc.name.slice(SERVER_PREFIX.length);
                        return doc;
                    }
                },
                push: {
                    handler: (rows) => {
                        pushCalls++;
                        if (pushCalls > 1) {
                            return Promise.resolve([]);
                        }
                        return Promise.resolve(
                            rows.map(row => ({
                                ...row.newDocumentState,
                                name: SERVER_PREFIX + 'master'
                            }))
                        );
                    },
                    modifier: (doc) => {
                        doc = clone(doc);
                        doc.name = SERVER_PREFIX + doc.name;
                        return doc;
                    }
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();

            assert.deepStrictEqual(conflictInputs, [{
                newName: 'local',
                assumedName: undefined
            }]);
            const localDoc = await localCollection.findOne('conflict-doc').exec(true);
            assert.strictEqual(localDoc.name, 'local');

            await localCollection.database.close();
        });
        it('should skip the document when the push-modifier returns null', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({
                local: 0,
                remote: 0
            });
            await localCollection.bulkInsert(
                new Array(10).fill(0).map((_v, idx) => {
                    return schemaObjects.humanWithTimestampData({
                        name: 'from-local',
                        age: idx + 1
                    });
                })
            );
            const replicationState = replicateRxCollection<HumanWithTimestampDocumentType, any>({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: false,
                pull: {
                    handler: getPullHandler(remoteCollection)
                },
                push: {
                    handler: getPushHandler(remoteCollection),
                    modifier: (doc) => {
                        // skip every second document
                        if (doc.age % 2 === 0) {
                            return null;
                        }
                        return doc;
                    }
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();

            const docsRemote = await remoteCollection.find().exec();
            assert.strictEqual(docsRemote.length, 5);

            localCollection.database.close();
            remoteCollection.database.close();
        });
        it('sent$ must not emit null when the push-modifier returns null', async () => {
            const totalDocs = 10;
            const { localCollection, remoteCollection } = await getTestCollections({
                local: 0,
                remote: 0
            });
            await localCollection.bulkInsert(
                new Array(totalDocs).fill(0).map((_v, idx) => {
                    return schemaObjects.humanWithTimestampData({
                        name: 'from-local',
                        age: idx + 1
                    });
                })
            );
            const replicationState = replicateRxCollection<HumanWithTimestampDocumentType, any>({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: false,
                pull: {
                    handler: getPullHandler(remoteCollection)
                },
                push: {
                    handler: getPushHandler(remoteCollection),
                    modifier: (doc) => {
                        // drop every second document
                        if (doc.age % 2 === 0) {
                            return null;
                        }
                        return doc;
                    }
                }
            });

            const sentDocs: WithDeleted<HumanWithTimestampDocumentType>[] = [];
            replicationState.sent$.subscribe(d => sentDocs.push(d));

            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();

            /**
             * sent$ is typed as Observable<WithDeleted<RxDocType>>,
             * so it must never emit null or undefined values,
             * not even for documents that were filtered out
             * by the push modifier.
             */
            sentDocs.forEach((doc, idx) => {
                assert.ok(
                    doc !== null && doc !== undefined,
                    'sent$ emitted ' + JSON.stringify(doc) + ' at index ' + idx
                );
                assert.strictEqual(typeof (doc as any).id, 'string');
            });

            // Only the 5 non-filtered documents were actually sent to the endpoint
            assert.strictEqual(
                sentDocs.length,
                5,
                'sent$ must only emit for actually pushed docs, got ' + sentDocs.length
            );

            localCollection.database.close();
            remoteCollection.database.close();
        });
        it('sent$ must emit documents in WithDeleted format with _deleted field when deletedField is custom', async () => {
            const localCollection = await humansCollection.createHumanWithTimestamp(0, randomToken(10), false);

            // Prepare states before starting replication to avoid storage-specific
            // intermediate emissions for insert-then-remove in a single run.
            await localCollection.insert(schemaObjects.humanWithTimestampData({ id: 'alive' }));
            const removeDoc = await localCollection.insert(schemaObjects.humanWithTimestampData({ id: 'to-remove' }));
            await removeDoc.remove();

            const pushedToMaster: any[] = [];
            const replicationState = replicateRxCollection<HumanWithTimestampDocumentType, any>({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                deletedField: 'is_deleted',
                live: false,
                push: {
                    handler: (rows) => {
                        rows.forEach(row => pushedToMaster.push(row.newDocumentState));
                        return Promise.resolve([]);
                    }
                }
            });
            ensureReplicationHasNoErrors(replicationState);

            const sentDocs: WithDeleted<HumanWithTimestampDocumentType>[] = [];
            replicationState.sent$.subscribe(d => sentDocs.push(d));

            await replicationState.awaitInitialReplication();

            // The push handler must receive the master format with `is_deleted` (not `_deleted`)
            assert.ok(pushedToMaster.length >= 2, 'push handler must receive at least both docs');
            pushedToMaster.forEach((doc) => {
                assert.strictEqual(typeof doc.is_deleted, 'boolean', 'push handler must see is_deleted, got ' + JSON.stringify(doc));
                assert.strictEqual((doc as any)._deleted, undefined, 'push handler must NOT see _deleted, got ' + JSON.stringify(doc));
            });

            // sent$ is typed as Observable<WithDeleted<RxDocType>>.
            // It must always emit documents with `_deleted: boolean`,
            // never the master-format `is_deleted` field.
            assert.ok(sentDocs.length >= 2, 'sent$ must emit at least both docs, got ' + sentDocs.length);
            sentDocs.forEach((doc, idx) => {
                assert.strictEqual(
                    typeof doc._deleted,
                    'boolean',
                    'sent$ doc at index ' + idx + ' must have _deleted: boolean, got ' + JSON.stringify(doc)
                );
                assert.strictEqual(
                    (doc as any).is_deleted,
                    undefined,
                    'sent$ doc at index ' + idx + ' must NOT have is_deleted (master format), got ' + JSON.stringify(doc)
                );
            });

            const aliveSent = ensureNotFalsy(sentDocs.find(d => (d as any).id === 'alive'));
            const removedSent = sentDocs.filter(d => (d as any).id === 'to-remove');
            assert.strictEqual(aliveSent._deleted, false, 'alive doc must have _deleted=false on sent$');
            assert.ok(removedSent.length > 0, 'removed doc must be emitted on sent$');
            assert.ok(
                removedSent.some(doc => doc._deleted === true),
                'removed doc must have _deleted=true on sent$'
            );

            await localCollection.database.close();
        });
        it('sent$ must not emit anything when the replication has no push handler', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({
                local: 2,
                remote: 2
            });
            const replicationState = replicateRxCollection<HumanWithTimestampDocumentType, any>({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: getPullHandler(remoteCollection)
                }
            });
            ensureReplicationHasNoErrors(replicationState);

            const sentDocs: WithDeleted<HumanWithTimestampDocumentType>[] = [];
            replicationState.sent$.subscribe(d => sentDocs.push(d));

            await replicationState.awaitInitialReplication();
            await localCollection.insert(schemaObjects.humanWithTimestampData({ id: 'local-only' }));
            await replicationState.awaitInSync();

            // the pull direction still works
            const docsLocal = await localCollection.find().exec();
            assert.strictEqual(docsLocal.length, 5);

            // nothing was sent to the remote
            const docsRemote = await remoteCollection.find().exec();
            assert.strictEqual(docsRemote.length, 2);
            assert.deepStrictEqual(
                sentDocs.map(d => d.id),
                [],
                'sent$ must not emit without a push handler'
            );

            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('should not save pulled documents that do not match the schema', async () => {
            const amount = 5;
            const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: amount });

            // // add onee that still matches the schema
            // await remoteCollection.insert({
            //     id: 'matches-schema',
            //     name: 'foobar',
            //     updatedAt: 1001,
            //     age: 0
            // });

            /**
             * Use collection with different schema
             * to provoke validation errors.
             */
            const otherSchema = clone(schemas.humanWithTimestamp);
            otherSchema.properties.age.maximum = 0;
            const otherSchemaCollection = await humansCollection.createBySchema(
                otherSchema,
                undefined,
                storageWithValidation
            );

            const replicationState = replicateRxCollection({
                collection: otherSchemaCollection as any,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: getPullHandler(remoteCollection)
                },
                push: {
                    handler: getPushHandler(remoteCollection)
                },
                retryTime: 100
            });
            const errors: (RxError | RxTypeError)[] = [];
            replicationState.error$.subscribe(err => errors.push(err));
            await replicationState.awaitInitialReplication();

            await wait(isFastMode() ? 0 : 100);

            const docsLocal = await otherSchemaCollection.find().exec();
            assert.strictEqual(docsLocal.length, 0);


            // assert.strictEqual(errors.length, amount);
            assert.ok(JSON.stringify(errors[0].parameters).includes('maximum'));

            const pullCheckpointAfter = await getLastCheckpointDoc(
                ensureNotFalsy(replicationState.internalReplicationState),
                'down'
            );

            // when all pulls failed, it should not have the checkpoint updated
            assert.ok(!pullCheckpointAfter);

            localCollection.database.close();
            remoteCollection.database.close();
            otherSchemaCollection.database.close();
        });
        it('should not update the push checkpoint when the conflict handler returns invalid documents that do not match the schema', async () => {
            const localCollection = await humansCollection.createHumanWithTimestamp(0, randomToken(10), false, undefined, {
                isEqual: defaultConflictHandler.isEqual,
                resolve(i) {
                    const ret = clone(i.realMasterState);
                    ret.additionalField = 'foobar';
                    return ret;
                }
            });
            const remoteCollection = await humansCollection.createHumanWithTimestamp(0, randomToken(10), false);

            // add one that conflicts
            await Promise.all([localCollection, remoteCollection].map((c, i) => c.insert({
                id: 'conflicting-doc',
                name: 'myname',
                updatedAt: 1001,
                age: i
            })));

            const replicationState = replicateRxCollection({
                collection: localCollection as any,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: getPullHandler(remoteCollection)
                },
                push: {
                    handler: getPushHandler(remoteCollection)
                },
                retryTime: 100
            });
            const errors: (RxError | RxTypeError)[] = [];
            replicationState.error$.subscribe(err => errors.push(err));
            await replicationState.awaitInitialReplication();
            await replicationState.awaitInSync();

            await wait(isFastMode() ? 0 : 100);

            assert.ok(errors.length > 0);
            assert.ok(JSON.stringify(errors[0].parameters).includes('additionalField'));

            // when handling the push failed, it should not have the checkpoint updated
            const pushCheckpointAfter = await getLastCheckpointDoc(
                ensureNotFalsy(replicationState.internalReplicationState),
                'up'
            );
            assert.ok(!pushCheckpointAfter);


            localCollection.database.close();
            remoteCollection.database.close();
        });
        it('should push and resolve a conflicting document again when the conflict handler has thrown once', async () => {
            let mustThrow = true;
            const localCollection = await humansCollection.createHumanWithTimestamp(0, randomToken(10), false, undefined, {
                isEqual: defaultConflictHandler.isEqual,
                resolve(i) {
                    if (mustThrow) {
                        mustThrow = false;
                        throw new Error('temporary failure in conflict handler');
                    }
                    return i.realMasterState;
                }
            });
            const remoteCollection = await humansCollection.createHumanWithTimestamp(0, randomToken(10), false);

            // the conflicting document must be in the first push batch
            await Promise.all([localCollection, remoteCollection].map((c, i) => c.insert({
                id: 'a-conflicting-doc',
                name: 'myname',
                updatedAt: 1001,
                age: i
            })));
            await localCollection.insert({
                id: 'b-other-doc',
                name: 'myname',
                updatedAt: 1002,
                age: 5
            });

            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                push: {
                    handler: getPushHandler(remoteCollection),
                    batchSize: 1
                },
                retryTime: 100
            });
            const errors: (RxError | RxTypeError)[] = [];
            replicationState.error$.subscribe(err => errors.push(err));
            await replicationState.awaitInitialReplication();
            await replicationState.awaitInSync();

            assert.strictEqual(errors.length, 1);
            assert.strictEqual(mustThrow, false);

            // the other document must be pushed
            const remoteOther = await remoteCollection.findOne('b-other-doc').exec(true);
            assert.strictEqual(remoteOther.age, 5);

            // the conflict must be resolved to the master state
            const localDoc = await localCollection.findOne('a-conflicting-doc').exec(true);
            const remoteDoc = await remoteCollection.findOne('a-conflicting-doc').exec(true);
            assert.strictEqual(remoteDoc.age, 1);
            assert.strictEqual(localDoc.age, 1);

            localCollection.database.close();
            remoteCollection.database.close();
        });
        it('should never resolve awaitInitialReplication() on erroring replication', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: isFastMode() ? 3 : 10, remote: isFastMode() ? 3 : 10 });
            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: async () => {
                        await wait(0);
                        throw new Error('must throw on pull');
                    }
                },
                push: {
                    handler: async () => {
                        await wait(0);
                        throw new Error('must throw on push');
                    }
                },
                retryTime: 100
            });
            await firstValueFrom(replicationState.error$);

            let hasResolved = false;
            replicationState.awaitInitialReplication().then(() => {
                hasResolved = true;
            });
            await wait(isFastMode() ? 200 : 500);
            assert.strictEqual(hasResolved, false);

            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('should never resolve awaitInitialReplication() on canceled replication', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: isFastMode() ? 3 : 10, remote: isFastMode() ? 3 : 10 });
            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                retryTime: 100,
                autoStart: true,
                pull: {
                    handler: async () => {
                        await wait(0);
                        throw new Error('must throw on pull');
                    }
                },
                push: {
                    handler: async () => {
                        await wait(0);
                        throw new Error('must throw on push');
                    }
                }
            });
            await firstValueFrom(replicationState.error$);
            let hasResolved = false;
            replicationState.awaitInitialReplication().then(() => {
                hasResolved = true;
            });
            await replicationState.cancel();

            await wait(isFastMode() ? 200 : 500);
            assert.strictEqual(hasResolved, false);

            localCollection.database.close();
            remoteCollection.database.close();
        });
        it('cancel() and database.close() must resolve while the handler of a non-live replication keeps failing', async () => {
            const startFailingReplication = async () => {
                const collection = await humansCollection.createHumanWithTimestamp(0, randomToken(10), false);
                let handlerCalls = 0;
                const replicationState = replicateRxCollection<HumanWithTimestampDocumentType, any>({
                    collection,
                    replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                    live: false,
                    retryTime: 20,
                    pull: {
                        handler: async () => {
                            handlerCalls++;
                            await wait(0);
                            throw new Error('server is offline');
                        }
                    }
                });
                await waitUntil(() => handlerCalls >= 2);
                return {
                    collection,
                    replicationState,
                    getHandlerCalls: () => handlerCalls
                };
            };
            const resolvesInTime = (promise: Promise<any>) => Promise.race([
                promise.then(() => true),
                wait(2000).then(() => false)
            ]);

            // cancel()
            const first = await startFailingReplication();
            const cancelResolved = await resolvesInTime(first.replicationState.cancel());
            assert.strictEqual(cancelResolved, true, 'cancel() must resolve');
            assert.strictEqual(first.replicationState.isStopped(), true);
            const callsAfterCancel = first.getHandlerCalls();
            await wait(100);
            assert.strictEqual(first.getHandlerCalls(), callsAfterCancel, 'handler must not be retried after cancel()');
            await first.collection.database.close();

            // database.close()
            const second = await startFailingReplication();
            const closeResolved = await resolvesInTime(second.collection.database.close());
            assert.strictEqual(closeResolved, true, 'database.close() must resolve');
            assert.strictEqual(second.replicationState.isStopped(), true);
        });
    });
    describe('live replication', () => {
        it('should replicate all writes', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });

            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: getPullHandler(remoteCollection)
                },
                push: {
                    handler: getPushHandler(remoteCollection)
                }
            });
            ensureReplicationHasNoErrors(replicationState);

            await replicationState.awaitInitialReplication();
            const docsRemoteQuery = await remoteCollection.findOne();

            // insert
            const id = 'foobar';
            const docData = schemaObjects.humanWithTimestampData({
                id
            });
            let doc = await localCollection.insert(docData);
            await waitUntil(async () => {
                const remoteDoc = await docsRemoteQuery.exec();
                return !!remoteDoc;
            });

            // UPDATE
            doc = await doc.incrementalPatch({
                age: 100
            });
            await waitUntil(async () => {
                const remoteDoc = await docsRemoteQuery.exec(true);
                return remoteDoc.age === 100;
            });

            // DELETE
            await wait(100);
            await doc.remove();
            await waitUntil(async () => {
                const remoteDoc = await docsRemoteQuery.exec();
                return !remoteDoc;
            });

            localCollection.database.close();
            remoteCollection.database.close();
        });
        /**
         * @link https://github.com/pubkey/rxdb/issues/3994
         */
        it('#3994 should respect the push.batchSize', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });

            const batchSize = 2;
            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: getPullHandler(remoteCollection)
                },
                push: {
                    handler: (docs) => {
                        if (docs.length === 0 || docs.length > batchSize) {
                            throw new Error('push.batchSize(' + batchSize + ') not respected ' + docs.length);
                        }
                        return getPushHandler(remoteCollection)(docs as any);
                    },
                    batchSize
                }
            });
            ensureReplicationHasNoErrors(replicationState);

            /**
             * Insert many documents at once to
             * produce an eventBulk that contains many documents
             */
            await localCollection.bulkInsert(
                new Array(10).fill(0).map((() => schemaObjects.humanWithTimestampData()))
            );

            await replicationState.awaitInSync();

            const docsOnRemote = await remoteCollection.find().exec();
            assert.strictEqual(
                docsOnRemote.length,
                10
            );

            localCollection.database.close();
            remoteCollection.database.close();
        });
        it('should emit active$ when a replication cycle is running', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });
            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: getPullHandler(remoteCollection)
                },
                push: {
                    handler: getPushHandler(remoteCollection)
                }
            });
            ensureReplicationHasNoErrors(replicationState);

            const values: boolean[] = [];
            replicationState.active$.subscribe((active) => {
                values.push(active);
            });

            await replicationState.awaitInitialReplication();
            assert.strictEqual(
                values.length > 0,
                true
            );
            assert.strictEqual(
                values.includes(true),
                true
            );
            assert.strictEqual(
                values[values.length - 1],
                false
            );

            localCollection.database.close();
            remoteCollection.database.close();
        });
        it('should not drop a RESYNC that comes in after a stream event while a pull is still running', async () => {
            const localCollection = await humansCollection.createHumanWithTimestamp(0, randomToken(10), false);
            type ServerCheckpoint = { updatedAt: number; };
            const serverDocs: WithDeleted<TestDocType>[] = [];
            const pullStream$ = new Subject<RxReplicationPullStreamItem<TestDocType, ServerCheckpoint>>();

            let pullCount = 0;
            let pendingResponse: Promise<void> = Promise.resolve();
            const replicationState = replicateRxCollection<TestDocType, ServerCheckpoint>({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: async (lastCheckpoint, batchSize) => {
                        pullCount++;
                        const since = lastCheckpoint ? lastCheckpoint.updatedAt : 0;
                        const documents = serverDocs
                            .filter(d => d.updatedAt > since)
                            .slice(0, batchSize);
                        const lastDoc = lastOfArray(documents);
                        const result: ReplicationPullHandlerResult<TestDocType, ServerCheckpoint> = {
                            documents,
                            checkpoint: lastDoc ? { updatedAt: lastDoc.updatedAt } : lastCheckpoint
                        };
                        // the server has answered, but the response is still on its way to the client
                        await pendingResponse;
                        return result;
                    },
                    stream$: pullStream$.asObservable()
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();
            await replicationState.awaitInSync();

            // a pull is running and its response is slow
            let resolvePendingResponse: () => void = () => { };
            pendingResponse = new Promise<void>(res => resolvePendingResponse = res);
            const pullCountBefore = pullCount;
            pullStream$.next('RESYNC');
            await waitUntil(() => pullCount === pullCountBefore + 1);

            // the stream emits an event for the 'seen' document
            const seenDoc: WithDeleted<TestDocType> = {
                id: 'seen',
                name: 'seen',
                age: 1,
                updatedAt: 1001,
                _deleted: false
            };
            serverDocs.push(seenDoc);
            pullStream$.next({
                documents: [seenDoc],
                checkpoint: { updatedAt: seenDoc.updatedAt }
            });
            await wait(isFastMode() ? 20 : 100);

            // 'missed' is written while the stream is down, so the client never gets an event for it
            const missedDoc: WithDeleted<TestDocType> = {
                id: 'missed',
                name: 'missed',
                age: 2,
                updatedAt: 1002,
                _deleted: false
            };
            serverDocs.push(missedDoc);

            // the stream is back and emits a RESYNC because of the reconnect
            pullStream$.next('RESYNC');
            await wait(isFastMode() ? 20 : 100);

            resolvePendingResponse();
            await replicationState.awaitInSync();

            const localDocs = await localCollection.find().exec();
            assert.deepStrictEqual(
                localDocs.map(d => d.id).sort(),
                ['missed', 'seen']
            );

            await localCollection.database.close();
        });
        it('should emit conflicts reported by the remote on conflict$ together with the conflictHandler output', async () => {
            const localCollection = await humansCollection.createHumanWithTimestamp(0, randomToken(10), false);
            const remoteCollection = await humansCollection.createHumanWithTimestamp(0, randomToken(10), false);

            // insert a document with the same id on both sides so that the push creates a conflict
            await Promise.all([localCollection, remoteCollection].map((c, i) => c.insert({
                id: 'conflicting-doc',
                name: 'name-' + i,
                updatedAt: 1001,
                age: i
            })));

            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: getPullHandler(remoteCollection)
                },
                push: {
                    handler: getPushHandler(remoteCollection)
                }
            });
            ensureReplicationHasNoErrors(replicationState);

            const emitted: RxReplicationConflict<TestDocType>[] = [];
            replicationState.conflict$.subscribe(c => emitted.push(c));

            await replicationState.awaitInitialReplication();
            await waitUntil(() => emitted.length > 0);

            const conflict = emitted[0];
            // the input contains the conflicting document states
            assert.strictEqual(conflict.input.newDocumentState.age, 0, 'newDocumentState must be the local state that was pushed');
            assert.strictEqual(conflict.input.realMasterState.age, 1, 'realMasterState must be the remote state that was reported as conflict');
            // the default conflict handler resolves conflicts by using the realMasterState
            assert.strictEqual(conflict.output.age, 1, 'output must be the resolved document state from the conflictHandler');

            localCollection.database.close();
            remoteCollection.database.close();
        });
    });
    describe('other', () => {
        describe('autoStart', () => {
            it('should handle and recover from a failed start', async () => {
                const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });
                const replicationState = replicateRxCollection({
                    collection: localCollection,
                    replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                    live: false,
                    autoStart: false,
                    pull: {
                        handler: getPullHandler(remoteCollection)
                    }
                });
                const originalStart = replicationState._start.bind(replicationState);
                let firstStart = true;
                replicationState._start = () => {
                    if (firstStart) {
                        firstStart = false;
                        return Promise.reject(new Error('start failed'));
                    }
                    return originalStart();
                };
                replicationState.autoStart = true;

                const errorPromise = firstValueFrom(replicationState.error$);
                await startReplicationOnLeaderShip(false, replicationState);
                const emittedError = await errorPromise;
                assert.strictEqual(emittedError.code, 'RC_START');

                await replicationState.start();
                await replicationState.awaitInitialReplication();
                assert.ok(replicationState.internalReplicationState);

                await localCollection.database.close();
                await remoteCollection.database.close();
            });
            it('should run first replication by default', async () => {
                const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });
                const replicationState = replicateRxCollection({
                    collection: localCollection,
                    replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                    live: false,
                    autoStart: true,
                    waitForLeadership: false,
                    pull: {
                        handler: getPullHandler(remoteCollection)
                    }
                });
                await replicationState.awaitInitialReplication();
                assert.ok(
                    ensureNotFalsy(replicationState.internalReplicationState).stats.down.downstreamResyncOnce > 0
                );

                localCollection.database.close();
                remoteCollection.database.close();
            });
            it('should not run first replication when autoStart is set to false', async () => {
                const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });
                const replicationState = replicateRxCollection({
                    collection: localCollection,
                    replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                    live: false,
                    autoStart: false,
                    waitForLeadership: false,
                    pull: {
                        handler: getPullHandler(remoteCollection)
                    }
                });

                await wait(100);


                // not replicated
                assert.ok(!replicationState.internalReplicationState);

                localCollection.database.close();
                remoteCollection.database.close();
            });
        });
        describe('waitForLeadership', () => {
            it('should release canceled replications of an instance that is not the leader', async function () {
                const gc = global.gc;
                if (
                    !gc ||
                    !config.storage.hasMultiInstance ||
                    config.storage.name.includes('random-delay')
                ) {
                    return;
                }
                this.timeout(60 * 1000);
                const name = randomToken(10);
                const leaderCollection = await humansCollection.createMultiInstance(name);
                await leaderCollection.database.waitForLeadership();
                const otherCollection = await humansCollection.createMultiInstance(name);
                assert.strictEqual(otherCollection.database.isLeader(), false);

                /**
                 * The replication state is created and canceled in its own function scope
                 * so that only the WeakRef points to it afterwards.
                 */
                async function startAndCancelReplication(): Promise<WeakRef<object>> {
                    const replicationState = replicateRxCollection({
                        collection: otherCollection,
                        replicationIdentifier: randomToken(10),
                        live: true,
                        waitForLeadership: true,
                        pull: {
                            handler() {
                                return Promise.resolve({ checkpoint: null, documents: [] });
                            }
                        }
                    });
                    const ref = new WeakRef(replicationState);
                    await replicationState.cancel();
                    return ref;
                }
                const weakRefs: WeakRef<object>[] = [];
                for (let i = 0; i < 3; i++) {
                    weakRefs.push(await startAndCancelReplication());
                }

                const intervalId = setInterval(() => gc(), 100);
                try {
                    await waitUntil(
                        () => weakRefs.every(ref => !ref.deref()),
                        10 * 1000,
                        100
                    );
                } finally {
                    clearInterval(intervalId);
                }

                await leaderCollection.database.close();
                await otherCollection.database.close();
            });
        });
        describe('.awaitInSync()', () => {
            it('should resolve after some time', async () => {
                const { localCollection, remoteCollection } = await getTestCollections({ local: isFastMode() ? 2 : 5, remote: isFastMode() ? 2 : 5 });

                const replicationState = replicateRxCollection({
                    collection: localCollection,
                    replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                    live: true,
                    pull: {
                        handler: getPullHandler(remoteCollection)
                    },
                    push: {
                        handler: getPushHandler(remoteCollection)
                    }
                });
                await replicationState.awaitInSync();

                localCollection.database.close();
                remoteCollection.database.close();
            });
            it('should never resolve when offline', async () => {
                const { localCollection, remoteCollection } = await getTestCollections({ local: isFastMode() ? 2 : 5, remote: isFastMode() ? 2 : 5 });

                const replicationState = replicateRxCollection({
                    collection: localCollection,
                    replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                    live: true,
                    pull: {
                        handler: async () => {
                            await wait(100);
                            throw new Error('always error');
                        }
                    },
                    push: {
                        handler: getPushHandler(remoteCollection)
                    }
                });
                let resolved = false;
                replicationState.awaitInSync().then(() => {
                    resolved = true;
                });
                await wait(isFastMode() ? 100 : 400);
                assert.strictEqual(resolved, false);

                localCollection.database.close();
                remoteCollection.database.close();
            });
        });
        describe('.awaitInSync() and .awaitInitialReplication() with onCancel', () => {
            type Settled = 'resolved' | 'pending' | string;
            function trackSettled(promise: Promise<any>): () => Settled {
                let settled: Settled = 'pending';
                promise.then(
                    () => settled = 'resolved',
                    (err: any) => settled = 'rejected:' + err.code
                );
                return () => settled;
            }
            /**
             * Calls awaitFn() once per onCancel value, then runs beforeWait()
             * and only afterwards waits for the promises to settle,
             * so that a slow beforeWait() (like remove() on a slow storage)
             * does not use up the time in which the promises can settle.
             */
            async function getSettledByOnCancel(
                awaitFn: (onCancel?: ReplicationAwaitOnCancel) => Promise<any>,
                beforeWait?: () => Promise<any>
            ) {
                const getters = [
                    trackSettled(awaitFn()),
                    trackSettled(awaitFn('resolve')),
                    trackSettled(awaitFn('reject')),
                    trackSettled(awaitFn('pending'))
                ];
                if (beforeWait) {
                    await beforeWait();
                }
                await wait(isFastMode() ? 200 : 500);
                const [defaultResult, resolveResult, rejectResult, pendingResult] = getters.map(getSettled => getSettled());
                return {
                    default: defaultResult,
                    resolve: resolveResult,
                    reject: rejectResult,
                    pending: pendingResult
                };
            }
            /**
             * Without onCancel, awaitInSync() resolves when the initial
             * replication was done before the cancel, otherwise it stays pending.
             */
            const CANCELED_AFTER_INITIAL = {
                default: 'resolved',
                resolve: 'resolved',
                reject: 'rejected:RC_CANCELED',
                pending: 'pending'
            };
            const CANCELED_BEFORE_INITIAL = {
                default: 'pending',
                resolve: 'resolved',
                reject: 'rejected:RC_CANCELED',
                pending: 'pending'
            };
            const ALL_RESOLVED = {
                default: 'resolved',
                resolve: 'resolved',
                reject: 'resolved',
                pending: 'resolved'
            };
            const stopMethods: ('cancel' | 'remove')[] = ['cancel', 'remove'];
            stopMethods.forEach(stopMethod => {
                it('should follow onCancel after ' + stopMethod + '() when the replication was in sync before', async () => {
                    const { localCollection, remoteCollection } = await getTestCollections({ local: 1, remote: 1 });
                    const replicationState = replicateRxCollection({
                        collection: localCollection,
                        replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                        live: true,
                        pull: { handler: getPullHandler(remoteCollection) },
                        push: { handler: getPushHandler(remoteCollection) }
                    });
                    await replicationState.awaitInSync();
                    await replicationState[stopMethod]();

                    assert.deepStrictEqual(
                        await getSettledByOnCancel(onCancel => replicationState.awaitInSync(onCancel)),
                        CANCELED_AFTER_INITIAL
                    );
                    assert.deepStrictEqual(
                        await getSettledByOnCancel(onCancel => replicationState.awaitInitialReplication(onCancel)),
                        ALL_RESOLVED
                    );

                    await localCollection.database.close();
                    await remoteCollection.database.close();
                });
                it('should follow onCancel after ' + stopMethod + '() while a push is retried', async () => {
                    const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });
                    let pushFails = false;
                    const pushHandler = getPushHandler(remoteCollection);
                    const replicationState = replicateRxCollection<TestDocType, any>({
                        collection: localCollection,
                        replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                        live: true,
                        retryTime: 50,
                        pull: { handler: getPullHandler(remoteCollection) },
                        push: {
                            handler: (rows) => {
                                if (pushFails) {
                                    return Promise.reject(new Error('push failed'));
                                }
                                return pushHandler(rows);
                            }
                        }
                    });
                    await replicationState.awaitInSync();
                    pushFails = true;
                    await localCollection.insert(schemaObjects.humanWithTimestampData());
                    await firstValueFrom(replicationState.error$);

                    assert.deepStrictEqual(
                        await getSettledByOnCancel(
                            onCancel => replicationState.awaitInSync(onCancel),
                            () => replicationState[stopMethod]()
                        ),
                        CANCELED_AFTER_INITIAL
                    );
                    assert.deepStrictEqual(
                        await getSettledByOnCancel(onCancel => replicationState.awaitInSync(onCancel)),
                        CANCELED_AFTER_INITIAL
                    );

                    await localCollection.database.close();
                    await remoteCollection.database.close();
                });
                it('should follow onCancel after ' + stopMethod + '() when the first push never finished', async () => {
                    const { localCollection, remoteCollection } = await getTestCollections({ local: 1, remote: 0 });
                    const replicationState = replicateRxCollection({
                        collection: localCollection,
                        replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                        live: true,
                        retryTime: 50,
                        pull: { handler: getPullHandler(remoteCollection) },
                        push: { handler: () => new Promise<any>(() => { }) }
                    });
                    assert.deepStrictEqual(
                        await getSettledByOnCancel(
                            onCancel => replicationState.awaitInitialReplication(onCancel),
                            async () => {
                                await wait(50);
                                await replicationState[stopMethod]();
                            }
                        ),
                        CANCELED_BEFORE_INITIAL
                    );
                    assert.deepStrictEqual(
                        await getSettledByOnCancel(onCancel => replicationState.awaitInitialReplication(onCancel)),
                        CANCELED_BEFORE_INITIAL
                    );
                    assert.deepStrictEqual(
                        await getSettledByOnCancel(onCancel => replicationState.awaitInSync(onCancel)),
                        CANCELED_BEFORE_INITIAL
                    );

                    await localCollection.database.close();
                    await remoteCollection.database.close();
                });
                it('should follow onCancel after ' + stopMethod + '() when the first pull always fails', async () => {
                    const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 1 });
                    const replicationState = replicateRxCollection({
                        collection: localCollection,
                        replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                        live: true,
                        retryTime: 50,
                        pull: { handler: () => Promise.reject(new Error('pull failed')) },
                        push: { handler: getPushHandler(remoteCollection) }
                    });
                    await firstValueFrom(replicationState.error$);
                    await replicationState[stopMethod]();

                    assert.deepStrictEqual(
                        await getSettledByOnCancel(onCancel => replicationState.awaitInitialReplication(onCancel)),
                        CANCELED_BEFORE_INITIAL
                    );
                    assert.deepStrictEqual(
                        await getSettledByOnCancel(onCancel => replicationState.awaitInSync(onCancel)),
                        CANCELED_BEFORE_INITIAL
                    );

                    await localCollection.database.close();
                    await remoteCollection.database.close();
                });
                it('should follow onCancel after ' + stopMethod + '() when the replication was never started', async () => {
                    const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });
                    const replicationState = replicateRxCollection({
                        collection: localCollection,
                        replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                        live: true,
                        autoStart: false,
                        pull: { handler: getPullHandler(remoteCollection) },
                        push: { handler: getPushHandler(remoteCollection) }
                    });
                    await replicationState[stopMethod]();

                    assert.deepStrictEqual(
                        await getSettledByOnCancel(onCancel => replicationState.awaitInitialReplication(onCancel)),
                        CANCELED_BEFORE_INITIAL
                    );
                    assert.deepStrictEqual(
                        await getSettledByOnCancel(onCancel => replicationState.awaitInSync(onCancel)),
                        CANCELED_BEFORE_INITIAL
                    );

                    await localCollection.database.close();
                    await remoteCollection.database.close();
                });
            });
            (['cancel', 'remove'] as const).forEach(stopMethod => {
                it('should resolve awaitInSync() with every onCancel on a non-live replication that has finished its run, also after ' + stopMethod + '()', async () => {
                    const { localCollection, remoteCollection } = await getTestCollections({ local: 1, remote: 1 });
                    const replicationState = replicateRxCollection({
                        collection: localCollection,
                        replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                        live: false,
                        pull: { handler: getPullHandler(remoteCollection) },
                        push: { handler: getPushHandler(remoteCollection) }
                    });
                    await replicationState.awaitInitialReplication();
                    await waitUntil(() => replicationState.isStopped());

                    assert.deepStrictEqual(
                        await getSettledByOnCancel(onCancel => replicationState.awaitInSync(onCancel)),
                        ALL_RESOLVED
                    );
                    await replicationState[stopMethod]();
                    assert.deepStrictEqual(
                        await getSettledByOnCancel(onCancel => replicationState.awaitInSync(onCancel)),
                        ALL_RESOLVED
                    );

                    await localCollection.database.close();
                    await remoteCollection.database.close();
                });
            });
        });
        describe('.awaitDocumentPushed()', () => {
            it('should resolve after the document was pushed to the master', async () => {
                const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });

                const replicationState = replicateRxCollection({
                    collection: localCollection,
                    replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                    live: true,
                    pull: {
                        handler: getPullHandler(remoteCollection)
                    },
                    push: {
                        handler: getPushHandler(remoteCollection)
                    }
                });
                ensureReplicationHasNoErrors(replicationState);

                const doc = await localCollection.insert(schemaObjects.humanWithTimestampData({
                    id: 'foobar-local'
                }));

                await replicationState.awaitDocumentPushed(doc);

                const remoteDoc = await remoteCollection.findOne('foobar-local').exec();
                assert.ok(remoteDoc, 'document must exist on the remote after awaitDocumentPushed()');

                await localCollection.database.close();
                await remoteCollection.database.close();
            });
            it('should resolve when the insert happened before the replication state was created', async () => {
                const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });

                // insert BEFORE the replication state exists
                const doc = await localCollection.insert(schemaObjects.humanWithTimestampData({
                    id: 'foobar-local'
                }));

                const replicationState = replicateRxCollection({
                    collection: localCollection,
                    replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                    live: true,
                    pull: {
                        handler: getPullHandler(remoteCollection)
                    },
                    push: {
                        handler: getPushHandler(remoteCollection)
                    }
                });
                ensureReplicationHasNoErrors(replicationState);

                await replicationState.awaitDocumentPushed(doc);

                const remoteDoc = await remoteCollection.findOne('foobar-local').exec();
                assert.ok(remoteDoc, 'document must exist on the remote after awaitDocumentPushed()');

                await localCollection.database.close();
                await remoteCollection.database.close();
            });
            it('should resolve immediately if the document was already pushed', async () => {
                const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });

                const replicationState = replicateRxCollection({
                    collection: localCollection,
                    replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                    live: true,
                    pull: {
                        handler: getPullHandler(remoteCollection)
                    },
                    push: {
                        handler: getPushHandler(remoteCollection)
                    }
                });
                ensureReplicationHasNoErrors(replicationState);

                const doc = await localCollection.insert(schemaObjects.humanWithTimestampData({
                    id: 'foobar-local'
                }));
                await replicationState.awaitInSync();

                // must resolve even though the push already happened before.
                await replicationState.awaitDocumentPushed(doc);

                await localCollection.database.close();
                await remoteCollection.database.close();
            });
            it('should not resolve before the document was pushed', async () => {
                const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });

                let continuePush: Function = () => { };
                const pushBlock = new Promise<void>(res => {
                    continuePush = res;
                });

                const replicationState = replicateRxCollection<TestDocType, CheckpointType>({
                    collection: localCollection,
                    replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                    live: true,
                    push: {
                        handler: async (docs) => {
                            await pushBlock;
                            return getPushHandler(remoteCollection)(docs);
                        }
                    }
                });
                ensureReplicationHasNoErrors(replicationState);

                const doc = await localCollection.insert(schemaObjects.humanWithTimestampData({
                    id: 'foobar-local'
                }));

                let resolved = false;
                const pushedPromise = replicationState.awaitDocumentPushed(doc).then(() => {
                    resolved = true;
                });
                await wait(isFastMode() ? 100 : 400);
                assert.strictEqual(resolved, false);

                /**
                 * Each call reads the assumed master state on its own,
                 * so the order in which two calls resolve is not defined.
                 * Both calls must resolve after the push.
                 */
                continuePush();
                await replicationState.awaitDocumentPushed(doc);
                await pushedPromise;
                assert.strictEqual(resolved, true);

                await localCollection.database.close();
                await remoteCollection.database.close();
            });
            it('should resolve when the push modifier renames the primary key', async () => {
                const localCollection = await humansCollection.createHumanWithTimestamp(0, randomToken(10), false);
                const masterDocs = new Map<string, unknown>();
                const replicationState = replicateRxCollection<TestDocType, CheckpointType>({
                    collection: localCollection,
                    replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                    live: true,
                    push: {
                        modifier: (docData) => {
                            const { id, ...rest } = docData;
                            return { _id: id, ...rest };
                        },
                        handler: (rows) => {
                            rows.forEach(row => {
                                masterDocs.set(Reflect.get(row.newDocumentState, '_id'), row.newDocumentState);
                            });
                            return Promise.resolve([]);
                        }
                    }
                });
                ensureReplicationHasNoErrors(replicationState);
                const sentDocs: WithDeleted<TestDocType>[] = [];
                replicationState.sent$.subscribe(d => sentDocs.push(d));
                await replicationState.awaitInitialReplication();

                await replicationState.pause();
                const doc = await localCollection.insert(schemaObjects.humanWithTimestampData({
                    id: 'foobar-local'
                }));
                const pushedPromise = replicationState.awaitDocumentPushed(doc);
                await replicationState.start();

                await pushedPromise;
                assert.ok(masterDocs.has('foobar-local'));
                assert.deepStrictEqual(sentDocs.map(d => d.id), ['foobar-local']);

                await localCollection.database.close();
            });
            it('should resolve after a push conflict was resolved', async () => {
                /**
                 * Use a conflict handler that keeps the local state
                 * so that the resolved document gets pushed to the master
                 * after the conflict was resolved.
                 */
                const conflictHandler: RxConflictHandler<TestDocType> = {
                    isEqual: defaultConflictHandler.isEqual,
                    resolve: (i) => Promise.resolve(i.newDocumentState)
                };
                const localCollection = await humansCollection.createHumanWithTimestamp(
                    0,
                    randomToken(10),
                    false,
                    undefined,
                    conflictHandler
                );

                // the master already has a different state -> the first push must conflict
                const masterDocs = new Map<string, WithDeleted<TestDocType>>();
                masterDocs.set('conflict-doc', Object.assign(
                    schemaObjects.humanWithTimestampData({
                        id: 'conflict-doc',
                        name: 'remote-name'
                    }),
                    { _deleted: false }
                ));

                let hadConflict = false;
                const replicationState = replicateRxCollection<TestDocType, CheckpointType>({
                    collection: localCollection,
                    replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                    live: true,
                    push: {
                        handler: async (rows) => {
                            // short sleep to simulate network latency
                            await wait(10);
                            const conflicts: WithDeleted<TestDocType>[] = [];
                            rows.forEach(row => {
                                const currentMasterDoc = masterDocs.get(row.newDocumentState.id);
                                if (
                                    currentMasterDoc &&
                                    (
                                        !row.assumedMasterState ||
                                        !conflictHandler.isEqual(currentMasterDoc, row.assumedMasterState, 'push-handler')
                                    )
                                ) {
                                    hadConflict = true;
                                    conflicts.push(currentMasterDoc);
                                } else {
                                    masterDocs.set(row.newDocumentState.id, row.newDocumentState);
                                }
                            });
                            return conflicts;
                        }
                    }
                });
                ensureReplicationHasNoErrors(replicationState);

                const doc = await localCollection.insert(schemaObjects.humanWithTimestampData({
                    id: 'conflict-doc',
                    name: 'local-name'
                }));

                await replicationState.awaitDocumentPushed(doc);

                assert.strictEqual(hadConflict, true, 'the first push must have returned a conflict');
                const masterDoc = ensureNotFalsy(masterDocs.get('conflict-doc'));
                assert.strictEqual(masterDoc.name, 'local-name', 'the resolved state must exist on the master');

                await localCollection.database.close();
            });
            it('should not resolve when only an older state of the document was pushed', async () => {
                const localCollection = await humansCollection.createHumanWithTimestamp(0, randomToken(10), false);
                const masterDocs = new Map<string, WithDeleted<TestDocType>>();

                let firstPushStarted: Function = () => { };
                const firstPushStartedPromise = new Promise<void>(res => {
                    firstPushStarted = res;
                });
                let continueFirstPush: Function = () => { };
                const firstPushBlock = new Promise<void>(res => {
                    continueFirstPush = res;
                });

                let pushCalls = 0;
                let failedPushCalls = 0;
                let masterIsOffline = false;
                const replicationState = replicateRxCollection<TestDocType, CheckpointType>({
                    collection: localCollection,
                    replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                    live: true,
                    retryTime: 20,
                    push: {
                        handler: async (rows) => {
                            pushCalls = pushCalls + 1;
                            if (pushCalls === 1) {
                                // the first push is in flight until the test continues it
                                firstPushStarted();
                                await firstPushBlock;
                            } else if (masterIsOffline) {
                                failedPushCalls = failedPushCalls + 1;
                                throw new Error('master is offline');
                            }
                            rows.forEach(row => {
                                masterDocs.set(row.newDocumentState.id, row.newDocumentState);
                            });
                            return [];
                        }
                    }
                });

                const firstDocState = await localCollection.insert(schemaObjects.humanWithTimestampData({
                    id: 'foobar-local',
                    name: 'v1'
                }));
                await firstPushStartedPromise;

                // write a newer state while the push of the first state is in flight
                const secondDocState = await firstDocState.incrementalPatch({ name: 'v2' });
                masterIsOffline = true;

                let resolved = false;
                const pushedPromise = replicationState.awaitDocumentPushed(secondDocState).then(() => {
                    resolved = true;
                });

                continueFirstPush();
                await waitUntil(() => failedPushCalls > 1);
                await wait(isFastMode() ? 50 : 200);

                assert.strictEqual(ensureNotFalsy(masterDocs.get('foobar-local')).name, 'v1');
                assert.strictEqual(resolved, false, 'must not resolve while the master only has the older state');

                masterIsOffline = false;
                await pushedPromise;
                assert.strictEqual(ensureNotFalsy(masterDocs.get('foobar-local')).name, 'v2');

                await localCollection.database.close();
            });
            it('should throw if the replication has no push handler', async () => {
                const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });

                const replicationState = replicateRxCollection({
                    collection: localCollection,
                    replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                    live: true,
                    pull: {
                        handler: getPullHandler(remoteCollection)
                    }
                });
                ensureReplicationHasNoErrors(replicationState);

                const doc = await localCollection.insert(schemaObjects.humanWithTimestampData({
                    id: 'foobar-local'
                }));

                let thrown = false;
                try {
                    await replicationState.awaitDocumentPushed(doc);
                } catch (err) {
                    thrown = true;
                    assert.ok((err as RxError).code === 'RC_PUSH_AWAIT');
                }
                assert.ok(thrown, 'awaitDocumentPushed() must throw without a push handler');

                await localCollection.database.close();
                await remoteCollection.database.close();
            });
        });
        it('should clean up the replication meta storage when the get collection gets removed', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: isFastMode() ? 2 : 5, remote: isFastMode() ? 2 : 5 });
            const localDbName = localCollection.database.name;

            const replicationState1 = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: getPullHandler(remoteCollection)
                },
                push: {
                    handler: getPushHandler(remoteCollection)
                }
            });
            ensureReplicationHasNoErrors(replicationState1);
            await replicationState1.awaitInitialReplication();

            async function docsInMeta(repState: typeof replicationState1): Promise<number> {
                const metaInstance = ensureNotFalsy(repState.metaInstance);
                const prepared = prepareQuery(
                    metaInstance.schema,
                    normalizeMangoQuery(
                        metaInstance.schema,
                        {}
                    )
                );
                const result = await metaInstance.query(prepared);
                return result.documents.length;
            }

            await localCollection.remove();
            await localCollection.database.close();

            const localCollection2 = await humansCollection.createHumanWithTimestamp(0, localDbName, false);

            let continueReplication: Function | null = undefined as any;
            const continues = new Promise(res => {
                continueReplication = res;
            });

            const replicationState2 = replicateRxCollection({
                collection: localCollection2,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: async (chkpt, bSize) => {
                        await continues;
                        return getPullHandler(remoteCollection)(chkpt, bSize);
                    }
                },
                push: {
                    handler: async (docs) => {
                        await continues;
                        return getPushHandler(remoteCollection)(docs);
                    }
                },
                autoStart: false
            });
            ensureReplicationHasNoErrors(replicationState2);

            await replicationState2.start();
            const docsInMetaAfter = await docsInMeta(replicationState2);

            /**
             * Because in the localCollection2 we do not insert any documents,
             * there must be less documents in the meta collection
             * because it only contains the checkpoints.
             */
            assert.strictEqual(docsInMetaAfter, 0);
            ensureNotFalsy(continueReplication)();

            /**
             * the re-created collection should have re-run the replication
             * and contain all documents from the remove.
             */
            await replicationState2.awaitInitialReplication();
            const localDocs = await localCollection2.find().exec();
            const remoteDocs = await remoteCollection.find().exec();

            assert.deepStrictEqual(
                localDocs.map(d => d.toJSON()),
                remoteDocs.map(d => d.toJSON())
            );

            localCollection2.database.close();
            remoteCollection.database.close();
        });
        it('should respect the initial push checkpoint', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });

            let lastLocalCheckpoint: any;
            localCollection.checkpoint$.subscribe(checkpoint => lastLocalCheckpoint = checkpoint);
            await localCollection.insert(schemaObjects.humanWithTimestampData());
            assert.ok(lastLocalCheckpoint, 'must have last local checkpoint');
            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: getPullHandler(remoteCollection)
                },
                push: {
                    handler: getPushHandler(remoteCollection),
                    initialCheckpoint: lastLocalCheckpoint
                }
            });


            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();

            const lastCheckpoint = await getLastCheckpointDoc(ensureNotFalsy(replicationState.internalReplicationState), 'up');
            assert.ok(lastCheckpoint);

            const remoteDocs = await remoteCollection.find().exec();
            assert.deepEqual(remoteDocs.length, 0, 'must not have remote docs');

            localCollection.database.close();
            remoteCollection.database.close();
        });
        it('should respect the initial pull checkpoint', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });

            let lastRemoteCheckpoint: any;
            remoteCollection.checkpoint$.subscribe(checkpoint => lastRemoteCheckpoint = checkpoint);
            await remoteCollection.insert(schemaObjects.humanWithTimestampData());

            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: getPullHandler(remoteCollection),
                    initialCheckpoint: lastRemoteCheckpoint
                },
                push: {
                    handler: getPushHandler(remoteCollection),
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();

            const localDocs = await localCollection.find().exec();
            assert.deepEqual(localDocs.length, 0);

            localCollection.database.close();
            remoteCollection.database.close();
        });
    });
    describe('RxReplicationState.remove()', () => {
        it('should remove the replication state and start the replication from scratch', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 1, remote: 1 });
            const calledCheckpoints: any[] = [];
            const startReplication = async () => {
                const replicationState = replicateRxCollection({
                    collection: localCollection,
                    replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                    live: true,
                    pull: {
                        handler: (checkpoint, batchSize) => {
                            calledCheckpoints.push(checkpoint);
                            return getPullHandler(remoteCollection)(checkpoint, batchSize);
                        },
                    },
                    push: {
                        handler: getPushHandler(remoteCollection),
                    }
                });
                await replicationState.awaitInSync();
                return replicationState;
            };
            const currentReplicationState = await startReplication();
            await currentReplicationState.remove();

            await startReplication();

            assert.deepStrictEqual(calledCheckpoints, [undefined, undefined]);

            localCollection.database.close();
            remoteCollection.database.close();
        });
        it('should not crash when calling remove directly after start (without await)', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 1, remote: 1 });
            const calledCheckpoints: any[] = [];
            const startReplication = () => {
                const replicationState = replicateRxCollection({
                    collection: localCollection,
                    replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                    autoStart: false,
                    live: true,
                    pull: {
                        handler: (checkpoint, batchSize) => {
                            calledCheckpoints.push(checkpoint);
                            return getPullHandler(remoteCollection)(checkpoint, batchSize);
                        },
                    },
                    push: {
                        handler: getPushHandler(remoteCollection),
                    }
                });
                return replicationState;
            };

            const currentReplicationState = await startReplication();
            currentReplicationState.start();
            await currentReplicationState.remove();

            localCollection.database.close();
            remoteCollection.database.close();
        });
        it('should not crash when calling remove directly after start (with await)', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 1, remote: 1 });
            const calledCheckpoints: any[] = [];
            const startReplication = () => {
                const replicationState = replicateRxCollection({
                    collection: localCollection,
                    replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                    autoStart: false,
                    live: true,
                    pull: {
                        handler: (checkpoint, batchSize) => {
                            calledCheckpoints.push(checkpoint);
                            return getPullHandler(remoteCollection)(checkpoint, batchSize);
                        },
                    },
                    push: {
                        handler: getPushHandler(remoteCollection),
                    }
                });
                return replicationState;
            };
            const currentReplicationState = await startReplication();
            await currentReplicationState.start();
            await currentReplicationState.remove();

            localCollection.database.close();
            remoteCollection.database.close();
        });
        it('should not crash when calling remove() without ever calling start()', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });
            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                autoStart: false,
                live: true,
                pull: {
                    handler: getPullHandler(remoteCollection),
                },
                push: {
                    handler: getPushHandler(remoteCollection),
                }
            });
            // remove() without ever calling start() should not throw
            await replicationState.remove();

            localCollection.database.close();
            remoteCollection.database.close();
        });
        it('remove() on a non-started replication should clear meta data from a previous run', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 1, remote: 1 });
            const calledCheckpoints: any[] = [];
            const makeReplication = (autoStart: boolean) => {
                return replicateRxCollection({
                    collection: localCollection,
                    replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                    autoStart,
                    live: true,
                    pull: {
                        handler: (checkpoint, batchSize) => {
                            calledCheckpoints.push(checkpoint);
                            return getPullHandler(remoteCollection)(checkpoint, batchSize);
                        },
                    },
                    push: {
                        handler: getPushHandler(remoteCollection),
                    }
                });
            };

            // 1. Start a replication, sync data, then cancel it (leaves meta data behind)
            const rep1 = makeReplication(true);
            await rep1.awaitInSync();
            await rep1.cancel();

            // The first call should have used checkpoint=undefined (fresh start)
            assert.strictEqual(calledCheckpoints[0], undefined);

            // 2. Create a non-started replication with same identifier and call remove()
            //    This should delete the leftover meta data
            const rep2 = makeReplication(false);
            await rep2.remove();

            // 3. Start yet another replication; it should start fresh (checkpoint undefined)
            calledCheckpoints.length = 0;
            const rep3 = makeReplication(true);
            await rep3.awaitInSync();

            assert.strictEqual(calledCheckpoints[0], undefined);

            await rep3.cancel();
            localCollection.database.close();
            remoteCollection.database.close();
        });
        it('remove() after cancel() should resolve and delete the meta data', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 1, remote: 1 });
            const calledCheckpoints: any[] = [];
            const startReplication = async () => {
                const replicationState = replicateRxCollection({
                    collection: localCollection,
                    replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                    live: true,
                    pull: {
                        handler: (checkpoint, batchSize) => {
                            calledCheckpoints.push(checkpoint);
                            return getPullHandler(remoteCollection)(checkpoint, batchSize);
                        },
                    },
                    push: {
                        handler: getPushHandler(remoteCollection),
                    }
                });
                await replicationState.awaitInSync();
                return replicationState;
            };
            const firstReplicationState = await startReplication();
            await firstReplicationState.cancel();
            await firstReplicationState.remove();

            const secondReplicationState = await startReplication();

            // both runs must have started without a checkpoint
            assert.deepStrictEqual(calledCheckpoints, [undefined, undefined]);

            await secondReplicationState.cancel();
            localCollection.database.close();
            remoteCollection.database.close();
        });
        it('should remove replication state from REPLICATION_STATE_BY_COLLECTION on cancel()', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });
            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: getPullHandler(remoteCollection),
                },
                push: {
                    handler: getPushHandler(remoteCollection),
                }
            });
            await replicationState.awaitInitialReplication();

            const statesBefore = REPLICATION_STATE_BY_COLLECTION.get(localCollection);
            assert.ok(statesBefore);
            assert.ok(statesBefore.includes(replicationState));

            await replicationState.cancel();

            const statesAfter = REPLICATION_STATE_BY_COLLECTION.get(localCollection);
            assert.ok(!statesAfter || !statesAfter.includes(replicationState));

            localCollection.database.close();
            remoteCollection.database.close();
        });
        it('should remove replication state from REPLICATION_STATE_BY_COLLECTION on remove()', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });
            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: getPullHandler(remoteCollection),
                },
                push: {
                    handler: getPushHandler(remoteCollection),
                }
            });
            await replicationState.awaitInitialReplication();

            const statesBefore = REPLICATION_STATE_BY_COLLECTION.get(localCollection);
            assert.ok(statesBefore);
            assert.ok(statesBefore.includes(replicationState));

            await replicationState.remove();

            const statesAfter = REPLICATION_STATE_BY_COLLECTION.get(localCollection);
            assert.ok(!statesAfter || !statesAfter.includes(replicationState));

            localCollection.database.close();
            remoteCollection.database.close();
        });
    });
    describe('attachment replication', () => {
        if (!config.storage.hasAttachments) {
            return;
        }
        /**
         * Here we use a RxDatabase insteaf of the plain RxStorageInstance.
         * This makes handling attachment easier
         */

        // Deno's structuredClone() silently destroys Blob data, returning {}. https://github.com/denoland/deno/issues/12067#issuecomment-1975001079
        // fake-indexeddb (used by dexie in non-browser envs) relies on
        // structuredClone, so Blob attachment roundtrips are broken in Deno+dexie.
        // These tests pass fine on Node and Bun, which is sufficient coverage.
        if (isDeno && config.storage.name === 'dexie') {
            return;
        }

        it('attachments replication: up and down with streaming', async () => {
            const localCollection = await humansCollection.createAttachments(3);
            const remoteCollection = await humansCollection.createAttachments(3);

            const localDocs = await localCollection.find().exec();
            const remoteDocs = await remoteCollection.find().exec();

            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: getPullHandler(remoteCollection),
                    stream$: getPullStream(remoteCollection)
                },
                push: {
                    handler: getPushHandler(remoteCollection),
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();

            function getRandomAttachment(
                id = randomToken(10),
                size = 20
            ): RxAttachmentCreator {
                const attachmentData = randomToken(size);
                const dataBlob = createBlob(attachmentData, 'text/plain');
                return {
                    id,
                    data: dataBlob,
                    type: 'text/plain'
                };
            }

            await replicationState.awaitInitialReplication();
            await ensureEqualState(localCollection, remoteCollection, 'first sync');

            // add attachments
            await remoteDocs[0].getLatest().putAttachment(getRandomAttachment('master1'));
            await localDocs[0].getLatest().putAttachment(getRandomAttachment('fork1'));

            await Promise.all([
                remoteDocs[1].getLatest().putAttachment(getRandomAttachment()),
                remoteDocs[2].getLatest().putAttachment(getRandomAttachment()),
                localDocs[1].getLatest().putAttachment(getRandomAttachment()),
                localDocs[2].getLatest().putAttachment(getRandomAttachment())
            ]);

            await replicationState.reSync();
            await replicationState.awaitInSync();
            await requestIdlePromise();
            await ensureEqualState(localCollection, remoteCollection, 'after adding');

            // add more attachments to docs that already have attachments
            await remoteDocs[0].getLatest().putAttachment(getRandomAttachment('master2'));
            await localDocs[0].getLatest().putAttachment(getRandomAttachment('fork2'));

            await replicationState.reSync();
            await replicationState.awaitInSync();
            await ensureEqualState(localCollection, remoteCollection, 'after add more');

            // overwrite attachments
            await remoteDocs[0].getLatest().putAttachment(getRandomAttachment('master1', 5));
            await localDocs[0].getLatest().putAttachment(getRandomAttachment('fork1', 5));

            await replicationState.reSync();
            await replicationState.awaitInSync();
            await ensureEqualState(localCollection, remoteCollection, 'after overwrite');


            /**
             * The meta instance should not contain attachments data
             */
            const metaStorage = ensureNotFalsy(replicationState.metaInstance);
            const preparedQuery = prepareQuery(
                metaStorage.schema,
                normalizeMangoQuery(
                    metaStorage.schema,
                    {}
                )
            );
            const result = await metaStorage.query(preparedQuery);
            const metaDocs = result.documents;
            metaDocs.forEach(doc => {
                if (doc.isCheckpoint !== '1' && doc.docData._attachments) {
                    Object.values(doc.docData._attachments).forEach((attachment) => {
                        if ((attachment as RxAttachmentCreator).data) {
                            throw new Error('meta doc contains attachment data');
                        }
                    });
                }
            });

            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('should take the master state with its attachments after a push conflict', async () => {
            const localCollection = await humansCollection.createAttachments(0);
            const remoteCollection = await humansCollection.createAttachments(0);

            const docData = schemaObjects.humanData('push-conflict-doc');
            const remoteDoc = await remoteCollection.insert(Object.assign({}, docData, { firstName: 'master' }));
            await remoteDoc.putAttachment({
                id: 'master.txt',
                data: createBlob('master data', 'text/plain'),
                type: 'text/plain'
            });
            await localCollection.insert(Object.assign({}, docData, { firstName: 'fork' }));

            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                push: {
                    handler: getPushHandler(remoteCollection),
                }
            });
            const errors: (RxError | RxTypeError)[] = [];
            replicationState.error$.subscribe(err => errors.push(err));
            await replicationState.awaitInSync();

            assert.deepStrictEqual(errors.map(err => err.message), []);
            const localDoc = await localCollection.findOne('push-conflict-doc').exec(true);
            assert.strictEqual(localDoc.firstName, 'master');
            const attachment = ensureNotFalsy(localDoc.getAttachment('master.txt'));
            assert.strictEqual(await attachment.getStringData(), 'master data');
            await ensureEqualState(localCollection, remoteCollection, 'after push conflict');

            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('should take the deleted master state after a push conflict on a document with attachments', async () => {
            const localCollection = await humansCollection.createAttachments(0);
            const remoteCollection = await humansCollection.createAttachments(0);

            const localDoc = await localCollection.insert(schemaObjects.humanData('push-conflict-deleted-doc'));
            await localDoc.putAttachment({
                id: 'fork.txt',
                data: createBlob('fork data', 'text/plain'),
                type: 'text/plain'
            });

            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                retryTime: 50,
                push: {
                    handler: getPushHandler(remoteCollection),
                }
            });
            const errors: (RxError | RxTypeError)[] = [];
            replicationState.error$.subscribe(err => errors.push(err));
            await replicationState.awaitInSync();

            const remoteDoc = await remoteCollection.findOne('push-conflict-deleted-doc').exec(true);
            assert.strictEqual(await ensureNotFalsy(remoteDoc.getAttachment('fork.txt')).getStringData(), 'fork data');
            await remoteDoc.remove();

            await localDoc.getLatest().incrementalPatch({ firstName: 'fork change' });
            await Promise.race([
                replicationState.awaitInSync(),
                firstValueFrom(replicationState.error$)
            ]);

            assert.deepStrictEqual(errors.map(err => err.code), []);
            const localDocAfter = await localCollection.findOne('push-conflict-deleted-doc').exec();
            assert.strictEqual(localDocAfter, null);

            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('should pull the deletion of a document with attachments', async () => {
            const localCollection = await humansCollection.createAttachments(0);
            const remoteCollection = await humansCollection.createAttachments(0);

            const remoteDoc = await remoteCollection.insert(schemaObjects.humanData('pull-deleted-doc'));
            await remoteDoc.putAttachment({
                id: 'master.txt',
                data: createBlob('master data', 'text/plain'),
                type: 'text/plain'
            });

            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: getPullHandler(remoteCollection),
                    stream$: getPullStream(remoteCollection)
                }
            });
            const errors: (RxError | RxTypeError)[] = [];
            replicationState.error$.subscribe(err => errors.push(err));
            await replicationState.awaitInSync();
            const localDoc = await localCollection.findOne('pull-deleted-doc').exec(true);
            assert.strictEqual(await ensureNotFalsy(localDoc.getAttachment('master.txt')).getStringData(), 'master data');

            await remoteDoc.getLatest().remove();
            await waitUntil(async () => {
                const doc = await localCollection.findOne('pull-deleted-doc').exec();
                return !doc || errors.length > 0;
            });
            assert.deepStrictEqual(errors.map(err => err.message), []);

            await replicationState.cancel();
            const replicationState2 = replicateRxCollection({
                collection: await humansCollection.createAttachments(0),
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: false,
                pull: {
                    handler: getPullHandler(remoteCollection)
                }
            });
            const errors2: (RxError | RxTypeError)[] = [];
            replicationState2.error$.subscribe(err => errors2.push(err));
            await replicationState2.awaitInitialReplication();
            assert.deepStrictEqual(errors2.map(err => err.message), []);

            await replicationState2.collection.database.close();
            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('should push a local change of a pulled document that had no _attachments', async () => {
            const collection = await humansCollection.createAttachments(0);
            const masterDoc = Object.assign(schemaObjects.humanData('alice'), { _deleted: false });
            const pushed: any[] = [];
            const errors: (RxError | RxTypeError)[] = [];
            const replicationState = replicateRxCollection<any, any>({
                collection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: (checkpoint: any) => Promise.resolve(
                        checkpoint ?
                            { documents: [], checkpoint } :
                            { documents: [masterDoc], checkpoint: { done: true } }
                    )
                },
                push: {
                    handler: rows => {
                        pushed.push(...rows);
                        return Promise.resolve([]);
                    }
                }
            });
            replicationState.error$.subscribe(err => errors.push(err));
            await replicationState.awaitInitialReplication();

            const doc = await collection.findOne('alice').exec(true);
            await doc.incrementalPatch({ age: 99 });
            await waitUntil(() => pushed.length > 0 || errors.length > 0);

            assert.deepStrictEqual(errors.map(err => err.code), []);
            assert.strictEqual(pushed[0].newDocumentState.age, 99);
            assert.strictEqual(pushed[0].assumedMasterState.passportId, 'alice');

            await collection.database.close();
        });
        it('should push the attachment data of a pulled document that had no _attachments', async () => {
            const collection = await humansCollection.createAttachments(0);
            const masterDoc = Object.assign(schemaObjects.humanData('alice'), { _deleted: false });
            const pushed: any[] = [];
            const errors: (RxError | RxTypeError)[] = [];
            const replicationState = replicateRxCollection<any, any>({
                collection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: (checkpoint: any) => Promise.resolve(
                        checkpoint ?
                            { documents: [], checkpoint } :
                            { documents: [masterDoc], checkpoint: { done: true } }
                    )
                },
                push: {
                    handler: rows => {
                        pushed.push(...rows);
                        return Promise.resolve([]);
                    }
                }
            });
            replicationState.error$.subscribe(err => errors.push(err));
            await replicationState.awaitInitialReplication();

            const doc = await collection.findOne('alice').exec(true);
            await doc.putAttachment({
                id: 'a.txt',
                data: createBlob('foobar', 'text/plain'),
                type: 'text/plain'
            });
            await waitUntil(() => pushed.length > 0 || errors.length > 0);

            assert.deepStrictEqual(errors.map(err => err.code), []);
            const pushedAttachment = pushed[0].newDocumentState._attachments['a.txt'];
            assert.ok(pushedAttachment.data);
            assert.strictEqual(await blobToString(pushedAttachment.data), 'foobar');

            await collection.database.close();
        });
        it('should push the attachment data of a document that was deleted and inserted again', async () => {
            const localCollection = await humansCollection.createAttachments(0);
            const remoteCollection = await humansCollection.createAttachments(0);

            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                push: {
                    handler: getPushHandler(remoteCollection),
                }
            });
            const errors: (RxError | RxTypeError)[] = [];
            replicationState.error$.subscribe(err => errors.push(err));

            const docData = schemaObjects.humanData('push-reinsert-doc');
            const attachment = () => ({
                id: 'fork.txt',
                data: createBlob('fork data', 'text/plain'),
                type: 'text/plain'
            });
            const localDoc = await localCollection.insert(docData);
            await localDoc.putAttachment(attachment());
            await replicationState.awaitInSync();
            await localDoc.getLatest().remove();
            await replicationState.awaitInSync();

            await replicationState.pause();
            const localDoc2 = await localCollection.insert(docData);
            await localDoc2.putAttachment(attachment());
            await replicationState.start();
            await replicationState.awaitInSync();

            assert.deepStrictEqual(errors.map(err => err.message), []);
            const remoteDoc = await remoteCollection.findOne('push-reinsert-doc').exec(true);
            assert.strictEqual(await ensureNotFalsy(remoteDoc.getAttachment('fork.txt')).getStringData(), 'fork data');

            await localCollection.database.close();
            await remoteCollection.database.close();
        });
    });
    describe('start/pause/restart', () => {
        it('should reject start() with the error from _start()', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });
            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: false,
                autoStart: false,
                pull: {
                    handler: getPullHandler(remoteCollection)
                }
            });
            const originalStart = replicationState._start.bind(replicationState);
            const startError = new Error('start failed');
            replicationState._start = () => Promise.reject(startError);

            await assert.rejects(replicationState.start(), err => err === startError);

            replicationState._start = originalStart;
            await replicationState.start();
            await replicationState.awaitInitialReplication();

            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('should throw when start() is called after cancel()', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });
            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: getPullHandler(remoteCollection)
                },
                push: {
                    handler: getPushHandler(remoteCollection)
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();

            await replicationState.cancel();
            assert.ok(replicationState.isStopped());

            await assert.rejects(
                replicationState.start(),
                (err: RxError) => err.code === 'RC_START_CANCELED'
            );
            assert.ok(replicationState.isStopped());

            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('should throw when start() is called after cancel() on a replication that was never started', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });
            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                autoStart: false,
                pull: {
                    handler: getPullHandler(remoteCollection)
                }
            });
            ensureReplicationHasNoErrors(replicationState);

            await replicationState.cancel();
            await assert.rejects(
                replicationState.start(),
                (err: RxError) => err.code === 'RC_START_CANCELED'
            );

            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('should throw when start() is called after remove()', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });
            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: getPullHandler(remoteCollection)
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();

            await replicationState.remove();
            await assert.rejects(
                replicationState.start(),
                (err: RxError) => err.code === 'RC_START_CANCELED'
            );

            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('should not throw when the collection is closed while waiting for leadership', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });
            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: getPullHandler(remoteCollection)
                }
            });
            const errors: any[] = [];
            replicationState.error$.subscribe(err => errors.push(err));
            await localCollection.database.close();
            await wait(isFastMode() ? 10 : 50);
            assert.ok(replicationState.isStopped());
            assert.deepStrictEqual(errors, []);
            await remoteCollection.database.close();
        });
        it('should sync again after pause->restart', async () => {
            const startDocsAmount = 2;
            const { localCollection, remoteCollection } = await getTestCollections({ local: startDocsAmount, remote: startDocsAmount });
            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: getPullHandler(remoteCollection)
                },
                push: {
                    handler: getPushHandler(remoteCollection)
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();
            await replicationState.awaitInSync();

            await replicationState.pause();

            const insertAfterPauseId = 'insert after pause';
            await localCollection.insert(schemaObjects.humanWithTimestampData({ id: insertAfterPauseId + '-local' }));

            // should not have been synced
            await wait(isFastMode() ? 10 : 50);
            let remoteDocs = await remoteCollection.find().exec();
            assert.deepEqual(remoteDocs.length, startDocsAmount * 2);

            // restart after local write
            await replicationState.start();
            await replicationState.awaitInSync();
            remoteDocs = await remoteCollection.find().exec();
            assert.deepEqual(remoteDocs.length, (startDocsAmount * 2) + 1);

            // restart after remote write
            await replicationState.pause();
            await remoteCollection.insert(schemaObjects.humanWithTimestampData({ id: insertAfterPauseId + '-remote' }));
            await wait(isFastMode() ? 10 : 50);
            let localDocs = await localCollection.find().exec();
            assert.deepEqual(localDocs.length, (startDocsAmount * 2) + 1);
            await replicationState.start();
            await replicationState.awaitInSync();
            localDocs = await localCollection.find().exec();
            assert.deepEqual(localDocs.length, (startDocsAmount * 2) + 2);

            localCollection.database.close();
            remoteCollection.database.close();
        });
        it('should not skip documents when paused during the initial pull while a pull.stream$ event came in', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });
            type ServerDoc = {
                seq: number;
                doc: WithDeleted<TestDocType>;
            };
            const server: ServerDoc[] = new Array(8).fill(0).map((_v, idx) => ({
                seq: idx + 1,
                doc: Object.assign(
                    schemaObjects.humanWithTimestampData({ id: 'server-doc-' + idx }),
                    { _deleted: false }
                )
            }));
            const stream$ = new Subject<RxReplicationPullStreamItem<TestDocType, { seq: number; }>>();

            let pullCalls = 0;
            let releaseFirstPull: () => void = () => { };
            const firstPullGate = new Promise<void>(res => releaseFirstPull = res);
            const replicationState = replicateRxCollection<TestDocType, { seq: number; }>({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    batchSize: 3,
                    handler: async (checkpoint, batchSize) => {
                        pullCalls = pullCalls + 1;
                        if (pullCalls === 1) {
                            await firstPullGate;
                        }
                        const lastSeq = checkpoint ? checkpoint.seq : 0;
                        const rows = server
                            .filter(row => row.seq > lastSeq)
                            .sort((a, b) => a.seq - b.seq)
                            .slice(0, batchSize);
                        const lastRow = lastOfArray(rows);
                        return {
                            documents: rows.map(row => row.doc),
                            checkpoint: lastRow ? { seq: lastRow.seq } : { seq: lastSeq }
                        };
                    },
                    stream$: stream$.asObservable()
                }
            });
            ensureReplicationHasNoErrors(replicationState);

            // the first pull handler call of the initial sync is in flight
            await waitUntil(() => pullCalls === 1);

            // the server changes a document and emits it on the stream
            const changedDoc = Object.assign({}, server[1].doc, { name: 'changed-on-server' });
            server[1] = { seq: 9, doc: changedDoc };
            stream$.next({
                documents: [changedDoc],
                checkpoint: { seq: 9 }
            });

            await replicationState.pause();
            releaseFirstPull();
            await replicationState.awaitInSync();

            await replicationState.start();
            await replicationState.awaitInSync();

            const localDocs = await localCollection.find({ sort: [{ id: 'asc' }] }).exec();
            assert.deepStrictEqual(
                localDocs.map(d => d.primary),
                server.map(row => row.doc.id).sort()
            );
            assert.strictEqual(
                ensureNotFalsy(localDocs.find(d => d.primary === changedDoc.id)).name,
                'changed-on-server'
            );

            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('should push all batches when paused and restarted while a multi-batch push is in flight', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });
            const realPushHandler = getPushHandler(remoteCollection);

            /**
             * The first push call fails once so that its batch waits in the retry.
             * The second push call is held open until the test releases it.
             */
            let pushCalls = 0;
            let secondCallStarted: () => void = () => { };
            const secondCallStartedPromise = new Promise<void>(res => secondCallStarted = res);
            let releaseSecondCall: () => void = () => { };
            const releaseSecondCallPromise = new Promise<void>(res => releaseSecondCall = res);
            const pushHandler: typeof realPushHandler = async (rows) => {
                pushCalls = pushCalls + 1;
                if (pushCalls === 1) {
                    throw new Error('simulated network error');
                }
                if (pushCalls === 2) {
                    secondCallStarted();
                    await releaseSecondCallPromise;
                }
                return realPushHandler(rows);
            };

            const retryTime = 50;
            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                retryTime,
                push: {
                    batchSize: 2,
                    handler: pushHandler
                }
            });
            await replicationState.awaitInitialReplication();
            await replicationState.awaitInSync();

            const firstError = firstValueFrom(replicationState.error$);
            await localCollection.bulkInsert(
                new Array(4)
                    .fill(0)
                    .map((_v, idx) => schemaObjects.humanWithTimestampData({ id: 'multi-batch-' + idx }))
            );
            await firstError;
            await secondCallStartedPromise;

            // pause while one batch waits in the retry and the other batch is in flight
            await replicationState.pause();
            await wait(retryTime * 4);

            // restart before the in-flight batch has finished
            await replicationState.start();
            releaseSecondCall();
            await replicationState.awaitInSync();

            const remoteDocs = await remoteCollection.find().exec();
            assert.deepStrictEqual(
                remoteDocs.map(d => d.primary).sort(),
                ['multi-batch-0', 'multi-batch-1', 'multi-batch-2', 'multi-batch-3']
            );

            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('should apply the pull.stream$ event of a document that was pushed by the restart', async () => {
            type ServerCheckpoint = { id: string; updatedAt: number; };
            const collection = await humansCollection.createHumanWithTimestamp(0, undefined, false);
            const server = new Map<string, WithDeleted<TestDocType>>();
            let serverClock = 1000;
            const pullStream$ = new Subject<RxReplicationPullStreamItem<TestDocType, ServerCheckpoint>>();
            const otherClientDoc: WithDeleted<TestDocType> = Object.assign(
                schemaObjects.humanWithTimestampData({ id: 'other-client-doc' }),
                { _deleted: false }
            );
            const otherClientDocIsLocal = firstValueFrom(
                collection.findOne(otherClientDoc.id).$.pipe(filter(doc => !!doc))
            );

            const replicationState = replicateRxCollection<TestDocType, ServerCheckpoint>({
                collection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    stream$: pullStream$.asObservable(),
                    handler: (checkpoint, batchSize) => {
                        const minUpdatedAt = checkpoint ? checkpoint.updatedAt : 0;
                        const documents = Array.from(server.values())
                            .filter(doc => doc.updatedAt > minUpdatedAt)
                            .sort((a, b) => a.updatedAt - b.updatedAt)
                            .slice(0, batchSize);
                        const last = lastOfArray(documents);
                        return Promise.resolve({
                            documents,
                            checkpoint: last ? { id: last.id, updatedAt: last.updatedAt } : checkpoint
                        });
                    }
                },
                push: {
                    handler: async (rows) => {
                        const conflicts: WithDeleted<TestDocType>[] = [];
                        const written: WithDeleted<TestDocType>[] = [];
                        rows.forEach(row => {
                            const masterState = server.get(row.newDocumentState.id);
                            if (
                                masterState &&
                                (
                                    !row.assumedMasterState ||
                                    row.assumedMasterState.updatedAt !== masterState.updatedAt
                                )
                            ) {
                                conflicts.push(masterState);
                            } else {
                                // the server sets the updatedAt field
                                const doc = Object.assign({}, row.newDocumentState, { updatedAt: ++serverClock });
                                server.set(doc.id, doc);
                                written.push(doc);
                            }
                        });
                        if (written.length > 0) {
                            /**
                             * The server emits the pushed documents on the stream
                             * together with a write of another client,
                             * before it answers the push request.
                             */
                            const otherDoc = Object.assign({}, otherClientDoc, { updatedAt: ++serverClock });
                            server.set(otherDoc.id, otherDoc);
                            pullStream$.next({
                                documents: written.concat([otherDoc]),
                                checkpoint: { id: otherDoc.id, updatedAt: otherDoc.updatedAt }
                            });
                            /**
                             * The push response arrives after the client
                             * had the chance to process the stream event.
                             */
                            await Promise.race([
                                otherClientDocIsLocal,
                                wait(100)
                            ]);
                        }
                        return conflicts;
                    }
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInSync();

            await replicationState.pause();
            await collection.insert(schemaObjects.humanWithTimestampData({ id: 'pushed-by-restart', updatedAt: 1 }));
            await replicationState.start();

            await otherClientDocIsLocal;
            await replicationState.awaitInSync();

            const serverDoc = ensureNotFalsy(server.get('pushed-by-restart'));
            assert.strictEqual(serverDoc.updatedAt, 1001);
            const localDoc = await collection.findOne('pushed-by-restart').exec(true);
            assert.strictEqual(localDoc.updatedAt, serverDoc.updatedAt);

            await collection.database.close();
        });
        it('should not report a conflict for its own write when the replication was paused while the push handler was running', async () => {
            type ServerCheckpoint = { id: string; updatedAt: number; };
            const collection = await humansCollection.createHumanWithTimestamp(0, undefined, false);
            const server = new Map<string, WithDeleted<TestDocType>>();
            let serverClock = 0;
            const serverWrite = (doc: WithDeleted<TestDocType>) => {
                server.set(doc.id, Object.assign({}, doc, { updatedAt: ++serverClock }));
            };
            serverWrite(Object.assign(schemaObjects.humanWithTimestampData({ id: 'aaa', name: 'initial' }), { _deleted: false }));

            let holdPush = false;
            let pushStarted = false;
            let releasePush: () => void = () => { };
            const pushedNames: string[] = [];
            const replicationState = replicateRxCollection<TestDocType, ServerCheckpoint>({
                collection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                retryTime: 50,
                pull: {
                    handler: (checkpoint, batchSize) => {
                        const minUpdatedAt = checkpoint ? checkpoint.updatedAt : 0;
                        const documents = Array.from(server.values())
                            .filter(doc => doc.updatedAt > minUpdatedAt)
                            .sort((a, b) => a.updatedAt - b.updatedAt)
                            .slice(0, batchSize);
                        const last = lastOfArray(documents);
                        return Promise.resolve({
                            documents,
                            checkpoint: last ? { id: last.id, updatedAt: last.updatedAt } : checkpoint
                        });
                    }
                },
                push: {
                    handler: async (rows) => {
                        if (holdPush) {
                            pushStarted = true;
                            await new Promise<void>(res => releasePush = res);
                        }
                        const conflicts: WithDeleted<TestDocType>[] = [];
                        rows.forEach(row => {
                            pushedNames.push(row.newDocumentState.name);
                            const masterState = server.get(row.newDocumentState.id);
                            if (
                                masterState &&
                                (
                                    !row.assumedMasterState ||
                                    row.assumedMasterState.updatedAt !== masterState.updatedAt
                                )
                            ) {
                                conflicts.push(masterState);
                            } else {
                                serverWrite(row.newDocumentState);
                            }
                        });
                        return conflicts;
                    }
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInSync();

            const conflictInputs: string[] = [];
            replicationState.conflict$.subscribe(conflict => conflictInputs.push(conflict.input.newDocumentState.name));

            holdPush = true;
            const localDocBefore = await collection.findOne('aaa').exec(true);
            await localDocBefore.incrementalPatch({ name: 'local' });
            await waitUntil(() => pushStarted);
            holdPush = false;

            await replicationState.pause();
            releasePush();
            await wait(isFastMode() ? 50 : 200);

            await replicationState.start();
            await replicationState.awaitInSync();
            await wait(isFastMode() ? 100 : 300);
            await replicationState.awaitInSync();

            assert.deepStrictEqual(conflictInputs, []);
            assert.deepStrictEqual(pushedNames, ['local']);
            assert.strictEqual(ensureNotFalsy(server.get('aaa')).name, 'local');
            const localDoc = await collection.findOne('aaa').exec(true);
            assert.strictEqual(localDoc.name, 'local');

            await collection.database.close();
        });
        it('should not report a conflict for its own write when the replication was paused while another push batch was retried', async () => {
            const collection = await humansCollection.createHumanWithTimestamp(0, undefined, false);
            const server = new Map<string, WithDeleted<TestDocType>>();

            let failPushOf: string | undefined;
            const pushedIds: string[] = [];
            const replicationState = replicateRxCollection<TestDocType, any>({
                collection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                retryTime: 20,
                push: {
                    batchSize: 1,
                    handler: (rows) => {
                        if (rows.some(row => row.newDocumentState.id === failPushOf)) {
                            return Promise.reject(new Error('push failed'));
                        }
                        const conflicts: WithDeleted<TestDocType>[] = [];
                        rows.forEach(row => {
                            pushedIds.push(row.newDocumentState.id);
                            const masterState = server.get(row.newDocumentState.id);
                            if (
                                masterState &&
                                (
                                    !row.assumedMasterState ||
                                    masterState.updatedAt !== row.assumedMasterState.updatedAt
                                )
                            ) {
                                conflicts.push(masterState);
                            } else {
                                server.set(row.newDocumentState.id, row.newDocumentState);
                            }
                        });
                        return Promise.resolve(conflicts);
                    }
                }
            });
            await replicationState.awaitInSync();

            const conflictIds: string[] = [];
            replicationState.conflict$.subscribe(conflict => conflictIds.push(conflict.input.newDocumentState.id));
            let pushErrors = 0;
            replicationState.error$.subscribe(() => pushErrors++);

            failPushOf = 'bbb';
            await collection.bulkInsert([
                schemaObjects.humanWithTimestampData({ id: 'aaa' }),
                schemaObjects.humanWithTimestampData({ id: 'bbb' })
            ]);
            await waitUntil(() => pushErrors > 0 && pushedIds.includes('aaa'));

            await replicationState.pause();
            await wait(100);
            failPushOf = undefined;
            await replicationState.start();
            await replicationState.awaitInSync();
            await wait(isFastMode() ? 100 : 300);
            await replicationState.awaitInSync();

            assert.deepStrictEqual(conflictIds, []);
            assert.deepStrictEqual(pushedIds.sort(), ['aaa', 'bbb']);
            assert.deepStrictEqual(Array.from(server.keys()).sort(), ['aaa', 'bbb']);

            await collection.database.close();
        });
        it('should not push an outdated state of a document whose push conflict was resolved after a restart', async () => {
            type ServerCheckpoint = { id: string; updatedAt: number; };
            const collection = await humansCollection.createHumanWithTimestamp(0, undefined, false);
            const server = new Map<string, WithDeleted<TestDocType>>();
            let serverClock = 0;
            const serverWrite = (doc: WithDeleted<TestDocType>) => {
                server.set(doc.id, Object.assign({}, doc, { updatedAt: ++serverClock }));
            };
            serverWrite(Object.assign(schemaObjects.humanWithTimestampData({ id: 'aaa', name: 'initial' }), { _deleted: false }));
            serverWrite(Object.assign(schemaObjects.humanWithTimestampData({ id: 'bbb', name: 'initial' }), { _deleted: false }));

            let offline = false;
            let pausePromise: Promise<any> | undefined;
            /**
             * The replication is paused only after both local writes are done,
             * so that the upstream has got the change events of both documents
             * before it is paused, on every storage.
             */
            let localWritesDone: () => void = () => { };
            const localWritesDonePromise = new Promise<void>(res => localWritesDone = res);
            const replicationState = replicateRxCollection<TestDocType, ServerCheckpoint>({
                collection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                retryTime: 50,
                pull: {
                    handler: (checkpoint, batchSize) => {
                        const minUpdatedAt = checkpoint ? checkpoint.updatedAt : 0;
                        const documents = Array.from(server.values())
                            .filter(doc => doc.updatedAt > minUpdatedAt)
                            .sort((a, b) => a.updatedAt - b.updatedAt)
                            .slice(0, batchSize);
                        const last = lastOfArray(documents);
                        return Promise.resolve({
                            documents,
                            checkpoint: last ? { id: last.id, updatedAt: last.updatedAt } : checkpoint
                        });
                    }
                },
                push: {
                    batchSize: 1,
                    handler: (rows) => {
                        if (offline) {
                            return localWritesDonePromise.then(() => {
                                if (!pausePromise) {
                                    pausePromise = replicationState.pause();
                                }
                                return Promise.reject(new Error('offline'));
                            });
                        }
                        const conflicts: WithDeleted<TestDocType>[] = [];
                        rows.forEach(row => {
                            const masterState = server.get(row.newDocumentState.id);
                            if (
                                masterState &&
                                (
                                    !row.assumedMasterState ||
                                    row.assumedMasterState.updatedAt !== masterState.updatedAt
                                )
                            ) {
                                conflicts.push(masterState);
                            } else {
                                serverWrite(row.newDocumentState);
                            }
                        });
                        return Promise.resolve(conflicts);
                    }
                }
            });
            await replicationState.awaitInSync();

            offline = true;
            const docA = await collection.findOne('aaa').exec(true);
            const docB = await collection.findOne('bbb').exec(true);
            await docB.incrementalPatch({ name: 'local' });
            await docA.incrementalPatch({ name: 'local' });
            localWritesDone();
            await waitUntil(() => !!pausePromise);
            await pausePromise;
            await wait(isFastMode() ? 100 : 300);

            // another client changes the document on the server
            serverWrite(Object.assign({}, ensureNotFalsy(server.get('aaa')), { name: 'other-client' }));

            offline = false;
            const conflictOutputs: string[] = [];
            replicationState.conflict$.subscribe(conflict => conflictOutputs.push(conflict.output.name));
            await replicationState.start();
            await replicationState.awaitInSync();
            await wait(isFastMode() ? 100 : 300);
            await replicationState.awaitInSync();

            // the default conflict handler keeps the master state
            assert.deepStrictEqual(conflictOutputs, ['other-client']);
            assert.strictEqual(ensureNotFalsy(server.get('aaa')).name, 'other-client');
            const localDoc = await collection.findOne('aaa').exec(true);
            assert.strictEqual(localDoc.name, 'other-client');

            await collection.database.close();
        });
    });
    describe('pull-only', () => {
        it('should not store document metadata on pull only replications', async () => {
            const startDocsAmount = 2;
            const { localCollection, remoteCollection } = await getTestCollections({ local: startDocsAmount, remote: startDocsAmount });

            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: getPullHandler(remoteCollection)
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();
            await replicationState.awaitInSync();
            await remoteCollection.insert(schemaObjects.humanWithTimestampData({ id: 'insert-after-sync' }));
            await replicationState.awaitInSync();


            const metaInstance = ensureNotFalsy(replicationState.metaInstance);
            const prepared = prepareQuery(
                metaInstance.schema,
                normalizeMangoQuery(
                    metaInstance.schema,
                    {}
                )
            );
            const result = await metaInstance.query(prepared);

            const nonCheckpointMetaDocs = result.documents.filter(d => d.isCheckpoint === '0');
            assert.deepStrictEqual(nonCheckpointMetaDocs, [], 'must not have non-checkpoint meta documents');

            localCollection.database.close();
            remoteCollection.database.close();
        });
        it('should process the pull.stream$ events in order when the pull.modifier is async', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });
            const pullStream$ = new Subject<RxReplicationPullStreamItem<TestDocType, CheckpointType>>();
            const id = 'foobar';

            const replicationState = replicateRxCollection<TestDocType, CheckpointType>({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: () => Promise.resolve({
                        documents: [],
                        checkpoint: null
                    }),
                    stream$: pullStream$.asObservable(),
                    /**
                     * The modifier takes longer for the
                     * first event than for the second one.
                     */
                    modifier: async (docData: WithDeleted<TestDocType>) => {
                        await wait(docData.age === 1 ? 200 : 0);
                        return docData;
                    }
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();
            await replicationState.awaitInSync();

            const olderState: WithDeleted<TestDocType> = Object.assign(
                schemaObjects.humanWithTimestampData({ id, age: 1, updatedAt: 1000 }),
                { _deleted: false }
            );
            const newerState: WithDeleted<TestDocType> = Object.assign(
                {},
                olderState,
                { age: 2, updatedAt: 2000 }
            );
            pullStream$.next({
                documents: [olderState],
                checkpoint: { id, updatedAt: olderState.updatedAt }
            });
            pullStream$.next({
                documents: [newerState],
                checkpoint: { id, updatedAt: newerState.updatedAt }
            });

            await wait(isFastMode() ? 400 : 800);
            await replicationState.awaitInSync();

            const doc = await localCollection.findOne(id).exec(true);
            assert.strictEqual(doc.age, 2, 'local document must have the newer state');

            localCollection.database.close();
            remoteCollection.database.close();
        });
        it('should stop the replication when the pull modifier throws on a pull handler result', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 2 });

            let modifierThrows = true;
            const pull = {
                handler: getPullHandler(remoteCollection),
                stream$: getPullStream(remoteCollection),
                modifier: (doc: any) => {
                    if (modifierThrows) {
                        throw new Error('pull modifier error');
                    }
                    return doc;
                }
            };
            const replicationState = replicateRxCollection<TestDocType, CheckpointType>({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                retryTime: 50,
                pull
            });
            const errors: (RxError | RxTypeError)[] = [];
            replicationState.error$.subscribe(err => errors.push(err));

            await waitUntil(() => replicationState.isStopped(), 2000);
            assert.strictEqual(errors.length, 1);
            assert.strictEqual(errors[0].code, 'RC_PULL');
            assert.ok(JSON.stringify(errors[0].parameters).includes('pull modifier error'));
            await replicationState.cancel();

            // nothing is written, also not for later changes on the remote
            await remoteCollection.insert(schemaObjects.humanWithTimestampData({ id: 'insert-after-stop' }));
            await wait(300);
            assert.strictEqual(errors.length, 1);
            assert.strictEqual((await localCollection.find().exec()).length, 0);
            await assert.rejects(
                () => replicationState.start(),
                (err: RxError) => err.code === 'RC_START_CANCELED'
            );

            // a new replication with a working modifier pulls everything
            modifierThrows = false;
            const replicationState2 = replicateRxCollection<TestDocType, CheckpointType>({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull
            });
            ensureReplicationHasNoErrors(replicationState2);
            await replicationState2.awaitInSync();
            assert.strictEqual((await localCollection.find().exec()).length, 3);

            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('should stop the replication when the pull modifier throws on a pull.stream$ event', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 2 });

            let modifierThrows = false;
            const pull = {
                handler: getPullHandler(remoteCollection),
                stream$: getPullStream(remoteCollection),
                modifier: (doc: any) => {
                    if (modifierThrows) {
                        throw new Error('pull modifier error');
                    }
                    return doc;
                }
            };
            const replicationState = replicateRxCollection<TestDocType, CheckpointType>({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                retryTime: 50,
                pull
            });
            const errors: (RxError | RxTypeError)[] = [];
            replicationState.error$.subscribe(err => errors.push(err));
            await replicationState.awaitInSync();
            assert.strictEqual((await localCollection.find().exec()).length, 2);

            // two stream events, the modifier throws on both
            modifierThrows = true;
            await remoteCollection.insert(schemaObjects.humanWithTimestampData({ id: 'stream-event-1' }));
            await remoteCollection.insert(schemaObjects.humanWithTimestampData({ id: 'stream-event-2' }));
            await waitUntil(() => replicationState.isStopped(), 2000);
            assert.strictEqual(errors.length, 1);
            assert.strictEqual(errors[0].code, 'RC_PULL');
            await replicationState.awaitInitialReplication();
            await replicationState.awaitInSync();
            await replicationState.cancel();

            // a later stream event is not written, even when the modifier works again
            modifierThrows = false;
            await remoteCollection.insert(schemaObjects.humanWithTimestampData({ id: 'stream-event-3' }));
            await wait(300);
            assert.strictEqual(errors.length, 1);
            assert.strictEqual((await localCollection.find().exec()).length, 2);

            // a new replication pulls the documents of all events
            const replicationState2 = replicateRxCollection<TestDocType, CheckpointType>({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull
            });
            ensureReplicationHasNoErrors(replicationState2);
            await replicationState2.awaitInSync();
            const localDocs = await localCollection.find().exec();
            assert.strictEqual(localDocs.length, 5);
            ['stream-event-1', 'stream-event-2', 'stream-event-3'].forEach(id => {
                assert.ok(localDocs.find(d => d.primary === id), 'must have pulled ' + id);
            });

            await localCollection.database.close();
            await remoteCollection.database.close();
        });
    });
    describe('issues', () => {
        /**
         * @link https://github.com/pubkey/rxdb/pull/7804
         */

        /**
         * Simulates a crash between fork write and meta write in downstream.
        *
        * When the process dies after forkInstance.bulkWrite() succeeds but before
        * metaInstance.bulkWrite() completes, the fork has the new state but the
        * assumed master in meta is stale. On the next downstream cycle, this
        * mismatch is detected as a "non-upstream-replicated local write" and the
        * document is skipped — expecting upstream to resolve the conflict. But
        * upstream never picks it up because the fork write came from downstream,
        * leaving the document permanently stuck.
        */
        it('#7804 (1/3) should recover downstream sync after meta write is lost between fork and meta write (simulated crash)', async () => {
            function setupReplication(
                local: RxCollection<TestDocType>,
                remote: RxCollection<TestDocType>
            ) {
                return replicateRxCollection<TestDocType, any>({
                    collection: local,
                    replicationIdentifier: 'downstream-test',
                    live: true,
                    pull: {
                        handler: getPullHandler(remote),
                        stream$: getPullStream(remote)
                    },
                    push: {
                        handler: getPushHandler(remote)
                    }
                });
            }


            const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });
            const docId = 'crash-test-doc';

            // Insert initial document on remote
            await remoteCollection.insert(schemaObjects.humanWithTimestampData({
                id: docId,
                name: 'Initial',
                age: 1
            }));

            // Start replication and let it sync the initial document
            const replicationState = setupReplication(localCollection, remoteCollection);
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();

            // Verify initial sync
            const initialLocal = await localCollection.findOne(docId).exec(true);
            assert.strictEqual(initialLocal.name, 'Initial');

            // Monkey-patch metaInstance.bulkWrite to silently drop the next
            // downstream meta write — simulating a crash between fork and meta write.
            const metaInstance = ensureNotFalsy(replicationState.internalReplicationState).input.metaInstance;
            const originalBulkWrite = metaInstance.bulkWrite.bind(metaInstance);
            let metaWriteDropped = false;

            metaInstance.bulkWrite = function (rows: any[], context: string) {
                if (context === 'replication-down-write-meta' && !metaWriteDropped) {
                    metaWriteDropped = true;
                    // Silently swallow the write: fork already persisted, meta is lost.
                    return Promise.resolve({ success: [], error: [] });
                }
                return originalBulkWrite(rows, context);
            } as any;

            // Update the document on remote.
            // Downstream will write the new state to the fork, but the
            // corresponding meta write is silently dropped above.
            const remoteDoc = await remoteCollection.findOne(docId).exec(true);
            const internalState = ensureNotFalsy(replicationState.internalReplicationState);
            let prevDown = internalState.streamQueue.down;
            await remoteDoc.incrementalPatch({
                name: 'FirstUpdate',
                age: 2
            });

            // Wait for the downstream cycle to finish
            await waitUntil(() => internalState.streamQueue.down !== prevDown, undefined, 40);
            await internalState.streamQueue.down;

            assert.ok(metaWriteDropped, 'Meta write should have been intercepted and dropped');
            const afterFirst = await localCollection.findOne(docId).exec(true);
            assert.strictEqual(afterFirst.name, 'FirstUpdate');

            // Restore original bulkWrite so meta works normally again.
            metaInstance.bulkWrite = originalBulkWrite;

            // At this point the replication state is:
            //   forkState       = { name: 'FirstUpdate', age: 2 }
            //   assumedMaster   = { name: 'Initial', age: 1 }      (stale — meta write was lost)
            //
            // Downstream will see forkState != assumedMaster and treat it as a
            // "non-upstream-replicated local write", skipping the document.

            // Update the document on remote again.
            prevDown = internalState.streamQueue.down;
            const remoteDoc2 = await remoteCollection.findOne(docId).exec(true);


            await remoteDoc2.incrementalPatch({
                name: 'SecondUpdate',
                age: 3
            });

            // Wait for downstream to finish processing, then verify it recovered.
            await waitUntil(() => internalState.streamQueue.down !== prevDown, undefined, 40);
            await internalState.streamQueue.down;

            const localDoc = await localCollection.findOne(docId).exec(true);
            assert.strictEqual(localDoc.name, 'SecondUpdate', 'should have replicated the second update from the remote');
            assert.strictEqual(localDoc.age, 3);

            await replicationState.cancel();
            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('#7804 (2/3) should sync downstream updates when local and remote have different documents', async () => {
            function setupReplication(
                local: RxCollection<TestDocType>,
                remote: RxCollection<TestDocType>
            ) {
                return replicateRxCollection<TestDocType, any>({
                    collection: local,
                    replicationIdentifier: 'downstream-test',
                    live: true,
                    pull: {
                        handler: getPullHandler(remote),
                        stream$: getPullStream(remote)
                    },
                    push: {
                        handler: getPushHandler(remote)
                    }
                });
            }


            const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });

            const docId = 'different-doc';

            // Insert different documents in each
            await remoteCollection.insert(schemaObjects.humanWithTimestampData({
                id: docId,
                name: 'RemoteDocument',
                age: 10
            }));
            await localCollection.insert(schemaObjects.humanWithTimestampData({
                id: docId,
                name: 'LocalDocument',
                age: 20
            }));

            // Start replication
            const replicationState = setupReplication(localCollection, remoteCollection);
            ensureReplicationHasNoErrors(replicationState);

            await replicationState.awaitInitialReplication();
            await replicationState.awaitInSync();

            // Update document on remote
            const internalState = ensureNotFalsy(replicationState.internalReplicationState);
            const prevDown = internalState.streamQueue.down;
            const remoteDoc = await remoteCollection.findOne(docId).exec(true);
            await remoteDoc.incrementalPatch({
                name: 'UpdatedFromRemote',
                age: 999
            });

            // Wait for downstream cycle to complete
            await waitUntil(() => internalState.streamQueue.down !== prevDown, 1000, 10);
            await internalState.streamQueue.down;

            // Verify local received the update
            const localDoc = await localCollection.findOne(docId).exec(true);
            assert.strictEqual(localDoc.name, 'UpdatedFromRemote');
            assert.strictEqual(localDoc.age, 999);

            await replicationState.cancel();
            await localCollection.database.close();
            await remoteCollection.database.close();
        });

        it('#7804 (3/3) should sync downstream updates when local and remote have identical documents', async () => {
            function setupReplication(
                local: RxCollection<TestDocType>,
                remote: RxCollection<TestDocType>
            ) {
                return replicateRxCollection<TestDocType, any>({
                    collection: local,
                    replicationIdentifier: 'downstream-test',
                    live: true,
                    pull: {
                        handler: getPullHandler(remote),
                        stream$: getPullStream(remote)
                    },
                    push: {
                        handler: getPushHandler(remote)
                    }
                });
            }

            const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });

            const docId = 'identical-doc';
            const docData = schemaObjects.humanWithTimestampData({
                id: docId,
                name: 'SharedDocument',
                age: 25
            });

            // Insert identical document in both before replication
            await remoteCollection.insert(clone(docData));
            await localCollection.insert(clone(docData));

            // Start replication
            const replicationState = setupReplication(localCollection, remoteCollection);
            ensureReplicationHasNoErrors(replicationState);

            await replicationState.awaitInitialReplication();
            await replicationState.awaitInSync();

            // Update document on remote
            const internalState = ensureNotFalsy(replicationState.internalReplicationState);
            const prevDown = internalState.streamQueue.down;
            const remoteDoc = await remoteCollection.findOne(docId).exec(true);

            await remoteDoc.incrementalPatch({
                name: 'UpdatedFromRemote',
                age: 999
            });

            // Wait for downstream cycle to complete
            await waitUntil(() => internalState.streamQueue.down !== prevDown, 1000, 10);
            await internalState.streamQueue.down;

            // Verify local received the update

            const localDoc = await localCollection.findOne(docId).exec(true);
            assert.strictEqual(localDoc.name, 'UpdatedFromRemote');
            assert.strictEqual(localDoc.age, 999);

            await replicationState.cancel();
            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('#7587 should correctly handle short primary key lengths', async () => {
            type CollectionCheckpoint = { Checkpoint: number; };

            type Doc = {
                id: string;
                firstName: string;
                lastName: string;
                age: number;
            };

            const mySchema = {
                version: 0,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 1,
                    },
                    firstName: {
                        type: 'string',
                    },
                    lastName: {
                        type: 'string',
                    },
                    age: {
                        type: 'integer',
                        minimum: 0,
                        maximum: 150,
                    },
                },
            };

            const name = randomToken(10);

            // create a database
            const db = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                eventReduce: true,
                ignoreDuplicate: true,
            });
            const { mycollection }: { mycollection: RxCollection<Doc>; } =
                await db.addCollections({
                    mycollection: {
                        schema: mySchema,
                    },
                });

            const syncSubj = new Subject<{
                docs: Array<WithDeleted<Doc>>;
                checkpoint: number;
            }>();

            const dummyPull = {
                batchSize: 10,
                async handler(
                    lastPulledCheckpoint: CollectionCheckpoint | undefined
                ): Promise<
                    ReplicationPullHandlerResult<Doc, CollectionCheckpoint>
                > {
                    if (!lastPulledCheckpoint) {
                        return {
                            documents: [
                                {
                                    id: 'd',
                                    firstName: 'Bob',
                                    lastName: 'Kelso',
                                    age: 56,
                                    _deleted: false
                                }
                            ],
                            checkpoint: {
                                Checkpoint: 1
                            }
                        };
                    }
                    // no new data
                    return await {
                        documents: [],
                        checkpoint: lastPulledCheckpoint,
                    };
                },
                stream$: syncSubj.asObservable().pipe(
                    map((sync) => ({
                        documents: sync.docs,
                        checkpoint: { Checkpoint: sync.checkpoint },
                    }))
                ),
            };

            let lastCheckpoint: number | null = null;
            const dummyPush = {
                batchSize: 10,
                handler(
                    rows: RxReplicationWriteToMasterRow<Doc>[]
                ): Promise<WithDeleted<Doc>[]> {
                    // simply send the write rows back as synced data
                    lastCheckpoint = (lastCheckpoint ?? 0) + 1;
                    syncSubj.next({
                        docs: rows.map((r) => ({
                            id: r.newDocumentState.id,
                            firstName: r.newDocumentState.firstName,
                            lastName: r.newDocumentState.lastName,
                            age: r.newDocumentState.age,
                            _deleted: r.newDocumentState._deleted,
                        })),
                        checkpoint: lastCheckpoint,
                    });
                    // no conflicts
                    return Promise.resolve([]);
                },
            };

            const repl = new RxReplicationState<Doc, CollectionCheckpoint>(
                'repltest-' + db.name,
                mycollection,
                '_deleted',
                dummyPull,
                dummyPush,
                true,
                5000
            );
            repl.start();

            // insert a document
            await mycollection.insert({
                id: 'f',
                firstName: 'Bob',
                lastName: 'Kelso',
                age: 56,
            });

            // The bug appears here, the following call will throw an error, the error comes from
            // https://github.com/pubkey/rxdb/blob/3ab3124eed2cf952c58ebb0b26955a3d3879cff2/src/replication-protocol/checkpoint.ts#L130
            // and the error is that the key `up|1` is too long, since the meta instance has a maximum
            // key length of 1 + 2 = 3.
            await repl.awaitInSync();

            // clean up afterwards
            db.close();
        });
        /**
         * @link https://discord.com/channels/969553741705539624/1407063219062702111
         */
        it('not re-running push when canceled during reload', async () => {
            const identifier = randomToken(10);
            const databaseName = randomToken(10);
            const collection1 = await humansCollection.createHumanWithTimestamp(0, databaseName, false);
            let pushedOne = false;
            const replicationState1 = replicateRxCollection({
                collection: collection1,
                replicationIdentifier: identifier,
                live: true,
                retryTime: 2_000,
                pull: {
                    handler: async (_lastPulledCheckpoint, _batchSize) => {
                        await wait(0);

                        return {
                            documents: [],
                            checkpoint: 'CHECKPOINT',
                        };
                    },
                    stream$: timer(0, 600_000).pipe(
                        map(() => {
                            return 'RESYNC';
                        })
                    ),
                },
                push: {
                    batchSize: 1,
                    handler: async (_docsToSync: any) => {
                        pushedOne = true;

                        // reload sometime while waiting - the callback isn't retried again
                        await new Promise((resolve) => setTimeout(resolve, 9999999));
                        return [];
                    },
                },
            });
            await replicationState1.awaitInSync();
            await wait(10);
            const checkpointAfter = await getLastCheckpointDoc(
                ensureNotFalsy(replicationState1.internalReplicationState),
                'up'
            );
            assert.ok(!checkpointAfter);

            await collection1.insert(
                schemaObjects.humanWithTimestampData()
            );
            await waitUntil(() => pushedOne === true);

            await collection1.database.close();

            const collection2 = await humansCollection.createHumanWithTimestamp(0, databaseName, false);
            let pushedTwo = false;
            replicateRxCollection({
                collection: collection2,
                replicationIdentifier: identifier,
                live: true,
                retryTime: 2_000,
                pull: {
                    handler: async (_lastPulledCheckpoint, _batchSize) => {
                        await wait(0);
                        return {
                            documents: [],
                            checkpoint: 'CHECKPOINT',
                        };
                    },
                    stream$: timer(0, 600_000).pipe(
                        map(() => {
                            return 'RESYNC';
                        })
                    ),
                },
                push: {
                    batchSize: 1,
                    handler: async (_docsToSync: any) => {
                        pushedTwo = true;

                        // reload sometime while waiting - the callback isn't retried again
                        await new Promise((resolve) => setTimeout(resolve, 9999999));
                        return [];
                    },
                },
            });
            await waitUntil(() => pushedTwo === true);
            await collection2.database.close();
        });
        it('#7261 should update document via replication stream AFTER migration', async () => {
            const dbName = randomToken(10);
            const storage = wrappedValidateZSchemaStorage({ storage: config.storage.getStorage() });
            const identifier = 'items-pull';
            const migrationStrategies = {
                1: (oldDoc: any) => oldDoc,
            };

            const schemaV1: RxJsonSchema<any> = {
                title: 'TestSchema',
                version: 0,
                type: 'object',
                primaryKey: 'id',
                properties: {
                    id: { type: 'string', maxLength: 50 },
                    foo: { type: 'string' },
                },
                required: ['id'],
            };

            const schemaV2: RxJsonSchema<any> = {
                title: 'TestSchema',
                version: 1,
                type: 'object',
                primaryKey: 'id',
                properties: {
                    id: { type: 'string', maxLength: 50 },
                    foo: { type: 'string' },
                    bar: { type: 'string' },
                },
                required: ['id'],
            };

            // start and stop V1
            const dbV1 = await createRxDatabase({
                name: dbName,
                storage: storage,
                multiInstance: false
            });

            await dbV1.addCollections({
                items: { schema: schemaV1 },
            });

            let collection = dbV1.items;
            await collection.insert({ id: 'a', foo: 'initial' });

            let pullStream$ = new Subject<any>();
            const replicationStateBefore = replicateRxCollection({
                collection,
                replicationIdentifier: identifier,
                live: true,
                pull: {
                    handler: async () => {
                        await wait(0);
                        return { documents: [], checkpoint: null };
                    },
                    stream$: pullStream$.asObservable(),
                    modifier: (d) => {
                        return d;
                    },
                },
                push: {
                    handler: async () => {
                        await wait(0);
                        return [];
                    }
                }
            });
            ensureReplicationHasNoErrors(replicationStateBefore);

            await replicationStateBefore.awaitInitialReplication();

            let sub1 = replicationStateBefore.received$.subscribe((_doc) => { });

            const preDoc = { id: 'a', foo: 'changed-before' };
            pullStream$.next({ documents: [preDoc], checkpoint: {} });

            await replicationStateBefore.awaitInSync();

            let emitted: any[] = [];
            let sub2 = collection
                .findOne('a')
                .$.subscribe((doc) => {
                    emitted.push(doc);
                });

            await waitUntil(() => emitted.length === 1);
            assert.deepStrictEqual(emitted.pop().toJSON(), preDoc);

            await replicationStateBefore.cancel();
            sub1.unsubscribe();
            sub2.unsubscribe();
            await dbV1.close();

            // start v2
            const dbV2 = await createRxDatabase({
                name: dbName,
                storage: storage,
                multiInstance: false
            });

            await dbV2.addCollections({
                items: {
                    schema: schemaV2,
                    migrationStrategies: migrationStrategies,
                },
            });
            pullStream$ = new Subject<any>();
            collection = dbV2.items;

            const replicationStateAfter = replicateRxCollection({
                collection,
                replicationIdentifier: identifier,
                live: true,
                pull: {
                    handler: async () => {
                        await wait(0);
                        return ({ documents: [], checkpoint: null });
                    },
                    stream$: pullStream$.asObservable(),
                    modifier: (d) => {
                        return d;
                    },
                },
            });
            ensureReplicationHasNoErrors(replicationStateAfter);

            await replicationStateAfter.awaitInitialReplication();
            sub1 = replicationStateAfter.received$.subscribe((_doc) => {
            });

            emitted = [];
            sub2 = collection.findOne('a').$.subscribe((doc) => {
                emitted.push(doc);
            });
            await waitUntil(() => emitted.length === 1);

            const postDoc = { id: 'a', foo: 'changed-after' };
            pullStream$.next({ documents: [postDoc], checkpoint: {} });
            await replicationStateAfter.awaitInSync();
            await waitUntil(() => {
                return emitted.length === 2;
            });
            assert.deepStrictEqual(emitted.pop().toJSON(), postDoc);

            await replicationStateAfter.cancel();
            sub1.unsubscribe();
            sub2.unsubscribe();
            await dbV2.close();
        });
        it('#7264 Replication pause ensureNotFalsy() throws', async () => {
            // create a schema
            const mySchema = {
                version: 0,
                primaryKey: 'passportId',
                type: 'object',
                properties: {
                    passportId: {
                        type: 'string',
                        maxLength: 100,
                    },
                    firstName: {
                        type: 'string',
                    },
                    lastName: {
                        type: 'string',
                    },
                    age: {
                        type: 'integer',
                        minimum: 0,
                        maximum: 150,
                    },
                },
            };

            /**
             * Always generate a random database-name
             * to ensure that different test runs do not affect each other.
             */
            const name = randomToken(10);

            // create a database
            const db = await createRxDatabase({
                name,
                storage: config.storage.getStorage()
            });
            // create a collection
            const collections = await db.addCollections({
                mycollection: {
                    schema: mySchema,
                },
            });
            const replicationState = replicateRxCollection({
                collection: collections.mycollection,
                replicationIdentifier: 'my-collection-http-replication',
                waitForLeadership: false,
                live: true,
                pull: {
                    handler: async () => {
                        await wait(0);
                        return {
                            checkpoint: null,
                            documents: [],
                        };
                    },
                },
                push: {
                    handler: async () => {
                        await wait(0);
                        return [];
                    },
                },
            });

            await replicationState.pause();

            db.close();
            replicationState.cancel();


        });
        it('#7187 real-time query ignoring the latest changes after deleting and purging data', async () => {
            if (
                config.storage.name.includes('random-delay') ||
                isDeno
            ) {
                return;
            }
            const batches = [
                [
                    { id: 'foobar', firstName: 'name1' },
                    { id: 'foobar2', firstName: 'name2' }
                ]
            ];

            // create a schema
            const mySchema = {
                version: 0,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    },
                    firstName: {
                        type: 'string'
                    }
                }
            };

            /**
             * Always generate a random database-name
             * to ensure that different test runs do not affect each other.
             */
            const name = randomToken(10);

            // create a database
            let db = await createDatabase();

            // Start replication, wait until it's done
            const firstRep = await createReplication();
            await firstRep.awaitInitialReplication();

            // Close the database and recreate it
            await db.close();
            db = await createDatabase();

            await db.mycollection.find().remove();
            await db.mycollection.cleanup(0); // If we comment out this line, the test will pass

            const secondRep = await createReplication(false);
            await secondRep.start();
            await secondRep.remove();

            // Re-create replication and wait until it's done
            let items: any[] = [];
            const itemsQuery = await db.mycollection.find();
            itemsQuery.$.subscribe(docs => {
                const mutableDocs = docs.map(doc => doc.toMutableJSON());
                items = mutableDocs;
            });

            const thirdRep = await createReplication();
            await thirdRep.awaitInSync();

            // Add a new batch that represents a document update in the database
            batches.push([
                { id: 'foobar', firstName: 'MODIFIED' },
            ]);

            // Resync and wait until it's done
            await thirdRep.reSync();
            await thirdRep.awaitInSync();
            await wait(50);

            const newQueryResult = await db.mycollection.find({ selector: { id: { $ne: randomToken(10) } } }).exec();
            assert.deepStrictEqual(
                newQueryResult.map(d => d.toJSON()),
                [
                    {
                        id: 'foobar',
                        firstName: 'MODIFIED'
                    },
                    {
                        id: 'foobar2',
                        firstName: 'name2'
                    }
                ],
                'uncached query result must know about MODIFIED'
            );

            // THIS FAILS !!!
            assert.strictEqual(items.find(item => item.id === 'foobar').firstName, 'MODIFIED', 'should have found the modified item');
            assert.strictEqual(items.length, 2);

            // clean up afterwards
            db.close();

            function createReplication(autoStart = true) {
                const replicationState = replicateRxCollection<any, { index: number; }>({
                    replicationIdentifier: name + 'test-replication',
                    collection: db.mycollection,
                    autoStart,
                    pull: {
                        batchSize: 3,
                        handler: async (checkpoint) => {
                            await wait(10);
                            const index = checkpoint?.index ?? 0;
                            const batchDocs = batches[index];
                            return {
                                documents: batchDocs || [],
                                checkpoint: batchDocs ? { index: index + 1 } : checkpoint as any,
                            };
                        }
                    },
                    push: {
                        handler: async () => {
                            await wait(0);
                            return [];
                        },
                    }
                });
                ensureReplicationHasNoErrors(replicationState);
                return replicationState;
            }

            async function createDatabase() {
                const database = await createRxDatabase({
                    name,
                    /**
                     * By calling config.storage.getStorage(),
                     * we can ensure that all variations of RxStorage are tested in the CI.
                     */
                    storage: config.storage.getStorage(),
                    cleanupPolicy: {
                        minimumDeletedTime: 0,
                    },
                    localDocuments: true,
                });

                // create a collection
                await database.addCollections({
                    mycollection: {
                        schema: mySchema
                    }
                });
                return database;
            }
        });
        it('upstreamInitialSync() running on all data instead of continuing from checkpoint', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({
                local: 0,
                remote: isFastMode() ? 10 : 30
            });

            let replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    handler: getPullHandler(remoteCollection),
                    batchSize: 10
                },
                push: {
                    handler: getPushHandler(remoteCollection),
                    batchSize: 10
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();
            await replicationState.awaitInSync();

            /**
             * After the replication is in sync,
             * our up-checkpoint should have the last remote document
             * as id. This ensure that restarting the replication
             * will not lead to having all pulled documents fetched from
             * the storage and be checked again.
             */
            const lastRemoteDoc = await remoteCollection.findOne({ sort: [{ id: 'desc' }] }).exec(true);
            const checkpointAfter = await getLastCheckpointDoc<HumanWithTimestampDocumentType, RxStorageDefaultCheckpoint>(
                ensureNotFalsy(replicationState.internalReplicationState),
                'up'
            );
            assert.ok(checkpointAfter);

            /**
             * Some RxStorages like the 'sharding' storage
             * do not have a normal checkpoint but instead
             * stack up multiple checkpoints from their shards.
             * So if that is the case, we cannot run this test here.
             */
            if (
                Array.isArray(checkpointAfter) ||
                !checkpointAfter.id
            ) {
                await localCollection.database.close();
                await remoteCollection.database.close();
                return;
            }

            assert.strictEqual(ensureNotFalsy(checkpointAfter).id, lastRemoteDoc.id);
            await replicationState.cancel();

            /**
             * Restarting the collection should not pull or push any more documents
             */
            replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                pull: {
                    async handler(a, b) {
                        const pullResult = await getPullHandler(remoteCollection)(a, b);
                        if (pullResult.documents.length > 0) {
                            throw new Error('must not pull any documents');
                        }
                        return pullResult;
                    },
                    batchSize: 10
                },
                push: {
                    handler() {
                        throw new Error('must not push');
                    },
                    batchSize: 10
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();
            await replicationState.awaitInSync();

            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('#4190 Composite Primary Keys broken on replicated collections', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                eventReduce: true,
                ignoreDuplicate: true
            });
            const collections = await db.addCollections({
                mycollection: {
                    schema: schemas.humanCompositePrimary
                }
            });
            const mycollection: RxCollection<HumanWithCompositePrimary> = collections.mycollection;

            const pullStream$ = new Subject<RxReplicationPullStreamItem<any, CheckpointType>>();
            let fetched = false;
            const replicationState = replicateRxCollection({
                replicationIdentifier: 'replicate-' + randomToken(10),
                collection: mycollection,
                pull: {
                    // eslint-disable-next-line require-await
                    handler: async (lastCheckpoint) => {
                        const docs: HumanWithCompositePrimary[] = (fetched) ?
                            [] :
                            [schemaObjects.humanWithCompositePrimary()];
                        fetched = true;
                        const lastDoc = lastOfArray(docs);
                        return {
                            documents: docs,
                            checkpoint: !lastDoc
                                ? lastCheckpoint
                                : {
                                    id: mycollection.schema.getPrimaryOfDocumentData(lastDoc),
                                    updatedAt: Date.now()
                                }
                        };
                    },
                    batchSize: 1,
                    stream$: pullStream$.asObservable()
                },
            });
            ensureReplicationHasNoErrors(replicationState);

            await replicationState.awaitInitialReplication();

            // clean up afterwards
            db.close();
        });
        it('#4315 Id length limit reached with composite key', async () => {
            const primaryKeyLength = 500;
            async function getCollection(): Promise<RxCollection<TestDocType>> {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: storageWithValidation,
                    eventReduce: true,
                    ignoreDuplicate: true
                });
                const schema: RxJsonSchema<TestDocType> = clone(schemas.humanWithTimestamp);
                schema.properties.id.maxLength = primaryKeyLength;
                const collections = await db.addCollections({
                    mycollection: {
                        schema
                    }
                });
                const mycollection: RxCollection<TestDocType> = collections.mycollection;
                return mycollection;
            }

            const remoteCollection = await getCollection();
            const localCollection = await getCollection();


            const docA = schemaObjects.humanWithTimestampData({
                id: randomToken(primaryKeyLength)
            });
            await remoteCollection.insert(docA);
            const docB = schemaObjects.humanWithTimestampData({
                id: randomToken(primaryKeyLength)
            });
            await localCollection.insert(docB);

            const pullHandler = getPullHandler(remoteCollection);
            const pushHandler = getPushHandler(remoteCollection);
            const batchSize = 10;
            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: false,
                pull: {
                    batchSize,
                    handler: (lastPulledCheckpoint: CheckpointType, pullBatchSize: number) => {
                        return pullHandler(lastPulledCheckpoint, pullBatchSize);
                    }
                },
                push: {
                    batchSize,
                    handler: (docs) => {
                        return pushHandler(docs);
                    }
                }
            });
            ensureReplicationHasNoErrors(replicationState);


            await replicationState.awaitInitialReplication();

            const docsLocal = await localCollection.find().exec();
            const docsRemote = await remoteCollection.find().exec();

            assert.strictEqual(docsLocal.length, 2);
            assert.strictEqual(docsRemote.length, 2);


            remoteCollection.database.close();
            localCollection.database.close();
        });
        it('#5571 Replication observation mode ignored when push handler is waiting for response from backend', async () => {
            const serverCollection = await humansCollection.create(0);
            const clientCollection = await humansCollection.create(0);
            const replicationState = replicateRxCollection({
                replicationIdentifier: 'replicate-' + randomToken(10),
                collection: clientCollection,
                pull: {
                    handler: (lastPulledCheckpoint: CheckpointType, pullBatchSize: number) => {
                        return getPullHandler(serverCollection)(lastPulledCheckpoint, pullBatchSize);
                    },
                    stream$: getPullStream(serverCollection).pipe(
                    )
                },
                push: {
                    handler: async (rows) => {
                        // simulate that the server is modifying the pushed document.
                        rows = rows.map(row => {
                            row = clone(row);
                            row.newDocumentState.lastName = 'server-modified';
                            return row;
                        });
                        const resultPromise = getPushHandler(serverCollection)(rows);
                        await wait(50);
                        const result = await resultPromise;
                        return result;
                    }
                },
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();

            await clientCollection.insert(schemaObjects.humanData('first'));
            await replicationState.awaitInSync();

            const docOnClient = await clientCollection.findOne().exec(true);
            assert.strictEqual(docOnClient.lastName, 'server-modified');

            serverCollection.database.close();
            clientCollection.database.close();
        });
        it('waitBeforePersist delays the push until the promise resolves', async () => {
            const serverCollection = await humansCollection.create(0);
            const clientCollection = await humansCollection.create(0);

            let waitBeforePersistCalled = false;
            let resolveWait!: () => void;
            let waitPromise: Promise<void> = Promise.resolve();

            const replicationState = replicateRxCollection({
                replicationIdentifier: 'replicate-' + randomToken(10),
                collection: clientCollection,
                pull: {
                    handler: getPullHandler(serverCollection)
                },
                push: {
                    handler: getPushHandler(serverCollection),
                    waitBeforePersist: () => {
                        waitBeforePersistCalled = true;
                        return waitPromise;
                    }
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();

            // Block the push by switching to a pending promise
            waitPromise = new Promise(resolve => {
                resolveWait = resolve;
            });

            // Insert a document while push is blocked
            await clientCollection.insert(schemaObjects.humanData('p1'));

            // The server must have no documents yet because the push is blocked
            // by the pending waitBeforePersist promise. This is deterministic:
            // the push handler can only run after waitBeforePersist resolves.
            const serverDocsBefore = await serverCollection.find().exec();
            assert.strictEqual(serverDocsBefore.length, 0);

            // Release the gate and wait for sync to complete
            resolveWait();
            await replicationState.awaitInSync();

            // The document should now have been pushed to the server
            const serverDocsAfter = await serverCollection.find().exec();
            assert.strictEqual(serverDocsAfter.length, 1);
            assert.ok(waitBeforePersistCalled);

            serverCollection.database.close();
            clientCollection.database.close();
        });
        ['constructor', 'toString', 'hasOwnProperty', 'valueOf', '__proto__'].forEach(docId => {
            it('should replicate a document with the primary key "' + docId + '"', async () => {
                const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });
                const pullOnlyCollection = await humansCollection.createHumanWithTimestamp(0, randomToken(10), false);
                const conflictCollection = await humansCollection.createHumanWithTimestamp(0, randomToken(10), false);

                async function syncOnce(collection: RxCollection<TestDocType>) {
                    const replicationState = replicateRxCollection<TestDocType, CheckpointType>({
                        collection,
                        replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                        live: false,
                        retryTime: 20,
                        pull: {
                            handler: getPullHandler(remoteCollection)
                        },
                        push: {
                            handler: getPushHandler(remoteCollection)
                        }
                    });
                    const firstError = firstValueFrom(
                        replicationState.error$,
                        { defaultValue: undefined }
                    ).then(err => {
                        if (err) {
                            throw err;
                        }
                    });
                    try {
                        await Promise.race([
                            replicationState.awaitInitialReplication(),
                            firstError
                        ]);
                    } finally {
                        await replicationState.cancel();
                    }
                }

                try {
                    // push
                    await localCollection.insert(schemaObjects.humanWithTimestampData({
                        id: docId,
                        name: 'pushed'
                    }));
                    await syncOnce(localCollection);
                    const remoteDocs = await remoteCollection.find().exec();
                    assert.deepStrictEqual(remoteDocs.map(d => d.primary), [docId]);
                    assert.strictEqual(remoteDocs[0].name, 'pushed');

                    // pull
                    await syncOnce(pullOnlyCollection);
                    const pulledDocs = await pullOnlyCollection.find().exec();
                    assert.deepStrictEqual(pulledDocs.map(d => d.primary), [docId]);
                    assert.strictEqual(pulledDocs[0].name, 'pushed');

                    // push conflict, the default conflict handler keeps the master state
                    await conflictCollection.insert(schemaObjects.humanWithTimestampData({
                        id: docId,
                        name: 'conflicting'
                    }));
                    await syncOnce(conflictCollection);
                    const conflictDocs = await conflictCollection.find().exec();
                    assert.deepStrictEqual(conflictDocs.map(d => d.primary), [docId]);
                    assert.strictEqual(conflictDocs[0].name, 'pushed');

                    // push an update of a document that is known to the master
                    await pulledDocs[0].incrementalPatch({ name: 'updated' });
                    await syncOnce(pullOnlyCollection);
                    assert.strictEqual((await remoteCollection.findOne(docId).exec(true)).name, 'updated');
                } finally {
                    await localCollection.database.close();
                    await remoteCollection.database.close();
                    await pullOnlyCollection.database.close();
                    await conflictCollection.database.close();
                }
            });
        });
        ['constructor', '__proto__'].forEach(docId => {
            it('should replicate later changes of a document with the primary key "' + docId + '" in a live replication', async () => {
                const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 1 });
                await localCollection.insert(schemaObjects.humanWithTimestampData({
                    id: docId,
                    name: 'initial'
                }));
                const replicationState = replicateRxCollection<TestDocType, CheckpointType>({
                    collection: localCollection,
                    replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                    live: true,
                    pull: {
                        handler: getPullHandler(remoteCollection),
                        stream$: getPullStream(remoteCollection)
                    },
                    push: {
                        handler: getPushHandler(remoteCollection)
                    }
                });
                ensureReplicationHasNoErrors(replicationState);
                try {
                    await replicationState.awaitInSync();
                    assert.strictEqual((await localCollection.find().exec()).length, 2);
                    const remoteDoc = await remoteCollection.findOne(docId).exec(true);
                    assert.strictEqual(remoteDoc.name, 'initial');

                    const localDoc = await localCollection.findOne(docId).exec(true);
                    await localDoc.incrementalPatch({ name: 'fork-change' });
                    await waitUntil(async () => {
                        const doc = await remoteCollection.findOne(docId).exec(true);
                        return doc.name === 'fork-change';
                    });
                    await replicationState.awaitInSync();

                    await remoteDoc.incrementalPatch({ name: 'master-change' });
                    await waitUntil(async () => {
                        const doc = await localCollection.findOne(docId).exec(true);
                        return doc.name === 'master-change';
                    });
                } finally {
                    await localCollection.database.close();
                    await remoteCollection.database.close();
                }
            });
        });
    });
    describe('push-only', () => {
        it('replicateAppwrite() must use the push.batchSize and push.modifier options', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 3, remote: 0 });

            const serverDocs = new Map<string, any>();
            const listedIdAmounts: number[] = [];
            let updatedAt = 0;
            const client: any = {
                config: {
                    endpoint: 'http://localhost/v1',
                    project: 'test-project'
                },
                call(method: string, uri: URL, _headers: any, payload: any) {
                    const now = new Date(updatedAt++).toISOString();
                    if (method === 'post') {
                        const doc = Object.assign({}, payload.data, { $id: payload.documentId, $updatedAt: now });
                        serverDocs.set(payload.documentId, doc);
                        return Promise.resolve(doc);
                    }
                    if (method === 'patch') {
                        const id = decodeURIComponent(lastOfArray(uri.pathname.split('/')) as string);
                        const doc = Object.assign({}, payload.data, { $id: id, $updatedAt: now });
                        serverDocs.set(id, doc);
                        return Promise.resolve(doc);
                    }
                    if (method === 'get') {
                        const ids: string[] = payload.queries
                            .map((q: string) => JSON.parse(q))
                            .filter((q: any) => q.method === 'equal' && q.attribute === '$id')
                            .flatMap((q: any) => q.values);
                        listedIdAmounts.push(ids.length);
                        const documents = ids.map(id => serverDocs.get(id));
                        return Promise.resolve({ total: documents.length, documents });
                    }
                    throw new Error('unexpected request ' + method);
                }
            };

            const replicationIdentifier = randomToken(10);
            async function runPush() {
                const replicationState = replicateAppwrite<TestDocType>({
                    replicationIdentifier,
                    collection: localCollection,
                    client,
                    databaseId: 'test-database',
                    collectionId: 'test-collection',
                    deletedField: 'deleted',
                    live: false,
                    waitForLeadership: false,
                    push: {
                        batchSize: 1,
                        modifier: (doc: any) => {
                            doc.modified = true;
                            return doc;
                        }
                    }
                });
                ensureReplicationHasNoErrors(replicationState);
                await replicationState.awaitInitialReplication();
                await replicationState.cancel();
            }

            await runPush();
            assert.strictEqual(serverDocs.size, 3);

            const localDocs = await localCollection.find().exec();
            await Promise.all(localDocs.map(doc => doc.incrementalPatch({ age: 999 })));
            await runPush();

            const serverDocsArray = Array.from(serverDocs.values());
            assert.ok(serverDocsArray.every(doc => doc.age === 999 && doc.modified === true));
            assert.deepStrictEqual(listedIdAmounts, [1, 1, 1]);

            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('should stop the replication when the push modifier throws', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 2, remote: 0 });

            let modifierThrows = true;
            const push = {
                handler: getPushHandler(remoteCollection),
                modifier: (doc: any) => {
                    if (modifierThrows) {
                        throw new Error('push modifier error');
                    }
                    return doc;
                }
            };
            const replicationState = replicateRxCollection<TestDocType, CheckpointType>({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                retryTime: 50,
                push
            });
            const errors: (RxError | RxTypeError)[] = [];
            replicationState.error$.subscribe(err => errors.push(err));

            await waitUntil(() => replicationState.isStopped(), 2000);
            assert.strictEqual(errors.length, 1);
            assert.strictEqual(errors[0].code, 'RC_PUSH');
            assert.ok(JSON.stringify(errors[0].parameters).includes('push modifier error'));
            await replicationState.cancel();

            // later local writes are not pushed by the stopped replication
            modifierThrows = false;
            await localCollection.insert(schemaObjects.humanWithTimestampData({ id: 'insert-after-stop' }));
            await wait(300);
            assert.strictEqual(errors.length, 1);
            assert.strictEqual((await remoteCollection.find().exec()).length, 0);

            // a new replication pushes all documents including the failed batch
            const replicationState2 = replicateRxCollection<TestDocType, CheckpointType>({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                push
            });
            ensureReplicationHasNoErrors(replicationState2);
            await replicationState2.awaitInSync();
            assert.strictEqual((await remoteCollection.find().exec()).length, 3);

            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('should stop the replication when the pull modifier throws on a conflict of the push handler', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });
            const docData = schemaObjects.humanWithTimestampData({ id: 'conflict-doc' });
            await remoteCollection.insert(Object.assign({}, docData, { name: 'remote' }));
            await localCollection.insert(Object.assign({}, docData, { name: 'local' }));

            let modifierThrows = true;
            const options = {
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                push: {
                    handler: getPushHandler(remoteCollection)
                },
                pull: {
                    handler: () => Promise.resolve({ documents: [], checkpoint: null as any }),
                    modifier: (doc: any) => {
                        if (modifierThrows) {
                            throw new Error('pull modifier error');
                        }
                        return doc;
                    }
                }
            };
            const replicationState = replicateRxCollection<TestDocType, CheckpointType>(options);
            const errors: (RxError | RxTypeError)[] = [];
            replicationState.error$.subscribe(err => errors.push(err));

            await waitUntil(() => replicationState.isStopped(), 2000);
            assert.strictEqual(errors.length, 1);
            assert.strictEqual(errors[0].code, 'RC_PULL');
            await replicationState.cancel();
            assert.strictEqual((await localCollection.findOne('conflict-doc').exec(true)).name, 'local');

            // a new replication pushes the document again and resolves the conflict
            modifierThrows = false;
            const replicationState2 = replicateRxCollection<TestDocType, CheckpointType>(options);
            ensureReplicationHasNoErrors(replicationState2);
            await replicationState2.awaitInSync();
            assert.strictEqual((await localCollection.findOne('conflict-doc').exec(true)).name, 'remote');
            assert.strictEqual((await remoteCollection.findOne('conflict-doc').exec(true)).name, 'remote');

            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('should push documents written during pause after resume', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 2, remote: 0 });

            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                push: {
                    handler: getPushHandler(remoteCollection)
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();
            await replicationState.awaitInSync();

            // Remote should have the 2 initial docs
            let remoteDocs = await remoteCollection.find().exec();
            assert.strictEqual(remoteDocs.length, 2);

            // Pause the replication
            await replicationState.pause();

            // Insert a document locally while paused
            await localCollection.insert(
                schemaObjects.humanWithTimestampData({ id: 'written-during-pause' })
            );

            // The document should NOT have been synced yet
            await wait(isFastMode() ? 50 : 200);
            remoteDocs = await remoteCollection.find().exec();
            assert.strictEqual(remoteDocs.length, 2);

            // Resume the replication
            await replicationState.start();
            await replicationState.awaitInSync();

            // The document written during pause should now be on the remote
            remoteDocs = await remoteCollection.find().exec();
            assert.strictEqual(
                remoteDocs.length,
                3,
                'push-only replication must sync documents written during pause after resume'
            );

            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('should push documents after pause during push retry', async () => {
            if (isFastMode()) {
                return;
            }
            const { localCollection, remoteCollection } = await getTestCollections({ local: 0, remote: 0 });

            const realPushHandler = getPushHandler(remoteCollection);

            /**
             * Use a flag to control whether the push handler fails.
             * When pushShouldFail is true, the handler throws so
             * the replication enters its retry loop.
             */
            let pushShouldFail = true;
            const pushHandler: typeof realPushHandler = (rows) => {
                if (pushShouldFail) {
                    throw new Error('simulated network error');
                }
                return realPushHandler(rows);
            };

            const replicationState = replicateRxCollection({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                retryTime: 100,
                pull: {
                    handler: getPullHandler(remoteCollection)
                },
                push: {
                    handler: pushHandler
                }
            });
            await replicationState.awaitInitialReplication();

            // Insert a document locally
            await localCollection.insert(
                schemaObjects.humanWithTimestampData({ id: 'pause-retry-doc' })
            );

            // Wait for at least one push error to be emitted
            await firstValueFrom(replicationState.error$);

            // Pause while the push is retrying
            await replicationState.pause();

            // Allow enough time for the retry loop to observe the paused state
            await wait(300);

            // Fix the push handler so it succeeds on resume
            pushShouldFail = false;

            // Resume the replication
            await replicationState.start();
            await replicationState.awaitInSync();

            // The document must be present on the remote
            const remoteDocs = await remoteCollection.find().exec();
            assert.strictEqual(
                remoteDocs.length,
                1,
                'document must reach the remote after pause-during-retry and resume'
            );

            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('should push all documents when paused during a failing push batch and resumed while the next batch is running', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({ local: 3, remote: 0 });
            const realPushHandler = getPushHandler(remoteCollection);

            let firstHandlerRunning: () => void = () => { };
            const firstHandlerRunningPromise = new Promise<void>(res => firstHandlerRunning = res);
            let failFirstHandler: () => void = () => { };
            const failFirstHandlerPromise = new Promise<void>(res => failFirstHandler = res);
            let secondModifierRunning: () => void = () => { };
            const secondModifierRunningPromise = new Promise<void>(res => secondModifierRunning = res);
            let continueSecondModifier: () => void = () => { };
            const continueSecondModifierPromise = new Promise<void>(res => continueSecondModifier = res);

            let handlerCalls = 0;
            let modifierCalls = 0;
            const replicationState = replicateRxCollection<HumanWithTimestampDocumentType, any>({
                collection: localCollection,
                replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                live: true,
                retryTime: 20,
                push: {
                    batchSize: 1,
                    modifier: async (doc) => {
                        modifierCalls++;
                        if (modifierCalls === 2) {
                            secondModifierRunning();
                            await continueSecondModifierPromise;
                        }
                        return doc;
                    },
                    handler: async (rows) => {
                        handlerCalls++;
                        if (handlerCalls === 1) {
                            firstHandlerRunning();
                            await failFirstHandlerPromise;
                            throw new Error('simulated network error');
                        }
                        return realPushHandler(rows);
                    }
                }
            });

            // pause while the first batch is in the push handler, then let that push fail
            await firstHandlerRunningPromise;
            await replicationState.pause();
            failFirstHandler();

            // resume while the second batch has not reached the push handler
            await secondModifierRunningPromise;
            await replicationState.start();
            continueSecondModifier();

            await replicationState.awaitInSync();

            const remoteDocs = await remoteCollection.find().exec();
            assert.strictEqual(
                remoteDocs.length,
                3,
                'documents of the batch that was paused must reach the remote after resume'
            );

            await localCollection.database.close();
            await remoteCollection.database.close();
        });
    });
    describe('#10338 metaDocument.isResolvedConflict matches wrapped fork _rev', () => {
        it('converges after concurrent pull and stale conflict push with defaultConflictHandler', async () => {
            const schema: RxJsonSchema<{ id: string; v: string; }> = {
                version: 0,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: { type: 'string', maxLength: 64 },
                    v: { type: 'string' },
                },
                required: ['id', 'v'],
            };
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                multiInstance: false,
            });
            const { items } = await db.addCollections({
                items: { schema },
            });
            const replicationIdentifier = 'issue-10338-default-' + randomToken(6);

            let master = { id: 'k', v: 'v1', _deleted: false };
            let seq = 1;
            const masterPull = (cp: { seq?: number; } | undefined) => {
                if (cp && (cp.seq || 0) >= seq) {
                    return Promise.resolve({ documents: [], checkpoint: cp });
                }
                return Promise.resolve({ documents: [{ ...master }], checkpoint: { seq } });
            };
            const masterPush = (rows: RxReplicationWriteToMasterRow<{ id: string; v: string; }>[]) => {
                const conflicts: WithDeleted<{ id: string; v: string; }>[] = [];
                for (const row of rows) {
                    const a = row.assumedMasterState;
                    const n = row.newDocumentState;
                    if (a && a.v === master.v && Boolean(a._deleted) === master._deleted) {
                        master = { id: n.id, v: n.v, _deleted: Boolean(n._deleted) };
                        seq += 1;
                    } else {
                        conflicts.push({ ...master });
                    }
                }
                return Promise.resolve(conflicts);
            };

            const init = replicateRxCollection<{ id: string; v: string; }, { seq?: number; }>({
                replicationIdentifier,
                collection: items,
                live: false,
                waitForLeadership: false,
                pull: { handler: masterPull },
                push: { handler: masterPush },
            });
            await init.awaitInSync();

            await ensureNotFalsy(await items.findOne('k').exec()).patch({ v: 'v2' });
            master = { id: 'k', v: 'v1b', _deleted: false };
            seq = 2;

            let releasePushReq: (() => void) | undefined;
            let releasePushResp: (() => void) | undefined;
            let releasePullReq: (() => void) | undefined;
            let releasePullResp: (() => void) | undefined;
            let pullCalls = 0;
            let pushCalls = 0;
            let capturedForkRevOnRetry: string | undefined;
            let capturedMetaRevOnRetry: string | undefined;

            const rep = replicateRxCollection<{ id: string; v: string; }, { seq?: number; }>({
                replicationIdentifier,
                collection: items,
                live: true,
                waitForLeadership: false,
                pull: {
                    handler: async (cp) => {
                        if (++pullCalls === 1) {
                            await new Promise<void>(r => {
                                releasePullReq = r;
                            });
                            const res = await masterPull(cp);
                            await new Promise<void>(r => {
                                releasePullResp = r;
                            });
                            return res;
                        }
                        return masterPull(cp);
                    }
                },
                push: {
                    handler: async (rows) => {
                        const call = ++pushCalls;
                        if (call === 1) {
                            await new Promise<void>(r => {
                                releasePushReq = r;
                            });
                            const res = await masterPush(rows);
                            await new Promise<void>(r => {
                                releasePushResp = r;
                            });
                            return res;
                        }
                        if (call === 2) {
                            const [retryForkDoc] = await items.storageInstance.findDocumentsById(['k'], true);
                            const [retryMetaDoc] = await ensureNotFalsy(rep.metaInstance).findDocumentsById(['k|0'], true);
                            capturedForkRevOnRetry = retryForkDoc._rev;
                            capturedMetaRevOnRetry = retryMetaDoc.isResolvedConflict;
                        }
                        return masterPush(rows);
                    }
                },
            });
            ensureReplicationHasNoErrors(rep);

            await waitUntil(() => Boolean(releasePullReq && releasePushReq));
            ensureNotFalsy(releasePushReq)();
            await waitUntil(() => Boolean(releasePushResp));

            master = { id: 'k', v: 'v3', _deleted: false };
            seq = 3;
            ensureNotFalsy(releasePullReq)();
            await waitUntil(() => Boolean(releasePullResp));
            ensureNotFalsy(releasePullResp)();
            await wait(25);
            ensureNotFalsy(releasePushResp)();

            await rep.awaitInSync();

            rep.reSync();
            await rep.awaitInSync();
            const clientDoc = ensureNotFalsy(await items.findOne('k').exec()).toJSON();
            const [finalMetaDoc] = await ensureNotFalsy(rep.metaInstance).findDocumentsById(['k|0'], true);

            assert.strictEqual(clientDoc.v, 'v3');
            assert.strictEqual(master.v, 'v3');
            assert.ok(capturedForkRevOnRetry, 'follow-up push should have read fork _rev');
            assert.strictEqual(capturedMetaRevOnRetry, capturedForkRevOnRetry);
            assert.strictEqual(finalMetaDoc.isResolvedConflict, undefined);

            await rep.cancel();
            await db.close();
        });

        it('pushes merged conflict resolution when custom conflictHandler.isEqual compares a subset of fields', async () => {
            type Doc = { id: string; v: string; updatedAt: number; };
            const schema: RxJsonSchema<Doc> = {
                version: 0,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: { type: 'string', maxLength: 64 },
                    v: { type: 'string' },
                    updatedAt: { type: 'number' },
                },
                required: ['id', 'v', 'updatedAt'],
            };
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                multiInstance: false,
            });
            const { items } = await db.addCollections({
                items: {
                    schema,
                    conflictHandler: {
                        isEqual(a: WithDeleted<Doc>, b: WithDeleted<Doc>) {
                            return a.updatedAt === b.updatedAt && Boolean(a._deleted) === Boolean(b._deleted);
                        },
                        resolve(i) {
                            return {
                                ...i.realMasterState,
                                v: 'merged',
                            };
                        }
                    }
                },
            });
            const replicationIdentifier = 'issue-10338-custom-' + randomToken(6);

            let master: WithDeleted<Doc> = { id: 'm', v: 'init', updatedAt: 100, _deleted: false };
            let seq = 1;
            const masterPull = (cp: { seq?: number; } | undefined) => {
                if (cp && (cp.seq || 0) >= seq) {
                    return Promise.resolve({ documents: [], checkpoint: cp });
                }
                return Promise.resolve({ documents: [{ ...master }], checkpoint: { seq } });
            };
            const masterPush = (rows: RxReplicationWriteToMasterRow<Doc>[]) => {
                const conflicts: WithDeleted<Doc>[] = [];
                for (const row of rows) {
                    const a = row.assumedMasterState;
                    const n = row.newDocumentState;
                    if (
                        a &&
                        a.v === master.v &&
                        a.updatedAt === master.updatedAt &&
                        Boolean(a._deleted) === Boolean(master._deleted)
                    ) {
                        master = { id: n.id, v: n.v, updatedAt: n.updatedAt, _deleted: Boolean(n._deleted) };
                        seq += 1;
                    } else {
                        conflicts.push({ ...master });
                    }
                }
                return Promise.resolve(conflicts);
            };

            const init = replicateRxCollection<Doc, { seq?: number; }>({
                replicationIdentifier,
                collection: items,
                live: false,
                waitForLeadership: false,
                pull: { handler: masterPull },
                push: { handler: masterPush },
            });
            await init.awaitInSync();

            // Diverge both sides while keeping the same updatedAt timestamp
            await ensureNotFalsy(await items.findOne('m').exec()).patch({ v: 'local', updatedAt: 200 });
            master = { id: 'm', v: 'remote', updatedAt: 200, _deleted: false };
            seq = 2;

            let pushCalls = 0;
            let capturedForkRevOnRetry: string | undefined;
            let capturedMetaRevOnRetry: string | undefined;
            const rep = replicateRxCollection<Doc, { seq?: number; }>({
                replicationIdentifier,
                collection: items,
                live: true,
                waitForLeadership: false,
                pull: { handler: masterPull },
                push: {
                    handler: async (rows) => {
                        if (++pushCalls === 2) {
                            const [retryForkDoc] = await items.storageInstance.findDocumentsById(['m'], true);
                            const [retryMetaDoc] = await ensureNotFalsy(rep.metaInstance).findDocumentsById(['m|0'], true);
                            capturedForkRevOnRetry = retryForkDoc._rev;
                            capturedMetaRevOnRetry = retryMetaDoc.isResolvedConflict;
                        }
                        return masterPush(rows);
                    }
                },
            });
            ensureReplicationHasNoErrors(rep);
            await rep.awaitInSync();

            const [finalMetaDoc] = await ensureNotFalsy(rep.metaInstance).findDocumentsById(['m|0'], true);

            assert.strictEqual(master.v, 'merged');
            assert.ok(capturedForkRevOnRetry, 'follow-up push should have read fork _rev');
            assert.strictEqual(capturedMetaRevOnRetry, capturedForkRevOnRetry);
            assert.strictEqual(finalMetaDoc.isResolvedConflict, undefined);

            await rep.cancel();
            await db.close();
        });
    });
});
