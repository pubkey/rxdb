import assert from 'assert';
import { firstValueFrom } from 'rxjs';
import config from './config.ts';
import AsyncTestUtil, { assertThrows, wait, waitUntil } from 'async-test-util';

import {
    humanData,
    humansCollection,
    isFastMode,
    schemaObjects,
    schemas,
    isDeno,
    EXAMPLE_REVISION_1
} from '../../plugins/test-utils/index.mjs';

import {
    createRxDatabase,
    randomToken,
    promiseWait,
    clone,
    lastOfArray,
    addRxPlugin,
    RxCollection,
    createBlob,
    ensureNotFalsy,
    MigrationStrategies,
    MigrationStrategy,
    STORAGE_TOKEN_DOCUMENT_ID,
    RxDocumentData,
    InternalStoreStorageTokenDocType,
    rxStorageInstanceToReplicationHandler,
    getPrimaryKeyOfInternalDocument,
    INTERNAL_CONTEXT_COLLECTION,
    RxStorage,
    RxJsonSchema,
    RxDatabase,
    deepEqual,
    now,
    getDefaultRevision,
    getDefaultRxDocumentMeta
} from '../../plugins/core/index.mjs';

import {
    RxMigrationState,
    RxMigrationStatus,
    getOldCollectionMeta,
    MIGRATION_LEADER_TIMING,
    setMigrationLeaderTiming
} from '../../plugins/migration-schema/index.mjs';

import { RxDBMigrationPlugin } from '../../plugins/migration-schema/index.mjs';
import { RxDBAttachmentsPlugin } from '../../plugins/attachments/index.mjs';
import { replicateRxCollection } from '../../plugins/replication/index.mjs';
import {
    ensureReplicationHasNoErrors,
    getEncryptedStorage,
    getPassword
} from '../../plugins/test-utils/index.mjs';
import { SimpleHumanAgeDocumentType } from '../../src/plugins/test-utils/schema-objects.ts';
import { RxDBLeaderElectionPlugin } from '../../plugins/leader-election/index.mjs';
import { RxDBUpdatePlugin } from '../../plugins/update/index.mjs';
import { RxDBLocalDocumentsPlugin } from '../../plugins/local-documents/index.mjs';


describe('migration-schema.test.ts', function () {
    addRxPlugin(RxDBUpdatePlugin);
    addRxPlugin(RxDBLeaderElectionPlugin);
    this.timeout(1000 * 20);
    if (
        !config.storage.hasPersistence ||
        !config.storage.hasReplication
    ) {
        return;
    }
    addRxPlugin(RxDBMigrationPlugin);

    if (config.storage.hasAttachments) {
        addRxPlugin(RxDBAttachmentsPlugin);
    }

    describe('.create() with migrationStrategies', () => {
        describe('positive', () => {
            it('ok to create with strategies', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                });
                await db.addCollections({
                    foobar: {
                        schema: schemas.simpleHumanV3,
                        autoMigrate: false,
                        migrationStrategies: {
                            1: () => { },
                            2: () => { },
                            3: () => { }
                        }
                    }
                });
                db.close();
            });
            it('create same collection with different schema-versions', async () => {
                const colName = 'human';
                const name = randomToken(10);
                const db = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    ignoreDuplicate: true
                });
                await db.addCollections({
                    [colName]: {
                        schema: schemas.human,
                        autoMigrate: false
                    }
                });

                const db2 = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    ignoreDuplicate: true
                });
                await db2.addCollections({
                    [colName]: {
                        schema: schemas.simpleHumanV3,
                        autoMigrate: false,
                        migrationStrategies: {
                            1: () => { },
                            2: () => { },
                            3: () => { }
                        }
                    }
                });
                db.close();
                db2.close();
            });
        });
        describe('negative', () => {
            it('should throw when array', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                });
                await AsyncTestUtil.assertThrows(
                    () => db.addCollections({
                        foobar: {
                            schema: schemas.human,
                            autoMigrate: false,
                            migrationStrategies: [] as any
                        }
                    }),
                    'RxTypeError'
                );
                db.close();
            });
            it('should throw when property no number', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                });
                await AsyncTestUtil.assertThrows(
                    () => db.addCollections({
                        foobar: {
                            schema: schemas.human,
                            autoMigrate: false,
                            migrationStrategies: {
                                foo: function () { }
                            }
                        }
                    } as any),
                    'RxError'
                );
                db.close();
            });
            it('should throw when property no non-float-number', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                });
                await AsyncTestUtil.assertThrows(
                    () => db.addCollections({
                        foobar: {
                            schema: schemas.human,
                            autoMigrate: false,
                            migrationStrategies: {
                                '1.1': function () { }
                            }
                        }
                    }),
                    'RxError'
                );
                db.close();
            });
            it('should throw when property-value no function', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                });
                await AsyncTestUtil.assertThrows(
                    () => db.addCollections({
                        foobar: {
                            schema: schemas.human,
                            autoMigrate: false,
                            migrationStrategies: {
                                1: 'foobar'
                            }
                        }
                    } as any),
                    'RxError'
                );
                db.close();
            });
            it('should report the type of the non-function strategy value', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                });
                let thrown: any;
                try {
                    await db.addCollections({
                        foobar: {
                            schema: schemas.simpleHumanV3,
                            autoMigrate: false,
                            migrationStrategies: {
                                1: () => { },
                                2: 'notAFunction',
                                3: () => { }
                            }
                        }
                    } as any);
                } catch (err) {
                    thrown = err;
                }
                assert.ok(thrown);
                assert.strictEqual(thrown.code, 'COL13');
                assert.strictEqual(thrown.parameters.type, 'string');
                db.close();
            });
            it('throw when strategy missing', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                });
                await AsyncTestUtil.assertThrows(
                    () => db.addCollections({
                        foobar: {
                            schema: schemas.simpleHumanV3,
                            autoMigrate: false,
                            migrationStrategies: {
                                1: () => { },
                                3: () => { }
                            }
                        }
                    }),
                    'RxError'
                );
                db.close();
            });
        });
    });
    describe('getOldCollectionMeta()', () => {
        it('should NOT get an older version', async () => {
            const colName = 'human';
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
            });
            const cols = await db.addCollections({
                [colName]: {
                    schema: schemas.simpleHumanV3,
                    autoMigrate: false,
                    migrationStrategies: {
                        1: () => { },
                        2: () => { },
                        3: () => { }
                    }
                }
            });
            const col = cols[colName];
            const old = await getOldCollectionMeta(col.getMigrationState());
            assert.deepStrictEqual(old, undefined);
            db.close();
        });
        it('should get an older version', async () => {
            const name = randomToken(10);
            const colName = 'human';
            const db = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                ignoreDuplicate: true
            });
            await db.addCollections({
                [colName]: {
                    schema: schemas.simpleHuman,
                    autoMigrate: false
                }
            });

            const db2 = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                ignoreDuplicate: true
            });
            const cols2 = await db2.addCollections({
                [colName]: {
                    schema: schemas.simpleHumanV3,
                    autoMigrate: false,
                    migrationStrategies: {
                        1: () => { },
                        2: () => { },
                        3: () => { }
                    }
                }
            });
            const col2 = cols2[colName];
            const oldCollectionMeta = await getOldCollectionMeta(col2.getMigrationState());
            assert.ok(oldCollectionMeta);

            // ensure it is an OldCollection
            assert.ok(oldCollectionMeta.data.schema);

            db.close();
            db2.close();
        });
    });
    describe('migration basics', () => {
        describe('.remove()', () => {
            it('should delete the old storage instance with all its content', async () => {
                if (!config.storage.hasMultiInstance) {
                    return;
                }
                const dbName = randomToken(10);
                const col = await humansCollection.createMigrationCollection(10, {}, dbName, true);
                await col.database.close();


                const db = await createRxDatabase<{ human: RxCollection<SimpleHumanAgeDocumentType>; }>({
                    name: dbName,
                    storage: config.storage.getStorage(),
                    ignoreDuplicate: true
                });
                const cols = await db.addCollections({
                    human: {
                        schema: schemas.simpleHuman,
                    }
                });
                const newCollection = cols.human;
                const docsAfter = await newCollection.find().exec();
                assert.strictEqual(docsAfter.length, 0);
                await db.close();
            });
            it('should remove a collection or database that has an unfinished migration', async () => {
                addRxPlugin(RxDBLocalDocumentsPlugin);
                const removeFunctions: ((col: RxCollection<any>) => Promise<any>)[] = [
                    col => col.database.remove(),
                    col => col.remove()
                ];
                for (const removeFunction of removeFunctions) {
                    const dbName = randomToken(10);
                    const col = await humansCollection.createMigrationCollection(3, {}, dbName, false);
                    assert.strictEqual(await col.migrationNeeded(), true);
                    await removeFunction(col);
                    await col.database.close();

                    const db = await createRxDatabase<{ human: RxCollection<SimpleHumanAgeDocumentType>; }>({
                        name: dbName,
                        storage: config.storage.getStorage()
                    });
                    const cols = await db.addCollections({
                        human: {
                            schema: schemas.simpleHuman
                        }
                    });
                    const docsAfter = await cols.human.find().exec();
                    assert.strictEqual(docsAfter.length, 0);
                    await db.remove();
                }
            });
            it('should migrate the documents of a collection that was removed after a finished migration and added again', async () => {
                const dbName = randomToken(10);
                const getSchema = (version: number): RxJsonSchema<{ id: string; value: number; }> => ({
                    version,
                    primaryKey: 'id',
                    type: 'object',
                    properties: {
                        id: {
                            type: 'string',
                            maxLength: 100
                        },
                        value: {
                            type: 'number'
                        }
                    },
                    required: ['id', 'value']
                });
                const migrationStrategies = {
                    1: (oldDoc: any) => {
                        oldDoc.value = oldDoc.value + 100;
                        return oldDoc;
                    }
                };
                const insertDocuments = async (db: RxDatabase) => {
                    await db.addCollections({
                        items: {
                            schema: getSchema(0)
                        }
                    });
                    await db.items.bulkInsert(
                        new Array(5).fill(0).map((_v, i) => ({ id: 'doc' + i, value: i }))
                    );
                    await db.close();
                };

                await insertDocuments(await createRxDatabase({
                    name: dbName,
                    storage: config.storage.getStorage()
                }));
                const db1 = await createRxDatabase({
                    name: dbName,
                    storage: config.storage.getStorage()
                });
                await db1.addCollections({
                    items: {
                        schema: getSchema(1),
                        migrationStrategies
                    }
                });
                assert.strictEqual(await db1.items.count().exec(), 5);
                await db1.items.remove();
                await insertDocuments(db1);

                const db2 = await createRxDatabase({
                    name: dbName,
                    storage: config.storage.getStorage()
                });
                await db2.addCollections({
                    items: {
                        schema: getSchema(1),
                        migrationStrategies
                    }
                });
                const docs = await db2.items.find().exec();
                assert.deepStrictEqual(
                    docs.map(d => d.value).sort((a, b) => a - b),
                    [100, 101, 102, 103, 104]
                );
                await db2.items.insert({ id: 'new', value: 1 });
                await db2.remove();
            });
        });
        describe('.migrate()', () => {
            it('should resolve finished when no docs', async () => {
                const col = await humansCollection.createMigrationCollection(0);
                await col.migratePromise();
                await col.database.close();
            });
            it('should resolve finished when some docs are in the collection', async () => {
                const col = await humansCollection.createMigrationCollection(isFastMode() ? 3 : 10, {
                    3: (doc: any) => {
                        doc.age = parseInt(doc.age, 10);
                        return doc;
                    }
                });
                await col.migratePromise();

                // check if in new collection
                const docs = await col.find().exec();
                assert.strictEqual(docs.length, isFastMode() ? 3 : 10);
                await col.database.close();
            });
            it('should emit status updates', async () => {
                const docsAmount = isFastMode() ? 3 : 10;

                const col = await humansCollection.createMigrationCollection(
                    docsAmount,
                    {
                        3: async (doc: any) => {
                            await promiseWait(10);
                            doc.age = parseInt(doc.age, 10);
                            return doc;
                        }
                    }
                );

                const state$ = col.getMigrationState().$;
                const states: RxMigrationStatus[] = [];
                const sub = state$.subscribe(state => {
                    states.push(state);
                });

                await col.migratePromise(1);

                await waitUntil(() => lastOfArray(states)?.status === 'DONE');
                assert.ok(states.length >= 3);

                sub.unsubscribe();
                await col.database.remove();
            });

            it('should remove the document when migration-strategy returns null', async () => {
                const col = await humansCollection.createMigrationCollection(isFastMode() ? 3 : 10, {
                    3: () => {
                        return null;
                    }
                });

                await col.migratePromise();
                const docs = await col.find().exec();
                assert.strictEqual(docs.length, 0);

                col.database.close();
            });
            it('should throw when document cannot be migrated', async () => {
                const col = await humansCollection.createMigrationCollection(isFastMode() ? 3 : 10, {
                    3: () => {
                        throw new Error('foobarInStrategy');
                    }
                });

                await AsyncTestUtil.assertThrows(
                    () => col.migratePromise(),
                    'RxError',
                    'DM4'
                );
                await col.database.close();
            });
        });
        describe('.migratePromise()', () => {
            describe('positive', () => {
                it('should resolve when nothing to migrate', async () => {
                    const col = await humansCollection.createMigrationCollection(0, {});
                    await col.migratePromise();
                    await col.database.close();
                });

                it('should resolve when migrating data', async () => {
                    const col = await humansCollection.createMigrationCollection(5, {
                        3: (doc: any) => {
                            doc.age = parseInt(doc.age, 10);
                            return doc;
                        }
                    });
                    await col.migratePromise();
                    const docs = await col.find().exec();
                    assert.strictEqual(docs.length, 5);
                    await col.database.remove();
                });
                [false, true].forEach(multiInstance => describe('multiple calls in the same tick with multiInstance: ' + multiInstance, () => {
                    const docsAmount = 25;
                    async function createCollectionWithCountedStrategyCalls() {
                        const name = randomToken(10);
                        const db = await createRxDatabase({
                            name,
                            storage: config.storage.getStorage(),
                            multiInstance
                        });
                        const cols = await db.addCollections({
                            human: {
                                schema: schemas.simpleHuman
                            }
                        });
                        await cols.human.bulkInsert(
                            new Array(docsAmount).fill(0).map(() => schemaObjects.simpleHumanAge())
                        );
                        await db.close();

                        const db2 = await createRxDatabase({
                            name,
                            storage: config.storage.getStorage(),
                            multiInstance
                        });
                        const strategyCalls = { count: 0 };
                        const cols2 = await db2.addCollections({
                            human: {
                                schema: schemas.simpleHumanV3,
                                autoMigrate: false,
                                migrationStrategies: {
                                    1: (doc: any) => doc,
                                    2: (doc: any) => doc,
                                    3: (doc: any) => {
                                        strategyCalls.count = strategyCalls.count + 1;
                                        doc.age = parseInt(doc.age, 10);
                                        return doc;
                                    }
                                }
                            }
                        });
                        return {
                            collection: cols2.human,
                            strategyCalls
                        };
                    }
                    async function assertMigratedOnce(
                        collection: RxCollection,
                        strategyCalls: { count: number; },
                        status: RxMigrationStatus
                    ) {
                        assert.strictEqual(strategyCalls.count, docsAmount);
                        assert.strictEqual(status.status, 'DONE');
                        assert.deepStrictEqual(status.count, {
                            total: docsAmount,
                            handled: docsAmount,
                            percent: 100
                        });
                        const docs = await collection.find().exec();
                        assert.strictEqual(docs.length, docsAmount);
                    }
                    it('should run the migration once on startMigration() followed by migratePromise()', async () => {
                        const { collection, strategyCalls } = await createCollectionWithCountedStrategyCalls();
                        const startPromise = collection.startMigration(10);
                        const status = await collection.migratePromise(10);
                        await startPromise;
                        await assertMigratedOnce(collection, strategyCalls, status);
                        await collection.database.remove();
                    });
                    it('should run the migration once on two migratePromise() calls', async () => {
                        const { collection, strategyCalls } = await createCollectionWithCountedStrategyCalls();
                        const [status1, status2] = await Promise.all([
                            collection.migratePromise(10),
                            collection.migratePromise(10)
                        ]);
                        await assertMigratedOnce(collection, strategyCalls, status1);
                        assert.deepStrictEqual(status2, status1);
                        await collection.database.remove();
                    });
                    it('should run the migration once on two startMigration() calls', async () => {
                        const { collection, strategyCalls } = await createCollectionWithCountedStrategyCalls();
                        await Promise.all([
                            collection.startMigration(10),
                            collection.startMigration(10)
                        ]);
                        const status = await collection.getMigrationState().getStatus();
                        await assertMigratedOnce(collection, strategyCalls, status);
                        await collection.database.remove();
                    });
                    it('should run the migration once on migratePromise() followed by startMigration()', async () => {
                        const { collection, strategyCalls } = await createCollectionWithCountedStrategyCalls();
                        const [status] = await Promise.all([
                            collection.migratePromise(10),
                            collection.startMigration(10)
                        ]);
                        await assertMigratedOnce(collection, strategyCalls, status);
                        await collection.database.remove();
                    });
                }));
            });
            describe('negative', () => {
                it('should reject when migration fails', async () => {
                    const col = await humansCollection.createMigrationCollection(5, {
                        3: () => {
                            throw new Error('foobar');
                        }
                    });
                    let failed = false;
                    await col.migratePromise().catch(() => failed = true);
                    assert.ok(failed);
                    await col.database.close();
                });
                it('should reject when the database is closed while the migration is running', async () => {
                    let strategyCalls = 0;
                    const col = await humansCollection.createMigrationCollection(10, {
                        3: async (doc: any) => {
                            strategyCalls = strategyCalls + 1;
                            await promiseWait(50);
                            doc.age = parseInt(doc.age, 10);
                            return doc;
                        }
                    });
                    const settled: Promise<string> = col.migratePromise(1).then(
                        () => 'resolved',
                        (err: any) => err.code
                    );
                    await waitUntil(() => strategyCalls > 0);
                    await col.database.close();
                    const result = await Promise.race([
                        settled,
                        promiseWait(2000).then(() => 'pending')
                    ]);
                    assert.strictEqual(result, 'DM8');
                });
                it('should reject addCollections() when the database is closed while the auto migration is running', async () => {
                    const name = randomToken(10);
                    const db = await createRxDatabase({
                        name,
                        storage: config.storage.getStorage()
                    });
                    const cols = await db.addCollections({
                        human: {
                            schema: schemas.simpleHuman
                        }
                    });
                    await cols.human.bulkInsert(
                        new Array(30).fill(0).map(() => schemaObjects.simpleHumanAge())
                    );
                    await db.close();

                    const db2 = await createRxDatabase({
                        name,
                        storage: config.storage.getStorage()
                    });
                    let strategyCalls = 0;
                    const settled: Promise<string> = db2.addCollections({
                        human: {
                            schema: schemas.simpleHumanV3,
                            migrationStrategies: {
                                1: (doc: any) => doc,
                                2: (doc: any) => doc,
                                3: async (doc: any) => {
                                    strategyCalls = strategyCalls + 1;
                                    await promiseWait(200);
                                    doc.age = parseInt(doc.age, 10);
                                    return doc;
                                }
                            }
                        }
                    }).then(
                        () => 'resolved',
                        (err: any) => err.code
                    );
                    await waitUntil(() => strategyCalls > 0);
                    await db2.close();
                    const result = await Promise.race([
                        settled,
                        promiseWait(2000).then(() => 'pending')
                    ]);
                    assert.strictEqual(result, 'DM8');
                });
            });
        });
        describe('writes during migration', () => {
            it('should block writes while a migration is running and allow them again after it finishes', async () => {
                const col = await humansCollection.createMigrationCollection(
                    isFastMode() ? 3 : 10,
                    {
                        3: async (doc: any) => {
                            await promiseWait(20);
                            doc.age = parseInt(doc.age, 10);
                            return doc;
                        }
                    }
                );

                const migrationDone = col.migratePromise(1);
                // wait until the migration flag is actually set
                await waitUntil(() => (col as any).migrationInProgress === true);

                await assertThrows(
                    () => col.insert(schemaObjects.simpleHumanAge() as any),
                    'RxError',
                    'COL25'
                );
                await assertThrows(
                    () => col.bulkInsert([schemaObjects.simpleHumanAge() as any]),
                    'RxError',
                    'COL25'
                );
                await assertThrows(
                    () => col.upsert(schemaObjects.simpleHumanAge() as any),
                    'RxError',
                    'COL25'
                );
                await assertThrows(
                    () => col.bulkUpsert([schemaObjects.simpleHumanAge() as any]),
                    'RxError',
                    'COL25'
                );
                await assertThrows(
                    () => col.incrementalUpsert(schemaObjects.simpleHumanAge() as any),
                    'RxError',
                    'COL25'
                );
                await assertThrows(
                    () => col.bulkRemove(['nonexistent']),
                    'RxError',
                    'COL25'
                );

                // reads must still work
                await col.find().exec();

                await migrationDone;
                assert.strictEqual((col as any).migrationInProgress, false);

                // now writes work again (use V3 data since migration converted age to number)
                await col.insert(schemaObjects.simpleHumanV3Data());

                await col.database.close();
            });

            // Previously a bulkInsert called directly after migratePromise
            // could race with the migration replication and surface as a
            // confusing RC_PUSH error. Now the write must fail fast with COL25.
            it('should block bulkInsert that races with a starting migration (no waitUntil)', async () => {
                const col = await humansCollection.createMigrationCollection(
                    isFastMode() ? 3 : 10,
                    {
                        3: async (doc: any) => {
                            await promiseWait(20);
                            doc.age = parseInt(doc.age, 10);
                            return doc;
                        }
                    }
                );

                const migrationDone = col.migratePromise(1);

                await assertThrows(
                    () => col.bulkInsert([schemaObjects.simpleHumanAge() as any]),
                    'RxError',
                    'COL25'
                );

                await migrationDone;
                await col.database.close();
            });

            it('should block writes when a migration is needed but not yet started', async () => {
                // collection is created with autoMigrate=false and old data is present,
                // so the migration is required but startMigration() has not been called.
                const col = await humansCollection.createMigrationCollection(
                    isFastMode() ? 3 : 5,
                    {
                        3: (doc: any) => {
                            doc.age = parseInt(doc.age, 10);
                            return doc;
                        }
                    }
                );

                await assertThrows(
                    () => col.insert(schemaObjects.simpleHumanAge() as any),
                    'RxError',
                    'COL25'
                );

                await col.migratePromise();
                assert.strictEqual((col as any).migrationInProgress, false);

                // writes are allowed after the migration completes (use V3 data since age is now a number)
                await col.insert(schemaObjects.simpleHumanV3Data());

                await col.database.close();
            });

            it('should reset migrationInProgress on migration error', async () => {
                const col = await humansCollection.createMigrationCollection(3, {
                    3: () => {
                        throw new Error('migration-failed-on-purpose');
                    }
                });
                let failed = false;
                await col.migratePromise().catch(() => failed = true);
                assert.ok(failed);
                assert.strictEqual((col as any).migrationInProgress, false);
                await col.database.close();
            });
        });
    });
    describe('integration into collection', () => {
        describe('run', () => {
            it('should auto-run on creation', async () => {
                const col = await humansCollection.createMigrationCollection(
                    10,
                    {
                        3: (doc: any) => {
                            doc.age = parseInt(doc.age, 10);
                            return doc;
                        }
                    },
                    randomToken(10),
                    true
                );
                const docs = await col.find().exec();
                assert.strictEqual(docs.length, 10);
                assert.strictEqual(typeof (docs.pop() as any).age, 'number');
                await col.database.close();
            });
            it('should be able to change the primary key during migration', async () => {
                const dbName = randomToken(10);
                const schema0 = {
                    version: 0,
                    primaryKey: 'id',
                    type: 'object',
                    properties: {
                        id: {
                            type: 'string',
                            maxLength: 100
                        }
                    },
                    required: ['id']
                };
                const schema1 = {
                    version: 1,
                    primaryKey: 'id',
                    type: 'object',
                    properties: {
                        id: {
                            type: 'string',
                            maxLength: 100
                        },
                        name: {
                            type: 'string'
                        }
                    },
                    required: ['id', 'name']
                };
                const db = await createRxDatabase({
                    name: dbName,
                    storage: config.storage.getStorage(),
                });
                const cols = await db.addCollections({
                    heroes: {
                        schema: schema0
                    }
                });
                const col = cols.heroes;
                await col.insert({
                    id: 'niven'
                });
                await db.close();

                const db2 = await createRxDatabase({
                    name: dbName,
                    storage: config.storage.getStorage(),
                });
                const cols2 = await db2.addCollections({
                    heroes: {
                        schema: schema1,
                        migrationStrategies: {
                            1: (oldDoc: any) => {
                                oldDoc.name = (oldDoc.id as string).toUpperCase();
                                return oldDoc;
                            }
                        }
                    }
                });
                const col2 = cols2.heroes;

                const doc = await col2.findOne().exec();

                assert.ok(doc);
                assert.strictEqual(doc.id, 'niven');
                assert.strictEqual(doc.name, 'NIVEN');
                db2.close();
            });

            it('should auto-run on creation (async)', async () => {
                const col = await humansCollection.createMigrationCollection(
                    10,
                    {
                        3: async (doc: any) => {
                            await promiseWait(10);
                            doc.age = parseInt(doc.age, 10);
                            return doc;
                        }
                    },
                    randomToken(10),
                    true
                );
                const docs = await col.find().exec();
                assert.strictEqual(docs.length, 10);
                assert.strictEqual(typeof (docs.pop() as any).age, 'number');
                col.database.close();
            });
            /**
             * We need this to ensure old push-checkpoints are still valid
             */
            it('should keep the _meta.lwt value of the documents', async () => {
                const name = randomToken(10);
                const db = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    ignoreDuplicate: true
                });
                await db.addCollections({
                    human: {
                        schema: schemas.simpleHuman,
                        autoMigrate: false
                    }
                });
                const doc = await db.human.insert(schemaObjects.simpleHumanAge({ passportId: 'local-1' }));
                const lwtBefore = doc.toJSON(true)._meta.lwt;
                await db.close();

                const db2 = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    ignoreDuplicate: true
                });

                const cols2 = await db2.addCollections({
                    human: {
                        schema: schemas.simpleHumanV3,
                        autoMigrate: true,
                        migrationStrategies: {
                            1: d => d,
                            2: d => d,
                            3: d => {
                                d.age = parseInt(d.age, 10);
                                return d;
                            }
                        }
                    }
                });
                const col2 = cols2.human;

                const docAfter = await col2.findOne().exec();
                const lwtAfter = docAfter.toJSON(true)._meta.lwt;

                assert.strictEqual(lwtBefore, lwtAfter);

                db2.close();
            });
        });
        describe('.migrationNeeded()', () => {
            it('return true if schema-version is 0', async () => {
                const col = await humansCollection.create();
                const needed = await col.migrationNeeded();
                assert.strictEqual(needed, false);
                col.database.close();
            });
            it('return false if nothing to migrate', async () => {
                const col = await humansCollection.createMigrationCollection(5, {
                    3: (doc: any) => {
                        doc.age = parseInt(doc.age, 10);
                        return doc;
                    }
                });
                await col.migratePromise();
                const needed = await col.migrationNeeded();
                assert.strictEqual(needed, false);
                col.database.close();
            });
            it('return true if something to migrate', async () => {
                const col = await humansCollection.createMigrationCollection(5, {
                    3: (doc: any) => {
                        doc.age = parseInt(doc.age, 10);
                        return doc;
                    }
                });
                const needed = await col.migrationNeeded();
                assert.strictEqual(needed, true);
                col.database.close();
            });
            it('must allow writes directly after addCollections() with autoMigrate: false when nothing has to be migrated', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                    multiInstance: false
                });
                await db.addCollections({
                    humans: {
                        schema: schemas.simpleHumanV3,
                        autoMigrate: false,
                        migrationStrategies: {
                            1: (doc: any) => doc,
                            2: (doc: any) => doc,
                            3: (doc: any) => doc
                        }
                    }
                });
                await db.humans.insert(schemaObjects.simpleHumanV3Data());
                const docs = await db.humans.find().exec();
                assert.strictEqual(docs.length, 1);
                await db.close();
            });
        });
    });
    describe('collections that are removed while the database stays open', () => {
        it('should not keep the migration state of a removed collection', async function () {
            this.timeout(60 * 1000);
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });
            const databaseOnCloseBefore = db.onClose.length;

            /**
             * The collection is created and removed in its own function scope
             * so that only the WeakRef points to it afterwards.
             */
            async function addAndRemoveCollection(): Promise<WeakRef<RxCollection>> {
                const collections = await db.addCollections({
                    foobar: {
                        schema: schemas.simpleHumanV3,
                        migrationStrategies: {
                            1: (doc: any) => doc,
                            2: (doc: any) => doc,
                            3: (doc: any) => doc
                        }
                    }
                });
                await collections.foobar.insert(schemaObjects.simpleHumanV3Data());
                const ref = new WeakRef(collections.foobar);
                await collections.foobar.remove();
                return ref;
            }
            const weakRefs: WeakRef<RxCollection>[] = [];
            for (let i = 0; i < 3; i++) {
                weakRefs.push(await addAndRemoveCollection());
            }
            assert.strictEqual(db.onClose.length, databaseOnCloseBefore);
            assert.strictEqual((await firstValueFrom(db.migrationStates())).length, 0);

            const gc = global.gc;
            if (gc && !config.storage.name.includes('random-delay')) {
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
            }

            await db.close();
        });
    });
    describe('RxDatabase.migrationStates()', () => {
        it('should emit the ongoing migration state', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
            });
            const migrationStrategies = {
                1: () => { },
                2: () => { },
                3: () => { }
            };

            const emitted: RxMigrationState[][] = [];
            db.migrationStates().subscribe(x => emitted.push(x));

            await db.addCollections({
                foobar: {
                    schema: schemas.simpleHumanV3,
                    autoMigrate: false,
                    migrationStrategies
                },
                foobar2: {
                    schema: schemas.simpleHumanV3,
                    autoMigrate: false,
                    migrationStrategies
                }
            });

            await Promise.all([
                db.foobar.getMigrationState().migratePromise(),
                db.foobar2.getMigrationState().migratePromise()
            ]);

            assert.ok(emitted.length >= 2);
            const endStates = await Promise.all(
                ensureNotFalsy(lastOfArray(emitted)).map(state => state.migratePromise())
            );
            emitted.map(list => list.map((i: any) => i.state)).pop();
            if (!endStates) {
                throw new Error('endStates missing');
            }
            assert.strictEqual(endStates.length, 2);
            endStates.forEach((s) => {
                assert.strictEqual(s.status, 'DONE');
            });

            db.close();
        });
    });
    describe('migration and replication', () => {
        it('should have migrated the replication state', async () => {
            const remoteDb = await createRxDatabase({
                name: 'remote' + randomToken(10),
                storage: config.storage.getStorage(),
            });
            await remoteDb.addCollections({
                humans: {
                    schema: schemas.simpleHuman
                }
            });
            const name = randomToken(10);
            const db = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
            });
            await db.addCollections({
                humans: {
                    schema: schemas.simpleHuman
                }
            });
            await Promise.all([
                db.humans.insert(schemaObjects.simpleHumanAge({ passportId: 'local-1' })),
                db.humans.insert(schemaObjects.simpleHumanAge({ passportId: 'local-2' })),
                db.humans.insert(schemaObjects.simpleHumanAge({ passportId: 'local-3' })),
                remoteDb.humans.insert(schemaObjects.simpleHumanAge({ passportId: 'remote-1' })),
                remoteDb.humans.insert(schemaObjects.simpleHumanAge({ passportId: 'remote-2' })),
                remoteDb.humans.insert(schemaObjects.simpleHumanAge({ passportId: 'remote-3' })),

                // one with full primaryKey length
                db.humans.insert(schemaObjects.simpleHumanAge({ passportId: randomToken(schemas.simpleHuman.properties.passportId.maxLength) })),
                remoteDb.humans.insert(schemaObjects.simpleHumanAge({ passportId: randomToken(schemas.simpleHuman.properties.passportId.maxLength) }))
            ]);

            const helper = rxStorageInstanceToReplicationHandler(
                remoteDb.humans.storageInstance,
                remoteDb.humans.conflictHandler,
                remoteDb.humans.database.token
            );

            const replicationState = replicateRxCollection({
                collection: db.humans,
                replicationIdentifier: 'migrate-replication-state',
                live: false,
                autoStart: true,
                waitForLeadership: false,
                pull: {
                    handler: helper.masterChangesSince
                },
                push: {
                    async handler(rows) {
                        const result = await helper.masterWrite(rows);
                        return result;
                    }
                }
            });
            ensureReplicationHasNoErrors(replicationState);

            await replicationState.awaitInitialReplication();
            await replicationState.cancel();
            await db.close();

            const db2 = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
            });


            const ensureNoUnknownStrategy: MigrationStrategy = (d) => {
                if (d._meta) {
                    throw new Error('Must not have _meta field');
                }
                if (d.lwt) {
                    throw new Error('Must not get checkpoint doc');
                }
                d.age = parseInt(d.age, 10);
                return d;
            };
            const migrationStrategies: MigrationStrategies = {
                1: ensureNoUnknownStrategy,
                2: ensureNoUnknownStrategy,
                3: ensureNoUnknownStrategy
            };

            await db2.addCollections({
                humans: {
                    schema: schemas.simpleHumanV3,
                    migrationStrategies
                }
            });

            const replicationState2 = replicateRxCollection({
                collection: db2.humans,
                replicationIdentifier: 'migrate-replication-state',
                live: false,
                autoStart: true,
                waitForLeadership: false,
                pull: {
                    async handler(checkpoint, batchSize) {
                        const res = await helper.masterChangesSince(checkpoint, batchSize);
                        res.documents = res.documents.map(d => {
                            d.age = parseInt(d.age, 10);
                            return d;
                        });
                        return res;
                    }
                },
                push: {
                    async handler(rows) {
                        rows = rows.map(row => {
                            if (row.assumedMasterState) {
                                row.assumedMasterState.age = row.assumedMasterState.age + '';
                            }
                            row.newDocumentState.age = row.newDocumentState.age + '';
                            return row;
                        });
                        const result = await helper.masterWrite(rows);
                        return result;
                    }
                }
            });
            ensureReplicationHasNoErrors(replicationState2);

            /**
             * It should not have transferred any documents
             */
            let hasTransferred: boolean | string = false;
            replicationState2.sent$.subscribe(() => {
                hasTransferred = 'sent';
            });
            replicationState2.received$.subscribe(() => {
                hasTransferred = 'received';
            });

            await replicationState2.awaitInitialReplication();
            await replicationState2.cancel();

            if (hasTransferred) {
                throw new Error('should not have transferred data: ' + hasTransferred);
            }

            await db2.close();
            await remoteDb.close();
        });
        it('should migrate the assumed master state to the shape that the replication stores', async () => {
            type TodoDocType = {
                id: string;
                name: string;
            };
            type TodoMasterState = TodoDocType & {
                _deleted: boolean;
                _attachments?: Record<string, unknown>;
            };
            const getTodoSchema = (version: number, withAttachments: boolean): RxJsonSchema<TodoDocType> => {
                const todoSchema: RxJsonSchema<TodoDocType> = {
                    version,
                    primaryKey: 'id',
                    type: 'object',
                    properties: {
                        id: {
                            type: 'string',
                            maxLength: 100
                        },
                        name: {
                            type: 'string'
                        }
                    },
                    required: ['id', 'name']
                };
                if (withAttachments) {
                    todoSchema.attachments = {};
                }
                return todoSchema;
            };

            const attachmentModes = config.storage.hasAttachments ? [false, true] : [false];
            for (const withAttachments of attachmentModes) {
                let serverDoc: TodoMasterState = {
                    id: 'todo1',
                    name: 'Learn RxDB',
                    _deleted: false
                };
                if (withAttachments) {
                    serverDoc._attachments = {};
                }
                const assumedMasterStates: (TodoMasterState | undefined)[] = [];

                /**
                 * The server detects conflicts by comparing
                 * the assumed master state with its own document state.
                 */
                const startReplication = (collection: RxCollection<TodoDocType>) => {
                    const repState = replicateRxCollection<TodoDocType, { done: boolean; }>({
                        collection,
                        replicationIdentifier: 'migrate-assumed-master-state',
                        live: false,
                        waitForLeadership: false,
                        pull: {
                            handler: (checkpoint) => Promise.resolve({
                                documents: checkpoint ? [] : [clone(serverDoc)],
                                checkpoint: { done: true }
                            })
                        },
                        push: {
                            handler: (rows) => {
                                const conflicts: TodoMasterState[] = [];
                                rows.forEach(row => {
                                    assumedMasterStates.push(row.assumedMasterState);
                                    if (deepEqual(row.assumedMasterState, serverDoc)) {
                                        serverDoc = clone(row.newDocumentState);
                                    } else {
                                        conflicts.push(clone(serverDoc));
                                    }
                                });
                                return Promise.resolve(conflicts);
                            }
                        }
                    });
                    ensureReplicationHasNoErrors(repState);
                    return repState;
                };

                const name = randomToken(10);
                const db = await createRxDatabase<{ todos: RxCollection<TodoDocType>; }>({
                    name,
                    storage: config.storage.getStorage()
                });
                await db.addCollections({
                    todos: {
                        schema: getTodoSchema(0, withAttachments)
                    }
                });
                const repStateBeforeMigration = startReplication(db.todos);
                await repStateBeforeMigration.awaitInitialReplication();
                await repStateBeforeMigration.cancel();
                assert.strictEqual((await db.todos.findOne('todo1').exec(true)).name, 'Learn RxDB');
                await db.close();

                const db2 = await createRxDatabase<{ todos: RxCollection<TodoDocType>; }>({
                    name,
                    storage: config.storage.getStorage()
                });
                await db2.addCollections({
                    todos: {
                        schema: getTodoSchema(1, withAttachments),
                        migrationStrategies: {
                            1: (d: TodoDocType) => d
                        }
                    }
                });
                const doc = await db2.todos.findOne('todo1').exec(true);
                await doc.incrementalPatch({ name: 'changed locally' });

                const repStateAfterMigration = startReplication(db2.todos);
                await repStateAfterMigration.awaitInitialReplication();
                await repStateAfterMigration.cancel();

                const expectedAssumedMasterState: TodoMasterState = {
                    id: 'todo1',
                    name: 'Learn RxDB',
                    _deleted: false
                };
                if (withAttachments) {
                    expectedAssumedMasterState._attachments = {};
                }
                assert.deepStrictEqual(assumedMasterStates, [expectedAssumedMasterState]);
                assert.strictEqual(serverDoc.name, 'changed locally');
                assert.strictEqual((await db2.todos.findOne('todo1').exec(true)).name, 'changed locally');

                await db2.close();
            }
        });
        it('should migrate the assumed master state of an attachment that the strategy has changed to an attachment stub', async () => {
            if (!config.storage.hasAttachments) {
                return;
            }
            if (isDeno && config.storage.name === 'dexie') {
                return;
            }
            type TodoDocType = {
                id: string;
                name: string;
            };
            const getTodoSchema = (version: number): RxJsonSchema<TodoDocType> => ({
                version,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    },
                    name: {
                        type: 'string'
                    }
                },
                required: ['id', 'name'],
                attachments: {}
            });

            const remoteDb = await createRxDatabase<{ todos: RxCollection<TodoDocType>; }>({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });
            await remoteDb.addCollections({
                todos: {
                    schema: getTodoSchema(0)
                }
            });
            const remoteHandler = rxStorageInstanceToReplicationHandler(
                remoteDb.todos.storageInstance,
                remoteDb.todos.conflictHandler,
                remoteDb.token
            );
            const pushedRows: any[] = [];
            const startReplication = (collection: RxCollection<TodoDocType>) => {
                const repState = replicateRxCollection<TodoDocType, any>({
                    collection,
                    replicationIdentifier: 'migrate-assumed-master-state-attachments',
                    live: false,
                    waitForLeadership: false,
                    pull: {
                        handler: remoteHandler.masterChangesSince
                    },
                    push: {
                        handler: (rows) => {
                            pushedRows.push(...rows);
                            return remoteHandler.masterWrite(rows);
                        }
                    }
                });
                ensureReplicationHasNoErrors(repState);
                return repState;
            };

            const name = randomToken(10);
            const db = await createRxDatabase<{ todos: RxCollection<TodoDocType>; }>({
                name,
                storage: config.storage.getStorage()
            });
            await db.addCollections({
                todos: {
                    schema: getTodoSchema(0)
                }
            });
            const doc = await db.todos.insert({ id: 'todo1', name: 'Learn RxDB' });
            await doc.putAttachment({
                id: 'file.txt',
                data: createBlob('old', 'text/plain'),
                type: 'text/plain'
            });
            const repStateBeforeMigration = startReplication(db.todos);
            await repStateBeforeMigration.awaitInitialReplication();
            await repStateBeforeMigration.cancel();
            await db.close();

            /**
             * The server runs the same migration.
             */
            const newData = 'new data of the attachment';
            const remoteDoc = await remoteDb.todos.findOne('todo1').exec(true);
            await remoteDoc.putAttachment({
                id: 'file.txt',
                data: createBlob(newData, 'text/plain'),
                type: 'text/plain'
            });
            const remoteAttachment = ensureNotFalsy(
                (await remoteDb.todos.findOne('todo1').exec(true)).getAttachment('file.txt')
            );

            const db2 = await createRxDatabase<{ todos: RxCollection<TodoDocType>; }>({
                name,
                storage: config.storage.getStorage()
            });
            await db2.addCollections({
                todos: {
                    schema: getTodoSchema(1),
                    migrationStrategies: {
                        1: async (oldDoc: any) => {
                            oldDoc._attachments['file.txt'].data = await createBlob(newData, 'text/plain');
                            return oldDoc;
                        }
                    }
                }
            });
            const doc2 = await db2.todos.findOne('todo1').exec(true);
            await doc2.incrementalPatch({ name: 'changed locally' });

            pushedRows.length = 0;
            const repStateAfterMigration = startReplication(db2.todos);
            await repStateAfterMigration.awaitInitialReplication();
            await repStateAfterMigration.cancel();

            assert.strictEqual(pushedRows.length, 1);
            assert.deepStrictEqual(
                pushedRows[0].assumedMasterState._attachments,
                {
                    'file.txt': {
                        digest: remoteAttachment.digest,
                        length: remoteAttachment.length,
                        type: 'text/plain'
                    }
                }
            );
            assert.strictEqual(
                (await remoteDb.todos.findOne('todo1').exec(true)).name,
                'changed locally'
            );

            await db2.close();
            await remoteDb.close();
        });
        /**
         * @link https://github.com/pubkey/rxdb/pull/7204
         */
        it('issue #7204 schema migration failing when returning null', async () => {
            // create a schema
            const mySchema = {
                version: 0,
                primaryKey: 'passportId',
                type: 'object',
                properties: {
                    passportId: {
                        type: 'string',
                        maxLength: 100
                    },
                    firstName: {
                        type: 'string'
                    },
                    lastName: {
                        type: 'string'
                    },
                    age: {
                        type: 'integer',
                        minimum: 0,
                        maximum: 150
                    }
                }
            };

            /**
             * Always generate a random database-name
             * to ensure that different test runs do not affect each other.
             */
            const name = randomToken(10);

            // create a database
            const db = await createRxDatabase({
                name,
                /**
                 * By calling config.storage.getStorage(),
                 * we can ensure that all variations of RxStorage are tested in the CI.
                 */
                storage: config.storage.getStorage(),
                eventReduce: true,
                ignoreDuplicate: true
            });
            // create a collection
            const collections = await db.addCollections({
                mycollection: {
                    schema: mySchema
                }
            });

            // replicate the collection
            const replicationState = await replicateRxCollection<any, any>({
                replicationIdentifier: 'mycollection',
                collection: collections.mycollection,
                pull: {
                    initialCheckpoint: { index: 0 },
                    handler: async (checkpointOrNull) => {
                        await wait(0);

                        let docs: any[] = [];
                        const index = checkpointOrNull?.index ?? 0;

                        if (index === 0) {
                            docs = [
                                {
                                    passportId: 'foobar',
                                    firstName: 'Bob',
                                    lastName: 'Kelso',
                                    age: 56,
                                },
                            ];
                        }

                        return {
                            checkpoint: { index: index + 1 },
                            documents: docs,
                        };
                    },
                },
            });

            await replicationState.awaitInitialReplication();

            // clean up afterwards
            await db.close();

            mySchema.version = 1;

            // @ts-expect-error - add a new field to the schema
            mySchema.properties.newField = {
                type: 'string',
            };

            const db2 = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                eventReduce: true,
                ignoreDuplicate: true
            });

            const collections2 = await db2.addCollections({
                mycollection: {
                    autoMigrate: true,
                    schema: mySchema,
                    migrationStrategies: {
                        1: () => null,
                    },
                },
            });

            const items = await collections2.mycollection.find().exec();
            assert.strictEqual(items.length, 0);
            await db2.close();
        });
        [
            { name: 'adds', encrypted0: [] as string[], encrypted1: ['note'] },
            { name: 'removes', encrypted0: ['note'], encrypted1: [] as string[] }
        ].forEach(variant => {
            it('should continue the replication when the migration ' + variant.name + ' encrypted fields', async () => {
                const storage = getEncryptedStorage();
                const password = await getPassword();
                const name = randomToken(10);
                type TodoDocType = { id: string; name: string; note?: string; };
                const todoSchema = (version: number, encrypted: string[]): RxJsonSchema<TodoDocType> => ({
                    version,
                    primaryKey: 'id',
                    type: 'object',
                    properties: {
                        id: { type: 'string', maxLength: 100 },
                        name: { type: 'string' },
                        note: { type: 'string' }
                    },
                    required: ['id', 'name'],
                    encrypted
                });
                const assumedMasterStates: any[] = [];
                const errors: any[] = [];
                function startReplication(collection: RxCollection<TodoDocType>) {
                    const state = replicateRxCollection<TodoDocType, any>({
                        collection,
                        replicationIdentifier: 'replicate-encrypted-' + name,
                        live: false,
                        waitForLeadership: false,
                        pull: {
                            handler: () => Promise.resolve({ checkpoint: null, documents: [] })
                        },
                        push: {
                            handler: (rows) => {
                                rows.forEach(row => assumedMasterStates.push(row.assumedMasterState));
                                return Promise.resolve([]);
                            }
                        }
                    });
                    state.error$.subscribe(err => errors.push(err));
                    return state;
                }

                const db = await createRxDatabase({ name, storage, password, multiInstance: false });
                await db.addCollections({ todos: { schema: todoSchema(0, variant.encrypted0) } });
                await db.todos.insert({ id: 'todo1', name: 'Learn RxDB', note: 'secret' });
                const replicationState = startReplication(db.todos);
                await replicationState.awaitInitialReplication();
                await replicationState.cancel();
                await db.close();

                const db2 = await createRxDatabase({ name, storage, password, multiInstance: false });
                await db2.addCollections({
                    todos: {
                        schema: todoSchema(1, variant.encrypted1),
                        migrationStrategies: { 1: (docData: any) => docData }
                    }
                });
                const doc = await db2.todos.findOne('todo1').exec(true);
                await doc.incrementalPatch({ name: 'changed' });
                const replicationState2 = startReplication(db2.todos);
                await Promise.race([
                    replicationState2.awaitInitialReplication(),
                    wait(3000)
                ]);
                await replicationState2.cancel();

                assert.deepStrictEqual(errors.map(err => err.code), []);
                assert.strictEqual(assumedMasterStates.length, 2);
                assert.strictEqual(assumedMasterStates[1].name, 'Learn RxDB');
                assert.strictEqual(assumedMasterStates[1].note, 'secret');
                await db2.close();
            });
        });
    });



    describe('issues', () => {
        it('#7226 db.addCollections fails after it failed for a missing migration strategy', async () => {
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
            const db = await createDB();
            // create a collection
            const collections = await db.addCollections({
                mycollection: {
                    autoMigrate: true,
                    migrationStrategies: {},
                    schema: mySchema,
                },
            });

            // insert a document
            await insertDoc(collections.mycollection);

            // clean up afterwards
            await db.close();


            const db2 = await createDB();

            await assertThrows(
                async () => {
                    await db2.addCollections({
                        mycollection: {
                            autoMigrate: true,
                            migrationStrategies: {},
                            schema: getModifiedSchema(),
                        },
                    });
                },
                'RxError',
                'COL12'
            );
            await db2.close();

            const db3 = await createDB();

            // This should work (as we have a migration strategy at this point), but it keeps failing.
            const migrationStrategies = {
                1: (doc: any) => {
                    return {
                        ...doc,
                        dob: '1990-01-01',
                    };
                },
            };
            await db3.addCollections({
                mycollection: {
                    autoMigrate: true,
                    migrationStrategies,
                    schema: getModifiedSchema(),
                },
            });

            db3.close();

            function createDB() {
                return createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    eventReduce: true,
                    ignoreDuplicate: true,
                });
            }

            function insertDoc(collection: RxCollection<any>) {
                return collection.insert({
                    passportId: 'foobar',
                    firstName: 'Bob',
                    lastName: 'Kelso',
                    age: 56,
                });
            }

            function getModifiedSchema() {
                return {
                    ...clone(mySchema),
                    version: 1,
                    properties: {
                        ...clone(mySchema).properties,
                        dob: { type: 'string' },
                    },
                };
            }
        });
        /**
         * @link https://discord.com/channels/@me/1228248291196670114/1310584400710209556
         */
        it('duplicate meta states found if migration is canceled in between and restarted with a new version', async () => {
            if (isFastMode()) {
                return;
            }
            async function slowMigration(doc: any) {
                await wait(100);
                return doc;
            }

            // create a schema
            function getSchema(version: number) {
                return {
                    version,
                    primaryKey: 'passportId',
                    type: 'object',
                    properties: {
                        passportId: {
                            type: 'string',
                            maxLength: 100
                        },
                        firstName: {
                            type: 'string'
                        },
                        lastName: {
                            type: 'string'
                        },
                        age: {
                            type: 'integer',
                            minimum: 0,
                            maximum: 150
                        }
                    }
                };
            }

            const name = randomToken(10);
            const db = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                ignoreDuplicate: true
            });
            let collections = await db.addCollections({
                mycollection: {
                    schema: getSchema(0)
                }
            });
            await collections.mycollection.bulkInsert([
                humanData(),
                humanData(),
                humanData(),
            ]);
            await db.close();


            const db2 = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                ignoreDuplicate: true
            });
            await db2.addCollections({
                mycollection: {
                    schema: getSchema(1),
                    migrationStrategies: {
                        1: slowMigration
                    },
                    autoMigrate: false
                }
            });
            const migrationState = db2.collections.mycollection.getMigrationState();
            await wait(100);
            await migrationState.cancel();


            const db3 = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                ignoreDuplicate: true
            });
            collections = await db3.addCollections({
                mycollection: {
                    schema: getSchema(2),
                    migrationStrategies: {
                        1: slowMigration,
                        2: slowMigration
                    }
                }
            });

            const docsAfter = await collections.mycollection.find().exec();
            assert.strictEqual(docsAfter.length, 3);
            await db3.close();
            await db2.close();
        });
        /**
         * Old collection meta doc not deleted after migration when its _rev
         * changes between the cached fetch and the deletion attempt.
         * Without the retry loop fix, the _rev conflict causes the deletion
         * to fail silently and mustMigrate() returns true on every restart.
         * @link https://github.com/pubkey/rxdb/issues/7791
         */
        it('#7791 should delete old collection meta doc even when _rev has changed', async () => {
            const dbName = randomToken(10);

            const schema0 = {
                version: 0,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: { type: 'string', maxLength: 100 },
                    name: { type: 'string' }
                },
                required: ['id', 'name']
            };

            const schema1 = {
                version: 1,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: { type: 'string', maxLength: 100 },
                    name: { type: 'string' },
                    migrated: { type: 'boolean' }
                },
                required: ['id', 'name', 'migrated']
            };

            // Create v0 database and insert documents
            const db = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
                ignoreDuplicate: true
            });
            await db.addCollections({
                items: { schema: schema0 }
            });
            await db.items.bulkInsert([
                { id: 'doc1', name: 'Document 1' },
                { id: 'doc2', name: 'Document 2' },
                { id: 'doc3', name: 'Document 3' }
            ]);
            await db.close();

            // Reopen with v1 schema (autoMigrate: false)
            const db2 = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
                ignoreDuplicate: true
            });
            await db2.addCollections({
                items: {
                    schema: schema1,
                    autoMigrate: false,
                    migrationStrategies: {
                        1: (oldDoc: any) => {
                            oldDoc.migrated = true;
                            return oldDoc;
                        }
                    }
                }
            });

            const migrationState = db2.items.getMigrationState();
            assert.strictEqual(await migrationState.mustMigrate, true, 'Migration should be needed initially');

            /**
             * Simulate a _rev change on the old collection meta doc.
             * In production, this happens when concurrent processes or storage
             * internals modify the doc between the cached fetch and the deletion.
             * We bump the _rev by doing a no-op write to the old meta doc.
             */
            const oldMetaDocId = getPrimaryKeyOfInternalDocument(
                'items-0',
                INTERNAL_CONTEXT_COLLECTION
            );
            const oldMetaDoc = (await db2.internalStore.findDocumentsById([oldMetaDocId], false))[0];
            assert.ok(oldMetaDoc, 'Old meta doc should exist before migration');
            const updatedDoc = clone(oldMetaDoc);
            await db2.internalStore.bulkWrite([{
                previous: oldMetaDoc,
                document: updatedDoc
            }], 'simulate-rev-bump');

            // Now the cached oldCollectionMeta in migrationState has a stale _rev.
            // Without the retry loop fix, the deletion will fail with a conflict.
            await migrationState.migratePromise();

            // Verify migration completed
            const docs = await db2.items.find().exec();
            assert.strictEqual(docs.length, 3);

            // Verify old collection meta doc was deleted despite the _rev conflict
            const oldMeta = await getOldCollectionMeta(migrationState);
            assert.strictEqual(oldMeta, undefined, 'Old collection meta doc should be deleted after migration');

            await db2.close();

            // Reopen again (simulating app restart)
            const db3 = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
                ignoreDuplicate: true
            });
            await db3.addCollections({
                items: {
                    schema: schema1,
                    autoMigrate: false,
                    migrationStrategies: {
                        1: (oldDoc: any) => {
                            oldDoc.migrated = true;
                            return oldDoc;
                        }
                    }
                }
            });

            const migrationState3 = db3.items.getMigrationState();
            assert.strictEqual(
                await migrationState3.mustMigrate,
                false,
                'Migration should NOT be needed after restart because old meta doc was deleted'
            );

            await db3.close();
        });

        /**
         * Memory leak: migratePromise() doesn't clean up internal replication
         * The replicationState local variable is never assigned to this.replicationState,
         * so cancel() cannot properly clean up subscriptions after migration.
         * @link https://github.com/pubkey/rxdb/issues/7786
         */
        it('#7786 should properly cancel internal replication after migratePromise completes', async () => {
            const dbName = randomToken(10);

            const schema0 = {
                version: 0,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: { type: 'string', maxLength: 100 },
                    name: { type: 'string' }
                },
                required: ['id', 'name']
            };

            const schema1 = {
                version: 1,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: { type: 'string', maxLength: 100 },
                    name: { type: 'string' },
                    migrated: { type: 'boolean' }
                },
                required: ['id', 'name', 'migrated']
            };

            // Create v0 database and insert documents
            const db = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
                ignoreDuplicate: true
            });
            await db.addCollections({
                items: { schema: schema0 }
            });
            await db.items.bulkInsert([
                { id: 'doc1', name: 'Document 1' },
                { id: 'doc2', name: 'Document 2' },
                { id: 'doc3', name: 'Document 3' }
            ]);
            await db.close();

            // Reopen with v1 schema and migrate
            const db2 = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
                ignoreDuplicate: true
            });
            await db2.addCollections({
                items: {
                    schema: schema1,
                    autoMigrate: false,
                    migrationStrategies: {
                        1: (oldDoc: any) => {
                            oldDoc.migrated = true;
                            return oldDoc;
                        }
                    }
                }
            });

            const migrationState = db2.items.getMigrationState();
            const migrationNeeded = await migrationState.mustMigrate;
            assert.strictEqual(migrationNeeded, true, 'Migration should be needed');

            // Perform migration
            const migrationPromise = migrationState.migratePromise();
            await migrationPromise;
            const firstState = ensureNotFalsy(Array.from(migrationState.replicationStates.values())[0]);


            assert.ok(migrationState.replicationStates.size > 0, 'must have a replicationState');

            // Verify documents migrated
            const docs = await db2.items.find().exec();
            assert.strictEqual(docs.length, 3);


            // Verify replication states are properly canceled
            assert.strictEqual(
                ensureNotFalsy(firstState).events.canceled.getValue(),
                true,
                'replicationState should be canceled after migration to prevent memory leaks'
            );
            Array.from(migrationState.replicationStates.values()).forEach(state => {
                assert.strictEqual(
                    state.events.canceled.getValue(),
                    true,
                    'replicationState should be canceled after migration to prevent memory leaks'
                );
            });

            await db2.close();
        });

        /**
         * The lock of the migration must be released on every code path.
         * Previously, when the migration threw (for example because a
         * migrationStrategy failed), the tab kept the leadership of the
         * migration forever, blocking other tabs from ever running
         * the migration.
         * @link https://github.com/pubkey/rxdb/pull/7827
         */
        it('#7827 should release the migration lock when the migration errors', async () => {
            if (!config.storage.hasMultiInstance) {
                return;
            }
            const dbName = randomToken(10);

            const schema0 = {
                version: 0,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: { type: 'string', maxLength: 100 },
                    name: { type: 'string' }
                },
                required: ['id', 'name']
            };
            const schema1 = {
                version: 1,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: { type: 'string', maxLength: 100 },
                    name: { type: 'string' },
                    migrated: { type: 'boolean' }
                },
                required: ['id', 'name', 'migrated']
            };

            const db = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
                multiInstance: true,
                ignoreDuplicate: true
            });
            await db.addCollections({
                items: { schema: schema0 }
            });
            await db.items.bulkInsert([
                { id: 'doc1', name: 'Document 1' },
                { id: 'doc2', name: 'Document 2' }
            ]);
            await db.close();

            const db2 = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
                multiInstance: true,
                ignoreDuplicate: true
            });
            await db2.addCollections({
                items: {
                    schema: schema1,
                    autoMigrate: false,
                    migrationStrategies: {
                        1: () => {
                            // force the migration to fail
                            throw new Error('migrationStrategy failed on purpose');
                        }
                    }
                }
            });

            const migrationState = db2.items.getMigrationState();

            // The migration must reject because the migrationStrategy throws.
            // Attach the catch synchronously so the rejection is never treated
            // as an unhandledRejection by the test harness.
            let failed = false;
            await migrationState.migratePromise().catch(() => {
                failed = true;
            });
            assert.strictEqual(failed, true, 'the migration must have failed');

            // Even though the migration errored, the lock must have been released.
            const lockDocId = getPrimaryKeyOfInternalDocument('rx-migration-lock|items|1', 'OTHER');
            await waitUntil(
                async () => {
                    const lockDocs = await db2.internalStore.findDocumentsById([lockDocId], false);
                    return lockDocs[0].data.holder === '';
                },
                5 * 1000
            );

            await db2.close();
        });


        /**
         * When the tab that holds the lock of the migration
         * is frozen, throttled or discarded by the browser, it never finishes
         * the migration. The other tabs must not wait forever for it,
         * otherwise addCollections() never resolves in any tab.
         * @link https://github.com/pubkey/rxdb/issues/9191
         */
        it('#9191 must not block addCollections() forever when the instance that runs the migration is frozen', async () => {
            if (!config.storage.hasMultiInstance) {
                return;
            }
            const dbName = randomToken(10);
            const schema0 = {
                version: 0,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: { type: 'string', maxLength: 100 },
                    name: { type: 'string' }
                },
                required: ['id', 'name']
            };
            const schema1 = clone(schema0);
            schema1.version = 1;

            const db = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
                multiInstance: true,
                ignoreDuplicate: true
            });
            await db.addCollections({
                items: { schema: schema0 }
            });
            await db.items.bulkInsert([
                { id: 'doc1', name: 'Document 1' },
                { id: 'doc2', name: 'Document 2' }
            ]);
            await db.close();

            /**
             * Simulate a frozen tab that holds the lock
             * of the migration but never does any work.
             */
            const db2 = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
                multiInstance: true,
                ignoreDuplicate: true
            });
            await db2.internalStore.bulkWrite([{
                document: {
                    id: getPrimaryKeyOfInternalDocument('rx-migration-lock|items|1', 'OTHER'),
                    context: 'OTHER',
                    key: 'rx-migration-lock|items|1',
                    data: {
                        holder: 'frozen-instance',
                        time: Date.now(),
                        webLock: false
                    },
                    _deleted: false,
                    _meta: getDefaultRxDocumentMeta(),
                    _rev: getDefaultRevision(),
                    _attachments: {}
                }
            }], 'test-migration-lock');

            const timingBefore = Object.assign({}, MIGRATION_LEADER_TIMING);
            setMigrationLeaderTiming(500, 100);
            try {
                let timeoutRef: ReturnType<typeof setTimeout> | undefined;
                await Promise.race([
                    db2.addCollections({
                        items: {
                            schema: schema1,
                            migrationStrategies: {
                                1: (doc: any) => {
                                    doc.name = doc.name + '-migrated';
                                    return doc;
                                }
                            }
                        }
                    }),
                    new Promise((_res, rej) => {
                        timeoutRef = setTimeout(
                            () => rej(new Error('addCollections() is blocked by the frozen instance')),
                            10 * 1000
                        );
                    })
                ]);
                clearTimeout(timeoutRef);

                const docs = await db2.items.find({ sort: [{ id: 'asc' }] }).exec();
                assert.deepStrictEqual(
                    docs.map((d: any) => d.name),
                    ['Document 1-migrated', 'Document 2-migrated']
                );
                const status = await db2.items.getMigrationState().getStatus();
                assert.strictEqual(status.status, 'DONE');

                await db2.close();
            } finally {
                setMigrationLeaderTiming(timingBefore.timeout, timingBefore.heartbeatInterval);
            }
        });

        /**
         * The docs say to wait for migratePromise() before writing.
         * This must also hold for the instance that does not run the migration itself.
         */
        it('must allow writes on all instances directly after addCollections() or migratePromise() has resolved', async () => {
            if (!config.storage.hasMultiInstance) {
                return;
            }
            const schema0 = {
                version: 0,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: { type: 'string', maxLength: 100 },
                    name: { type: 'string' }
                },
                required: ['id', 'name']
            };
            const schema1 = clone(schema0);
            schema1.version = 1;

            for (const autoMigrate of [true, false]) {
                const dbName = randomToken(10);
                const openDatabase = () => createRxDatabase({
                    name: dbName,
                    storage: config.storage.getStorage(),
                    multiInstance: true,
                    ignoreDuplicate: true
                });
                const db = await openDatabase();
                await db.addCollections({
                    items: { schema: schema0 }
                });
                await db.items.bulkInsert([
                    { id: 'doc1', name: 'Document 1' },
                    { id: 'doc2', name: 'Document 2' }
                ]);
                await db.close();

                const dbA = await openDatabase();
                const dbB = await openDatabase();
                const collectionCreator = {
                    items: {
                        schema: schema1,
                        autoMigrate,
                        migrationStrategies: {
                            1: (doc: any) => doc
                        }
                    }
                };
                await Promise.all([
                    dbA.addCollections(collectionCreator),
                    dbB.addCollections(collectionCreator)
                ]);
                if (!autoMigrate) {
                    const results = await Promise.all([
                        dbA.items.migratePromise(),
                        dbB.items.migratePromise()
                    ]);
                    assert.deepStrictEqual(results.map(r => r.status), ['DONE', 'DONE']);
                }

                await Promise.all([
                    dbA.items.insert({ id: 'fromA', name: 'written on A' }),
                    dbB.items.insert({ id: 'fromB', name: 'written on B' })
                ]);

                const status = await dbB.items.getMigrationState().getStatus();
                assert.strictEqual(status.status, 'DONE');
                assert.strictEqual(status.count.total, 2);

                await dbA.close();
                await dbB.close();
            }
        });

        it('#7008 migrate schema with multiple connected storages', async () => {
            // create a schema
            const mySchema = {
                version: 0,
                primaryKey: 'passportId',
                type: 'object',
                properties: {
                    passportId: {
                        type: 'string',
                        maxLength: 100
                    },
                    firstName: {
                        type: 'string'
                    },
                    lastName: {
                        type: 'string'
                    },
                    age: {
                        type: 'integer',
                        minimum: 0,
                        maximum: 150
                    }
                }
            };

            // create a schema to migrate to
            const mySchema2 = {
                version: 1,
                primaryKey: 'passportId',
                type: 'object',
                properties: {
                    passportId: {
                        type: 'string',
                        maxLength: 100
                    },
                    fullName: {
                        type: 'string'
                    },
                    age: {
                        type: 'integer',
                        minimum: 0,
                        maximum: 150
                    }
                }
            };

            const name = randomToken(10);
            const db = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                eventReduce: true,
                ignoreDuplicate: true
            });
            // create a collection
            const collections = await db.addCollections({
                mycollection: {
                    schema: mySchema
                }
            });

            // create a replication state - this adds a new connected storage
            const replicationState = replicateRxCollection({
                collection: collections.mycollection,
                replicationIdentifier: 'replication-1',
                push: {
                    handler: () => {
                        return Promise.resolve([]);
                    }
                },
                pull: {
                    handler: () => {
                        return Promise.resolve({ checkpoint: null, documents: [] });
                    }
                }
            });

            // create another replication state - this adds an additional connected storage
            const replicationState2 = replicateRxCollection({
                collection: collections.mycollection,
                replicationIdentifier: 'replication-2',
                push: {
                    handler: () => {
                        return Promise.resolve([]);
                    }
                },
                pull: {
                    handler: () => {
                        return Promise.resolve({ checkpoint: null, documents: [] });
                    }
                }
            });

            // wait until initial replication is done
            await Promise.all([
                replicationState.awaitInitialReplication(),
                replicationState2.awaitInitialReplication()
            ]);


            // insert a document
            await collections.mycollection.insert({
                passportId: 'foobar',
                firstName: 'Bob',
                lastName: 'Kelso',
                age: 56
            });

            await db.close();

            const db2 = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                eventReduce: true,
                ignoreDuplicate: true
            });

            // create a collection with the new schema
            const collections2 = await db2.addCollections({
                mycollection: {
                    schema: mySchema2,
                    migrationStrategies: {
                        1: (oldDoc: any) => {
                            oldDoc.fullName = oldDoc.firstName + ' ' + oldDoc.lastName;
                            delete oldDoc.lastName;
                            delete oldDoc.firstName;
                            return oldDoc;
                        }
                    }
                }
            });
            const docs = await collections2.mycollection.find().exec();
            assert.strictEqual(docs.length, 1);
            await db2.close();
        });
        it('#212 migration runs into infinity-loop', async () => {
            const dbName = randomToken(10);
            const schema0 = {
                title: 'hero schema',
                description: 'describes a simple hero',
                version: 0,
                primaryKey: 'name',
                type: 'object',
                properties: {
                    name: {
                        type: 'string',
                        maxLength: 100
                    },
                    color: {
                        type: 'string'
                    }
                },
                required: ['color']
            };
            const schema1 = {
                title: 'hero schema',
                description: 'describes a simple hero',
                version: 1,
                primaryKey: 'name',
                type: 'object',
                properties: {
                    name: {
                        type: 'string',
                        maxLength: 100
                    },
                    color: {
                        type: 'string'
                    },
                    level: {
                        type: 'string'
                    }
                },
                required: ['color']
            };
            const db = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });
            const cols = await db.addCollections({
                heroes: {
                    schema: schema0
                }
            });
            const col = cols.heroes;
            await col.insert({
                name: 'Niven',
                color: 'black'
            });
            await db.close();

            const db2 = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });
            const cols2 = await db2.addCollections({
                heroes: {
                    schema: schema1,
                    migrationStrategies: {
                        1: (oldDoc: any) => {
                            oldDoc.level = 'ss';
                            return oldDoc;
                        }
                    }
                }
            });
            const col2 = cols2.heroes;

            const docs = await col2.find().exec();
            assert.strictEqual(docs.length, 1);
            assert.strictEqual(docs[0].level, 'ss');
            assert.strictEqual(docs[0].name, 'Niven');
            assert.strictEqual(docs[0].color, 'black');
            db2.close();
        });
        it('#3460 migrate attachments', async () => {
            if (!config.storage.hasAttachments) {
                return;
            }

            // Deno's structuredClone() silently destroys Blob data, returning {}. https://github.com/denoland/deno/issues/12067#issuecomment-1975001079
            // fake-indexeddb (used by dexie in non-browser envs) relies on
            // structuredClone, so Blob attachment roundtrips are broken in Deno+dexie.
            // These tests pass fine on Node and Bun, which is sufficient coverage.
            if (isDeno && config.storage.name === 'dexie') {
                return;
            }

            const attachmentData = AsyncTestUtil.randomString(20);
            const dataBlob = createBlob(
                attachmentData,
                'text/plain'
            );
            const col = await humansCollection.createMigrationCollection(
                10,
                {
                    3: (doc: any) => {
                        doc.age = parseInt(doc.age, 10);
                        return doc;
                    }
                },
                randomToken(10),
                false,
                {
                    id: 'foo',
                    data: dataBlob,
                    type: 'text/plain'
                }
            );



            await col.migratePromise();

            const docs = await col.find().exec();
            const attachment = docs[0].getAttachment('foo');
            assert.ok(attachment);
            assert.strictEqual(attachment.type, 'text/plain');
            assert.strictEqual(attachment.length, attachmentData.length);

            col.database.close();
        });
        it('opening an older RxDB database state with a new major version should throw an error', async () => {
            const dbName = randomToken(10);
            const db = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });
            await db.storageTokenDocument;

            // fake an older database state by changing the internal version.
            const tokenDoc: RxDocumentData<InternalStoreStorageTokenDocType> = (await db.internalStore.findDocumentsById([STORAGE_TOKEN_DOCUMENT_ID], false))[0];
            const newTokenDoc = clone(tokenDoc);
            newTokenDoc.data.rxdbVersion = '14.x.x';

            const writeResponse = await db.internalStore.bulkWrite([{
                previous: tokenDoc,
                document: newTokenDoc
            }], 'fake-old-version');
            assert.deepStrictEqual(writeResponse.error, []);
            await db.close();


            const newDb = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });


            await AsyncTestUtil.assertThrows(
                () => newDb.addCollections({
                    foo: {
                        schema: {
                            version: 0,
                            primaryKey: 'name',
                            type: 'object',
                            properties: {
                                name: {
                                    type: 'string',
                                    maxLength: 100
                                },
                            }
                        }
                    }
                }),
                'RxError',
                'DM5'
            );
            await newDb.close();
        });
        it('version data should be compatible with next version code', async () => {
            const dbName = randomToken(10);
            const db = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });

            await db.storageTokenDocument;

            // fake an older database state by changing the internal version.
            const tokenDoc: RxDocumentData<InternalStoreStorageTokenDocType> = (await db.internalStore.findDocumentsById([STORAGE_TOKEN_DOCUMENT_ID], false))[0];
            const newTokenDoc = clone(tokenDoc);
            newTokenDoc.data.rxdbVersion = '16.x.x';

            const writeResponse = await db.internalStore.bulkWrite([{
                previous: tokenDoc,
                document: newTokenDoc
            }], 'fake-old-version');
            assert.deepStrictEqual(writeResponse.error, []);
            await db.close();


            const newDb = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });

            await newDb.addCollections({
                foo: {
                    schema: {
                        version: 0,
                        primaryKey: 'name',
                        type: 'object',
                        properties: {
                            name: {
                                type: 'string',
                                maxLength: 100
                            },
                        }
                    }
                }
            });
            await newDb.close();
        });

        it('migratePromise() should return 100 percent when collection has 0 documents', async () => {
            const col = await humansCollection.createMigrationCollection(0);
            const result = await col.migratePromise();

            /**
             * When total documents is 0, the migration is effectively complete
             * so percent should be 100, not NaN from dividing 0/0.
             */
            assert.strictEqual(result.count.percent, 100);
            assert.strictEqual(result.status, 'DONE');
            await col.database.close();
        });
        it('should not resurrect deleted documents when migration strategy returns a new object', async () => {
            const dbName = randomToken(10);
            const schema0 = {
                version: 0,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    },
                    name: {
                        type: 'string'
                    }
                },
                required: ['id', 'name']
            } as const;
            const schema1 = {
                version: 1,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    },
                    name: {
                        type: 'string'
                    },
                    migrated: {
                        type: 'boolean'
                    }
                },
                required: ['id', 'name']
            } as const;

            // Create v0 database, insert docs, delete some
            const db = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });
            const cols = await db.addCollections({
                heroes: { schema: schema0 }
            });
            const col = cols.heroes;

            await col.bulkInsert([
                { id: 'alice', name: 'Alice' },
                { id: 'bob', name: 'Bob' },
                { id: 'charlie', name: 'Charlie' }
            ]);

            // Delete bob
            const bobDoc = await col.findOne('bob').exec(true);
            await bobDoc.remove();

            // Verify bob is deleted
            const docsBeforeMigration = await col.find().exec();
            assert.strictEqual(docsBeforeMigration.length, 2);
            assert.ok(docsBeforeMigration.every(d => d.id !== 'bob'));

            await db.close();

            // Reopen with v1 schema and a migration strategy that returns a NEW object
            const db2 = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });
            const cols2 = await db2.addCollections({
                heroes: {
                    schema: schema1,
                    migrationStrategies: {
                        1: (oldDoc: any) => {
                            /**
                             * Return a completely new object instead of mutating.
                             * This is a common and valid pattern.
                             */
                            return {
                                id: oldDoc.id,
                                name: oldDoc.name,
                                migrated: true,
                                _attachments: oldDoc._attachments
                            };
                        }
                    }
                }
            });

            const col2 = cols2.heroes;

            // After migration, only alice and charlie should exist.
            // Bob was deleted and must NOT reappear.
            const docsAfterMigration = await col2.find().exec();
            const ids = docsAfterMigration.map(d => d.id).sort();
            assert.strictEqual(docsAfterMigration.length, 2, 'deleted document was resurrected during migration');
            assert.deepStrictEqual(ids, ['alice', 'charlie']);

            // Verify migrated field was applied
            assert.ok(docsAfterMigration.every(d => (d as any).migrated === true));

            await db2.close();
        });
        it('migratePromise() should return percent 100 when status is DONE', async () => {
            /**
             * When migratePromise() is called and no migration is needed,
             * the returned RxMigrationStatus has status 'DONE' but percent 0.
             * This is inconsistent: the updateStatus() method correctly uses
             * percent=100 when total=0, but migratePromise() hardcodes percent=0.
             * The RxMigrationStatus type documents percent as "Total percentage [0-100]",
             * so a DONE status must have percent=100.
             */
            const dbName = randomToken(10);

            // Schema v0
            const schema0 = {
                version: 0,
                primaryKey: 'id',
                type: 'object' as const,
                properties: {
                    id: {
                        type: 'string' as const,
                        maxLength: 100
                    },
                    name: {
                        type: 'string' as const
                    }
                },
                required: ['id', 'name'] as const
            };

            // Schema v1 with a migration strategy
            const schema1 = {
                version: 1,
                primaryKey: 'id',
                type: 'object' as const,
                properties: {
                    id: {
                        type: 'string' as const,
                        maxLength: 100
                    },
                    name: {
                        type: 'string' as const
                    }
                },
                required: ['id', 'name'] as const
            };

            // Create v0 collection, insert documents, close
            const db = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });
            const cols = await db.addCollections({
                heroes: {
                    schema: schema0
                }
            });
            await cols.heroes.bulkInsert([
                { id: 'alice', name: 'Alice' },
                { id: 'bob', name: 'Bob' }
            ]);
            await db.close();

            // Reopen with v1, autoMigrate: false, run migration manually
            const db2 = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });
            const cols2 = await db2.addCollections({
                heroes: {
                    schema: schema1,
                    autoMigrate: false,
                    migrationStrategies: {
                        1: (oldDoc: any) => oldDoc
                    }
                }
            });

            // Run the migration
            const result: RxMigrationStatus = await cols2.heroes.getMigrationState().migratePromise();

            // The migration is done, percent must be 100
            assert.strictEqual(result.status, 'DONE');
            assert.strictEqual(result.count.percent, 100, 'percent must be 100 when status is DONE');
            assert.ok(result.count.handled > 0, 'documents were migrated');
            assert.strictEqual(result.count.handled, result.count.total, 'all documents were handled');

            // Now call migratePromise() again; no migration needed this time.
            // A second RxMigrationState is needed because the first one has
            // already started its migration and would throw DM1 inside startMigration().
            // Instead, open a fresh database so a new RxMigrationState is created.
            await db2.close();

            const db3 = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });
            const cols3 = await db3.addCollections({
                heroes: {
                    schema: schema1,
                    autoMigrate: false,
                    migrationStrategies: {
                        1: (oldDoc: any) => oldDoc
                    }
                }
            });

            // No migration needed (already migrated).
            const needed = await cols3.heroes.migrationNeeded();
            assert.strictEqual(needed, false, 'migration must not be needed');

            const result2: RxMigrationStatus = await cols3.heroes.getMigrationState().migratePromise();

            // Even when no migration was needed, DONE status must have percent=100
            assert.strictEqual(result2.status, 'DONE');
            assert.strictEqual(
                result2.count.percent,
                100,
                'percent must be 100 when status is DONE (no migration needed)'
            );

            await db3.close();
        });
        it('should NOT auto-apply schema default values during migration', async () => {
            const dbName = randomToken(10);
            const schema0 = {
                version: 0,
                primaryKey: 'id',
                type: 'object' as const,
                properties: {
                    id: {
                        type: 'string' as const,
                        maxLength: 100
                    },
                    name: {
                        type: 'string' as const
                    }
                },
                required: ['id', 'name'] as const
            };
            const schema1 = {
                version: 1,
                primaryKey: 'id',
                type: 'object' as const,
                properties: {
                    id: {
                        type: 'string' as const,
                        maxLength: 100
                    },
                    name: {
                        type: 'string' as const
                    },
                    nickname: {
                        type: 'string' as const,
                        default: 'anonymous'
                    }
                },
                required: ['id', 'name'] as const
            };

            // create v0 collection and insert documents
            const db = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });
            const cols = await db.addCollections({
                heroes: {
                    schema: schema0
                }
            });
            await cols.heroes.bulkInsert([
                { id: 'alice', name: 'Alice' },
                { id: 'bob', name: 'Bob' },
                { id: 'charlie', name: 'Charlie' }
            ]);
            await db.close();

            /**
             * Migration strategies must have full explicit control
             * over the document data. Schema default values are NOT
             * auto-applied so the strategy can decide exactly
             * what each field should contain.
             */
            const db2 = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });
            const cols2 = await db2.addCollections({
                heroes: {
                    schema: schema1,
                    migrationStrategies: {
                        1: (oldDoc: any) => {
                            return oldDoc;
                        }
                    }
                }
            });

            const docs = await cols2.heroes.find().exec();
            assert.strictEqual(docs.length, 3);

            // Default values must NOT be auto-applied during migration.
            // The migration strategy has full control over the document data.
            for (const doc of docs) {
                assert.strictEqual(
                    (doc as any).nickname,
                    undefined,
                    'migrated document must not have auto-applied default values'
                );
            }

            await db2.close();
        });
        /**
         * Regression test for migration losing attachments when the migration
         * strategy returns a new object instead of mutating the old one.
         *
         * `migrateDocumentData()` preserves `_meta` and `_deleted` across
         * strategies that return new objects, but never restores `_attachments`.
         * Returning a fresh object from a strategy is a perfectly valid pattern
         * (the TypeScript type only requires the user document fields plus
         * `_attachments`), so attachments must not silently disappear.
         */
        it('should keep attachments when migration strategy returns a new object', async () => {
            if (!config.storage.hasAttachments) {
                return;
            }
            // fake-indexeddb (used by dexie in non-browser envs) and Deno
            // structuredClone do not roundtrip Blobs correctly; the #3460 test
            // skips the same combination.
            if (isDeno && config.storage.name === 'dexie') {
                return;
            }

            const dbName = randomToken(10);
            const schema0 = {
                version: 0,
                primaryKey: 'id',
                type: 'object' as const,
                properties: {
                    id: {
                        type: 'string' as const,
                        maxLength: 100
                    },
                    name: {
                        type: 'string' as const
                    }
                },
                required: ['id', 'name'] as const,
                attachments: {}
            };
            const schema1 = {
                version: 1,
                primaryKey: 'id',
                type: 'object' as const,
                properties: {
                    id: {
                        type: 'string' as const,
                        maxLength: 100
                    },
                    name: {
                        type: 'string' as const
                    },
                    migrated: {
                        type: 'boolean' as const
                    }
                },
                required: ['id', 'name'] as const,
                attachments: {}
            };

            // create v0 database, insert a document with an attachment
            const db = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });
            const cols = await db.addCollections({
                heroes: { schema: schema0 }
            });
            const doc = await cols.heroes.insert({ id: 'alice', name: 'Alice' });
            const attachmentData = AsyncTestUtil.randomString(20);
            await doc.putAttachment({
                id: 'note.txt',
                data: createBlob(attachmentData, 'text/plain'),
                type: 'text/plain'
            });
            await db.close();

            // reopen with v1 schema using a strategy that returns a NEW object
            // without spreading `_attachments`. This is a valid public-API
            // usage: the MigrationStrategy type is
            //   `(doc, collection) => doc | null`, so returning any
            //   WithAttachments<DocData> shape is allowed.
            const db2 = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });
            const cols2 = await db2.addCollections({
                heroes: {
                    schema: schema1,
                    migrationStrategies: {
                        1: (oldDoc: any) => {
                            return {
                                id: oldDoc.id,
                                name: oldDoc.name,
                                migrated: true
                            };
                        }
                    }
                }
            });

            const migratedDoc = await cols2.heroes.findOne('alice').exec(true);
            const attachment = migratedDoc.getAttachment('note.txt');
            assert.ok(
                attachment,
                'attachment must be preserved after migration when the strategy returns a new object'
            );
            assert.strictEqual(attachment.type, 'text/plain');
            assert.strictEqual(attachment.length, attachmentData.length);
            const fetchedData = await attachment.getStringData();
            assert.strictEqual(fetchedData, attachmentData);

            await db2.close();
        });
        /**
         * Regression test for multi-step migrations where an intermediate
         * migration strategy returns a new object without forwarding
         * `_attachments`. Subsequent strategies still receive the document
         * typed as `WithAttachments<DocData>`, so `_attachments` must stay
         * visible across chained strategies. Without forwarding
         * `_attachments` between steps, later strategies see it as
         * `undefined` and can no longer read or mutate attachment metadata,
         * even though the public-API docs explicitly describe mutating
         * `oldDoc._attachments` inside a strategy.
         */
        it('should preserve _attachments across chained migration strategies', async () => {
            if (!config.storage.hasAttachments) {
                return;
            }
            if (isDeno && config.storage.name === 'dexie') {
                return;
            }

            const dbName = randomToken(10);
            const schema0 = {
                version: 0,
                primaryKey: 'id',
                type: 'object' as const,
                properties: {
                    id: {
                        type: 'string' as const,
                        maxLength: 100
                    },
                    name: {
                        type: 'string' as const
                    }
                },
                required: ['id', 'name'] as const,
                attachments: {}
            };
            const schema2 = {
                version: 2,
                primaryKey: 'id',
                type: 'object' as const,
                properties: {
                    id: {
                        type: 'string' as const,
                        maxLength: 100
                    },
                    name: {
                        type: 'string' as const
                    },
                    hadAttachmentInStepTwo: {
                        type: 'boolean' as const
                    }
                },
                required: ['id', 'name'] as const,
                attachments: {}
            };

            // create v0 database and insert a doc with an attachment
            const db = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });
            const cols = await db.addCollections({
                heroes: { schema: schema0 }
            });
            const doc = await cols.heroes.insert({ id: 'alice', name: 'Alice' });
            const attachmentData = AsyncTestUtil.randomString(20);
            await doc.putAttachment({
                id: 'note.txt',
                data: createBlob(attachmentData, 'text/plain'),
                type: 'text/plain'
            });
            await db.close();

            // reopen with v2 schema using two strategies.
            // Strategy 1 returns a NEW object without forwarding
            // `_attachments` (a valid public-API usage: the
            // MigrationStrategy type is
            //   `(doc, collection) => WithAttachments<DocData> | null`
            // and `_attachments` is optional on that type).
            // Strategy 2 must still receive `_attachments` to comply
            // with the same contract and the docs that show
            // mutating `oldDoc._attachments` inside a strategy.
            const db2 = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });
            const cols2 = await db2.addCollections({
                heroes: {
                    schema: schema2,
                    migrationStrategies: {
                        1: (oldDoc: any) => {
                            return {
                                id: oldDoc.id,
                                name: oldDoc.name
                            };
                        },
                        2: (oldDoc: any) => {
                            const hadAttachment = !!oldDoc._attachments
                                && Object.keys(oldDoc._attachments).length > 0;
                            return {
                                id: oldDoc.id,
                                name: oldDoc.name,
                                hadAttachmentInStepTwo: hadAttachment
                            };
                        }
                    }
                }
            });

            const migratedDoc = await cols2.heroes.findOne('alice').exec(true);
            assert.strictEqual(
                (migratedDoc as any).hadAttachmentInStepTwo,
                true,
                'strategy 2 must see _attachments even when strategy 1 returned a new object'
            );

            const attachment = migratedDoc.getAttachment('note.txt');
            assert.ok(attachment, 'attachment must still be present after migration');
            assert.strictEqual(attachment.type, 'text/plain');
            assert.strictEqual(attachment.length, attachmentData.length);
            const fetchedData = await attachment.getStringData();
            assert.strictEqual(fetchedData, attachmentData);

            await db2.close();
        });
        it('#8607 should throw/reject when migration produces a document that does not match the schema', async () => {
            const dbName = randomToken(10);
            const schema0 = {
                version: 0,
                primaryKey: 'id',
                type: 'object' as const,
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    },
                    name: {
                        type: 'string'
                    }
                },
                required: ['id', 'name']
            };
            const schema1 = {
                version: 1,
                primaryKey: 'id',
                type: 'object' as const,
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    },
                    name: {
                        type: 'string'
                    },
                    age: {
                        type: 'number',
                        minimum: 0
                    }
                },
                required: ['id', 'name', 'age']
            };

            // create v0 database and insert a document
            const db = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });
            const cols = await db.addCollections({
                heroes: { schema: schema0 }
            });
            await cols.heroes.insert({ id: 'alice', name: 'Alice' });
            await db.close();

            // reopen with v1 schema but use a migration strategy that returns a document that does not match the schema (e.g. missing age or age is negative)
            const db2 = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });
            const cols2 = await db2.addCollections({
                heroes: {
                    schema: schema1,
                    autoMigrate: false,
                    migrationStrategies: {
                        1: (oldDoc: any) => {
                            // Returns document missing required 'age' field
                            return {
                                id: oldDoc.id,
                                name: oldDoc.name
                            };
                        }
                    }
                }
            });

            // The migration should fail because the produced document violates the schema
            let caughtError: any = null;
            try {
                await cols2.heroes.getMigrationState().migratePromise();
            } catch (err: any) {
                caughtError = err;
            }
            assert.ok(caughtError);

            // The error should be DM4 (migration error) wrapping a COL20 (schema validation),
            assert.strictEqual(caughtError.code, 'DM4');
            const innerError = caughtError.parameters?.error;
            assert.ok(innerError, 'inner error should exist');
            // The inner error must be a schema validation error (COL20), not SNH
            assert.ok(
                innerError.code === 'COL20' || (innerError.parameters?.writeError?.status === 422),
                'inner error must be a schema validation error, not SNH. Got: ' + JSON.stringify(innerError?.code)
            );

            await db2.close();
        });
        /**
         * The error of a failed migration is stored in the migration status document.
         * When the app starts again with a working migration strategy,
         * that run must not fail with the stored error of the previous run.
         */
        it('must run the migration again after a previous run has failed with a throwing migration strategy', async () => {
            const name = randomToken(10);
            const docsAmount = 5;
            const getSchema = (version: number) => ({
                version,
                primaryKey: 'id',
                type: 'object' as const,
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    },
                    n: {
                        type: 'number'
                    }
                },
                required: ['id', 'n']
            });

            const db = await createRxDatabase({
                name,
                storage: config.storage.getStorage()
            });
            await db.addCollections({
                docs: {
                    schema: getSchema(0)
                }
            });
            await db.docs.bulkInsert(
                new Array(docsAmount).fill(0).map((_v, i) => ({
                    id: 'd' + i,
                    n: i
                }))
            );
            await db.close();

            // first start with the new schema version and a migration strategy that throws
            const db2 = await createRxDatabase({
                name,
                storage: config.storage.getStorage()
            });
            await assertThrows(
                () => db2.addCollections({
                    docs: {
                        schema: getSchema(1),
                        migrationStrategies: {
                            1: () => {
                                throw new Error('buggy strategy');
                            }
                        }
                    }
                }),
                'RxError',
                ['DM4', 'buggy strategy']
            );
            await db2.close();

            // second start with a working migration strategy
            const db3 = await createRxDatabase({
                name,
                storage: config.storage.getStorage()
            });
            await db3.addCollections({
                docs: {
                    schema: getSchema(1),
                    migrationStrategies: {
                        1: (doc: any) => {
                            doc.n = doc.n + 100;
                            return doc;
                        }
                    }
                }
            });
            const docs = await db3.docs.find({ sort: [{ id: 'asc' }] }).exec();
            assert.deepStrictEqual(
                docs.map(d => d.n),
                new Array(docsAmount).fill(0).map((_v, i) => i + 100)
            );
            const status = await db3.docs.getMigrationState().migratePromise();
            assert.strictEqual(status.status, 'DONE');

            await db3.remove();
        });
        /**
         * The migration pushes multiple batches in parallel into the new storage.
         * With multiInstance: false, the premium IndexedDB storage lost
         * whole batches when three or more batches were needed.
         * @link https://github.com/pubkey/rxdb/issues/9145
         */
        it('#9145 must keep all documents when the migration needs multiple batches with multiInstance: false', async () => {
            const name = randomToken(10);
            const docsAmount = 90;
            const batchSize = 20;
            const getSchema = (version: number) => ({
                version,
                primaryKey: 'id',
                type: 'object' as const,
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    },
                    n: {
                        type: 'number'
                    }
                },
                required: ['id', 'n']
            });

            const db = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                multiInstance: false
            });
            await db.addCollections({
                docs: {
                    schema: getSchema(0)
                }
            });
            await db.docs.bulkInsert(
                new Array(docsAmount).fill(0).map((_v, i) => ({
                    id: 'd' + (i + '').padStart(5, '0'),
                    n: i
                }))
            );
            await db.close();

            const db2 = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                multiInstance: false
            });
            await db2.addCollections({
                docs: {
                    schema: getSchema(1),
                    autoMigrate: false,
                    migrationStrategies: {
                        1: (doc: any) => doc
                    }
                }
            });
            await db2.docs.getMigrationState().migratePromise(batchSize);
            const count = await db2.docs.count().exec();
            assert.strictEqual(count, docsAmount);

            await db2.remove();
        });
        it('must migrate the documents of a failed batch when the migration runs again', async () => {
            const name = randomToken(10);
            const docsAmount = 10;
            const batchSize = 2;
            const getSchema = (version: number) => ({
                version,
                primaryKey: 'id',
                type: 'object' as const,
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    },
                    n: {
                        type: 'number'
                    }
                },
                required: ['id', 'n']
            });
            const docIds = new Array(docsAmount).fill(0).map((_v, i) => 'd' + i);

            const db = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                multiInstance: false
            });
            await db.addCollections({
                docs: {
                    schema: getSchema(0)
                }
            });
            await db.docs.bulkInsert(
                docIds.map((id, i) => ({ id, n: i }))
            );
            await db.close();

            // the strategy fails for a document that is not in the last batch
            const db2 = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                multiInstance: false
            });
            await db2.addCollections({
                docs: {
                    schema: getSchema(1),
                    autoMigrate: false,
                    migrationStrategies: {
                        1: (doc: any) => {
                            if (doc.id === 'd3') {
                                throw new Error('failing migration strategy');
                            }
                            return doc;
                        }
                    }
                }
            });
            await assertThrows(
                () => db2.docs.getMigrationState().migratePromise(batchSize),
                'RxError',
                'DM4'
            );
            await db2.close();

            // run again with a working strategy
            const db3 = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                multiInstance: false
            });
            await db3.addCollections({
                docs: {
                    schema: getSchema(1),
                    autoMigrate: false,
                    migrationStrategies: {
                        1: (doc: any) => doc
                    }
                }
            });
            const migrationState = db3.docs.getMigrationState();
            let done = false;
            const sub = migrationState.$.subscribe(status => {
                if (status.status === 'DONE') {
                    done = true;
                }
            });
            migrationState.migratePromise(batchSize).catch(() => { });
            await waitUntil(() => done);
            sub.unsubscribe();

            const docs = await db3.docs.find({ sort: [{ n: 'asc' }] }).exec();
            assert.deepStrictEqual(
                docs.map(d => d.id),
                docIds
            );

            await db3.remove();
        });
        describe('collection of a not finished addCollections() call', () => {
            const schemaV0 = {
                version: 0,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    },
                    name: {
                        type: 'string'
                    }
                },
                required: ['id', 'name']
            } as const;
            const schemaV1 = Object.assign({}, schemaV0, { version: 1 } as const);
            type DocType = { id: string; name: string; };
            type Collections = { todos: RxCollection<DocType>; };
            async function createDatabaseWithOldDocument(name: string, storage: RxStorage<any, any>) {
                const db = await createRxDatabase<Collections>({
                    name,
                    storage
                });
                await db.addCollections({ todos: { schema: schemaV0 } });
                await db.todos.insert({ id: 'todo1', name: 'Learn RxDB' });
                await db.close();
            }
            it('should close the collection when the automatic migration fails', async () => {
                const name = randomToken(10);
                const storage = config.storage.getStorage();
                await createDatabaseWithOldDocument(name, storage);

                const db = await createRxDatabase<Collections>({
                    name,
                    storage
                });
                const createdCollections: RxCollection[] = [];
                await assertThrows(
                    () => db.addCollections({
                        todos: {
                            schema: schemaV1,
                            migrationStrategies: {
                                1: (_oldDoc, collection) => {
                                    createdCollections.push(collection);
                                    throw new Error('migration strategy failed');
                                }
                            }
                        }
                    }),
                    'RxError',
                    'DM4'
                );
                assert.ok(createdCollections.length > 0);
                assert.strictEqual(createdCollections[0].closed, true);
                assert.deepStrictEqual(Object.keys(db.collections), []);

                await db.close();
            });
            it('should close the collection when the database is closed during the automatic migration', async () => {
                const name = randomToken(10);
                const storage = config.storage.getStorage();
                await createDatabaseWithOldDocument(name, storage);

                const db = await createRxDatabase<Collections>({
                    name,
                    storage
                });
                const createdCollections: RxCollection[] = [];
                let releaseStrategy: () => void = () => { };
                const strategyReleased = new Promise<void>(res => releaseStrategy = res);
                const addPromise = db.addCollections({
                    todos: {
                        schema: schemaV1,
                        migrationStrategies: {
                            1: async (oldDoc, collection) => {
                                createdCollections.push(collection);
                                await strategyReleased;
                                return oldDoc;
                            }
                        }
                    }
                });
                addPromise.catch(() => { });
                await waitUntil(() => createdCollections.length > 0);
                assert.strictEqual(createdCollections[0].closed, false);

                /**
                 * Closing the database cancels the migration and then waits
                 * until the running batch of the migration has ended,
                 * so the strategy must be released before the close can resolve.
                 */
                const closePromise = db.close();
                await waitUntil(() => createdCollections[0].getMigrationState().canceled);
                releaseStrategy();
                await closePromise;

                assert.strictEqual(createdCollections[0].closed, true);
                assert.deepStrictEqual(Object.keys(db.collections), []);
            });
        });
        /**
         * An interrupted schema migration could never complete.
         * As soon as a document was already stored in the new storage,
         * the migration ran in an endless cycle:
         * The migration pushes documents with `assumedMasterState: undefined`
         * which the replication protocol handles as an insert, so each document
         * that already exists in the new storage is reported as a conflict.
         * The upstream resolves these conflicts by writing the master state back
         * into the old storage, that write emits on the fork change stream,
         * the same documents are read again and the cycle starts over.
         * The result was that `addCollections()` never resolved and the migration
         * spun conflict cycles until the tab ran out of memory.
         * @link https://rxdb.pipedrive.com/mail/inbox/thread/4958
         */
        describe('interrupted migration', () => {
            /**
             * The conflict cycle runs in pure promise-chains so it starves the
             * JavaScript event loop. Not even the mocha timeout can fire while it runs,
             * therefore we have to detect the loop inside of the storage
             * and break out of it by throwing.
             */
            const CONFLICT_WRITE_LIMIT = 20;
            function wrapStorageWithLoopDetection(
                storage: RxStorage<any, any>
            ): {
                storage: RxStorage<any, any>;
                getConflictWrites: () => number;
            } {
                let conflictWrites = 0;
                const wrappedStorage: RxStorage<any, any> = Object.assign({}, storage, {
                    async createStorageInstance(params: any) {
                        const instance = await storage.createStorageInstance(params);
                        const bulkWriteBefore = instance.bulkWrite.bind(instance);
                        instance.bulkWrite = (rows: any, context: string) => {
                            if (context === 'replication-up-write-conflict') {
                                conflictWrites = conflictWrites + 1;
                                if (conflictWrites > CONFLICT_WRITE_LIMIT) {
                                    throw new Error(
                                        'endless migration conflict loop detected after ' +
                                        conflictWrites + ' conflict writes'
                                    );
                                }
                            }
                            return bulkWriteBefore(rows, context);
                        };
                        return instance;
                    }
                });
                return {
                    storage: wrappedStorage,
                    getConflictWrites: () => conflictWrites
                };
            }

            const schema0 = {
                version: 0,
                primaryKey: 'id',
                type: 'object' as const,
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    },
                    name: {
                        type: 'string'
                    }
                },
                required: ['id', 'name']
            };
            const schema1 = {
                version: 1,
                primaryKey: 'id',
                type: 'object' as const,
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    },
                    name: {
                        type: 'string'
                    },
                    migrated: {
                        type: 'boolean'
                    }
                },
                required: ['id', 'name', 'migrated']
            };
            const migrationStrategies: MigrationStrategies = {
                1: (docData: any) => {
                    docData.migrated = true;
                    return docData;
                }
            };

            it('must migrate when a document already exists in the new storage', async () => {
                const dbName = randomToken(10);
                const docsAmount = 3;

                const db = await createRxDatabase({
                    name: dbName,
                    storage: config.storage.getStorage()
                });
                await db.addCollections({
                    items: { schema: schema0 }
                });
                await db.items.bulkInsert(
                    new Array(docsAmount)
                        .fill(0)
                        .map((_v, idx) => ({ id: 'doc-' + idx, name: 'Document ' + idx }))
                );
                await db.close();

                const loopDetection = wrapStorageWithLoopDetection(config.storage.getStorage());
                const db2 = await createRxDatabase({
                    name: dbName,
                    storage: loopDetection.storage
                });
                await db2.addCollections({
                    items: {
                        schema: schema1,
                        autoMigrate: false,
                        migrationStrategies
                    }
                });

                /**
                 * Simulate the state that an interrupted migration leaves behind:
                 * The document is already stored in the new storage
                 * but the migration has not stored the assumed master state for it.
                 */
                const writeResult = await db2.items.storageInstance.bulkWrite([{
                    document: {
                        id: 'doc-0',
                        name: 'Document 0',
                        migrated: true,
                        _deleted: false,
                        _attachments: {},
                        _rev: EXAMPLE_REVISION_1,
                        _meta: { lwt: now() }
                    }
                }], 'test-interrupted-migration');
                assert.strictEqual(writeResult.error.length, 0);

                let migrationError: any;
                await db2.items.getMigrationState()
                    .migratePromise()
                    .catch((err: any) => migrationError = err);

                assert.ok(
                    loopDetection.getConflictWrites() <= CONFLICT_WRITE_LIMIT,
                    'the migration ran into an endless conflict loop'
                );
                if (migrationError) {
                    throw migrationError;
                }

                const docs = await db2.items.find().exec();
                assert.strictEqual(docs.length, docsAmount);
                assert.ok(docs.every(d => d.migrated === true));

                await db2.close();
            });
            it('must not lose documents when an interrupted migration is continued with a newer schema version', async () => {
                const dbName = randomToken(10);
                const storage = config.storage.getStorage();
                const schema2 = Object.assign({}, schema1, { version: 2 });

                const db = await createRxDatabase({
                    name: dbName,
                    storage
                });
                await db.addCollections({
                    items: { schema: schema0 }
                });
                await db.items.bulkInsert([
                    { id: 'doc-0', name: 'Document 0' },
                    { id: 'doc-1', name: 'Document 1' }
                ]);
                await db.close();

                /**
                 * The migration to version 1 handles the first document
                 * and then fails, so that it is never finished.
                 */
                const db2 = await createRxDatabase({
                    name: dbName,
                    storage
                });
                await db2.addCollections({
                    items: {
                        schema: schema1,
                        autoMigrate: false,
                        migrationStrategies: {
                            1: (docData: any) => {
                                if (docData.id === 'doc-1') {
                                    throw new Error('migration-interrupted-on-purpose');
                                }
                                docData.migrated = true;
                                return docData;
                            }
                        }
                    }
                });
                await assertThrows(
                    () => db2.items.migratePromise(1),
                    'RxError',
                    'DM4'
                );
                await db2.close();

                // the next version of the app has the schema version 2
                const db3 = await createRxDatabase({
                    name: dbName,
                    storage
                });
                await db3.addCollections({
                    items: {
                        schema: schema2,
                        migrationStrategies: {
                            1: migrationStrategies[1],
                            2: (docData: any) => docData
                        }
                    }
                });
                const docs = await db3.items.find({ sort: [{ id: 'asc' }] }).exec();
                assert.deepStrictEqual(
                    docs.map(d => d.toJSON()),
                    [
                        { id: 'doc-0', name: 'Document 0', migrated: true },
                        { id: 'doc-1', name: 'Document 1', migrated: true }
                    ]
                );
                assert.strictEqual(await db3.items.migrationNeeded(), false);
                const status = await db3.items.getMigrationState().getStatus();
                assert.strictEqual(status.status, 'DONE');
                assert.deepStrictEqual(status.count, { total: 2, handled: 2, percent: 100 });
                await db3.close();

                // nothing is left to migrate on the next start
                const db4 = await createRxDatabase({
                    name: dbName,
                    storage
                });
                await db4.addCollections({
                    items: {
                        schema: schema2,
                        autoMigrate: false,
                        migrationStrategies: {
                            1: migrationStrategies[1],
                            2: (docData: any) => docData
                        }
                    }
                });
                assert.strictEqual(await db4.items.migrationNeeded(), false);
                assert.strictEqual((await db4.items.find().exec()).length, 2);
                await db4.remove();
            });
            it('must finish a migration that was interrupted while pushing a batch', async () => {
                if (isFastMode()) {
                    return;
                }
                const dbName = randomToken(10);
                const docsAmount = 200;
                const batchSize = 10;
                /**
                 * Interrupt in the middle of a batch, not between two batches.
                 * A batch that is interrupted after the documents have been written
                 * to the new storage but before the assumed master state was stored,
                 * is exactly what a page reload during a migration leaves behind.
                 */
                const interruptAfter = 15;

                const db = await createRxDatabase({
                    name: dbName,
                    storage: config.storage.getStorage()
                });
                await db.addCollections({
                    items: { schema: schema0 }
                });
                await db.items.bulkInsert(
                    new Array(docsAmount)
                        .fill(0)
                        .map((_v, idx) => ({ id: 'doc-' + idx, name: 'Document ' + idx }))
                );
                await db.close();

                // start the migration and interrupt it
                const db2 = await createRxDatabase({
                    name: dbName,
                    storage: config.storage.getStorage()
                });
                const interrupted: { state?: RxMigrationState; } = {};
                let migratedDocs = 0;
                let didInterrupt = false;
                const interruptingStrategy: MigrationStrategy = (docData: any) => {
                    docData.migrated = true;
                    migratedDocs = migratedDocs + 1;
                    if (migratedDocs >= interruptAfter && !didInterrupt) {
                        didInterrupt = true;
                        ensureNotFalsy(interrupted.state).cancel();
                    }
                    return docData;
                };
                await db2.addCollections({
                    items: {
                        schema: schema1,
                        autoMigrate: false,
                        migrationStrategies: {
                            1: interruptingStrategy
                        }
                    }
                });
                interrupted.state = db2.items.getMigrationState();
                interrupted.state.startMigration(batchSize).catch(() => { });
                await waitUntil(() => didInterrupt, 15000);
                await wait(100);

                // ensure the interrupt left documents behind in the new storage
                const migratedBeforeInterrupt = await db2.items.find().exec();
                assert.ok(
                    migratedBeforeInterrupt.length > 0,
                    'the interrupt must happen after some documents were written to the new storage'
                );
                assert.ok(
                    migratedBeforeInterrupt.length < docsAmount,
                    'the interrupt must happen before the migration is done'
                );
                await db2.close();

                // the next run must be able to finish the migration
                const loopDetection = wrapStorageWithLoopDetection(config.storage.getStorage());
                const db3 = await createRxDatabase({
                    name: dbName,
                    storage: loopDetection.storage
                });
                let addCollectionsError: any;
                const collections = await db3.addCollections({
                    items: {
                        schema: schema1,
                        migrationStrategies
                    }
                }).catch((err: any) => {
                    addCollectionsError = err;
                    return undefined;
                });

                assert.ok(
                    loopDetection.getConflictWrites() <= CONFLICT_WRITE_LIMIT,
                    'the migration ran into an endless conflict loop'
                );
                if (addCollectionsError) {
                    throw addCollectionsError;
                }

                const docs = await ensureNotFalsy(collections).items.find().exec();
                assert.strictEqual(docs.length, docsAmount);
                assert.ok(docs.every(d => d.migrated === true));

                await db3.close();
            });

            const closingDocsAmount = 6;
            async function createClosingTestState(dbName: string, storage: RxStorage<any, any>) {
                const db = await createRxDatabase({
                    name: dbName,
                    storage
                });
                await db.addCollections({
                    items: { schema: schema0 }
                });
                await db.items.bulkInsert(
                    new Array(closingDocsAmount)
                        .fill(0)
                        .map((_v, idx) => ({ id: 'doc-' + idx, name: 'Document ' + idx }))
                );
                await db.close();
            }
            /**
             * Opens the database with the new schema version
             * and a migration strategy that waits until release() is called.
             */
            async function openWithHeldStrategy(dbName: string, storage: RxStorage<any, any>) {
                let release: () => void = () => { };
                const hold = new Promise<void>(res => release = res);
                let strategyStarted: () => void = () => { };
                const started = new Promise<void>(res => strategyStarted = res);
                let strategyCalls = 0;
                const db = await createRxDatabase({
                    name: dbName,
                    storage
                });
                await db.addCollections({
                    items: {
                        schema: schema1,
                        autoMigrate: false,
                        migrationStrategies: {
                            1: async (docData: any) => {
                                strategyCalls = strategyCalls + 1;
                                strategyStarted();
                                await hold;
                                docData.migrated = true;
                                return docData;
                            }
                        }
                    }
                });
                return {
                    db,
                    release,
                    started,
                    getStrategyCalls: () => strategyCalls
                };
            }
            function isSettled(promise: Promise<any>): Promise<boolean> {
                return Promise.race([
                    promise.then(() => true, () => true),
                    wait(2000).then(() => false)
                ]);
            }
            async function ensureMigrationContinuesAfterReopen(dbName: string, storage: RxStorage<any, any>) {
                const db = await createRxDatabase({
                    name: dbName,
                    storage
                });
                await db.addCollections({
                    items: {
                        schema: schema1,
                        autoMigrate: false,
                        migrationStrategies
                    }
                });
                const result = await db.items.migratePromise();
                assert.strictEqual(result.status, 'DONE');
                const docs = await db.items.find().exec();
                assert.strictEqual(docs.length, closingDocsAmount);
                assert.ok(docs.every(d => d.migrated === true));
                await db.close();
            }

            it('must not store an error when the collection is closed directly after the migration was started', async () => {
                const dbName = randomToken(10);
                const storage = config.storage.getStorage();
                await createClosingTestState(dbName, storage);

                const state = await openWithHeldStrategy(dbName, storage);
                const startPromise = state.db.items.startMigration();
                startPromise.catch(() => { });
                await state.db.items.close();
                state.release();
                assert.strictEqual(await isSettled(startPromise), true, 'startMigration() must settle');
                assert.strictEqual(
                    state.getStrategyCalls(),
                    0,
                    'a migration that was canceled before it has started must not run the migration strategy'
                );
                await state.db.close();

                await ensureMigrationContinuesAfterReopen(dbName, storage);
            });
            it('must settle startMigration() when the database is closed while a migration strategy is running', async () => {
                const dbName = randomToken(10);
                const storage = config.storage.getStorage();
                await createClosingTestState(dbName, storage);

                const state = await openWithHeldStrategy(dbName, storage);
                const startPromise = state.db.items.startMigration();
                startPromise.catch(() => { });
                await state.started;

                const closePromise = state.db.close();
                await Promise.race([closePromise, wait(100)]);
                state.release();
                await closePromise;
                assert.strictEqual(await isSettled(startPromise), true, 'startMigration() must settle');

                await ensureMigrationContinuesAfterReopen(dbName, storage);
            });
            it('must settle startMigration() when the collection is closed while a migration strategy is running', async () => {
                const dbName = randomToken(10);
                const storage = config.storage.getStorage();
                await createClosingTestState(dbName, storage);

                const state = await openWithHeldStrategy(dbName, storage);
                const startPromise = state.db.items.startMigration();
                startPromise.catch(() => { });
                await state.started;

                const closePromise = state.db.items.close();
                await Promise.race([closePromise, wait(100)]);
                state.release();
                await closePromise;
                assert.strictEqual(await isSettled(startPromise), true, 'startMigration() must settle');
                await state.db.close();

                await ensureMigrationContinuesAfterReopen(dbName, storage);
            });
            it('must settle close() when the database is closed while the replication state of the collection is migrated', async () => {
                const dbName = randomToken(10);
                const storage = config.storage.getStorage();
                await createClosingTestState(dbName, storage);

                const dbWithReplication = await createRxDatabase({
                    name: dbName,
                    storage
                });
                await dbWithReplication.addCollections({
                    items: { schema: schema0 }
                });
                const replicationState = replicateRxCollection<any, any>({
                    collection: dbWithReplication.items,
                    replicationIdentifier: 'close-during-migration',
                    live: false,
                    waitForLeadership: false,
                    push: {
                        handler: () => Promise.resolve([])
                    }
                });
                ensureReplicationHasNoErrors(replicationState);
                await replicationState.awaitInitialReplication();
                await replicationState.cancel();
                await dbWithReplication.close();

                const state = await openWithHeldStrategy(dbName, storage);
                const startPromise = state.db.items.startMigration();
                startPromise.catch(() => { });
                await state.started;

                const closePromise = state.db.close();
                await Promise.race([closePromise, wait(100)]);
                state.release();
                assert.strictEqual(await isSettled(closePromise), true, 'close() must settle');
                assert.strictEqual(await isSettled(startPromise), true, 'startMigration() must settle');

                await ensureMigrationContinuesAfterReopen(dbName, storage);
            });
        });
        ['constructor', 'toString', 'hasOwnProperty', 'valueOf', '__proto__'].forEach(docId => {
            it('should migrate a document with the primary key "' + docId + '"', async () => {
                type DocType = {
                    id: string;
                    val: string;
                    migrated?: string;
                };
                function getSchema(version: number): RxJsonSchema<DocType> {
                    return {
                        version,
                        primaryKey: 'id',
                        type: 'object',
                        properties: {
                            id: {
                                type: 'string',
                                maxLength: 100
                            },
                            val: {
                                type: 'string'
                            },
                            migrated: {
                                type: 'string'
                            }
                        },
                        required: ['id', 'val']
                    };
                }
                const name = randomToken(10);
                const storage = config.storage.getStorage();

                const db = await createRxDatabase<{ items: RxCollection<DocType>; }>({
                    name,
                    storage
                });
                await db.addCollections({
                    items: {
                        schema: getSchema(0)
                    }
                });
                await db.items.bulkInsert([
                    { id: docId, val: 'a' },
                    { id: 'other', val: 'b' }
                ]);
                await db.close();

                const db2 = await createRxDatabase<{ items: RxCollection<DocType>; }>({
                    name,
                    storage
                });
                try {
                    await db2.addCollections({
                        items: {
                            schema: getSchema(1),
                            migrationStrategies: {
                                1: (oldDoc: DocType) => {
                                    oldDoc.migrated = 'yes';
                                    return oldDoc;
                                }
                            }
                        }
                    });
                    const docs = await db2.items.find({ sort: [{ id: 'asc' }] }).exec();
                    assert.deepStrictEqual(
                        docs.map(d => d.toJSON()),
                        [
                            { id: docId, val: 'a', migrated: 'yes' },
                            { id: 'other', val: 'b', migrated: 'yes' }
                        ].sort((a, b) => a.id < b.id ? -1 : 1)
                    );
                } finally {
                    await db2.remove();
                }
            });
        });
    });
});
