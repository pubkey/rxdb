import config from './config.ts';
import assert from 'assert';

import {
    isRxCollection,
    isRxDatabase,
    createRxDatabase,
    randomToken,
    RxDatabase,
    RxCollection,
    RxJsonSchema,
    isRxDatabaseFirstTimeInstantiated,
    defaultHashSha256,
    prepareQuery,
    RxCollectionEvent,
    dbCount,
    DEFAULT_EVENT_REDUCE_OPTIONS,
    ensureNotFalsy,
    DATABASE_UNCLOSED_INSTANCE_PROMISE_MAP
} from '../../plugins/core/index.mjs';

import AsyncTestUtil, { waitUntil } from 'async-test-util';
import {
    schemaObjects,
    schemas,
    humansCollection,
    getPassword,
    isFastMode
} from '../../plugins/test-utils/index.mjs';
import {
    wrappedValidateAjvStorage
} from '../../plugins/validate-ajv/index.mjs';

describe('rx-database.test.ts', () => {
    describe('createRxDatabase()', () => {
        describe('positive', () => {
            it('normal', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage()
                });
                assert.ok(isRxDatabase(db));
                db.close();
            });
            it('with password', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                    password: await getPassword()
                });
                assert.ok(isRxDatabase(db));
                db.close();
            });
            it('2 instances on same storage (if ignoreDuplicate is true)', async () => {
                if (!config.storage.hasMultiInstance) {
                    return;
                }
                const name = randomToken(10);
                const db = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    ignoreDuplicate: true
                });

                assert.strictEqual(
                    await isRxDatabaseFirstTimeInstantiated(db),
                    true,
                    'isRxDatabaseFirstTimeInstantiated must be true'
                );

                const db2 = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    ignoreDuplicate: true
                });

                assert.notStrictEqual(
                    db.token,
                    db2.token
                );

                assert.strictEqual(
                    await isRxDatabaseFirstTimeInstantiated(db2),
                    false,
                    'isRxDatabaseFirstTimeInstantiated must be false'
                );

                db.close();
                db2.close();
            });
            it('2 instances on same storage created in parallel (if ignoreDuplicate is true)', async () => {
                if (!config.storage.hasMultiInstance) {
                    return;
                }
                const name = randomToken(10);
                const dbs = await Promise.all(
                    new Array(2)
                        .fill(0)
                        .map(async () => {
                            const db = await createRxDatabase({
                                name,
                                storage: config.storage.getStorage(),
                                multiInstance: true,
                                eventReduce: true,
                                ignoreDuplicate: true,
                                localDocuments: true
                            });
                            await db.storageToken;
                            return db;
                        })
                );
                assert.strictEqual(await dbs[0].storageToken, await dbs[1].storageToken);

                await Promise.all(dbs.map(db => db.close()));
            });
            it('2 instances on same adapter -> ignoreDuplicate is false but first db gets closed', async () => {
                const name = randomToken(10);
                const db = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage()
                });
                await db.close();
                const db2 = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage()
                });
                db2.close();
            });
            it('2 password-instances on same adapter', async () => {
                if (!config.storage.hasMultiInstance) {
                    return;
                }
                const name = randomToken(10);
                const password = await getPassword();
                const db = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    password,
                    ignoreDuplicate: true
                });
                const db2 = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    password,
                    ignoreDuplicate: true
                });
                db.close();
                db2.close();
            });
            it('should not forget the options', async () => {
                const name = randomToken(10);
                const password = await getPassword();
                const db = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    password,
                    ignoreDuplicate: true,
                    options: {
                        foo: 'bar'
                    }
                });
                assert.strictEqual(db.options.foo, 'bar');
                db.close();
            });
            it('should not forget the instanceCreationOptions', async () => {
                const name = randomToken(10);
                const password = await getPassword();
                const db = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    instanceCreationOptions: {
                        ajax: 'bar'
                    },
                    password,
                    ignoreDuplicate: true
                });
                assert.strictEqual(db.internalStore.options.ajax, 'bar');
                db.close();
            });
            it('should respect the given hashFunction', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                    async hashFunction(i: string | ArrayBuffer | Blob) {
                        const hash = await defaultHashSha256(i);
                        return hash + 'xxx';
                    }
                });
                const hasHash = await db.hashFunction('foobar');
                assert.ok(hasHash.endsWith('xxx'));
                db.close();
            });
            /**
             * @link https://github.com/pubkey/rxdb/pull/4614
             */
            it('should have eventReduce: true as a default', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage()
                });
                assert.strictEqual(db.eventReduce, true);
                assert.strictEqual(db.eventReduceOptions, DEFAULT_EVENT_REDUCE_OPTIONS);
                db.close();

            });
            it('should use the default options with eventReduce: true', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                    eventReduce: true
                });
                assert.strictEqual(db.eventReduce, true);
                assert.strictEqual(db.eventReduceOptions, DEFAULT_EVENT_REDUCE_OPTIONS);
                db.close();
            });
            it('should use the given options of eventReduce', async () => {
                const resultWindowBuffer = () => ({ skip: 1, limit: 2 });
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                    eventReduce: { resultWindowBuffer }
                });
                assert.strictEqual(db.eventReduce, true);
                assert.strictEqual(ensureNotFalsy(db.eventReduceOptions).resultWindowBuffer, resultWindowBuffer);
                db.close();
            });
            it('should have eventReduce: false when disabled', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                    eventReduce: false
                });
                assert.strictEqual(db.eventReduce, false);
                assert.strictEqual(db.eventReduceOptions, false);
                db.close();
            });
            it('closes duplicate databases if closeDuplicates flag is true', async () => {
                const name = randomToken(10);
                const storage = config.storage.getStorage();

                // db can be created without `closeDuplicates: true`
                const db1 = await createRxDatabase({
                    name,
                    storage,
                });

                assert.ok(!db1.closed);

                // db2 closes db1 due to `closeDuplicates: true`
                const db2 = await createRxDatabase({
                    name,
                    storage,
                    closeDuplicates: true,
                });
                // close db2 manually without awaiting, db3 should be created without DB8 error
                db2.close();

                assert.ok(db1.closed);
                assert.ok(!db2.closed);

                // db3 closes db2 due to `closeDuplicates: true`, no DB8 error even though db2 was closed manually
                const db3 = await createRxDatabase({
                    name,
                    storage,
                    closeDuplicates: true,
                });

                assert.ok(db2.closed);
                assert.ok(!db3.closed);

                db3.close();
            });
        });
        describe('negative', () => {
            it('should crash with invalid token', async () => {
                await AsyncTestUtil.assertThrows(
                    () => createRxDatabase({
                        name: null,
                        storage: config.storage.getStorage(),
                    } as any),
                    'RxTypeError',
                    'null'
                );
            });
            it('should crash with and ending slash', async () => {
                await AsyncTestUtil.assertThrows(
                    () => createRxDatabase({
                        name: '/foo/bar/',
                        storage: config.storage.getStorage(),
                    } as any),
                    'RxError',
                    'ending'
                );
            });
            it('do not allow 2 databases with same name and storage', async () => {
                const name = randomToken(10);
                const db = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage()
                });
                await AsyncTestUtil.assertThrows(
                    () => createRxDatabase({
                        name,
                        storage: config.storage.getStorage()
                    }),
                    'RxError',
                    'ignoreDuplicate'
                );
                db.close();
            });
            it('must keep rejecting duplicates after a previous duplicate creation has failed', async () => {
                const name = randomToken(10);
                const storage = config.storage.getStorage();
                const db = await createRxDatabase({
                    name,
                    storage
                });

                let attempts = 0;
                while (attempts < 3) {
                    attempts++;
                    await AsyncTestUtil.assertThrows(
                        () => createRxDatabase({
                            name,
                            storage
                        }),
                        'RxError',
                        'DB8'
                    );
                }
                assert.strictEqual(db.closed, false);

                await db.close();
                const db2 = await createRxDatabase({
                    name,
                    storage
                });
                assert.ok(isRxDatabase(db2));
                await db2.close();
            });
            it('must keep rejecting duplicates after an instance with ignoreDuplicate has been closed', async () => {
                const name = randomToken(10);
                const storage = config.storage.getStorage();
                const db = await createRxDatabase({
                    name,
                    storage
                });
                const dbIgnoreDuplicate = await createRxDatabase({
                    name,
                    storage,
                    ignoreDuplicate: true
                });
                await dbIgnoreDuplicate.close();

                await AsyncTestUtil.assertThrows(
                    () => createRxDatabase({
                        name,
                        storage
                    }),
                    'RxError',
                    'DB8'
                );
                assert.strictEqual(db.closed, false);
                await db.close();
            });
            it('must throw DB8 when the same name is used with a different storage', async () => {
                const name = randomToken(10);
                const db = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage()
                });
                const otherStorage = wrappedValidateAjvStorage({
                    storage: config.storage.getStorage()
                });
                assert.notStrictEqual(otherStorage.name, db.storage.name);
                await AsyncTestUtil.assertThrows(
                    () => createRxDatabase({
                        name,
                        storage: otherStorage
                    }),
                    'RxError',
                    'DB8'
                );
                assert.strictEqual(db.closed, false);
                await db.close();
            });
            it('closeDuplicates must close the database with the same name and a different storage', async () => {
                const name = randomToken(10);
                const db = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage()
                });
                const db2 = await createRxDatabase({
                    name,
                    storage: wrappedValidateAjvStorage({
                        storage: config.storage.getStorage()
                    }),
                    closeDuplicates: true
                });
                assert.strictEqual(db.closed, true);
                await db2.close();
            });
            it('isRxDatabaseFirstTimeInstantiated() must throw DB1 when the database is opened with another password', async () => {
                if (!config.storage.hasPersistence) {
                    return;
                }
                const name = randomToken(10);
                const storage = config.storage.getStorage();
                const db = await createRxDatabase({
                    name,
                    storage,
                    password: await getPassword()
                });
                await db.storageToken;
                await db.close();

                const db2 = await createRxDatabase({
                    name,
                    storage,
                    password: await getPassword()
                });
                await AsyncTestUtil.assertThrows(
                    () => isRxDatabaseFirstTimeInstantiated(db2),
                    'RxError',
                    'DB1'
                );
                await db2.close();
            });
        });
    });
    describe('.addCollections()', () => {
        describe('positive', () => {
            it('human', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage()
                });
                const collections = await db.addCollections({
                    human0: {
                        schema: schemas.human
                    }
                });
                const collection = collections.human0;
                assert.ok(isRxCollection(collection));

                // make sure defineGetter works
                assert.strictEqual(db.human0, collection);

                db.close();
            });
            it('create 2 times on same adapter', async () => {
                if (!config.storage.hasMultiInstance) {
                    return;
                }
                const name = randomToken(10);
                const collectionName = 'foobar';
                const db1 = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    ignoreDuplicate: true
                });
                const db2 = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    ignoreDuplicate: true
                });
                await db1.addCollections({
                    [collectionName]: {
                        schema: schemas.human
                    }
                });
                await db2.addCollections({
                    [collectionName]: {
                        schema: schemas.human
                    }
                });
                db1.close();
                db2.close();
            });
            it('should not do a write to the internalStore when creating a previous existing collection', async () => {
                if (!config.storage.hasMultiInstance) {
                    return;
                }
                const name = randomToken(10);
                const collectionName = 'foobar';
                const db1 = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    ignoreDuplicate: true
                });
                await db1.addCollections({
                    [collectionName]: {
                        schema: schemas.human
                    }
                });

                async function getStoreDocs(db: RxDatabase) {
                    const result = await db.internalStore.query(
                        prepareQuery(
                            db.internalStore.schema,
                            {
                                selector: {
                                    context: 'collection'
                                },
                                sort: [{ id: 'asc' }],
                                skip: 0
                            }
                        )
                    );
                    return result.documents;
                }

                const storeDocsBefore = await getStoreDocs(db1);
                await db1.close();

                const db2 = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    ignoreDuplicate: true
                });

                await db2.addCollections({
                    [collectionName]: {
                        schema: schemas.human
                    }
                });

                const storeDocsAfter = await getStoreDocs(db2);

                /**
                 * Revision must still be the same as before
                 * because no write happened.
                 */
                assert.strictEqual(
                    storeDocsBefore[0]._rev,
                    storeDocsAfter[0]._rev
                );

                await db2.close();
            });
            it('should be able to add the collection with an adjusted schema after the first creation failed', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage()
                });
                await AsyncTestUtil.assertThrows(
                    () => db.addCollections({
                        items: {
                            schema: schemas.human,
                            statics: {
                                insert: () => 'foobar'
                            }
                        }
                    }),
                    'RxError',
                    'COL17'
                );

                const collections = await db.addCollections({
                    items: {
                        schema: { ...schemas.human, description: 'changed' },
                        statics: {
                            foobar: () => 'foobar'
                        }
                    }
                });
                await collections.items.insert(schemaObjects.humanData());
                const docs = await collections.items.find().exec();
                assert.strictEqual(docs.length, 1);
                await db.remove();
            });
            it('should open a collection again when the schema has a property named "constructor"', async () => {
                if (!config.storage.hasPersistence) {
                    return;
                }
                type DocType = {
                    id: string;
                    nested: {
                        constructor: {
                            a: number;
                        };
                    };
                };
                const schema: RxJsonSchema<DocType> = {
                    version: 0,
                    primaryKey: 'id',
                    type: 'object',
                    properties: {
                        id: { type: 'string', maxLength: 100 },
                        nested: {
                            type: 'object',
                            properties: {
                                constructor: {
                                    type: 'object',
                                    properties: {
                                        a: { type: 'number' }
                                    }
                                }
                            }
                        }
                    },
                    required: ['id']
                };
                const name = randomToken(10);
                const storage = config.storage.getStorage();
                const db = await createRxDatabase<{ docs: RxCollection<DocType>; }>({
                    name,
                    storage
                });
                await db.addCollections({ docs: { schema } });
                await db.docs.insert({
                    id: 'a',
                    nested: { constructor: { a: 1 } }
                });
                await db.close();

                const db2 = await createRxDatabase<{ docs: RxCollection<DocType>; }>({
                    name,
                    storage
                });
                await db2.addCollections({ docs: { schema } });
                const doc = await db2.docs.findOne('a').exec(true);
                assert.deepStrictEqual(doc.toJSON().nested, { constructor: { a: 1 } });
                await db2.close();
            });
        });
        describe('negative', () => {
            it('broken schema (nostringIndex)', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage()
                });
                await AsyncTestUtil.assertThrows(
                    () => db.addCollections({
                        human6: {
                            schema: schemas.noStringIndex
                        }
                    }),
                    'RxError'
                );
                db.close();
            });
            it('call 2 times on same name', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage()
                });
                await db.addCollections({
                    human2: {
                        schema: schemas.human
                    }
                });
                await AsyncTestUtil.assertThrows(
                    () => db.addCollections({
                        human2: {
                            schema: schemas.human
                        }
                    }),
                    'RxError'
                );
                db.close();
            });
            it('crypt-schema without db-password', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage()
                });
                let hasThrown = false;
                try {
                    await db.addCollections({
                        human7: {
                            schema: schemas.encryptedHuman
                        }
                    });
                } catch (err) {
                    hasThrown = true;
                }
                assert.ok(hasThrown);
                db.close();
            });
            it('2 different schemas on same collection', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage()
                });
                const cols = await db.addCollections({
                    human8: {
                        schema: schemas.human
                    }
                });
                await cols.human8.insert(schemaObjects.humanData());
                await AsyncTestUtil.assertThrows(
                    () => db.addCollections({
                        human8: {
                            schema: schemas.bigHuman
                        }
                    }),
                    'RxError',
                    'already exists'
                );
                db.close();
            });
            it('not allow collectionNames starting with lodash', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage()
                });
                await AsyncTestUtil.assertThrows(
                    () => db.addCollections({
                        _test: {
                            schema: schemas.human
                        }
                    }),
                    'RxError',
                    'UT2'
                );
                db.close();
            });
            it('not allow collectionNames which are properties of RxDatabase', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage()
                });
                const forbidden = [
                    'name',
                    'token',
                    'isLeader',
                    '$emit',
                    'close'
                ];
                let t = 0;
                while (t < forbidden.length) {
                    const colName = forbidden[t];
                    await AsyncTestUtil.assertThrows(
                        () => db.addCollections({
                            [colName]: {
                                schema: schemas.human
                            }
                        }),
                        'RxError',
                        'not allowed'
                    );
                    t++;
                }
                db.close();
            });
            it('create 2 times on same adapter with different schema', async () => {
                if (!config.storage.hasMultiInstance) {
                    return;
                }
                const name = randomToken(10);
                const collectionName = 'foobar';
                const db1 = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    ignoreDuplicate: true
                });
                const db2 = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    ignoreDuplicate: true
                });
                const col1 = await db1.addCollections({
                    [collectionName]: {
                        schema: schemas.human
                    }
                });
                await col1[collectionName].insert(schemaObjects.humanData());
                await AsyncTestUtil.assertThrows(
                    () => db2.addCollections({
                        [collectionName]: {
                            schema: schemas.bigHuman
                        }
                    }),
                    'RxError',
                    'different'
                );
                db1.close();
                db2.close();
            });
            it('should throw when called on a closed database', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage()
                });
                await db.close();
                await AsyncTestUtil.assertThrows(
                    () => db.addCollections({
                        human: {
                            schema: schemas.human
                        }
                    }),
                    'RxError',
                    'DB15'
                );
                assert.deepStrictEqual(Object.keys(db.collections), []);

                const db2 = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage()
                });
                const closePromise = db2.close();
                await AsyncTestUtil.assertThrows(
                    () => db2.addCollections({
                        human: {
                            schema: schemas.human
                        }
                    }),
                    'RxError',
                    'DB15'
                );
                await closePromise;
                assert.deepStrictEqual(Object.keys(db2.collections), []);
            });
        });
    });
    describe('schema hash depending on the device locale', () => {
        /**
         * @link https://github.com/pubkey/rxdb/issues/9128
         */
        it('should open a collection whose stored schema hash was created with a different locale', async () => {
            if (!config.storage.hasPersistence) {
                return;
            }
            const name = randomToken(10);
            const storage = config.storage.getStorage();
            const schema = {
                version: 0,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: { type: 'string', maxLength: 100 },
                    hint: { type: 'string' },
                    chunk_id: { type: 'number' }
                },
                required: ['id']
            } as const;

            const originalLocaleCompare = String.prototype.localeCompare;
            String.prototype.localeCompare = function (this: string, that: string) {
                return originalLocaleCompare.call(this, that, 'cs');
            } as any;
            let db1;
            try {
                db1 = await createRxDatabase({ name, storage });
                await db1.addCollections({ items: { schema } });
            } finally {
                String.prototype.localeCompare = originalLocaleCompare;
            }
            await db1.items.insert({ id: 'a', hint: 'h', chunk_id: 1 });
            await db1.close();

            const db2 = await createRxDatabase({ name, storage });
            await db2.addCollections({ items: { schema } });
            const doc = await db2.items.findOne('a').exec(true);
            assert.strictEqual(doc.hint, 'h');
            await db2.remove();
        });
        it('should still throw DB6 when the stored schema has a different content', async () => {
            if (!config.storage.hasPersistence) {
                return;
            }
            const name = randomToken(10);
            const storage = config.storage.getStorage();
            const db1 = await createRxDatabase({ name, storage });
            await db1.addCollections({ items: { schema: schemas.human } });
            await db1.close();

            const db2 = await createRxDatabase({ name, storage });
            await AsyncTestUtil.assertThrows(
                () => db2.addCollections({ items: { schema: { ...schemas.human, description: 'changed' } } }),
                'RxError',
                'DB6'
            );
            await db2.close();
        });
        it('resetCollectionOnSchemaChange should delete the collection state instead of throwing DB6', async () => {
            if (!config.storage.hasPersistence) {
                return;
            }
            const name = randomToken(10);
            const storage = config.storage.getStorage();
            const changedSchema = { ...schemas.human, description: 'changed' };
            const db1 = await createRxDatabase({ name, storage });
            await db1.addCollections({
                items: { schema: schemas.human },
                other: { schema: schemas.human }
            });
            await db1.items.insert(schemaObjects.humanData());
            await db1.other.insert(schemaObjects.humanData());
            await db1.close();

            const db2 = await createRxDatabase({ name, storage, resetCollectionOnSchemaChange: true });
            await db2.addCollections({
                items: { schema: changedSchema },
                other: { schema: schemas.human }
            });
            assert.strictEqual((await db2.items.find().exec()).length, 0);
            assert.strictEqual((await db2.other.find().exec()).length, 1);
            await db2.items.insert(schemaObjects.humanData());
            await db2.close();

            // an unchanged schema must not delete the data again
            const db3 = await createRxDatabase({ name, storage, resetCollectionOnSchemaChange: true });
            await db3.addCollections({ items: { schema: changedSchema } });
            assert.strictEqual((await db3.items.find().exec()).length, 1);
            await db3.close();

            // without the setting, the changed schema must still throw
            const db4 = await createRxDatabase({ name, storage });
            await AsyncTestUtil.assertThrows(
                () => db4.addCollections({ items: { schema: schemas.human } }),
                'RxError',
                'DB6'
            );
            await db4.remove();
        });
    });
    describe('.close()', () => {
        describe('positive', () => {
            it('should not crash on close', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage()
                });
                await db.addCollections({
                    foobar: {
                        schema: schemas.human
                    }
                });
                await db.close();
                assert.strictEqual(db.closed, true);
                await db.close();
            });
            it('should not crash if close is called twice', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage()
                });
                await db.addCollections({
                    foobar: {
                        schema: schemas.human
                    }
                });
                await db.close();
                await db.close();
                assert.strictEqual(db.closed, true);
            });
            it('close promise should reject if an onClose handler throws', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage()
                });
                await db.addCollections({
                    foobar: {
                        schema: schemas.human
                    }
                });

                const closeError = new Error('onClose error');
                db.onClose.push(() => {
                    throw closeError;
                });

                await AsyncTestUtil.assertThrows(
                    () => db.close(),
                    Error,
                    'onClose error'
                );
                assert.strictEqual(db.closed, true);
            });
            it('should not keep an entry per database name after close() and remove()', async () => {
                const names: string[] = [];
                for (let i = 0; i < 4; i++) {
                    const name = randomToken(10);
                    names.push(name);
                    const db = await createRxDatabase({
                        name,
                        storage: config.storage.getStorage()
                    });
                    await db.addCollections({
                        foobar: {
                            schema: schemas.human
                        }
                    });
                    if (i % 2 === 0) {
                        await db.close();
                    } else {
                        await db.remove();
                    }
                }
                const keptNames = names.filter(name => DATABASE_UNCLOSED_INSTANCE_PROMISE_MAP.has(name));
                assert.deepStrictEqual(keptNames, []);
            });
        });
    });
    describe('.collections$', () => {
        it('should emit when adding collections', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });
            const emitted: RxCollectionEvent[] = [];
            db.collections$.subscribe(ev => emitted.push(ev));

            await db.addCollections({
                foobar: {
                    schema: schemas.human
                }
            });
            assert.strictEqual(emitted.length, 1);
            assert.strictEqual(emitted[0].collection.name, 'foobar');
            assert.strictEqual(emitted[0].type, 'ADDED');
            await db.close();
        });
        it('should emit when closing collections', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });
            await db.addCollections({
                foobar: {
                    schema: schemas.human
                }
            });

            const emitted: RxCollectionEvent[] = [];
            db.collections$.subscribe(ev => emitted.push(ev));
            await db.foobar.close();

            assert.strictEqual(emitted.length, 1);
            assert.strictEqual(emitted[0].collection.name, 'foobar');
            assert.strictEqual(emitted[0].type, 'CLOSED');
            await db.close();
        });
    });
    describe('.remove()', () => {
        it('should not crash', async () => {
            const c = await humansCollection.create(10);
            await c.database.remove();
        });
        it('should be possible to recreate the database with other password', async () => {
            const name = randomToken(10);
            const db = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                password: await getPassword()
            });
            await db.remove();

            const db2 = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                password: await getPassword()
            });
            await db2.remove();
        });
        it('should call collection onRemove handlers when database is removed', async () => {
            const name = randomToken(10);
            const db = await createRxDatabase({
                name,
                storage: config.storage.getStorage()
            });
            await db.addCollections({
                humans: {
                    schema: schemas.human
                }
            });

            let onRemoveCalled = false;
            db.humans.onRemove.push(() => {
                onRemoveCalled = true;
            });

            await db.remove();

            assert.strictEqual(onRemoveCalled, true, 'collection onRemove handler should have been called when database.remove() is called');
        });
        it('should close the collections of the other instances like collection.remove() does', async () => {
            if (!config.storage.hasMultiInstance) {
                return;
            }
            const name = randomToken(10);
            const createInstance = async () => {
                const db = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    multiInstance: true,
                    ignoreDuplicate: true
                });
                await db.addCollections({
                    humans: {
                        schema: schemas.human
                    }
                });
                return db;
            };
            const db1 = await createInstance();
            const db2 = await createInstance();
            await db1.humans.bulkInsert(
                new Array(3).fill(0).map(() => schemaObjects.humanData())
            );
            const collection2 = db2.humans;
            await waitUntil(async () => {
                const docs = await collection2.find().exec();
                return docs.length === 3;
            });

            await db1.remove();

            await waitUntil(() => collection2.closed, 5000);
            await AsyncTestUtil.assertThrows(
                () => collection2.find().exec(),
                'RxError',
                'COL21'
            );
            await AsyncTestUtil.assertThrows(
                () => collection2.insert(schemaObjects.humanData()),
                'RxError',
                'COL21'
            );

            await db2.close();
        });
        it('should have deleted the local documents', async () => {
            const name = randomToken(10);
            const db = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                localDocuments: true
            });

            const id = 'foobar';
            await db.insertLocal(id, { foo: 'bar' });

            await db.remove();

            const db2 = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                localDocuments: true
            });

            const hasLocal = await db2.getLocal(id);
            assert.strictEqual(hasLocal, null);

            await db2.remove();
        });
    });
    describe('using', () => {
        if (isFastMode()) {
            /**
             * Do not run this on fast-mode
             * because test cannot be run parallel
             */
            return;
        }
        it('should automatically cleanup after scope when "using" is used', async () => {
            const dbName = randomToken();
            (async () => {
                await using db = await createRxDatabase({
                    name: dbName,
                    storage: config.storage.getStorage()
                });

                await db.addCollections({
                    human0: { schema: schemas.human }
                });
            })();


            await waitUntil(() => dbCount() === 0);
        });
    });
});
