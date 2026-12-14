import assert from 'assert';
import { assertThrows, wait, waitUntil } from 'async-test-util';

import config from './config.ts';
import {
    schemaObjects,
    schemas,
    isFastMode,
    isNode,
    HumanDocumentType
} from '../../plugins/test-utils/index.mjs';
import {
    createRxDatabase,
    randomToken,
    addRxPlugin,
    RxCollection,
    RxJsonSchema,
    ensureNotFalsy,
    removeRxDatabase,
    RxStorage
} from '../../plugins/core/index.mjs';

import { replicateRxCollection } from '../../plugins/replication/index.mjs';

import { RxDBCleanupPlugin } from '../../plugins/cleanup/index.mjs';
import { wrappedValidateAjvStorage } from '../../plugins/validate-ajv/index.mjs';
import {
    getRxStorageLocalstorage,
    getLocalStorageMock
} from '../../plugins/storage-localstorage/index.mjs';
import { DEFAULT_CLEANUP_POLICY } from '../../plugins/cleanup/index.mjs';
import { RxDBStatePlugin } from '../../plugins/state/index.mjs';
addRxPlugin(RxDBCleanupPlugin);
addRxPlugin(RxDBStatePlugin);

describe('cleanup.test.js', () => {
    describe('basics', () => {
        it('should clean up the deleted documents', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                cleanupPolicy: {
                    awaitReplicationsInSync: false,
                    minimumCollectionAge: 0,
                    minimumDeletedTime: 0,
                    runEach: 10,
                    waitForLeadership: false
                }
            });
            const cols = await db.addCollections({
                humans: {
                    schema: schemas.human
                }
            });
            const collection: RxCollection<HumanDocumentType> = cols.humans;
            const notDeleted = await collection.insert(schemaObjects.humanData());
            const doc = await collection.insert(schemaObjects.humanData());
            await doc.remove();

            await waitUntil(async () => {
                await collection.cleanup(0);
                const deletedDocInStorage = await collection.storageInstance.findDocumentsById(
                    [
                        doc.primary,
                        notDeleted.primary
                    ],
                    true
                );
                assert.ok(deletedDocInStorage.find(d => d[collection.schema.primaryPath] === notDeleted.primary));
                const deletedDocStillInStorage = !!deletedDocInStorage.find(d => d[collection.schema.primaryPath] === doc.primary);
                return !deletedDocStillInStorage;
            });

            await db.close();
        });
        it('should work by manually calling RxCollection.cleanup()', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });
            const cols = await db.addCollections({
                humans: {
                    schema: schemas.human
                }
            });
            const collection: RxCollection<HumanDocumentType> = cols.humans;
            const notDeleted = await collection.insert(schemaObjects.humanData());
            const doc = await collection.insert(schemaObjects.humanData());
            await doc.remove();


            await collection.cleanup(0);
            const deletedDocInStorage = await collection.storageInstance.findDocumentsById(
                [
                    doc.primary,
                    notDeleted.primary
                ],
                true
            );
            assert.ok(deletedDocInStorage.length >= 1);

            await db.close();
        });
        it('a manual cleanup() on an instance that is not the leader must be run by the leader', async function () {
            if (!config.storage.hasMultiInstance) {
                return;
            }
            const name = randomToken(10);
            const createDb = async () => {
                const db = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    ignoreDuplicate: true
                });
                const cols = await db.addCollections({
                    humans: {
                        schema: schemas.human
                    }
                });
                const collection = cols.humans;
                const calls: number[] = [];
                const storageInstance = collection.storageInstance;
                const cleanupBefore = storageInstance.cleanup.bind(storageInstance);
                storageInstance.cleanup = (t: number) => {
                    calls.push(t);
                    return cleanupBefore(t);
                };
                return { db, collection, calls };
            };
            const leader = await createDb();
            await leader.db.waitForLeadership();
            const other = await createDb();
            assert.strictEqual(other.db.isLeader(), false);

            const doc = await other.collection.insert(schemaObjects.humanData());
            await doc.remove();

            // parallel calls from both instances must all be run by the leader
            const results = await Promise.all([
                other.collection.cleanup(0),
                other.collection.cleanup(0),
                leader.collection.cleanup(0)
            ]);
            assert.deepStrictEqual(results, [true, true, true]);
            assert.strictEqual(other.calls.length, 0);
            assert.ok(leader.calls.length > 0);
            leader.calls.forEach(t => assert.strictEqual(t, 0));

            const deletedDocInStorage = await other.collection.storageInstance.findDocumentsById(
                [doc.primary],
                true
            );
            assert.strictEqual(deletedDocInStorage.length, 0);

            /**
             * When the leader is closed, the other instance
             * becomes leader and runs the cleanup by itself.
             */
            await leader.db.close();
            assert.strictEqual(await other.collection.cleanup(0), true);
            assert.ok(other.calls.length > 0);

            await other.db.close();
        });
        it('cleanup runs must never overlap on multiple instances, no matter how they have been started', async function () {
            if (!config.storage.hasMultiInstance) {
                return;
            }
            const name = randomToken(10);
            let running = 0;
            let maxRunning = 0;
            const createDb = async () => {
                const db = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    ignoreDuplicate: true,
                    cleanupPolicy: {
                        minimumCollectionAge: 0,
                        minimumDeletedTime: 0,
                        runEach: 10,
                        waitForLeadership: false
                    }
                });
                const calls: number[] = [];
                const addCollection = async (collectionName: string) => {
                    const cols = await db.addCollections({
                        [collectionName]: {
                            schema: schemas.human
                        }
                    });
                    const collection = cols[collectionName];
                    const storageInstance = collection.storageInstance;
                    const cleanupBefore = storageInstance.cleanup.bind(storageInstance);
                    storageInstance.cleanup = async (t: number) => {
                        calls.push(t);
                        running++;
                        maxRunning = Math.max(maxRunning, running);
                        await wait(10);
                        try {
                            return await cleanupBefore(t);
                        } finally {
                            running--;
                        }
                    };
                    return collection;
                };
                return { db, calls, addCollection, collection: await addCollection('humans') };
            };
            const leader = await createDb();
            await leader.db.waitForLeadership();
            const other = await createDb();
            assert.strictEqual(other.db.isLeader(), false);

            // trigger the automatic cleanup on both instances and run manual ones in parallel
            const manualRuns: Promise<boolean>[] = [];
            for (let i = 0; i < 5; i++) {
                const doc = await other.collection.insert(schemaObjects.humanData());
                await doc.remove();
                manualRuns.push(other.collection.cleanup(0));
                manualRuns.push(leader.collection.cleanup(0));
                await wait(15);
            }
            await Promise.all(manualRuns);
            await waitUntil(() => running === 0);

            assert.strictEqual(maxRunning, 1);
            assert.strictEqual(other.calls.length, 0);
            assert.ok(leader.calls.length > 0);

            /**
             * A collection that the leader does not have
             * is cleaned up by the instance that has it.
             */
            const onlyOther = await other.addCollection('onlyother');
            const onlyOtherDoc = await onlyOther.insert(schemaObjects.humanData());
            await onlyOtherDoc.remove();
            assert.strictEqual(await onlyOther.cleanup(0), true);
            assert.ok(other.calls.length > 0);
            assert.strictEqual(maxRunning, 1);

            await other.db.close();
            await leader.db.close();
        });
        it('the automatic RxState cleanup of an instance that is not the leader must be run by the leader', async function () {
            if (!config.storage.hasMultiInstance) {
                return;
            }
            const name = randomToken(10);
            const createDb = async () => {
                const db = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    ignoreDuplicate: true,
                    cleanupPolicy: {
                        minimumCollectionAge: 0,
                        runEach: 10,
                        waitForLeadership: false
                    }
                });
                return db;
            };
            const leaderDb = await createDb();
            await leaderDb.waitForLeadership();
            const otherDb = await createDb();
            assert.strictEqual(otherDb.isLeader(), false);

            /**
             * The cleanup of a state removes its old operation documents,
             * so the removes show which instance has run the cleanup.
             */
            const spyOnState = async (db: typeof leaderDb) => {
                const state = await db.addState<any>('mystate');
                const result = { state, removes: 0 };
                state.collection.preRemove(() => {
                    result.removes++;
                }, false);
                return result;
            };
            const leader = await spyOnState(leaderDb);
            const other = await spyOnState(otherDb);

            // the cleanup of a state only runs when it has more than 5 write rows
            for (let i = 0; i < 10; i++) {
                await other.state.set('foo', () => 'bar' + i);
            }
            await waitUntil(() => leader.removes > 0);
            assert.strictEqual(other.removes, 0);
            assert.strictEqual(other.state.get('foo'), 'bar9');

            await otherDb.close();
            await leaderDb.close();
        });
        it('should release closed collections of an instance that is not the leader', async function () {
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
            const storage = config.storage.getStorage();
            const cleanupPolicy = {
                minimumCollectionAge: 0
            };
            const leaderDb = await createRxDatabase({
                name,
                storage,
                ignoreDuplicate: true,
                cleanupPolicy
            });
            await leaderDb.waitForLeadership();
            const otherDb = await createRxDatabase({
                name,
                storage,
                ignoreDuplicate: true,
                cleanupPolicy
            });
            assert.strictEqual(otherDb.isLeader(), false);

            /**
             * The collection is created and closed in its own function scope
             * so that only the WeakRef points to it afterwards.
             */
            async function addAndCloseCollection(collectionName: string): Promise<WeakRef<object>> {
                const cols = await otherDb.addCollections({
                    [collectionName]: {
                        schema: schemas.human
                    }
                });
                const collection = cols[collectionName];
                const ref = new WeakRef(collection);
                await wait(50);
                await collection.close();
                return ref;
            }
            const weakRefs: WeakRef<object>[] = [];
            for (let i = 0; i < 3; i++) {
                weakRefs.push(await addAndCloseCollection('humans' + i));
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

            await otherDb.close();
            await leaderDb.close();
        });
    });
    describe('cleanup and replication', () => {
        if (!config.storage.hasReplication) {
            return;
        }
        it('should pause the cleanup when a replication is not in sync', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                cleanupPolicy: {
                    awaitReplicationsInSync: true,
                    minimumCollectionAge: 0,
                    minimumDeletedTime: 0,
                    runEach: 10,
                    waitForLeadership: false
                }
            });
            const cols = await db.addCollections({
                humans: {
                    schema: schemas.human
                }
            });

            const collection: RxCollection<HumanDocumentType> = cols.humans;
            const replicationState = replicateRxCollection({
                collection,
                replicationIdentifier: 'my-rep',
                deletedField: '_deleted',
                pull: {
                    async handler() {
                        await wait(50);
                        throw new Error('never success');
                    }
                },
                live: true
            });

            const doc = await collection.insert(schemaObjects.humanData());
            await doc.remove();
            await wait(isFastMode() ? 200 : 500);

            /**
             * The deleted document still be there
             * because the errored replication
             * blocks the cleanup
             */
            const deletedDocInStorage = await collection.storageInstance.findDocumentsById(
                [doc.primary],
                true
            );
            assert.ok(deletedDocInStorage[0]);

            await replicationState.cancel();
            await db.remove();
        });
        it('cleanup() must resolve when a replication is canceled before its first sync', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });
            const cols = await db.addCollections({
                humans: {
                    schema: schemas.human
                }
            });
            const collection: RxCollection<HumanDocumentType> = cols.humans;

            let pullCalled: () => void = () => { };
            const pullCalledPromise = new Promise<void>(res => pullCalled = res);
            const replicationState = replicateRxCollection<HumanDocumentType, any>({
                collection,
                replicationIdentifier: 'my-rep-canceled',
                deletedField: '_deleted',
                retryTime: 10,
                waitForLeadership: false,
                pull: {
                    handler() {
                        pullCalled();
                        return Promise.reject(new Error('offline'));
                    }
                },
                live: true
            });
            await pullCalledPromise;

            const doc = await collection.insert(schemaObjects.humanData());
            await doc.remove();

            const cleanupPromise = collection.cleanup(0);
            await replicationState.cancel();

            const result = await Promise.race([
                cleanupPromise,
                wait(isFastMode() ? 2000 : 5000).then(() => 'timeout')
            ]);
            assert.strictEqual(result, true);

            await db.remove();
        });
        /**
         * While the metadata of a replication is append-only
         * we still have to run the cleanup on it because some storages
         * like the memory-mapped storage will do additional stuff like data crunching.
         */
        it('should also run a cleanup on the replication state meta data', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                cleanupPolicy: {
                    awaitReplicationsInSync: true,
                    minimumCollectionAge: 0,
                    minimumDeletedTime: 0,
                    runEach: 10,
                    waitForLeadership: false
                }
            });
            const cols = await db.addCollections({
                humans: {
                    schema: schemas.human
                }
            });

            const collection: RxCollection<HumanDocumentType> = cols.humans;
            const replicationState = replicateRxCollection<HumanDocumentType, any>({
                collection,
                replicationIdentifier: 'my-rep',
                deletedField: '_deleted',
                pull: {
                    handler() {
                        return Promise.resolve({
                            checkpoint: {},
                            documents: []
                        });
                    }
                },
                live: true
            });
            await replicationState.start();

            const replicationMetaInstance = ensureNotFalsy(replicationState.metaInstance);
            const cleanupBefore = replicationMetaInstance.cleanup.bind(replicationMetaInstance);

            let cleanupCalls = 0;
            replicationMetaInstance.cleanup = (x) => {
                cleanupCalls++;
                return cleanupBefore(x);
            };

            await collection.cleanup(0);
            assert.ok(cleanupCalls > 0, 'cleanup call count must be greater zero');

            await replicationState.cancel();
            await db.remove();
        });
    });
    describe('issues', () => {
        it('#8948 must find a document that was re-inserted after the cleanup purged its tombstone', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                eventReduce: true
            });
            const cols = await db.addCollections({
                humans: {
                    schema: schemas.human
                }
            });
            const collection: RxCollection<HumanDocumentType> = cols.humans;

            const docData = schemaObjects.humanData('foobar');
            await collection.insert(docData);
            const doc = await collection.findOne(docData.passportId).exec(true);
            await doc.remove();
            await collection.cleanup(0);

            // the cleanup purged the tombstone, so this write starts a new revision chain
            await collection.insert(docData);

            const byId = await collection.findOne(docData.passportId).exec();
            assert.ok(byId, 'findOne() by primary key must return the re-inserted document');

            const bySelector = await collection.find({
                selector: { passportId: docData.passportId }
            }).exec();
            assert.strictEqual(bySelector.length, 1);

            const latest = collection._docCache.getLatestDocumentDataIfExists(docData.passportId);
            assert.strictEqual(ensureNotFalsy(latest)._deleted, false);

            await db.close();
        });
        /**
         * Runs on the storage of the test config and on the localStorage storage,
         * because the localStorage storage has its own cleanup index.
         */
        const tombstoneBulkStorages: { name: string; getStorage: () => RxStorage<any, any>; }[] = [
            {
                name: config.storage.name,
                getStorage: () => config.storage.getStorage()
            },
            {
                name: 'localstorage with mock',
                getStorage: () => wrappedValidateAjvStorage({
                    storage: getRxStorageLocalstorage({ localStorage: getLocalStorageMock() })
                })
            }
        ];
        tombstoneBulkStorages.forEach(testStorage => it('must not purge a re-inserted document when its tombstone was written in the same bulk write as other tombstones (' + testStorage.name + ')', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: testStorage.getStorage()
            });
            const cols = await db.addCollections({
                humans: {
                    schema: schemas.human
                }
            });
            const collection: RxCollection<HumanDocumentType> = cols.humans;

            const ids = ['a', 'b', 'c', 'd'];
            const docsData = ids.map(id => schemaObjects.humanData(id));
            await collection.bulkInsert(docsData);

            // one bulk write, so all tombstones share the same _meta.lwt
            const removeResult = await collection.bulkRemove(ids);
            assert.strictEqual(removeResult.success.length, ids.length);
            assert.strictEqual(removeResult.error.length, 0);

            await collection.insert(docsData[0]);
            await collection.cleanup(0);

            const byId = await collection.findOne('a').exec();
            assert.ok(byId, 'findOne() must return the live document after the cleanup');
            const all = await collection.find().exec();
            assert.deepStrictEqual(all.map(d => d.passportId), ['a']);
            const bySelector = await collection.find({
                selector: { firstName: docsData[0].firstName }
            }).exec();
            assert.deepStrictEqual(bySelector.map(d => d.passportId), ['a']);

            // a second run must not throw
            await collection.cleanup(0);

            // the purged tombstones must not block new writes and later cleanups
            await collection.bulkInsert(docsData.slice(1));
            await collection.bulkRemove(['a', 'c']);
            await collection.cleanup(0);
            const remaining = await collection.find({ sort: [{ passportId: 'asc' }] }).exec();
            assert.deepStrictEqual(remaining.map(d => d.passportId), ['b', 'd']);

            await db.close();
        }));
        it('must throw a CONFLICT when an outdated document instance writes to a document that was re-inserted after the cleanup', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });
            const cols = await db.addCollections({
                humans: {
                    schema: schemas.human
                }
            });
            const collection: RxCollection<HumanDocumentType> = cols.humans;

            const docData = schemaObjects.humanData('foobar');
            docData.firstName = 'old';
            const oldDoc = await collection.insert(docData);
            await oldDoc.remove();
            await collection.cleanup(0);

            const newDoc = await collection.insert(Object.assign({}, docData, { firstName: 'new' }));
            assert.strictEqual(newDoc.firstName, 'new');

            await assertThrows(
                () => oldDoc.patch({ age: 99 }),
                'RxError',
                'CONFLICT'
            );

            const stored = await collection.findOne(docData.passportId).exec(true);
            assert.strictEqual(stored.firstName, 'new');
            assert.strictEqual(stored.age, docData.age);

            // writes on the current document instance still work
            await stored.patch({ age: 50 });
            const afterPatch = await collection.findOne(docData.passportId).exec(true);
            assert.strictEqual(afterPatch.firstName, 'new');
            assert.strictEqual(afterPatch.age, 50);

            await db.close();
        });
        it('incremental writes of an outdated document instance and incrementalUpsert() must resolve when the document was re-inserted after the cleanup', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });
            const cols = await db.addCollections({
                humans: {
                    schema: schemas.human
                }
            });
            const collection: RxCollection<HumanDocumentType> = cols.humans;
            let preSaveCalls = 0;
            collection.preSave(() => {
                preSaveCalls++;
                if (preSaveCalls > 50) {
                    throw new Error('too many preSave calls: ' + preSaveCalls);
                }
            }, false);

            const otherDoc = await collection.insert(schemaObjects.humanData('other'));
            const docData = schemaObjects.humanData('foobar');
            const firstDoc = await collection.insert(docData);
            const oldDoc = await firstDoc.incrementalPatch({ age: 10 });
            await oldDoc.incrementalPatch({ age: 20 });
            await oldDoc.getLatest().remove();
            await collection.cleanup(0);
            await collection.insert(docData);

            await Promise.all([
                otherDoc.incrementalPatch({ age: 30 }),
                collection.incrementalUpsert(Object.assign({}, docData, { firstName: 'upserted' })),
                oldDoc.incrementalPatch({ age: 40 })
            ]);

            const stored = await collection.findOne(docData.passportId).exec(true);
            assert.strictEqual(stored.firstName, 'upserted');
            assert.strictEqual(stored.age, 40);

            await db.close();
        });
        it('incrementalUpsert() must write the document when its deleted state was purged by the cleanup', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });
            const cols = await db.addCollections({
                humans: {
                    schema: schemas.human
                }
            });
            const collection: RxCollection<HumanDocumentType> = cols.humans;

            await collection.bulkInsert([
                schemaObjects.humanData('a', 10),
                schemaObjects.humanData('b', 20),
                schemaObjects.humanData('c', 30)
            ]);
            const doc = await collection.findOne('a').exec(true);
            await doc.remove();
            await collection.cleanup(0);

            const docData = schemaObjects.humanData('a', 40);
            docData.firstName = 'upserted';
            await collection.incrementalUpsert(docData);

            const stored = await collection.findOne('a').exec(true);
            assert.strictEqual(stored.firstName, 'upserted');
            const all = await collection.find({ sort: [{ passportId: 'asc' }] }).exec();
            assert.deepStrictEqual(all.map(d => d.passportId), ['a', 'b', 'c']);
            assert.strictEqual(await collection.count().exec(), 3);

            await stored.incrementalPatch({ age: 50 });
            const afterPatch = await collection.findOne('a').exec(true);
            assert.strictEqual(afterPatch.age, 50);

            await db.close();
        });
        it('minimumDeletedTime not respected', async () => {
            const dbName = 'test-cleanup-' + Date.now() + '-' + randomToken(10);
            try {
                await removeRxDatabase(dbName, config.storage.getStorage());
            } catch (err) { }
            const db = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
                eventReduce: true,
                multiInstance: false
            });
            const cols = await db.addCollections({
                human: {
                    schema: schemas.human
                }
            });
            const col = cols.human;

            const storageInstance = col.storageInstance.originalStorageInstance;
            const cleanupBefore = storageInstance.cleanup.bind(storageInstance);

            const calls: number[] = [];
            storageInstance.cleanup = (t) => {
                calls.push(t);
                return cleanupBefore(t);
            };

            await col.cleanup(0);
            await col.cleanup(5);
            await col.cleanup();


            assert.strictEqual(calls[0], 0);
            assert.strictEqual(calls[1], 5);
            assert.strictEqual(calls[2], DEFAULT_CLEANUP_POLICY.minimumDeletedTime);

            await col.database.remove();
        });
        it('should correctly loop cleanup when storage cleanup returns false (batched cleanup)', async () => {
            /**
             * Some storages like FoundationDB clean up in batches
             * and return false from cleanup() to indicate more work is needed.
             * The cleanup loop must continue calling cleanup() until all calls return true.
             * @link https://github.com/pubkey/rxdb/issues/cleanup-batched
             */
            const baseStorage = config.storage.getStorage();
            const origCreateStorageInstance = baseStorage.createStorageInstance.bind(baseStorage);

            /**
             * Wrap the storage to simulate batched cleanup:
             * - First cleanup() call returns false without cleaning (more work needed)
             * - Second cleanup() call does the real cleanup and returns true
             */
            const wrappedStorage: typeof baseStorage = Object.assign(
                {},
                baseStorage,
                {
                    createStorageInstance(params: any) {
                        return origCreateStorageInstance(params).then((instance: any) => {
                            const origCleanup = instance.cleanup.bind(instance);
                            let cleanupCallCount = 0;
                            instance.cleanup = function (minimumDeletedTime: number) {
                                cleanupCallCount++;
                                if (cleanupCallCount === 1) {
                                    // simulate batched cleanup: not done yet
                                    return Promise.resolve(false);
                                }
                                return origCleanup(minimumDeletedTime);
                            };
                            return instance;
                        });
                    }
                }
            );

            const db = await createRxDatabase({
                name: randomToken(10),
                storage: wrappedStorage,
                cleanupPolicy: {
                    awaitReplicationsInSync: false,
                    minimumCollectionAge: 200000,
                    minimumDeletedTime: 0,
                    runEach: 200000,
                    waitForLeadership: false
                }
            });
            const cols = await db.addCollections({
                humans: {
                    schema: schemas.human
                }
            });
            const collection: RxCollection<HumanDocumentType> = cols.humans;

            const doc = await collection.insert(schemaObjects.humanData());
            const docPrimary = doc.primary;
            const deletedDoc = await doc.remove();

            /**
             * The storage only purges documents whose _meta.lwt is lower than its own now().
             * When the storage runs in another JavaScript context (like the worker storage),
             * its now() has its own sub-millisecond counter and can return a value lower
             * than the lwt that was set in the main thread during the same millisecond.
             * So wait until the clock has passed the lwt, otherwise the real cleanup call
             * can randomly skip the document.
             */
            const deletedLwt = deletedDoc.toJSON(true)._meta.lwt;
            await waitUntil(() => Date.now() > deletedLwt + 1);

            // cleanup() should loop internally: first call returns false, second does real work
            await collection.cleanup(0);

            // Verify the deleted document was actually cleaned up from storage
            const docsInStorage = await collection.storageInstance.findDocumentsById(
                [docPrimary],
                true
            );
            const deletedDocStillExists = !!docsInStorage.find(
                (d: any) => d[collection.schema.primaryPath] === docPrimary
            );
            assert.strictEqual(
                deletedDocStillExists,
                false,
                'deleted document should be removed after cleanup even when storage returns false on first call'
            );

            await db.close();
        });
        it('cleanup() should return true as stated by the TypeScript return type', async () => {
            /**
             * RxCollection.cleanup() is declared to return Promise<boolean>
             * where true means all cleanable documents have been removed.
             * But the cleanup plugin implementation returns Promise<void> (undefined at runtime),
             * so the return value does not match the declared type.
             */
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                cleanupPolicy: {
                    awaitReplicationsInSync: false,
                    minimumCollectionAge: 200000,
                    minimumDeletedTime: 0,
                    runEach: 200000,
                    waitForLeadership: false
                }
            });
            const cols = await db.addCollections({
                humans: {
                    schema: schemas.human
                }
            });
            const collection: RxCollection<HumanDocumentType> = cols.humans;

            // insert and delete a document
            const doc = await collection.insert(schemaObjects.humanData());
            await doc.remove();

            // cleanup(0) should return true when done
            const result = await collection.cleanup(0);
            assert.strictEqual(typeof result, 'boolean', 'cleanup() must return a boolean, not ' + typeof result);
            assert.strictEqual(result, true, 'cleanup() must return true when all deleted documents have been cleaned up');

            // also test cleanup without arguments
            const result2 = await collection.cleanup();
            assert.strictEqual(typeof result2, 'boolean', 'cleanup() without args must also return a boolean');
            assert.strictEqual(result2, true);

            await db.close();
        });
        it('closing the database while the RxState cleanup waits for idle must not cause an unhandled rejection', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                multiInstance: false,
                cleanupPolicy: {
                    minimumCollectionAge: 0,
                    minimumDeletedTime: 0,
                    runEach: 10,
                    waitForLeadership: false
                }
            });
            await db.addState();

            const unhandled: any[] = [];
            const nodeHandler = (err: any) => unhandled.push(err);
            const browserHandler = (event: any) => {
                event.preventDefault();
                unhandled.push(event.reason);
            };
            /**
             * The listener is prepended so that the test fails with an assertion
             * before the global handlers of the test setup exit the process.
             */
            const otherNodeHandlers = isNode ? process.listeners('unhandledRejection') : [];
            if (isNode) {
                process.removeAllListeners('unhandledRejection');
                process.on('unhandledRejection', nodeHandler);
            } else if (typeof window !== 'undefined') {
                window.addEventListener('unhandledrejection', browserHandler, true);
            }

            try {
                await db.close();
                await wait(isFastMode() ? 100 : 300);
            } finally {
                if (isNode) {
                    process.removeListener('unhandledRejection', nodeHandler);
                    otherNodeHandlers.forEach(handler => process.on('unhandledRejection', handler));
                } else if (typeof window !== 'undefined') {
                    window.removeEventListener('unhandledrejection', browserHandler, true);
                }
            }

            assert.deepStrictEqual(
                unhandled.map(err => err && err.code ? err.code : err),
                []
            );
        });
        it('must not start a cleanup timer on a removed collection when a collection with the same name is added again', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                multiInstance: false,
                cleanupPolicy: {
                    minimumCollectionAge: 0,
                    minimumDeletedTime: 0,
                    runEach: 200000,
                    waitForLeadership: false
                }
            });
            await db.addCollections({
                humans: {
                    schema: schemas.human
                }
            });
            const oldCollection: RxCollection<HumanDocumentType> = db.humans;
            await wait(isFastMode() ? 100 : 300);

            await oldCollection.remove();
            await db.addCollections({
                humans: {
                    schema: schemas.human
                }
            });
            await db.humans.insert(schemaObjects.humanData());
            await wait(isFastMode() ? 50 : 150);

            assert.ok(oldCollection.closed);
            assert.strictEqual(oldCollection.timeouts.size, 0);

            await db.close();
        });
        it('fields with umlauts and emojis could break the state after cleanup in some storages', async () => {
            type DocType = {
                id: string;
                name: string;
            };
            const db = await createRxDatabase<{ projects: RxCollection<DocType>; }>({
                name: randomToken(10),
                storage: wrappedValidateAjvStorage({
                    storage: config.storage.getStorage()
                }),
                multiInstance: false
            });
            const stringWithStrangeChars = 'umläääut and flag emoji 🏳️‍🌈 and smiley emoji 😃';
            const docData: DocType = {
                id: 'myid with ' + stringWithStrangeChars,
                name: 'field with ' + stringWithStrangeChars
            };
            const schema: RxJsonSchema<DocType> = {
                keyCompression: false,
                version: 0,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 80,
                    },
                    name: {
                        type: 'string',
                    }
                },
                required: ['id', 'name'],
            };
            await db.addCollections({
                projects: {
                    schema
                },
            });
            const collection = db.collections.projects;

            // insert and update a document
            await collection.bulkInsert([docData]);
            await collection.bulkUpsert([docData]);
            await collection.cleanup(0);

            const resultAfterCleanup = await collection.find({ selector: { name: { $ne: 'query1' } } }).exec();
            assert.strictEqual(resultAfterCleanup.length, 1);

            // again with update
            const docData2: DocType = {
                id: 'myid2 with ' + stringWithStrangeChars,
                name: 'field2 with ' + stringWithStrangeChars
            };
            const doc2 = await collection.insert(docData2);
            await doc2.incrementalPatch({ name: 'updated field2 with ' + stringWithStrangeChars });
            await collection.cleanup(0);

            const resultAfterCleanup2 = await collection.find({ selector: { name: { $ne: 'query2' } } }).exec();
            assert.strictEqual(resultAfterCleanup2.length, 2);

            // after delete
            await doc2.getLatest().remove();
            await collection.cleanup(0);

            const resultAfterCleanup3 = await collection.find({ selector: { name: { $ne: 'query3' } } }).exec();
            assert.strictEqual(resultAfterCleanup3.length, 1);

            await db.close();
        });
    });
});
