/**
 * this test is for the keycompression-capabilities of rxdb
 */
import assert from 'assert';
import config from './config.ts';


import {
    createRxDatabase,
    randomToken,
    isRxDocument,
    RxJsonSchema,
    RxCollection,
    RxStorageInstance,
    ensureNotFalsy,
    WrappedRxStorageInstance,
    RxStorageReplicationMeta,
    FilledMangoQuery,
    prepareQuery,
    toTypedRxJsonSchema,
    ExtractDocumentTypeFromTypedRxJsonSchema,
    MangoQuery,
    addRxPlugin,
    clone,
    createBlob,
    fillWithDefaultSettings,
    normalizeMangoQuery,
    now
} from '../../plugins/core/index.mjs';
import { RxDBAttachmentsPlugin } from '../../plugins/attachments/index.mjs';
import {
    wrappedKeyCompressionStorage
} from '../../plugins/key-compression/index.mjs';
import {
    schemaObjects,
    enableKeyCompression,
    ensureReplicationHasNoErrors,
    HumanDocumentType,
    human,
    getPullHandler,
    getPushHandler
} from '../../plugins/test-utils/index.mjs';
import { replicateRxCollection } from '../../plugins/replication/index.mjs';
import type { SimpleHumanDocumentType } from '../../src/plugins/test-utils/schema-objects.ts';


describe('key-compression.test.js', () => {
    addRxPlugin(RxDBAttachmentsPlugin);
    async function getCollection() {
        const db = await createRxDatabase<{ human: RxCollection<HumanDocumentType>; }>({
            name: randomToken(10),
            storage: wrappedKeyCompressionStorage({
                storage: config.storage.getStorage()
            }),
            multiInstance: false,
            ignoreDuplicate: true,
            localDocuments: true
        });

        const collections = await db.addCollections({
            human: {
                schema: enableKeyCompression(human),
                localDocuments: true
            }
        });
        return collections.human;
    }
    describe('integration into the RxStorage', () => {
        it('should have saved a compressed document', async () => {
            const c = await getCollection();
            const docData = schemaObjects.simpleHumanData();
            await c.insert(docData);


            const internalInstance: RxStorageInstance<
                SimpleHumanDocumentType, any, any
            > = await (c.storageInstance.originalStorageInstance as any)
                .originalStorageInstance;

            const storageDocs = await internalInstance.findDocumentsById([docData.passportId], true);
            const storageDoc = storageDocs[0];
            Object.keys(storageDoc)
                .filter(key => !key.startsWith('_'))
                .filter(key => key !== c.schema.primaryPath)
                .forEach(key => {
                    assert.ok(key.length <= 3);
                    assert.strictEqual(typeof (storageDoc as any)[key], 'string');
                });

            // should keep the primary path and _meta
            assert.ok(storageDoc._meta);
            assert.strictEqual((storageDoc as any)[c.schema.primaryPath], docData.passportId);
            assert.strictEqual((storageDoc as any)['|a'], docData.firstName);
            c.database.close();
        });
        it('should keep the id of an attachment that starts with the compression flag', async () => {
            if (!config.storage.hasAttachments || !config.storage.hasPersistence) {
                return;
            }
            const dbName = randomToken(10);
            const schema = clone(enableKeyCompression(human));
            schema.attachments = {};
            const createDatabase = async () => {
                const database = await createRxDatabase<{ human: RxCollection<HumanDocumentType>; }>({
                    name: dbName,
                    storage: wrappedKeyCompressionStorage({
                        storage: config.storage.getStorage()
                    }),
                    multiInstance: false
                });
                await database.addCollections({ human: { schema } });
                return database;
            };
            const db = await createDatabase();
            const doc = await db.human.insert(schemaObjects.humanData('foobar'));
            await doc.putAttachment({
                id: '|a',
                data: createBlob('meow', 'text/plain'),
                type: 'text/plain'
            });

            const storageDocs = await db.human.storageInstance.findDocumentsById(['foobar'], false);
            assert.deepStrictEqual(Object.keys(storageDocs[0]._attachments), ['|a']);
            await db.close();

            const db2 = await createDatabase();
            const docAfterReopen = await db2.human.findOne('foobar').exec(true);
            assert.deepStrictEqual(docAfterReopen.allAttachments().map(a => a.id), ['|a']);
            const attachment = ensureNotFalsy(docAfterReopen.getAttachment('|a'));
            assert.strictEqual(await attachment.getStringData(), 'meow');
            await db2.close();
        });
        it('storage.schema should contain non-compressed schema', async () => {
            const c = await getCollection();
            const storageSchema = c.storageInstance.schema;
            assert.ok(storageSchema.properties.firstName);

            c.database.close();
        });
    });
    describe('query', () => {
        it('should properly run the compressed query', async () => {
            const col = await getCollection();
            assert.ok(col.schema.jsonSchema.keyCompression);

            // add one matching and one non-matching doc
            await col.bulkInsert([
                {
                    firstName: 'aaa',
                    lastName: 'aaa',
                    passportId: 'aaa',
                    age: 0
                },
                {
                    firstName: 'bbb',
                    lastName: 'bbb',
                    passportId: 'bbb',
                    age: 0
                }
            ]);
            const query = col.find({
                selector: {
                    firstName: {
                        $ne: 'aaa'
                    }
                }
            });
            const docs = await query.exec();
            const doc = docs[0];
            if (!doc) {
                throw new Error('doc missing');
            }

            assert.strictEqual(doc.passportId, 'bbb');

            col.database.close();
        });
        it('a storage query with limit: 0 must return zero documents', async () => {
            const storage = wrappedKeyCompressionStorage({
                storage: config.storage.getStorage()
            });
            const schema = fillWithDefaultSettings(enableKeyCompression(human));
            const storageInstance = await storage.createStorageInstance<HumanDocumentType>({
                databaseInstanceToken: randomToken(10),
                databaseName: randomToken(10),
                collectionName: randomToken(10),
                schema,
                options: {},
                multiInstance: false,
                devMode: true
            });
            await storageInstance.bulkWrite(
                ['aaa', 'bbb'].map(passportId => ({
                    document: {
                        passportId,
                        firstName: passportId,
                        lastName: passportId,
                        age: 1,
                        _deleted: false,
                        _attachments: {},
                        _rev: '1-' + passportId,
                        _meta: {
                            lwt: now()
                        }
                    }
                })),
                'key-compression-test'
            );
            const queries: MangoQuery<HumanDocumentType>[] = [
                { selector: {}, limit: 0 },
                { selector: {}, sort: [{ passportId: 'asc' }], skip: 1, limit: 0 },
                { selector: { firstName: 'aaa' }, limit: 0 }
            ];
            for (const query of queries) {
                const preparedQuery = prepareQuery(
                    schema,
                    normalizeMangoQuery(schema, query)
                );
                const result = await storageInstance.query(preparedQuery);
                assert.deepStrictEqual(result.documents, [], JSON.stringify(query));
            }
            await storageInstance.remove();
        });
    });
    describe('replication', () => {
        if (!config.storage.hasReplication) {
            return;
        }
        it('replication state should contain key-compressed document data', async () => {
            const col = await getCollection();
            await col.bulkInsert([
                schemaObjects.simpleHumanData(),
                schemaObjects.simpleHumanData()
            ]);
            const remoteCollection = await getCollection();


            const replicationState = replicateRxCollection({
                collection: col,
                replicationIdentifier: randomToken(10),
                live: true,
                pull: {
                    handler: getPullHandler(remoteCollection)
                },
                push: {
                    handler: getPushHandler(remoteCollection)
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInSync();

            const replicationMetaStorage: RxStorageInstance<RxStorageReplicationMeta<SimpleHumanDocumentType, any>, any, any> = (
                ensureNotFalsy(replicationState.metaInstance) as WrappedRxStorageInstance<any, any, any>
            ).originalStorageInstance;

            const preparedQuery = prepareQuery(
                replicationMetaStorage.schema,
                {
                    selector: {},
                    skip: 0,
                    sort: [{ id: 'asc' }]
                } as FilledMangoQuery<SimpleHumanDocumentType>
            );
            const metaDocs = await replicationMetaStorage.query(preparedQuery);


            assert.ok(
                JSON.stringify(metaDocs).includes('firstName') === false
            );

            col.database.close();
            remoteCollection.database.close();
        });
    });
    describe('issues', () => {
        it('#50 compress string array properly', async () => {
            const mySchema: RxJsonSchema<{ likes: any[]; id: string; }> = {
                title: 'hero schema',
                version: 0,
                description: 'describes a simple hero',
                primaryKey: 'id',
                required: [
                    'id'
                ],
                type: 'object',
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    },
                    likes: {
                        type: 'array',
                        items: {
                            type: 'string'
                        }
                    }
                }
            };

            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });
            const collections = await db.addCollections({
                mycollection: {
                    schema: mySchema
                }
            });
            const collection = collections.mycollection;
            const docData = {
                id: randomToken(12),
                likes: ['abc', '8']
            };
            await collection.insert(docData);
            const doc = await collection.findOne().exec();
            assert.ok(isRxDocument(doc));
            assert.deepStrictEqual(doc.likes, docData.likes);
            db.close();
        });
        it('error on nested null', async () => {
            const mySchema = {
                title: 'hero schema',
                version: 0,
                description: 'describes a simple hero',
                primaryKey: 'key',
                required: ['key'],
                type: 'object',
                properties: {
                    key: {
                        type: 'string',
                        maxLength: 100
                    },
                    nested: {
                        type: 'object'
                    }
                }
            };

            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });
            const collections = await db.addCollections({
                mycollection: {
                    schema: mySchema
                }
            });
            const collection = collections.mycollection;

            const docData = {
                key: 'foobar',
                nested: {
                    lastProvider: null,
                    providers: 0,
                    sync: false,
                    other: {}
                }
            };
            await collection.insert(docData);

            db.close();
        });
        /**
         * Running this query must work
         * because it is used in the client-side-databases comparison project.
         * @link https://github.com/pubkey/client-side-databases
         */
        it('query over compressed index', async () => {
            type RxMessageDocumentType = {
                id: string;
                text: string;
                createdAt: number;
                read: boolean;
                sender: string;
                receiver: string;
            };
            const schema: RxJsonSchema<RxMessageDocumentType> = {
                title: 'messages schema',
                description: 'describes a message',
                version: 0,
                keyCompression: true,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 40
                    },
                    text: {
                        type: 'string'
                    },
                    createdAt: {
                        type: 'number',
                        minimum: 0,
                        maximum: 100000000000000,
                        multipleOf: 1
                    },
                    read: {
                        description: 'true if was read by the receiver',
                        type: 'boolean'
                    },
                    sender: {
                        type: 'string',
                        ref: 'users',
                        maxLength: 40
                    },
                    receiver: {
                        type: 'string',
                        ref: 'users',
                        maxLength: 40
                    }
                },
                indexes: [
                    'createdAt'
                ],
                required: [
                    'text',
                    'createdAt',
                    'read',
                    'sender',
                    'receiver'
                ]
            };

            const db = await createRxDatabase({
                name: randomToken(10),
                storage: wrappedKeyCompressionStorage({
                    storage: config.storage.getStorage()
                })
            });

            const collections = await db.addCollections({
                messages: {
                    schema
                }
            });
            const collection: RxCollection<RxMessageDocumentType> = collections.messages;
            await collection.insert({
                id: 'xxx',
                text: 'foobar',
                createdAt: 100,
                read: false,
                sender: 'a',
                receiver: 'b'
            });
            const query = collection.findOne({
                selector: {
                    $or: [
                        {
                            sender: 'a',
                            receiver: 'b'
                        },
                        {
                            sender: 'b',
                            receiver: 'a'
                        }
                    ]
                },
                sort: [
                    { createdAt: 'asc' },
                    { id: 'asc' }
                ]
            });


            const result = await query.exec(true);
            assert.strictEqual(result.id, 'xxx');
            db.close();
        });
        /**
         * @link https://github.com/pubkey/rxdb/pull/5492
         */
        it('#5492 should properly run the .count() with key-compression', async () => {
            const col = await getCollection();
            assert.ok(col.schema.jsonSchema.keyCompression);

            await col.bulkInsert([
                {
                    firstName: 'aaa',
                    lastName: 'aaa',
                    passportId: 'aaa',
                    age: 0
                },
                {
                    firstName: 'bbb',
                    lastName: 'bbb',
                    passportId: 'bbb',
                    age: 0
                }
            ]);

            const countQuery = col.count({ selector: { firstName: 'aaa' } });
            const counts = await countQuery.exec();
            assert.strictEqual(counts, 1);
            col.database.close();
        });
        it('#5603 corrupt keys containing square brackets', async () => {
            const mySchema = {
                version: 0,
                primaryKey: 'passportId',
                type: 'object',
                keyCompression: true,
                properties: {
                    passportId: {
                        type: 'string',
                        maxLength: 100
                    },
                    tags: {
                        type: 'object',
                        patternProperties: {
                            '.*': {
                                type: 'object',
                                properties: {
                                    name: { type: 'string' },
                                },
                                required: ['name'],
                            }
                        },
                    }
                }
            } as const;
            // eslint-disable-next-line @typescript-eslint/no-unused-vars
            const schemaTyped = toTypedRxJsonSchema(mySchema);
            type TestDocType = ExtractDocumentTypeFromTypedRxJsonSchema<typeof schemaTyped>;

            const db = await createRxDatabase<{ mycollection: RxCollection<TestDocType>; }>({
                name: randomToken(10),
                /**
                 * By calling config.storage.getStorage(),
                 * we can ensure that all variations of RxStorage are tested in the CI.
                 */
                storage: wrappedKeyCompressionStorage({ storage: config.storage.getStorage() }),
                eventReduce: true,
                ignoreDuplicate: true
            });
            await db.addCollections({
                mycollection: {
                    schema: mySchema
                },
            });
            const collection = db.mycollection;
            let myDocument = await collection.insert({
                passportId: 'foobar',
                tags: {
                    example: { name: 'example' },
                }
            });

            assert.deepStrictEqual(JSON.stringify((myDocument.tags as any).example), JSON.stringify({ name: 'example' }));

            await myDocument.incrementalModify((docData) => {
                const newDocData = Object.assign({}, docData);
                (newDocData.tags as any)['[example2]'] = { name: '[example2]' };
                return newDocData;
            });
            const expectedTags = {
                example: { name: 'example' },
                '[example2]': { name: '[example2]' },
            };

            // check on plain storage
            const storageResults = await collection.storageInstance.findDocumentsById([myDocument.primary], false);
            const storageDoc = ensureNotFalsy(storageResults[0]);
            assert.deepStrictEqual(storageDoc.tags, expectedTags);

            // check on the RxDocument
            myDocument = myDocument.getLatest();
            const tags = myDocument.toJSON().tags;
            assert.deepEqual(tags, expectedTags);

            db.close();
        });
        it('#6267 boolean indexes broken with key-compression', async () => {
            const schema = {
                version: 0,
                keyCompression: true,
                primaryKey: 'passportId',
                type: 'object',
                properties: {
                    passportId: {
                        type: 'string',
                        maxLength: 128,
                    },
                    firstName: {
                        type: 'string',
                        maxLength: 128,
                    },
                    lastName: {
                        type: 'string',
                        maxLength: 128,
                    },
                    adult: {
                        type: 'boolean'
                    }
                },
                required: [
                    'passportId',
                    'adult',
                    'firstName',
                    'lastName'
                ],
                indexes: [
                    'firstName',
                    'lastName',
                    'adult',
                    ['firstName', 'lastName', 'adult']
                ]
            } as const satisfies RxJsonSchema<any>;

            const name = randomToken(10);
            const storage = wrappedKeyCompressionStorage({ storage: config.storage.getStorage() });

            const db = await createRxDatabase({
                name,
                storage
            });
            const collections = await db.addCollections({
                ['test-collection']: {
                    schema
                }
            });

            // insert a document
            await collections['test-collection'].bulkUpsert([
                {
                    passportId: '1',
                    firstName: 'Bob',
                    lastName: 'Kelso',
                    adult: true
                },
                {
                    passportId: '2',
                    firstName: 'Andrew',
                    lastName: 'Wright',
                    adult: true
                },
                {
                    passportId: '3',
                    firstName: 'Tommy',
                    lastName: 'Little',
                    adult: false
                }
            ]);

            const queryObject: MangoQuery = {
                selector: {
                    adult: true
                },
                index: ['adult']
            };
            const query = collections['test-collection'].find(queryObject);
            const result = await query.exec();

            assert.deepStrictEqual(result.map(d => d.passportId), ['1', '2']);
            db.close();
        });
        it('should forward the query index hint through key compression', async () => {
            /**
             * The compressQuery() function from jsonschema-key-compression
             * creates a new query object but does NOT copy the 'index' property.
             * This means user-specified index hints are silently dropped
             * when key compression is enabled.
             */
            let capturedQueryIndex: string[] | undefined;

            const baseStorage = config.storage.getStorage();
            const spyStorage: typeof baseStorage = Object.assign(
                {},
                baseStorage,
                {
                    async createStorageInstance<RxDocType>(params: any) {
                        const instance = await baseStorage.createStorageInstance<RxDocType>(params);
                        const originalQuery = instance.query.bind(instance);
                        (instance as any).query = function (preparedQuery: any) {
                            capturedQueryIndex = preparedQuery.query.index;
                            return originalQuery(preparedQuery);
                        };
                        return instance;
                    }
                }
            );

            const schema: RxJsonSchema<{
                passportId: string;
                firstName: string;
                lastName: string;
                age: number;
            }> = {
                version: 0,
                keyCompression: true,
                primaryKey: 'passportId',
                type: 'object',
                properties: {
                    passportId: {
                        type: 'string',
                        maxLength: 128,
                    },
                    firstName: {
                        type: 'string',
                        maxLength: 128,
                    },
                    lastName: {
                        type: 'string',
                        maxLength: 128,
                    },
                    age: {
                        type: 'integer',
                        minimum: 0,
                        maximum: 150,
                        multipleOf: 1
                    }
                },
                required: [
                    'passportId',
                    'firstName',
                    'lastName'
                ],
                indexes: [
                    'firstName',
                    'lastName',
                    ['firstName', 'lastName']
                ]
            };

            const db = await createRxDatabase({
                name: randomToken(10),
                storage: wrappedKeyCompressionStorage({ storage: spyStorage })
            });
            const collections = await db.addCollections({
                humans: { schema }
            });

            await collections.humans.bulkInsert([
                { passportId: '1', firstName: 'Alice', lastName: 'Smith', age: 30 },
                { passportId: '2', firstName: 'Bob', lastName: 'Jones', age: 25 },
                { passportId: '3', firstName: 'Charlie', lastName: 'Brown', age: 35 }
            ]);

            const result = await collections.humans.find({
                selector: {
                    firstName: { $eq: 'Alice' }
                },
                index: ['firstName']
            }).exec();

            assert.strictEqual(result.length, 1);
            assert.strictEqual(result[0].passportId, '1');

            // The captured index on the inner storage query should exist
            // and should contain compressed field names.
            assert.ok(
                capturedQueryIndex,
                'index hint must be forwarded to the inner storage query'
            );

            // Verify that the index contains compressed field names
            // (not the original uncompressed ones).
            assert.ok(
                !capturedQueryIndex.includes('firstName'),
                'compressed query index must not contain uncompressed field name "firstName"'
            );

            db.close();
        });
    });
});
