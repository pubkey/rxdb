import assert from 'assert';
import clone from 'clone';
import config from './config.ts';
import AsyncTestUtil, {
    randomBoolean,
    randomNumber,
    randomString,
    wait,
    assertThrows,
    waitUntil
} from 'async-test-util';

import {
    schemaObjects,
    schemas,
    humansCollection,
    isFastMode,
    HumanDocumentType,
    isNode,
    randomStringWithSpecialChars
} from '../../plugins/test-utils/index.mjs';

import {
    isRxCollection,
    isRxQuery,
    isRxDocument,
    createRxDatabase,
    randomToken,
    shuffleArray,
    RxJsonSchema,
    RxDatabase,
    RxError,
    addRxPlugin,
    runXTimes,
    RxCollection,
    ensureNotFalsy,
    lastOfArray,
    now,
    getFromMapOrThrow,
    RxCollectionCreator,
    parseRevision,
    getChangedDocumentsSince,
    hasPremiumFlag,
    NON_PREMIUM_COLLECTION_LIMIT,
    RxChangeEvent
} from '../../plugins/core/index.mjs';

import { RxDBUpdatePlugin } from '../../plugins/update/index.mjs';
addRxPlugin(RxDBUpdatePlugin);
import { RxDBMigrationPlugin } from '../../plugins/migration-schema/index.mjs';
addRxPlugin(RxDBMigrationPlugin);

import { firstValueFrom } from 'rxjs';
import { RxDocumentData } from '../../plugins/core/index.mjs';

describe('rx-collection.test.ts', () => {
    async function getDb(): Promise<RxDatabase> {
        return await createRxDatabase({
            name: randomToken(10),
            storage: config.storage.getStorage()
        });
    }
    describe('static', () => {
        describe('.addCollections()', () => {
            it('should not crash', async () => {
                const db = await getDb();
                await db.addCollections({
                    one: {
                        schema: schemas.human
                    },
                    two: {
                        schema: schemas.human
                    }
                });
                assert.ok(isRxCollection(db.one));
                assert.ok(isRxCollection(db.two));
                db.close();
            });
        });
        describe('.create()', () => {
            describe('positive', () => {
                it('human', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    await db.addCollections({
                        human: {
                            schema: schemas.human
                        }
                    });
                    const collection = db.collections.human;
                    assert.ok(isRxCollection(collection));
                    db.close();
                });
                it('should not forget the options', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    const collections = await db.addCollections({
                        human: {
                            schema: schemas.human,
                            options: {
                                foo: 'bar'
                            }
                        }
                    });
                    assert.strictEqual(collections.human.options.foo, 'bar');
                    db.close();
                });
            });
            describe('negative', () => {
                it('if not premium, it should limit the collections amount', async function () {
                    this.timeout(10 * 1000);
                    if (isFastMode()) {
                        return;
                    }
                    if ((await hasPremiumFlag())) {
                        return;
                    }
                    if (isFastMode()) {
                        return;
                    }
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    let t = NON_PREMIUM_COLLECTION_LIMIT + 2;
                    await assertThrows(
                        async () => {
                            while (t > 0) {
                                await db.addCollections({
                                    ['human_' + t]: {
                                        schema: schemas.human,
                                        options: {
                                            foo: 'bar'
                                        }
                                    }
                                });
                                t--;
                            }
                        },
                        'RxError',
                        'COL23'
                    );

                    await db.close();
                });
            });
        });
        describe('.checkCollectionName()', () => {
            describe('positive', () => {
                it('allow not allow lodash', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    await AsyncTestUtil.assertThrows(
                        () => db.addCollections({
                            _foobar: {
                                schema: schemas.human
                            }
                        }),
                        'RxError',
                        'foobar'
                    );
                    db.close();
                });
                it('allow numbers', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    await db.addCollections({
                        fooba4r: {
                            schema: schemas.human
                        },
                        foobar4: {
                            schema: schemas.human
                        }
                    });
                    assert.ok(isRxCollection(db.collections.fooba4r));
                    assert.ok(isRxCollection(db.collections.foobar4));
                    db.close();
                });
            });
            describe('negative', () => {
                it('not allow starting numbers', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    await AsyncTestUtil.assertThrows(
                        () => db.addCollections({
                            '0foobar': {
                                schema: schemas.human
                            }
                        }),
                        'RxError'
                    );
                    db.close();
                });
                it('not allow uppercase-letters at the beginning', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    await AsyncTestUtil.assertThrows(
                        () => db.addCollections({
                            'Foobar': {
                                schema: schemas.human
                            }
                        }),
                        'RxError'
                    );

                    // in the middle, uppercase must be allowed
                    await db.addCollections({
                        'fooBar': {
                            schema: schemas.human
                        }
                    });

                    db.close();
                });
            });
        });
    });
    describe('instance', () => {
        describe('.insert()', () => {
            describe('positive', () => {
                it('should insert a human', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    const collections = await db.addCollections({
                        human: {
                            schema: schemas.human
                        }
                    });
                    await collections.human.insert(schemaObjects.humanData());
                    db.close();
                });
                it('should insert nested human', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    const collections = await db.addCollections({
                        nestedhuman: {
                            schema: schemas.nestedHuman
                        }
                    });
                    await collections.nestedhuman.insert(schemaObjects.nestedHumanData());
                    db.close();
                });
                it('should insert nested human with null prototype subobject', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    const collections = await db.addCollections({
                        nestedhuman: {
                            schema: schemas.nestedHuman
                        }
                    });
                    const doc = schemaObjects.nestedHumanData();
                    doc.mainSkill = Object.create(null);
                    doc.mainSkill.name = 'Skill';
                    doc.mainSkill.level = 5;
                    try {
                        await collections.nestedhuman.insert(doc);
                    } catch (err) {
                        assert.fail('should not throw error: ' + (err as any).message);
                    }
                    db.close();
                });
                it('should insert more than once', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    const collections = await db.addCollections({
                        nestedhuman: {
                            schema: schemas.nestedHuman
                        }
                    });
                    for (let i = 0; i < (isFastMode() ? 5 : 10); i++) {
                        await collections.nestedhuman.insert(schemaObjects.nestedHumanData());
                    }
                    db.close();
                });
                it('should accept an RxDocument instance and copy its data into another collection', async () => {
                    const db = await createRxDatabase<{
                        humans: RxCollection<HumanDocumentType>;
                        archive: RxCollection<HumanDocumentType>;
                    }>({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    const collections = await db.addCollections({
                        humans: {
                            schema: schemas.human
                        },
                        archive: {
                            schema: schemas.human
                        }
                    });
                    const docs = await Promise.all(
                        new Array(4).fill(0).map(() => collections.humans.insert(schemaObjects.humanData()))
                    );
                    const plainData = schemaObjects.humanData();

                    const inserted = await collections.archive.insert(docs[0]);
                    assert.ok(inserted !== docs[0]);
                    assert.strictEqual(inserted.collection, collections.archive);
                    assert.deepStrictEqual(inserted.toJSON(), docs[0].toJSON());
                    assert.ok(inserted.revision.startsWith('1-'));

                    const notExisting = await collections.archive.insertIfNotExists(docs[1]);
                    assert.deepStrictEqual(notExisting.toJSON(), docs[1].toJSON());
                    const existing = await collections.archive.insertIfNotExists(docs[1]);
                    assert.strictEqual(existing, notExisting);

                    const bulkResult = await collections.archive.bulkInsert([docs[2], plainData, docs[3]]);
                    assert.deepStrictEqual(bulkResult.error, []);
                    assert.strictEqual(bulkResult.success.length, 3);

                    const stored = await collections.archive.find().exec();
                    assert.deepStrictEqual(
                        stored.map(d => d.toJSON()).sort((x, y) => x.passportId.localeCompare(y.passportId)),
                        docs.map(d => d.toJSON()).concat([plainData]).sort((x, y) => x.passportId.localeCompare(y.passportId))
                    );

                    // the source documents are not changed
                    const sourceDocs = await collections.humans.find().exec();
                    assert.strictEqual(sourceDocs.length, 4);
                    sourceDocs.forEach(d => assert.ok(d.revision.startsWith('1-')));

                    // a conflict is handled like with plain data
                    const conflictError: RxError = await assertThrows(
                        () => collections.archive.insert(docs[0]),
                        'RxError'
                    ) as any;
                    assert.strictEqual(conflictError.code, 'CONFLICT');

                    db.close();
                });
                it('should insert an RxDocument instance again after it was removed', async () => {
                    const c = await humansCollection.create(0);
                    const doc = await c.insert(schemaObjects.humanData());
                    await doc.incrementalPatch({ age: 42 });
                    const latest = doc.getLatest();
                    await latest.remove();
                    assert.strictEqual(await c.findOne(doc.primary).exec(), null);

                    const reinserted = await c.insert(latest);
                    assert.strictEqual(reinserted.deleted, false);
                    assert.deepStrictEqual(reinserted.toJSON(), latest.toJSON());
                    const found = await c.findOne(doc.primary).exec(true);
                    assert.strictEqual(found.age, 42);

                    c.database.close();
                });
                it('should validate an RxDocument instance of a collection with a different schema like plain data', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    const collections = await db.addCollections({
                        humans: {
                            schema: schemas.human
                        },
                        simple: {
                            schema: schemas.simpleHuman
                        }
                    });
                    const doc = await collections.humans.insert(schemaObjects.humanData());

                    const plainError: RxError = await assertThrows(
                        () => collections.simple.insert(doc.toMutableJSON()),
                        'RxError'
                    ) as any;
                    const docError: RxError = await assertThrows(
                        () => collections.simple.insert(doc),
                        'RxError'
                    ) as any;
                    assert.strictEqual(docError.code, plainError.code);
                    const bulkResult = await collections.simple.bulkInsert([doc]);
                    assert.strictEqual(bulkResult.success.length, 0);
                    assert.strictEqual(bulkResult.error.length, 1);

                    const stored = await collections.simple.find().exec();
                    assert.strictEqual(stored.length, 0);

                    db.close();
                });
                it('should set default values', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    const collections = await db.addCollections({
                        nestedhuman: {
                            schema: schemas.humanDefault
                        }
                    });

                    const data = {
                        passportId: 'foobar',
                    };
                    await collections.nestedhuman.insert(data);
                    const doc = await collections.nestedhuman.findOne().exec(true);
                    assert.strictEqual((doc as any).age, 20);

                    db.close();
                });
                it('should have independent non-primitive default values across multiple inserts', async () => {
                    const mySchema: RxJsonSchema<{ id: string; tags: string[]; }> = {
                        version: 0,
                        primaryKey: 'id',
                        type: 'object',
                        properties: {
                            id: {
                                type: 'string',
                                maxLength: 100
                            },
                            tags: {
                                type: 'array',
                                items: { type: 'string' },
                                default: []
                            }
                        },
                        required: ['id']
                    };
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    const collections = await db.addCollections({
                        items: {
                            schema: mySchema
                        }
                    });

                    // Insert two documents without specifying the 'tags' field
                    await collections.items.insert({ id: 'doc1' });
                    await collections.items.insert({ id: 'doc2' });

                    const doc1 = await collections.items.findOne({ selector: { id: 'doc1' } }).exec(true);
                    const doc2 = await collections.items.findOne({ selector: { id: 'doc2' } }).exec(true);

                    // Both documents should have the default empty array
                    assert.deepStrictEqual(doc1.tags, []);
                    assert.deepStrictEqual(doc2.tags, []);

                    // Update doc1's tags array
                    await doc1.incrementalPatch({ tags: ['updated-tag'] });
                    const doc1After = await collections.items.findOne({ selector: { id: 'doc1' } }).exec(true);
                    assert.deepStrictEqual(doc1After.tags, ['updated-tag']);

                    // doc2's tags must remain unchanged
                    const doc2After = await collections.items.findOne({ selector: { id: 'doc2' } }).exec(true);
                    assert.deepStrictEqual(doc2After.tags, []);

                    // Insert a third document and verify it still gets a fresh default
                    await collections.items.insert({ id: 'doc3' });
                    const doc3 = await collections.items.findOne({ selector: { id: 'doc3' } }).exec(true);
                    assert.deepStrictEqual(doc3.tags, []);

                    db.close();
                });
                it('should not share nested objects and arrays of a default value between inserted documents', async () => {
                    type DocType = {
                        id: string;
                        meta?: {
                            labels: string[];
                            nested: { list: string[]; };
                        };
                        rows?: { values: string[]; }[];
                    };
                    const mySchema: RxJsonSchema<DocType> = {
                        version: 0,
                        primaryKey: 'id',
                        type: 'object',
                        properties: {
                            id: {
                                type: 'string',
                                maxLength: 100
                            },
                            meta: {
                                type: 'object',
                                properties: {
                                    labels: {
                                        type: 'array',
                                        items: { type: 'string' }
                                    },
                                    nested: {
                                        type: 'object',
                                        properties: {
                                            list: {
                                                type: 'array',
                                                items: { type: 'string' }
                                            }
                                        }
                                    }
                                },
                                default: {
                                    labels: [],
                                    nested: { list: [] }
                                }
                            },
                            rows: {
                                type: 'array',
                                items: {
                                    type: 'object',
                                    properties: {
                                        values: {
                                            type: 'array',
                                            items: { type: 'string' }
                                        }
                                    }
                                },
                                default: [{ values: [] }]
                            }
                        },
                        required: ['id']
                    };
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    const collections = await db.addCollections<{ items: RxCollection<DocType>; }>({
                        items: {
                            schema: mySchema
                        }
                    });
                    const collection = collections.items;

                    collection.preInsert((data: DocType) => {
                        if (data.meta) {
                            data.meta.labels.push(data.id);
                            data.meta.nested.list.push(data.id);
                        }
                        if (data.rows) {
                            data.rows[0].values.push(data.id);
                        }
                    }, false);

                    await collection.insert({ id: 'doc1' });
                    await collection.insert({ id: 'doc2' });

                    const doc1 = await collection.findOne('doc1').exec(true);
                    const doc2 = await collection.findOne('doc2').exec(true);
                    assert.deepStrictEqual(doc1.toJSON().meta, { labels: ['doc1'], nested: { list: ['doc1'] } });
                    assert.deepStrictEqual(doc1.toJSON().rows, [{ values: ['doc1'] }]);
                    assert.deepStrictEqual(doc2.toJSON().meta, { labels: ['doc2'], nested: { list: ['doc2'] } });
                    assert.deepStrictEqual(doc2.toJSON().rows, [{ values: ['doc2'] }]);

                    assert.deepStrictEqual(collection.schema.defaultValues.meta, { labels: [], nested: { list: [] } });
                    assert.deepStrictEqual(collection.schema.defaultValues.rows, [{ values: [] }]);

                    db.close();
                });
                it('re-insert of a deleted document must get a write time that is newer than the writes that ran in between', async () => {
                    const c = await humansCollection.create(0);
                    const reInsertData = schemaObjects.humanData('re-insert');
                    const doc = await c.insert(reInsertData);
                    await doc.remove();

                    const emitted: RxDocumentData<HumanDocumentType>[] = [];
                    const sub = c.$.subscribe(event => emitted.push(event.documentData));

                    await Promise.all([
                        c.insert(reInsertData),
                        c.insert(schemaObjects.humanData('other'))
                    ]);
                    await waitUntil(() => emitted.length === 2);
                    sub.unsubscribe();

                    /**
                     * Consumers like the replication iterate over the changes
                     * by the write time, so the order of the write times
                     * must be equal to the order of the writes.
                     */
                    const writeOrder = emitted.map(d => d.passportId);
                    const writeTimeOrder = emitted
                        .slice(0)
                        .sort((a, b) => a._meta.lwt - b._meta.lwt)
                        .map(d => d.passportId);
                    assert.deepStrictEqual(writeTimeOrder, writeOrder);

                    c.database.close();
                });
            });
            describe('negative', () => {
                it('should throw a conflict-error', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    const collections = await db.addCollections({
                        human: {
                            schema: schemas.primaryHuman
                        }
                    });
                    const collection = collections.human;
                    const docData = schemaObjects.humanData();
                    await collection.insert(docData);

                    const err: RxError = await AsyncTestUtil.assertThrows(
                        () => collection.insert(docData),
                        'RxError',
                        'conflict'
                    ) as any;
                    assert.deepStrictEqual(err.parameters.id, docData.passportId);

                    db.close();
                });
                it('should not allow wrong primaryKeys', async () => {
                    const c = await humansCollection.create(10);
                    async function ensurePrimaryKeyInsertThrows(id: string) {
                        const doc = schemaObjects.humanData(id);
                        await assertThrows(
                            () => c.insert(doc),
                            'RxError'
                        );
                    }
                    await Promise.all([
                        '   not-trimmed   ',
                        'contains \n linebreak',
                        '' // empty string
                    ].map(id => ensurePrimaryKeyInsertThrows(id)));
                    c.database.close();
                });
                it('should not store a document when the primary key is not allowed', async () => {
                    const c = await humansCollection.create(0);
                    const invalidPrimaryKeys: [string, string][] = [
                        ['not-trimmed ', 'DOC21'],
                        [' not-trimmed', 'DOC21'],
                        ['', 'DOC20'],
                        ['contains \n linebreak', 'DOC22'],
                        ['contains \r linebreak', 'DOC22'],
                        ['contains " quote', 'DOC23']
                    ];
                    for (const [id, code] of invalidPrimaryKeys) {
                        // the upsert methods have their own errors for an empty primary key
                        const upsertCode = id === '' ? 'COL3' : code;
                        const incrementalUpsertCode = id === '' ? 'COL4' : code;
                        const doc = schemaObjects.humanData(id);
                        const writes: [() => Promise<any>, string][] = [
                            [() => c.insert(doc), code],
                            [() => c.insertIfNotExists(doc), code],
                            [() => c.bulkInsert([schemaObjects.humanData(), doc]), code],
                            [() => c.upsert(doc), upsertCode],
                            [() => c.incrementalUpsert(doc), incrementalUpsertCode],
                            [() => c.bulkUpsert([schemaObjects.humanData(), doc]), upsertCode]
                        ];
                        for (const [write, expectedCode] of writes) {
                            await assertThrows(write, 'RxError', expectedCode);
                            const docs = await c.find().exec();
                            assert.deepStrictEqual(docs.map(d => d.primary), []);
                        }
                    }

                    const validDoc = schemaObjects.humanData('valid-key');
                    await c.insert(validDoc);
                    const docsAfter = await c.find().exec();
                    assert.deepStrictEqual(docsAfter.map(d => d.primary), ['valid-key']);
                    const found = await c.findOne('valid-key').exec(true);
                    assert.strictEqual(found.firstName, validDoc.firstName);

                    c.database.close();
                });
                /**
                 * @link https://github.com/pubkey/rxdb/issues/5046
                 */
                it('should throw a helpful error on non-plain-json data', async () => {
                    const c = await humansCollection.create(1);

                    // inserts
                    const doc = schemaObjects.humanData();
                    (doc as any).lastName = () => { };
                    await assertThrows(
                        () => c.insert(doc),
                        'RxError',
                        'DOC24'
                    );

                    // updates
                    const doc2 = await c.findOne().exec(true);
                    await assertThrows(
                        () => doc2.patch({ lastName: (() => { }) as any }),
                        'RxError',
                        'DOC24'
                    );
                    c.database.close();
                });
                /**
                 * Passing Date() objects was done wrong by so many people so we have
                 * our own error message for that.
                 */
                it('should throw a helpful error message on Date() objects', async () => {
                    const c = await humansCollection.create(1);

                    // inserts
                    const doc = schemaObjects.humanData();
                    (doc as any).lastName = new Date();
                    await assertThrows(
                        () => c.insert(doc),
                        'RxError',
                        'DOC24'
                    );

                    // updates
                    const doc2 = await c.findOne().exec(true);
                    await assertThrows(
                        () => doc2.patch({ lastName: new Date() as any }),
                        'RxError',
                        'DOC24'
                    );
                    c.database.close();
                });
            });
        });
        describe('.insertIfNotExists()', () => {
            it('should insert the document when not exists', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                });
                const collections = await db.addCollections({
                    human: {
                        schema: schemas.human
                    }
                });
                const doc = await collections.human.insertIfNotExists(schemaObjects.humanData('foobar'));
                assert.ok(isRxDocument(doc));
                assert.strictEqual(doc.primary, 'foobar');
                db.close();
            });
            it('should not overwrite if already there', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                });
                const collections = await db.addCollections({
                    human: {
                        schema: schemas.human
                    }
                });
                await collections.human.insert(schemaObjects.humanData('foobar', 1));
                const doc = await collections.human.insertIfNotExists(schemaObjects.humanData('foobar', 2));
                assert.ok(isRxDocument(doc));
                assert.strictEqual(doc.age, 1);
                db.close();
            });
        });
        describe('.bulkInsert()', () => {
            describe('positive', () => {
                it('should insert some humans', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    const collections = await db.addCollections({
                        human: {
                            schema: schemas.human
                        }
                    });
                    const docs = new Array(10).fill(0).map(() => schemaObjects.humanData());
                    const ret = await collections.human.bulkInsert(docs);

                    assert.strictEqual(ret.success.length, 10);
                    db.close();
                });
                /**
                 * @link https://github.com/pubkey/rxdb/issues/6599
                 */
                it('should not throw when ids are set in pre-insert hook', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    const collections = await db.addCollections({
                        human: {
                            schema: schemas.human
                        }
                    });
                    collections.human.preInsert((doc) => {
                        doc.passportId = randomStringWithSpecialChars(8, 12);
                    }, false);
                    const docs = new Array(10).fill(0).map((): Partial<HumanDocumentType> => (({
                        passportId: _passportId,
                        ...humanDataWithoutPassportId
                    }) => humanDataWithoutPassportId)(schemaObjects.humanData()));

                    assert.ok(docs.every(doc => !doc.passportId));

                    const ret = await collections.human.bulkInsert(docs);

                    assert.strictEqual(ret.success.length, 10);
                    db.close();
                });
                it('should not throw when called with an empty array', async () => {
                    const col = await humansCollection.create(0);
                    await col.bulkInsert([]);
                    col.database.close();
                });
                it('should deep-freeze the nested objects of the input in dev-mode', async () => {
                    const col = await humansCollection.createNested(0);
                    const docData = schemaObjects.nestedHumanData();
                    await col.bulkInsert([docData]);

                    assert.ok(Object.isFrozen(docData.mainSkill));
                    assert.strictEqual(Reflect.set(docData.mainSkill, 'level', 999), false);
                    const doc = await col.findOne(docData.passportId).exec(true);
                    assert.strictEqual(doc.mainSkill.level, 5);

                    await col.database.close();
                });
                it('should not freeze the input of a document that was not written', async () => {
                    const col = await humansCollection.createNested(0);
                    const existing = schemaObjects.nestedHumanData();
                    await col.insert(existing);

                    const rejected = schemaObjects.nestedHumanData({ passportId: existing.passportId });
                    const written = schemaObjects.nestedHumanData();
                    const result = await col.bulkInsert([rejected, written]);
                    assert.strictEqual(result.error.length, 1);
                    assert.strictEqual(result.error[0].status, 409);
                    assert.strictEqual(Object.isFrozen(rejected.mainSkill), false);
                    assert.ok(Object.isFrozen(written.mainSkill));

                    rejected.passportId = randomToken(12);
                    rejected.mainSkill.level = 3;
                    const retryResult = await col.bulkInsert([rejected]);
                    assert.strictEqual(retryResult.error.length, 0);
                    const doc = await col.findOne(rejected.passportId).exec(true);
                    assert.strictEqual(doc.mainSkill.level, 3);

                    await col.database.close();
                });
                /**
                 * @link https://github.com/pubkey/rxdb/issues/7984
                 */
                it('should revive all soft-deleted documents, not just 199', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    const collections = await db.addCollections({
                        human: {
                            schema: schemas.human
                        }
                    });
                    const collection = collections.human;

                    // Use 300 documents, well above the 199 limit described in the bug
                    const DOCUMENT_COUNT = 300;
                    const myDocuments = new Array(DOCUMENT_COUNT).fill(0).map((_, i) => schemaObjects.humanData(
                        'doc-' + String(i).padStart(4, '0'),
                        i % 150,
                        'First' + i
                    ));

                    // Step 1: Insert all N documents
                    const firstInsertResult = await collection.bulkInsert(myDocuments);
                    assert.strictEqual(
                        firstInsertResult.success.length,
                        DOCUMENT_COUNT,
                        'First bulkInsert should succeed for all documents'
                    );
                    const countAfterFirstInsert = await collection.count().exec();
                    assert.strictEqual(
                        countAfterFirstInsert,
                        DOCUMENT_COUNT,
                        'After first bulkInsert, collection should contain all documents'
                    );

                    // Step 2: Delete all N documents
                    const bulkDeleteResult = await collection.bulkRemove(myDocuments.map(d => d.passportId));
                    assert.strictEqual(
                        bulkDeleteResult.success.length,
                        DOCUMENT_COUNT,
                        'bulkRemove should succeed for all documents'
                    );
                    const countAfterDelete = await collection.count().exec();
                    assert.strictEqual(
                        countAfterDelete,
                        0,
                        'After bulkRemove, collection should be empty'
                    );

                    // Step 3: Re-insert the same N documents (reviving soft-deleted entries)
                    const secondInsertResult = await collection.bulkInsert(myDocuments);
                    assert.strictEqual(
                        secondInsertResult.success.length,
                        DOCUMENT_COUNT,
                        'Second bulkInsert should succeed for all documents'
                    );
                    assert.strictEqual(
                        secondInsertResult.error.length,
                        0,
                        'Second bulkInsert should have no errors'
                    );

                    // Step 4: Verify all documents are present (this is where the bug manifests)
                    const countAfterSecondInsert = await collection.count().exec();
                    assert.strictEqual(
                        countAfterSecondInsert,
                        DOCUMENT_COUNT,
                        'After second bulkInsert (reviving soft-deleted docs), collection should contain all ' +
                        DOCUMENT_COUNT + ' documents, not just 199'
                    );

                    await db.close();
                });
                it('reading the success documents after a write of another instance must not make the cache return the old state', async () => {
                    if (!config.storage.hasMultiInstance) {
                        return;
                    }
                    const dbName = randomToken(10);
                    const createDb = async () => {
                        const db = await createRxDatabase({
                            name: dbName,
                            storage: config.storage.getStorage(),
                            ignoreDuplicate: true
                        });
                        await db.addCollections({
                            human: { schema: schemas.primaryHuman }
                        });
                        return db;
                    };
                    const db1 = await createDb();
                    const db2 = await createDb();
                    const col1 = db1.human;
                    const col2 = db2.human;

                    let updateEvents = 0;
                    const sub = col1.update$.subscribe(() => updateEvents++);

                    const result = await col1.bulkInsert([schemaObjects.humanData('foobar', 10)]);
                    const docOther = await col2.findOne('foobar').exec(true);
                    await docOther.incrementalPatch({ age: 20 });
                    await waitUntil(() => updateEvents === 1);

                    const doc = result.success[0];
                    assert.strictEqual(doc.age, 10);
                    assert.strictEqual(doc.getLatest().age, 20);
                    const found = await col1.findOne('foobar').exec(true);
                    assert.strictEqual(found.age, 20);

                    sub.unsubscribe();
                    await db1.close();
                    await db2.close();
                });
            });
            describe('negative', () => {
                it('should throw if one already exists', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    const collections = await db.addCollections({
                        human: {
                            schema: schemas.primaryHuman
                        }
                    });
                    const collection = collections.human;
                    const double = schemaObjects.humanData();
                    double.passportId = 'foobar';
                    await collection.insert(double);
                    const docs = new Array(10).fill(0).map(() => schemaObjects.humanData());
                    docs.push(double);
                    const ret = await collection.bulkInsert(docs);

                    assert.strictEqual(ret.success.length, 10);
                    assert.strictEqual(ret.error.length, 1);
                    db.close();
                });
                /**
                 * @link https://github.com/pubkey/rxdb/pull/6589
                 */
                it('should throw on duplicate ids', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    const collections = await db.addCollections({
                        human: { schema: schemas.primaryHuman }
                    });

                    const human1 = schemaObjects.humanData('same-id');
                    const human2 = schemaObjects.humanData('same-id');

                    const err: RxError = await assertThrows(
                        () => collections.human.bulkInsert([human1, human2]),
                        'RxError',
                        'COL22'
                    ) as any;
                    assert.ok(err.parameters.duplicateIds);
                    assert.deepStrictEqual(err.parameters.duplicateIds, ['same-id']);

                    db.close();
                });
            });
        });
        describe('.find()', () => {
            describe('find all', () => {
                describe('positive', () => {
                    it('find all', async () => {
                        const c = await humansCollection.create();
                        const docs = await c.find().exec();
                        assert.ok(docs.length >= 10);
                        for (const doc of docs) {
                            assert.ok(isRxDocument(doc));
                        }
                        c.database.close();
                    });
                    it('find 2 times', async () => {
                        const c = await humansCollection.create();
                        const docs = await c.find().exec();
                        const docs2 = await c.find().exec();
                        assert.ok(docs.length >= 10);
                        assert.ok(docs2.length >= 10);
                        c.database.close();
                    });
                    runXTimes(isFastMode() ? 2 : 3, idx => {
                        it('find in serial #' + idx, async () => {
                            const c = await humansCollection.createPrimary(0);
                            const docData = schemaObjects.simpleHumanData();
                            const docs = await c.find().exec();
                            assert.strictEqual(docs.length, 0);
                            await c.insert(docData);

                            const docs2 = await c.find().exec();
                            assert.strictEqual(docs2.length, 1);
                            c.database.close();
                        });
                    });
                    it('find all by empty object', async () => {
                        const c = await humansCollection.create();
                        const docs = await c.find().exec();
                        assert.ok(docs.length >= 10);
                        for (const doc of docs) {
                            assert.ok(isRxDocument(doc));
                        }
                        c.database.close();
                    });
                    it('find nothing with empty collection', async () => {
                        const db = await createRxDatabase({
                            name: randomToken(10),
                            storage: config.storage.getStorage(),
                        });
                        await db.addCollections({
                            humanx: {
                                schema: schemas.human
                            }
                        });
                        const collection = db.humanx;
                        const docs = await collection.find().exec();
                        assert.deepStrictEqual(docs, []);
                        db.close();
                    });
                    runXTimes(isFastMode() ? 2 : 5, idx => {
                        it('BUG: insert and find very often (' + idx + ')', async () => {
                            const db = await createRxDatabase({
                                name: randomToken(10),
                                storage: config.storage.getStorage(),
                            });
                            const collections = await db.addCollections({
                                human: {
                                    schema: schemas.human
                                }
                            });
                            const collection = collections.human;
                            const human = schemaObjects.humanData();
                            const passportId = human.passportId;
                            await collection.insert(human);
                            const docs = await collection.find().exec();
                            const doc = docs[0];
                            assert.strictEqual(passportId, (doc as any)._data.passportId);
                            db.close();
                        });
                    });
                });
                describe('negative', () => {
                    it('should crash with string as query', async () => {
                        const c = await humansCollection.create();
                        await AsyncTestUtil.assertThrows(
                            () => (c as any).find('foobar').exec(),
                            'RxError',
                            'COL5'
                        );
                        c.database.close();
                    });
                    it('should crash with array as query', async () => {
                        const c = await humansCollection.create();
                        await AsyncTestUtil.assertThrows(
                            () => (c as any).find([]).exec(),
                            'RxTypeError'
                        );
                        c.database.close();
                    });
                });
            });
            describe('$eq', () => {
                describe('positive', () => {
                    it('find first by passportId', async () => {
                        const c = await humansCollection.create();
                        let docs = await c.find().exec();
                        docs = shuffleArray(docs);
                        const last: any = docs.pop();
                        const passportId = last._data.passportId;
                        let doc: any = await c.find({
                            selector: {
                                passportId
                            }
                        }).exec();
                        assert.strictEqual(doc.length, 1);
                        doc = doc[0];
                        assert.deepStrictEqual(doc['data'], last.data);
                        c.database.close();
                    });
                    it('find none with random passportId', async () => {
                        const c = await humansCollection.create();
                        const query = c.find({
                            selector: {
                                passportId: randomToken(10)
                            }
                        });
                        const docs = await query.exec();
                        assert.strictEqual(docs.length, 0);
                        c.database.close();
                    });
                    it('find via $eq', async () => {
                        const c = await humansCollection.create();
                        let docs = await c.find().exec();
                        docs = shuffleArray(docs);
                        const last: any = docs.pop();
                        const passportId = last._data.passportId;
                        let doc: any = await c.find({
                            selector: {
                                passportId: {
                                    $eq: passportId
                                }
                            }
                        }).exec();
                        assert.strictEqual(doc.length, 1);
                        doc = doc[0];
                        assert.deepStrictEqual(doc['data'], last.data);
                        c.database.close();
                    });
                });
                describe('negative', () => { });
            });
            describe('.or()', () => {
                it('should find the 2 documents with the or-method', async () => {
                    const c = await humansCollection.create(10);
                    // add 2 docs to be found
                    await c.insert({
                        passportId: randomString(12),
                        firstName: 'foobarAlice',
                        lastName: 'aliceLastName',
                        age: randomNumber(10, 50)
                    });
                    await c.insert({
                        passportId: randomString(12),
                        firstName: 'foobarBob',
                        lastName: 'bobLastName',
                        age: randomNumber(10, 50)
                    });
                    const query = c.find().or([{
                        firstName: 'foobarAlice'
                    }, {
                        firstName: 'foobarBob'
                    }]);

                    const results = await query.exec();
                    assert.strictEqual(results.length, 2);
                    const foundFirstNames = results.map(doc => doc.firstName);
                    assert.ok(foundFirstNames.includes('foobarAlice'));
                    assert.ok(foundFirstNames.includes('foobarBob'));
                    c.database.close();
                });
                it('should find the correct documents via $or on the primary key', async () => {
                    const c = await humansCollection.createPrimary(10);
                    const allDocs = await c.find().exec();
                    const firstFive = allDocs.slice(0, 5);
                    const selector = {
                        $or: firstFive.map(doc => ({ passportId: doc.passportId }))
                    };
                    const found = await c.find({
                        selector
                    }).exec();

                    assert.strictEqual(firstFive.length, found.length);
                    const firstId = firstFive[0].passportId;
                    assert.ok(
                        found.map(d => d.passportId).includes(firstId)
                    );
                    c.database.close();
                });
            });
            describe('.sort()', () => {
                describe('positive', () => {
                    it('sort by age desc (with own index-search)', async () => {
                        const c = await humansCollection.createAgeIndex();
                        const query = c.find({
                            selector: {
                                age: {
                                    $gt: 0
                                }
                            }
                        }).sort({ age: 'desc' });

                        assert.ok(isRxQuery(query));
                        const docs = await query.exec();
                        assert.strictEqual(docs.length, 20);
                        assert.ok(ensureNotFalsy(docs[0]._data.age) >= ensureNotFalsy(docs[1]._data.age));
                        c.database.close();
                    });
                    it('sort by age desc (with default index-search)', async () => {
                        const c = await humansCollection.createAgeIndex();
                        const docs = await c.find().sort({
                            age: 'desc'
                        }).exec();
                        assert.strictEqual(docs.length, 20);
                        assert.ok(ensureNotFalsy(docs[0]._data.age) >= ensureNotFalsy(docs[1]._data.age));
                        c.database.close();
                    });
                    it('sort by age asc', async () => {
                        const c = await humansCollection.createAgeIndex();
                        const docs = await c.find().sort({
                            age: 'asc'
                        }).exec();
                        assert.strictEqual(docs.length, 20);
                        assert.ok(ensureNotFalsy(docs[0]._data.age) <= ensureNotFalsy(docs[1]._data.age));
                        c.database.close();
                    });
                    it('sort by non-top-level-key as index (with keycompression)', async () => {
                        const db = await createRxDatabase({
                            name: randomToken(10),
                            storage: config.storage.getStorage(),
                        });
                        await db.addCollections({
                            human: {
                                schema: schemas.humanSubIndex
                            }
                        });
                        const collection = db.human;
                        const objects = new Array(10).fill(0).map(() => {
                            return {
                                passportId: randomToken(10),
                                other: {
                                    age: randomNumber(10, 50)
                                }
                            };
                        });
                        await Promise.all(objects.map(o => collection.insert(o)));

                        // with RxQuery
                        const query = collection.find().sort({
                            'other.age': 'asc'
                        });
                        const docs = await query.exec();

                        let lastAge = 0;
                        docs.forEach((doc: any) => {
                            assert.ok(doc.other.age >= lastAge);
                            lastAge = doc.other.age;
                        });
                        db.close();
                    });
                    it('validate results', async () => {
                        const c = await humansCollection.createAgeIndex(0);
                        const docsData = new Array(10)
                            .fill(0)
                            .map((_v, idx) => {
                                const docData = schemaObjects.humanData();
                                docData.age = idx + 10;
                                return docData;
                            });
                        await c.bulkInsert(docsData);

                        const desc = await c.find().sort({
                            age: 'desc'
                        }).exec();
                        const asc = await c.find().sort({
                            age: 'asc'
                        }).exec();
                        const ascIds = asc.map(d => d.primary);
                        const descIds = desc.map(d => d.primary);
                        const reverseDescIds = descIds.slice(0).reverse();

                        assert.deepStrictEqual(ascIds, reverseDescIds);
                        c.database.close();
                    });
                    it('find the same twice', async () => {
                        const c = await humansCollection.createNested(5);
                        const doc1 = await c.findOne().sort({
                            passportId: 'asc'
                        }).exec(true);
                        const doc2 = await c.findOne().sort({
                            passportId: 'asc'
                        }).exec(true);
                        assert.strictEqual(doc1._data.passportId, doc2._data.passportId);
                        c.database.close();
                    });
                    it('sort by compound index with id', async () => {
                        const c = await humansCollection.createIdAndAgeIndex();
                        const query = c.find({
                            selector: {
                                age: {
                                    $gt: 0
                                }
                            }
                        }).sort({
                            age: 'desc',
                            id: 'desc'
                        });

                        assert.ok(isRxQuery(query));
                        const docs = await query.exec();

                        assert.strictEqual(docs.length, 20);
                        assert.ok(
                            docs[0]._data.age > docs[1]._data.age ||
                            (
                                docs[0]._data.age === docs[1]._data.age &&
                                docs[0]._data.id > docs[1]._data.id
                            )
                        );
                        c.database.close();
                    });
                });
                describe('negative', () => {
                    it('#146 throw when field not in schema (object)', async () => {
                        const c = await humansCollection.createAgeIndex();
                        await AsyncTestUtil.assertThrows(
                            () => c.find().sort({
                                foobar: 'desc'
                            }).exec(),
                            'RxError',
                            'QU13'
                        );
                        c.database.close();
                    });
                    it('#146 throw when field not in schema (string)', async () => {
                        const c = await humansCollection.createAgeIndex();
                        await AsyncTestUtil.assertThrows(
                            () => c.find().sort('foobar').exec(),
                            'RxError',
                            'QU13'
                        );
                        c.database.close();
                    });
                });
            });
            describe('.limit()', () => {
                describe('positive', () => {
                    it('get first', async () => {
                        const c = await humansCollection.create();
                        const docs = await c.find().limit(1).exec();
                        assert.strictEqual(docs.length, 1);
                        assert.ok(isRxDocument(docs[0]));
                        c.database.close();
                    });
                    it('get last in order', async () => {
                        const c = await humansCollection.create(10);
                        const docs = await c.find().sort({
                            passportId: 'asc'
                        }).exec();
                        let firstDoc: any = await c.find().sort({
                            passportId: 'asc'
                        }).limit(1).exec();
                        firstDoc = firstDoc[0];

                        let last: any = await c.find().sort({
                            passportId: 'desc'
                        }).limit(1).exec();
                        last = last[0];

                        assert.strictEqual(last['_data'].passportId, docs[(docs.length - 1)]._data.passportId);
                        assert.notStrictEqual(firstDoc['_data'].passportId, last['_data'].passportId);

                        c.database.close();
                    });
                    it('reset limit with .limit(null)', async () => {
                        const c = await humansCollection.create();
                        const docs = await c.find().limit(1).limit(null).exec();
                        assert.ok(docs.length > 1);
                        assert.ok(isRxDocument(docs[0]));
                        c.database.close();
                    });
                });
            });
            describe('.skip()', () => {
                describe('positive', () => {
                    it('skip first', async () => {
                        const c = await humansCollection.create(
                            2,
                            randomToken(10),
                            false,
                            false
                        );

                        const query: any = {
                            selector: {},
                            sort: [
                                { passportId: 'asc' }
                            ]
                        };

                        const docs = await c.find(query).exec();
                        const noFirstQuery = c.find(query).skip(1);
                        const noFirst = await noFirstQuery.exec();
                        assert.strictEqual(noFirst.length, 1);
                        assert.strictEqual(noFirst[0]._data.passportId, docs[1]._data.passportId);
                        c.database.close();
                    });
                    it('skip first in order', async () => {
                        const db = await createRxDatabase<{ humans: RxCollection<HumanDocumentType>; }>({
                            name: randomToken(10),
                            storage: config.storage.getStorage(),
                            eventReduce: true
                        });
                        const collections = await db.addCollections({
                            humans: {
                                schema: schemas.humanDefault
                            }
                        });
                        const c = collections.humans;
                        await Promise.all(
                            new Array(5)
                                .fill(0)
                                .map(() => c.insert(schemaObjects.humanData()))
                        );

                        const docs = await c.find().sort({
                            passportId: 'asc'
                        }).exec();
                        const noFirst = await c.find().sort({
                            passportId: 'asc'
                        }).skip(1).exec();

                        assert.strictEqual(noFirst[0]._data.passportId, docs[1]._data.passportId);
                        c.database.close();
                    });
                    // This test failed randomly, so we run it more often.
                    new Array(isFastMode() ? 2 : 4)
                        .fill(0).forEach(() => {
                            it('skip first and limit (storage: ' + config.storage.name + ')', async () => {
                                const c = await humansCollection.create(5);

                                const docs = await c.find().sort('passportId').exec();
                                const second = await c.find().sort('passportId').skip(1).limit(1).exec();

                                try {
                                    assert.deepStrictEqual(docs[1].toJSON(), second[0].toJSON());
                                } catch (err) {
                                    console.log(docs.map(d => d.toJSON()));
                                    console.log(second.map(d => d.toJSON()));
                                    throw err;
                                }
                                c.database.close();
                            });
                        });
                    it('reset skip with .skip(null)', async () => {
                        const c = await humansCollection.create();
                        const docs = await c.find().exec();
                        const noFirst = await c.find().skip(1).skip(null).exec();
                        assert.notStrictEqual(noFirst[0]._data.passportId, docs[1]._data.passportId);
                        c.database.close();
                    });
                });
            });
            describe('.regex()', () => {
                describe('positive', () => {
                    it('find the one where the regex matches', async () => {
                        const c = await humansCollection.create(10);
                        const matchHuman = schemaObjects.humanData();
                        matchHuman.firstName = 'FooMatchBar';
                        await c.insert(matchHuman);
                        const query = c.find({
                            selector: {
                                firstName: {
                                    $regex: 'Match'
                                }
                            }
                        });
                        const docs = await query.exec();
                        assert.strictEqual(docs.length, 1);
                        const firstDoc = docs[0];
                        assert.strictEqual(firstDoc.get('firstName'), matchHuman.firstName);
                        c.database.close();
                    });
                    it('case sensitive regex', async () => {
                        const c = await humansCollection.create(10);
                        const matchHuman = schemaObjects.humanData();
                        matchHuman.firstName = 'FooMatchBar';
                        await c.insert(matchHuman);
                        const docs = await c.find()
                            .where('firstName').regex({
                                $regex: 'match',
                                $options: 'i'
                            })
                            .exec();

                        assert.strictEqual(docs.length, 1);
                        const firstDoc = docs[0];
                        assert.strictEqual(firstDoc.get('firstName'), matchHuman.firstName);
                        c.database.close();
                    });
                    it('regex on index', async () => {
                        const c = await humansCollection.create(10);
                        const matchHuman = schemaObjects.humanData();
                        matchHuman.firstName = 'FooMatchBar';
                        await c.insert(matchHuman);
                        const docs = await c.find()
                            .where('firstName').regex('Match')
                            .exec();

                        assert.strictEqual(docs.length, 1);
                        const firstDoc = docs[0];
                        assert.strictEqual(firstDoc.get('firstName'), matchHuman.firstName);
                        c.database.close();
                    });
                });
                describe('negative', () => {
                    /**
                     * Disallowed since RxDB version 15.
                     * RegExp objects are mutable and cannot be JSON.stringify-ed.
                     * So in a query you have to always use string based regexes.
                     */
                    it('should not allow to use RegExp objects', async () => {
                        const c = await humansCollection.create(10);

                        // normal selector
                        await assertThrows(
                            () => c.find({
                                selector: {
                                    firstName: {
                                        $regex: /Match/ as any
                                    }
                                }
                            }),
                            'RxError',
                            'QU16'
                        );

                        // query builder
                        await assertThrows(
                            () => c.find()
                                .where('firstName').regex(/Match/ as any),
                            'RxError',
                            'QU16'
                        );

                        c.database.close();
                    });
                });
            });
            describe('.remove()', () => {
                it('should remove one document', async () => {
                    const c = await humansCollection.create(1);
                    const query = c.find();
                    const removed = await query.remove();
                    assert.strictEqual(removed.length, 1);
                    removed.forEach(doc => {
                        assert.ok(isRxDocument(doc));
                        assert.strictEqual(doc.deleted, true);
                    });
                    const docsAfter = await c.find().exec();
                    assert.strictEqual(docsAfter.length, 0);
                    c.database.close();
                });
                it('should remove all documents', async () => {
                    const c = await humansCollection.create(10);
                    const query = c.find();

                    const removed = await query.remove();
                    assert.strictEqual(removed.length, 10);
                    removed.forEach(doc => {
                        assert.ok(isRxDocument(doc));
                        assert.strictEqual(doc.deleted, true);
                    });
                    const docsAfter = await c.find().exec();
                    assert.strictEqual(docsAfter.length, 0);
                    c.database.close();
                });
                it('should remove only found documents', async () => {
                    const c = await humansCollection.create(10);
                    const query = c.find().limit(5);

                    const removed = await query.remove();
                    assert.strictEqual(removed.length, 5);
                    removed.forEach(doc => {
                        assert.ok(isRxDocument(doc));
                        assert.strictEqual(doc.deleted, true);
                    });
                    const docsAfter = await c.find().exec();
                    assert.strictEqual(docsAfter.length, 5);
                    c.database.close();
                });
                it('remove on findOne', async () => {
                    const c = await humansCollection.create(10);
                    const query = c.findOne();
                    const removed: any = await query.remove();
                    assert.ok(isRxDocument(removed));
                    assert.strictEqual(removed.deleted, true);
                    const docsAfter = await c.find().exec();
                    assert.strictEqual(docsAfter.length, 9);
                    c.database.close();
                });
                /**
                 * @link https://github.com/pubkey/rxdb/pull/3785
                 */
                it('#3785 should work when the collection name contains a dash or other special characters', async () => {
                    if (!config.storage.hasPersistence) {
                        return;
                    }

                    const collectionNames: string[] = [
                        'name_with_a_-_in',
                        'name_no_dash'
                    ].sort();

                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });

                    const collectionsCreator: { [k: string]: RxCollectionCreator; } = {};
                    collectionNames.forEach(collectionName => {
                        collectionsCreator[collectionName] = {
                            schema: schemas.human
                        };
                    });
                    await db.addCollections(collectionsCreator);

                    /**
                     * Add a document to each collection
                     */
                    const docData = schemaObjects.simpleHumanData();
                    await Promise.all(
                        Object.keys(db.collections).map(collectionName => {
                            return db.collections[collectionName].insert(docData);
                        })
                    );

                    const removedCollections = await db.remove();

                    assert.deepStrictEqual(
                        removedCollections.sort(),
                        collectionNames
                    );
                });
                /**
                 * @link https://github.com/pubkey/rxdb/pull/3788
                 */
                it('#3788 removing the collection should also remove all changes', async () => {
                    if (!config.storage.hasMultiInstance) {
                        return;
                    }

                    const dbName = randomToken();

                    const createDb = async () => {
                        const db = await createRxDatabase({
                            name: dbName,
                            storage: config.storage.getStorage(),
                            ignoreDuplicate: true
                        });
                        await db.addCollections({
                            'human-2': { schema: schemas.human }
                        });
                        return db;
                    };

                    const db1 = await createDb();

                    await db1.collections['human-2'].insert(schemaObjects.simpleHumanData());

                    // remove the collection on one database
                    await db1['human-2'].remove();
                    await db1.close();

                    const db2 = await createDb();

                    /**
                     * Getting the changes in the other database should have an empty result.
                     */
                    const changesResult = await getChangedDocumentsSince(db2['human-2'].storageInstance, 10);
                    assert.strictEqual(changesResult.documents.length, 0);

                    db2.close();
                });
                it('#5721 should remove the RxCollection instance across tabs and emit the .$removed event', async () => {
                    if (!config.storage.hasMultiInstance) {
                        return;
                    }

                    const dbName = randomToken();

                    async function createDb() {
                        const db = await createRxDatabase<{ humans: RxCollection<HumanDocumentType>; }>({
                            name: dbName,
                            storage: config.storage.getStorage(),
                            ignoreDuplicate: true
                        });
                        await db.addCollections({
                            humans: { schema: schemas.human }
                        });
                        await db.collections.humans.insert(schemaObjects.humanData());
                        return db;
                    }

                    const db1 = await createDb();
                    const db2 = await createDb();
                    const col1 = db1.humans;
                    const col2 = db2.humans;

                    // remember the emitted events
                    let emitted1 = false;
                    let emitted2 = false;
                    col1.onRemove.push(() => emitted1 = true);
                    col2.onRemove.push(() => emitted2 = true);

                    // remove collection2
                    await col2.remove();

                    await waitUntil(() => emitted1);
                    await waitUntil(() => emitted2);

                    // calling operations on other collection should also fail
                    await assertThrows(
                        () => col1.insert(schemaObjects.humanData()),
                        'RxError',
                        'COL21'
                    );

                    assert.deepStrictEqual(emitted1, emitted2);
                    db1.close();
                    db2.close();
                });
            });
            describe('.bulkRemove()', () => {
                describe('positive', () => {
                    it('should remove some humans', async () => {
                        const amount = 5;
                        const c = await humansCollection.create(amount);
                        const docList = await c.find().exec();

                        assert.strictEqual(docList.length, amount);

                        const primaryList = docList.map(doc => doc.primary);
                        const ret = await c.bulkRemove(primaryList);
                        assert.strictEqual(ret.success.length, amount);

                        const finalList = await c.find().exec();
                        assert.strictEqual(finalList.length, 0);

                        c.database.close();
                    });
                    it('should not throw when called with an empty array', async () => {
                        const col = await humansCollection.create(0);
                        await col.bulkRemove([]);
                        col.database.close();
                    });
                });
            });
            describe('.update()', () => {
                it('sets a field in all documents', async () => {
                    const c = await humansCollection.create(2);
                    const query = c.find();
                    await query.update({
                        $set: {
                            firstName: 'new first name'
                        }
                    });
                    const docsAfterUpdate = await c.find().exec();
                    for (const doc of docsAfterUpdate) {
                        assert.strictEqual(doc._data.firstName, 'new first name');
                    }

                    c.database.close();
                });
                it('unsets fields in all documents', async () => {
                    const c = await humansCollection.create(10);
                    const query = c.find();
                    await query.update({
                        $unset: {
                            age: ''
                        }
                    });
                    const docsAfterUpdate = await c.find().exec();
                    for (const doc of docsAfterUpdate) {
                        assert.strictEqual(doc.age, undefined);
                    }
                    c.database.close();
                });
            });
        });
        describe('.findOne()', () => {
            describe('positive', () => {
                it('find a single document', async () => {
                    const c = await humansCollection.create();
                    const doc = await c.findOne().exec();
                    assert.ok(isRxDocument(doc));
                    c.database.close();
                });
                it('not crash on empty db', async () => {
                    const c = await humansCollection.create(0);
                    const docs = await c.find().limit(1).exec();
                    assert.strictEqual(docs.length, 0);
                    const doc = await c.findOne().exec();
                    assert.strictEqual(doc, null);
                    c.database.close();
                });
                it('find different on .skip()', async () => {
                    const c = await humansCollection.create();
                    const doc: any = await c.findOne().exec();
                    const doc2: any = await c.findOne().skip(2).exec();
                    assert.ok(isRxDocument(doc));
                    assert.ok(isRxDocument(doc2));
                    assert.notStrictEqual(doc._data.passportId, doc2._data.passportId);
                    c.database.close();
                });
                it('find by primary', async () => {
                    const c = await humansCollection.create();
                    const doc: any = await c.findOne().exec();
                    const _id = doc.primary;
                    assert.strictEqual(typeof _id, 'string');
                    const docById: any = await c.findOne(_id).exec();
                    assert.deepStrictEqual(docById.data, doc.data);
                    c.database.close();
                });
                it('find by primary in parallel', async () => {
                    const c = await humansCollection.createPrimary(0);

                    const docData = schemaObjects.simpleHumanData();
                    const primary = docData.passportId;

                    const notExist = await c.findOne(primary).exec();
                    assert.strictEqual(notExist, null);

                    const insertedDoc = await c.insert(docData);
                    assert.ok(isRxDocument(insertedDoc));

                    const results = await Promise.all([
                        c.findOne(primary).exec(true),
                        c.findOne(primary).exec(true)
                    ]);
                    assert.ok(isRxDocument(results[0]));

                    assert.ok(results[0] === results[1]);

                    await results[0].incrementalPatch({ firstName: 'foobar' });

                    const results2 = await Promise.all([
                        c.findOne(primary).exec(),
                        c.findOne(primary).exec()
                    ]);
                    assert.ok(isRxDocument(results2[0]));
                    assert.ok(results2[0] === results2[1]);

                    c.database.close();
                });
                runXTimes(isFastMode() ? 2 : 5, idx => {
                    it('BUG: insert and find very often (' + idx + ')', async function () {
                        const db = await createRxDatabase({
                            name: randomToken(10),
                            storage: config.storage.getStorage(),
                        });
                        const collections = await db.addCollections({
                            human: {
                                schema: schemas.human
                            }
                        });
                        const collection = collections.human;
                        const human = schemaObjects.humanData();
                        const passportId = human.passportId;
                        await collection.insert(human);
                        const doc = await collection.findOne().exec();
                        assert.strictEqual(passportId, doc._data.passportId);
                        db.remove();
                    });
                });
            });
            describe('negative', () => {
                it('BUG: should throw when no-string given (number)', async () => {
                    const c = await humansCollection.create();
                    await assertThrows(
                        () => (c as any).findOne(5),
                        'RxTypeError',
                        'COL6'
                    );
                    c.database.close();
                });
                it('BUG: should throw when no-string given (array)', async () => {
                    const c = await humansCollection.create();
                    await assertThrows(
                        () => (c as any).findOne([]),
                        'RxTypeError',
                        'COL6'
                    );
                    c.database.close();
                });
            });
        });
        describe('.count()', () => {
            describe('basics', () => {
                it('should count one document', async () => {
                    const c = await humansCollection.create(1);
                    const count = await c.count().exec();
                    assert.strictEqual(count, 1);
                    c.database.close();
                });
                it('should not count deleted documents', async () => {
                    const c = await humansCollection.create(2);
                    const emitted: number[] = [];
                    c.count().$.subscribe(nr => {
                        emitted.push(nr);
                    });
                    await waitUntil(() => emitted.length === 1);
                    const doc = await c.findOne().exec(true);
                    await doc.remove();
                    const count = await c.count().exec();

                    assert.strictEqual(count, 1);
                    assert.deepStrictEqual(emitted, [2, 1]);
                    c.database.close();
                });
                it('count matching only', async () => {
                    const c = await humansCollection.createAgeIndex(0);
                    await c.insert(schemaObjects.humanData('aa', 1));
                    await c.insert(schemaObjects.humanData('bb', 2));
                    const count = await c.count({
                        selector: {
                            age: {
                                $eq: 1
                            }
                        }
                    }).exec();
                    assert.strictEqual(count, 1);
                    c.database.close();
                });
            });
            describe('skip and limit', () => {
                it('must respect skip and limit', async () => {
                    const c = await humansCollection.create(10);
                    assert.strictEqual(await c.count({ limit: 3 }).exec(), 3);
                    assert.strictEqual(await c.count({ limit: 20 }).exec(), 10);
                    assert.strictEqual(await c.count({ limit: 0 }).exec(), 0);
                    assert.strictEqual(await c.count({ selector: {}, skip: 8 }).exec(), 2);
                    assert.strictEqual(await c.count({ skip: 3, limit: 4 }).exec(), 4);
                    assert.strictEqual(await c.count({ skip: 8, limit: 4 }).exec(), 2);
                    assert.strictEqual(await c.count({ skip: 20 }).exec(), 0);
                    assert.strictEqual(await c.count().limit(3).exec(), 3);
                    assert.strictEqual(await c.count().skip(8).exec(), 2);
                    assert.strictEqual(await c.count().skip(3).limit(4).exec(), 4);
                    c.database.close();
                });
                it('count().$ must emit the correct value on writes', async () => {
                    const c = await humansCollection.create(0);
                    const emitted: number[] = [];
                    const sub = c.count({ skip: 1, limit: 3 }).$.subscribe(v => emitted.push(v));
                    await waitUntil(() => emitted.length === 1);
                    assert.strictEqual(emitted[0], 0);

                    await c.insert(schemaObjects.humanData('a'));
                    await c.insert(schemaObjects.humanData('b'));
                    await waitUntil(() => lastOfArray(emitted) === 1);

                    await c.bulkInsert([
                        schemaObjects.humanData('c'),
                        schemaObjects.humanData('d'),
                        schemaObjects.humanData('e'),
                        schemaObjects.humanData('f')
                    ]);
                    await waitUntil(() => lastOfArray(emitted) === 3);
                    assert.strictEqual(await c.count({ skip: 1, limit: 3 }).exec(), 3);

                    const docs = await c.find().exec();
                    await c.bulkRemove(docs.slice(0, 4).map(d => d.primary));
                    await waitUntil(() => lastOfArray(emitted) === 1);
                    assert.strictEqual(await c.count({ skip: 1, limit: 3 }).exec(), 1);

                    assert.ok(emitted.every(v => v >= 0 && v <= 3), JSON.stringify(emitted));
                    sub.unsubscribe();
                    c.database.close();
                });
            });
            describe('disallowed usage', () => {
                it('must throw when query has property of selectorSatisfiedByIndex=false', async () => {
                    const c = await humansCollection.create(0);
                    await AsyncTestUtil.assertThrows(
                        () => c.count({
                            selector: {
                                age: {
                                    $regex: 'foobar'
                                }
                            }
                        }).exec(),
                        'RxError',
                        'QU14'
                    );
                    c.database.close();
                });
            });
            /**
             * @link https://github.com/pubkey/rxdb/pull/4775
             */
            it('#4775 count() broken on primary key', async () => {
                // create a schema
                const mySchema = {
                    version: 0,
                    primaryKey: 'passportId',
                    type: 'object',
                    properties: {
                        passportId: {
                            type: 'string',
                            maxLength: 30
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

                const name = randomToken(10);
                const db = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    eventReduce: true,
                    ignoreDuplicate: true
                });
                const collections = await db.addCollections({
                    mycollection: {
                        schema: mySchema
                    }
                });

                // insert a document
                await collections.mycollection.insert({
                    passportId: 'foobar2',
                    firstName: 'Bob',
                    lastName: 'Kelso',
                    age: 56
                });
                await collections.mycollection.insert({
                    passportId: 'foobar3',
                    firstName: 'Bob',
                    lastName: 'Kelso',
                    age: 56
                });

                const countResult = await collections.mycollection
                    .count({
                        selector: {
                            passportId: {
                                $eq: 'foobar'
                            }
                        }
                    })
                    .exec();

                assert.strictEqual(countResult, 0);

                // clean up afterwards
                db.close();
            });
        });
        describe('.bulkUpsert()', () => {
            it('insert and update', async () => {
                const c = await humansCollection.create(0);
                const amount = 5;

                // insert
                await c.bulkUpsert(
                    new Array(amount).fill(0).map(() => schemaObjects.humanData())
                );
                let allDocs = await c.find().exec();
                assert.strictEqual(allDocs.length, amount);

                // update
                const docsData = allDocs.map(d => {
                    const data = d.toMutableJSON();
                    data.age = 100;
                    return data;
                });
                const result = await c.bulkUpsert(docsData);
                assert.deepStrictEqual(result.error, []);
                allDocs = await c.find().exec();
                assert.strictEqual(allDocs.length, amount);
                allDocs.forEach(d => assert.strictEqual(d.age, 100));
                c.database.close();
            });
            /**
             * @link https://discord.com/channels/@me/1249794180826271857/1263119230929211504
             */
            it('issue: insert and update+insert breaks', async () => {
                const c = await humansCollection.create(0);

                // insert
                await c.bulkUpsert([schemaObjects.humanData('a')]);
                let allDocs = await c.find().exec();
                assert.strictEqual(allDocs.length, 1);

                // update+insert
                const writeData = [
                    {
                        ...allDocs[0].toMutableJSON(),
                        age: 100
                    },
                    schemaObjects.humanData('b')
                ];
                const result = await c.bulkUpsert(writeData);
                assert.deepStrictEqual(result.error, []);

                allDocs = await c.find({
                    sort: [{ passportId: 'asc' }]
                }).exec();
                assert.strictEqual(allDocs.length, 2);
                assert.strictEqual(allDocs[0].age, 100);

                c.database.close();
            });
            /**
             * @link https://github.com/pubkey/rxdb/pull/6589
             */
            it('should throw on duplicate ids', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                });
                const collections = await db.addCollections({
                    human: { schema: schemas.primaryHuman }
                });

                const human1 = schemaObjects.humanData('same-id');
                const human2 = schemaObjects.humanData('same-id');

                await assertThrows(
                    () => collections.human.bulkUpsert([human1, human2]),
                    'RxError',
                    'COL22'
                );

                // should be the same behavior even if the document already exists
                await collections.human.insert(human1);
                await assertThrows(
                    () => collections.human.bulkUpsert([human1, human2]),
                    'RxError',
                    'COL22'
                );



                db.close();
            });
            it('should accept RxDocument instances mixed with plain data', async () => {
                const c = await humansCollection.create(0);
                const doc = await c.insert(schemaObjects.humanData(undefined, 1));
                const otherDoc = await c.insert(schemaObjects.humanData(undefined, 1));
                await doc.incrementalPatch({ age: 2 });
                const plainData = otherDoc.toMutableJSON();
                plainData.age = 3;

                const result = await c.bulkUpsert([doc, plainData]);
                assert.deepStrictEqual(result.error, []);
                assert.strictEqual(result.success.length, 2);

                const stored = await c.find().exec();
                assert.strictEqual(stored.length, 2);
                assert.strictEqual(getFromMapOrThrow(new Map(stored.map(d => [d.primary, d])), doc.primary).age, 1);
                assert.strictEqual(getFromMapOrThrow(new Map(stored.map(d => [d.primary, d])), otherDoc.primary).age, 3);

                c.database.close();
            });
        });
        describe('.upsert()', () => {
            describe('positive', () => {
                it('should write the data of an outdated RxDocument instance', async () => {
                    const c = await humansCollection.create(0);
                    const other = await humansCollection.create(0);
                    const doc = await c.insert(schemaObjects.humanData(undefined, 1));
                    const updated = await doc.incrementalPatch({ age: 2 });
                    assert.strictEqual(doc.age, 1);

                    const upserted = await c.upsert(doc);
                    assert.strictEqual(upserted.age, 1);
                    assert.deepStrictEqual(upserted.toJSON(), doc.toJSON());
                    assert.ok(upserted.revision.startsWith('3-'));
                    assert.strictEqual(updated.getLatest().age, 1);

                    // upsert into a collection that does not have the document
                    const copy = await other.upsert(updated);
                    assert.strictEqual(copy.collection, other);
                    assert.strictEqual(copy.age, 2);

                    c.database.close();
                    other.database.close();
                });
                it('insert when not exists', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    const collections = await db.addCollections({
                        human: {
                            schema: schemas.primaryHuman
                        }
                    });
                    const collection = collections.human;
                    const obj = schemaObjects.simpleHumanData();
                    obj.firstName = 'foobar';
                    await collection.upsert(obj);
                    const doc = await collection.findOne().exec();
                    assert.strictEqual(doc.firstName, 'foobar');
                    db.close();
                });
                it('overwrite existing document', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    const collections = await db.addCollections({
                        human: {
                            schema: schemas.primaryHuman
                        }
                    });
                    const collection = collections.human;
                    const obj = schemaObjects.simpleHumanData();
                    await collection.insert(obj);
                    obj.firstName = 'foobar';
                    await collection.upsert(obj);
                    const doc = await collection.findOne().exec();
                    assert.strictEqual(doc.firstName, 'foobar');
                    db.close();
                });
                it('overwrite twice', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage()
                    });
                    const collections = await db.addCollections({
                        human: {
                            schema: schemas.primaryHuman
                        }
                    });
                    const collection = collections.human;
                    const obj = schemaObjects.simpleHumanData();

                    await collection.insert(obj);
                    obj.firstName = 'foobar';
                    await collection.upsert(obj);

                    obj.firstName = 'foobar2';
                    await collection.upsert(obj);

                    const doc = await collection.findOne().exec();
                    assert.strictEqual(doc.firstName, 'foobar2');
                    db.close();
                });
                it('overwrite deleted', async () => {
                    const collection = await humansCollection.createPrimary(1);
                    const objData = schemaObjects.simpleHumanData();


                    let doc = await collection.insert(objData);
                    doc = await doc.incrementalPatch({
                        firstName: 'alice'
                    });
                    await doc.remove();

                    objData.firstName = 'foobar';
                    await collection.upsert(objData);

                    const docAfter = await collection.findOne(objData.passportId).exec(true);
                    assert.strictEqual(docAfter.firstName, 'foobar');

                    /**
                     * The storage must have auto-resolved the conflict
                     * because it was an insert to overwrite a previously deleted document.
                     * Therefore the revision height must be 4 and do not start with 1 again.
                     * @link https://github.com/pubkey/rxdb/pull/3839
                     */
                    const parsedRev = parseRevision(docAfter.toJSON(true)._rev);
                    assert.strictEqual(parsedRev.height, 4);

                    collection.database.close();
                });
            });
            describe('negative', () => {
                it('throw when primary missing', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage()
                    });
                    const collections = await db.addCollections({
                        human: {
                            schema: schemas.primaryHuman
                        }
                    });
                    const collection = collections.human;
                    const obj = schemaObjects.simpleHumanData();
                    await collection.insert(obj);
                    const cloned: any = clone(obj);

                    cloned.firstName = 'foobar';
                    delete cloned.passportId;
                    await AsyncTestUtil.assertThrows(
                        () => collection.upsert(cloned),
                        'RxError',
                        'without primary'
                    );
                    db.close();
                });
            });
        });
        describe('.incrementalUpsert()', () => {
            describe('positive', () => {
                it('should write the data of an outdated RxDocument instance', async () => {
                    const c = await humansCollection.create(0);
                    const other = await humansCollection.create(0);
                    const doc = await c.insert(schemaObjects.humanData(undefined, 1));
                    await doc.incrementalPatch({ age: 2 });

                    const upserted = await c.incrementalUpsert(doc);
                    assert.strictEqual(upserted.age, 1);
                    assert.deepStrictEqual(upserted.toJSON(), doc.toJSON());
                    const found = await c.findOne(doc.primary).exec(true);
                    assert.strictEqual(found.age, 1);

                    const copy = await other.incrementalUpsert(doc);
                    assert.strictEqual(copy.collection, other);
                    assert.deepStrictEqual(copy.toJSON(), doc.toJSON());

                    c.database.close();
                    other.database.close();
                });
                it('should work in serial', async () => {
                    const c = await humansCollection.createPrimary(0);
                    const docData = schemaObjects.simpleHumanData();
                    const primary = docData.passportId;
                    await c.findOne(primary).exec();
                    await c.incrementalUpsert(docData);
                    await c.findOne(primary).exec();
                    const docData2 = clone(docData);
                    docData.firstName = 'foobar';

                    await c.incrementalUpsert(docData2);
                    c.database.close();
                });
                it('should not crash when upserting the same doc in parallel', async () => {
                    const c = await humansCollection.createPrimary(0);
                    const docData = schemaObjects.simpleHumanData();
                    const docs = await Promise.all([
                        c.incrementalUpsert(docData),
                        c.incrementalUpsert(docData)
                    ]);

                    /**
                     * Should not be equal because one doc state was inserted
                     * and the other was updated.
                     */
                    assert.ok(docs[0] !== docs[1]);
                    assert.ok(isRxDocument(docs[0]));
                    c.database.close();
                });
                it('should not crash when upserting the same doc in parallel 3 times', async () => {
                    const c = await humansCollection.createPrimary(0);
                    const docData = schemaObjects.simpleHumanData();
                    const docs = await Promise.all([
                        c.incrementalUpsert(docData),
                        c.incrementalUpsert(docData),
                        c.incrementalUpsert(docData)
                    ]);
                    assert.ok(docs[0] !== docs[1]);
                    assert.ok(isRxDocument(docs[0]));
                    c.database.close();
                });
                it('should not crash when upserting the same doc in parallel many times with random waits', async function () {
                    const c = await humansCollection.createPrimary(0);
                    const docData = schemaObjects.simpleHumanData();
                    docData.firstName = 'test-many-incremental-upsert';

                    let t = 0;
                    const amount = isFastMode() ? 15 : 100;

                    const docs = await Promise.all(
                        new Array(amount)
                            .fill(0)
                            .map((_v, idx) => {
                                const upsertData = clone(docData);
                                upsertData.lastName = idx + '';
                                const randomWait = randomBoolean() ? wait(randomNumber(0, 30)) : Promise.resolve();
                                return randomWait
                                    .then(() => c.incrementalUpsert(upsertData))
                                    .then(doc => {
                                        t++;
                                        return doc;
                                    });
                            })
                    );
                    assert.strictEqual(t, amount);
                    assert.ok(docs[0] !== docs[1]);
                    assert.ok(isRxDocument(docs[0]));

                    c.database.close();
                });
                it('should update the value', async function () {
                    const c = await humansCollection.createPrimary(0);
                    const docData = schemaObjects.simpleHumanData();
                    const docId = docData.passportId;

                    await Promise.all([
                        c.incrementalUpsert(docData),
                        c.incrementalUpsert(docData),
                        c.incrementalUpsert(docData)
                    ]);

                    const viaStorage = await c.storageInstance.findDocumentsById([docId], true);
                    const viaStorageDoc = viaStorage[0];
                    assert.ok(parseRevision(viaStorageDoc._rev).height >= 3);

                    const docData2 = clone(docData);
                    docData2.firstName = 'foobar';
                    await c.incrementalUpsert(docData2);
                    const doc = await c.findOne().exec(true);
                    assert.strictEqual(doc.firstName, 'foobar');

                    c.database.close();
                });
                it('should work when upserting to existing document', async () => {
                    const c = await humansCollection.createPrimary(0);
                    const docData = schemaObjects.simpleHumanData();
                    await c.insert(docData);
                    const docs = await Promise.all([
                        c.incrementalUpsert(docData),
                        c.incrementalUpsert(docData),
                        c.incrementalUpsert(docData)
                    ]);
                    assert.ok(docs[0] !== docs[1]);
                    assert.ok(isRxDocument(docs[0]));
                    c.database.close();
                });
                it('should process in the given order', async () => {
                    const c = await humansCollection.createPrimary(0);
                    const docData = schemaObjects.simpleHumanData();
                    const order: any[] = [];
                    await Promise.all([
                        c.incrementalUpsert(docData).then(() => order.push(0)),
                        c.incrementalUpsert(docData).then(() => order.push(1)),
                        c.incrementalUpsert(docData).then(() => order.push(2))
                    ]);
                    assert.deepStrictEqual(order, [0, 1, 2]);

                    c.database.close();
                });
                it('should run in call order with the incremental writes of the RxDocument', async () => {
                    const c = await humansCollection.createPrimary(0);
                    const docData = schemaObjects.simpleHumanData();

                    const inserted = await c.insert(docData);
                    await Promise.all([
                        c.incrementalUpsert(Object.assign({}, docData, { firstName: 'upsert', lastName: 'upsert' })),
                        inserted.incrementalPatch({ lastName: 'patch' })
                    ]);
                    let latest = await c.findOne(docData.passportId).exec(true);
                    assert.strictEqual(latest.firstName, 'upsert');
                    assert.strictEqual(latest.lastName, 'patch');

                    // same on a document that was created by incrementalUpsert()
                    const docData2 = schemaObjects.simpleHumanData();
                    const upserted = await c.incrementalUpsert(docData2);
                    await Promise.all([
                        c.incrementalUpsert(Object.assign({}, docData2, { firstName: 'upsert1', lastName: 'upsert1' })),
                        upserted.incrementalModify(d => {
                            d.lastName = d.lastName + '-modify';
                            return d;
                        }),
                        c.incrementalUpsert(Object.assign({}, docData2, { firstName: 'upsert2', lastName: 'upsert2' })),
                        upserted.incrementalPatch({ firstName: 'patch' })
                    ]);
                    latest = await c.findOne(docData2.passportId).exec(true);
                    assert.strictEqual(latest.firstName, 'patch');
                    assert.strictEqual(latest.lastName, 'upsert2');

                    c.database.close();
                });
                it('should run in call order with the incremental writes of the RxDocument when the document is not known at call time', async () => {
                    const c = await humansCollection.createPrimary(0);

                    // two calls for a new document, then a write on the result of the first call
                    const docData = schemaObjects.simpleHumanData();
                    const upsert1 = c.incrementalUpsert(docData);
                    const upsert2 = c.incrementalUpsert(Object.assign({}, docData, { firstName: 'upsert2', lastName: 'upsert2' }));
                    const doc = await upsert1;
                    await Promise.all([
                        upsert2,
                        doc.incrementalPatch({ lastName: 'patch' })
                    ]);
                    let latest = await c.findOne(docData.passportId).exec(true);
                    assert.strictEqual(latest.firstName, 'upsert2');
                    assert.strictEqual(latest.lastName, 'patch');

                    // a postInsert hook that writes to the new document while a second call is queued
                    const docData2 = schemaObjects.simpleHumanData();
                    c.postInsert(async (_data, insertedDoc) => {
                        if (insertedDoc.primary === docData2.passportId) {
                            await insertedDoc.incrementalPatch({ lastName: 'hook' });
                        }
                    }, false);
                    await Promise.all([
                        c.incrementalUpsert(docData2),
                        c.incrementalUpsert(Object.assign({}, docData2, { firstName: 'upsert2', lastName: 'upsert2' }))
                    ]);
                    latest = await c.findOne(docData2.passportId).exec(true);
                    assert.strictEqual(latest.firstName, 'upsert2');
                    assert.strictEqual(latest.lastName, 'hook');

                    // a stored document that is not in the cache, fetched while the call is running
                    const name = c.database.name;
                    await c.database.close();
                    const c2 = await humansCollection.createPrimary(0, name);
                    const upsert = c2.incrementalUpsert(Object.assign({}, docData, { firstName: 'upsert3', lastName: 'upsert3' }));
                    const found = await c2.findOne(docData.passportId).exec(true);
                    await Promise.all([
                        upsert,
                        found.incrementalPatch({ lastName: 'patch3' })
                    ]);
                    latest = await c2.findOne(docData.passportId).exec(true);
                    assert.strictEqual(latest.firstName, 'upsert3');
                    assert.strictEqual(latest.lastName, 'patch3');

                    c2.database.close();
                });
                it('should be applied on top of an upsert() that was called before it', async () => {
                    const c = await humansCollection.createPrimary(0);
                    const docData = schemaObjects.simpleHumanData();
                    const doc = await c.insert(docData);

                    await Promise.all([
                        c.upsert(Object.assign({}, docData, { firstName: 'upsert' })),
                        c.incrementalUpsert(Object.assign({}, docData, { firstName: 'incrementalUpsert' }))
                    ]);
                    assert.strictEqual(doc.getLatest().firstName, 'incrementalUpsert');

                    await Promise.all([
                        c.incrementalUpsert(Object.assign({}, docData, { firstName: 'incrementalUpsert1' })),
                        c.bulkUpsert([Object.assign({}, docData, { firstName: 'bulkUpsert' })]),
                        c.incrementalUpsert(Object.assign({}, docData, { firstName: 'incrementalUpsert2', lastName: 'incrementalUpsert2' })),
                        doc.incrementalPatch({ lastName: 'patch' })
                    ]);
                    const latest = await c.findOne(docData.passportId).exec(true);
                    assert.strictEqual(latest.firstName, 'incrementalUpsert2');
                    assert.strictEqual(latest.lastName, 'patch');

                    c.database.close();
                });
                it('should work when inserting on a slow storage', async () => {
                    if (!isNode) return;
                    // use a 'slow' adapter because memory might be to fast
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    const collections = await db.addCollections({
                        human: {
                            schema: schemas.primaryHuman
                        }
                    });
                    const c = collections.human;

                    const docData = schemaObjects.simpleHumanData();
                    await c.incrementalUpsert(docData);
                    await c.incrementalUpsert(docData);
                    const docData2 = clone(docData);
                    docData2.firstName = 'foobar1';
                    await c.incrementalUpsert(docData2);
                    const docs = await c.find().exec();
                    assert.strictEqual(docs.length, 1);
                    const doc = await c.findOne().exec();
                    assert.strictEqual(doc.firstName, 'foobar1');

                    db.close();
                });
                it('should set correct default values', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage()
                    });

                    const schema: RxJsonSchema<HumanDocumentType> = clone(schemas.humanDefault);

                    const defaultValue = schema.properties.age.default;
                    const collections = await db.addCollections({
                        nestedhuman: {
                            schema
                        }
                    });
                    const collection = collections.nestedhuman;

                    const doc = await collection.incrementalUpsert({
                        passportId: 'foobar',
                        firstName: 'foobar2'
                    });

                    assert.strictEqual(doc.age, defaultValue);

                    // should also set after incrementalModify when document exists
                    const afterUpdate = await collection.incrementalUpsert({
                        passportId: 'foobar',
                        firstName: 'foobar3'
                    });
                    assert.strictEqual(afterUpdate.age, defaultValue);

                    db.close();
                });
                it('should completely remove fields that are unset', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage()
                    });
                    const schema: RxJsonSchema<HumanDocumentType> = clone(schemas.humanDefault);

                    const collections = await db.addCollections({
                        nestedhuman: {
                            schema
                        }
                    });
                    const collection = collections.nestedhuman;

                    const doc = await collection.incrementalUpsert({
                        passportId: 'foobar',
                        firstName: 'foobar2'
                    });
                    assert.strictEqual(doc.firstName, 'foobar2');

                    const afterUpdate = await collection.incrementalUpsert({
                        passportId: 'foobar'
                    });
                    assert.strictEqual(typeof afterUpdate.firstName, 'undefined');

                    db.close();
                });
                it('should not throw when concurrent upsert creates the same document', async () => {
                    /**
                     * When incrementalUpsert races with a concurrent upsert/insert
                     * for the same primary key on a document that does not yet exist,
                     * _incrementalUpsertEnsureRxDocumentExists can fail because
                     * findOne returns null but then insert gets a 409 conflict
                     * because the other operation already created the document.
                     * incrementalUpsert must handle this gracefully instead of throwing.
                     */
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                    });
                    const collections = await db.addCollections({
                        human: {
                            schema: schemas.primaryHuman
                        }
                    });
                    const c = collections.human;

                    // Run multiple iterations to increase race likelihood
                    const iterations = isFastMode() ? 30 : 60;
                    for (let i = 0; i < iterations; i++) {
                        const docData = schemaObjects.simpleHumanData();
                        const primary = docData.passportId;
                        // Both try to create the same document concurrently
                        const [r1, r2] = await Promise.all([
                            c.incrementalUpsert(docData),
                            c.upsert(docData),
                        ]);
                        assert.ok(isRxDocument(r1));
                        assert.ok(isRxDocument(r2));
                        // The document must exist afterwards
                        const found = await c.findOne(primary).exec(true);
                        assert.strictEqual(found.primary, primary);
                    }

                    db.close();
                });
                it('#9026 issue: a rejected bulkWrite permanently wedges the incremental-write queue', async () => {
                    const collection = await humansCollection.create(1);
                    const myDocument = await collection.findOne().exec(true);

                    const storageInstance = collection.storageInstance;
                    const realBulkWrite = storageInstance.bulkWrite.bind(storageInstance);
                    storageInstance.bulkWrite = (rows: any, context: string) => {
                        if (context === 'incremental-write' && rows.some((row: any) => row.document.age === 57)) {
                            return Promise.reject(new Error('simulated transient storage failure'));
                        }
                        return realBulkWrite(rows, context);
                    };

                    let firstError: any;
                    const first = myDocument.incrementalPatch({ age: 57 }).then(
                        () => 'settled 0',
                        (err) => {
                            firstError = err;
                        }
                    );
                    const second = myDocument.incrementalPatch({ age: 58 }).then(
                        () => 'settled 1',
                        () => { }
                    );
                    const outcome = await Promise.race([
                        Promise.all([first, second]).then(() => 'settled'),
                        AsyncTestUtil.wait(2000).then(() => 'still pending after 2 seconds')
                    ]);
                    assert.strictEqual(outcome, 'settled');
                    assert.strictEqual(firstError.message, 'simulated transient storage failure');
                    collection.database.close();
                });
                it('should update the document that another instance inserted after a query of this instance', async () => {
                    if (!config.storage.hasMultiInstance) {
                        return;
                    }
                    const name = randomToken(10);
                    const createDb = async () => {
                        const db = await createRxDatabase<{ humans: RxCollection<HumanDocumentType>; }>({
                            name,
                            storage: config.storage.getStorage(),
                            multiInstance: true,
                            ignoreDuplicate: true
                        });
                        await db.addCollections({
                            humans: { schema: schemas.human }
                        });
                        return db;
                    };
                    const dbA = await createDb();
                    const dbB = await createDb();
                    const docData = schemaObjects.humanData('foobar', 1);

                    assert.strictEqual(await dbB.humans.findOne(docData.passportId).exec(), null);
                    await dbA.humans.insert(docData);

                    const upserted = await dbB.humans.incrementalUpsert({ ...docData, age: 2 });
                    assert.strictEqual(upserted.age, 2);
                    await waitUntil(async () => {
                        const found = await dbA.humans.findOne(docData.passportId).exec(true);
                        return found.age === 2;
                    });

                    await dbA.close();
                    await dbB.close();
                });
            });
        });
        describe('.remove()', () => {
            describe('positive', () => {
                it('should not crash', async () => {
                    const c = await humansCollection.createPrimary(0);
                    await c.remove();
                    c.database.close();
                });
                it('should be possible to re-create the collection with different schema', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage()
                    });
                    const collections = await db.addCollections({
                        human: {
                            schema: schemas.primaryHuman
                        }
                    });
                    const collection = collections.human;

                    await collection.remove();
                    const otherSchema: any = clone(schemas.primaryHuman);
                    otherSchema.properties['foobar'] = {
                        type: 'string'
                    };
                    await db.addCollections({
                        human: {
                            schema: otherSchema
                        }
                    });
                    db.close();
                });
                it('should use the new indexes when the collection is re-created with a schema that has more indexes', async () => {
                    type DocType = { id: string; age: number; name: string; };
                    const schemaWithoutIndexes: RxJsonSchema<DocType> = {
                        version: 0,
                        primaryKey: 'id',
                        type: 'object',
                        properties: {
                            id: { type: 'string', maxLength: 20 },
                            age: { type: 'integer', minimum: 0, maximum: 100, multipleOf: 1 },
                            name: { type: 'string', maxLength: 20 }
                        },
                        required: ['id', 'age', 'name']
                    };
                    const schemaWithIndexes: RxJsonSchema<DocType> = Object.assign({}, schemaWithoutIndexes, {
                        indexes: ['age', 'name']
                    });
                    const db = await createRxDatabase<{ docs: RxCollection<DocType>; }>({
                        name: randomToken(10),
                        storage: config.storage.getStorage(),
                        multiInstance: false
                    });
                    await db.addCollections({ docs: { schema: schemaWithoutIndexes } });
                    await db.docs.insert({ id: 'a', age: 1, name: 'a' });
                    await db.docs.remove();

                    await db.addCollections({ docs: { schema: schemaWithIndexes } });
                    await db.docs.bulkInsert([
                        { id: 'b', age: 5, name: 'b' },
                        { id: 'c', age: 3, name: 'a' }
                    ]);
                    const byName = await db.docs.find({ selector: { name: { $gt: '' } }, sort: [{ name: 'asc' }] }).exec();
                    assert.deepStrictEqual(byName.map(d => d.id), ['c', 'b']);

                    const doc = await db.docs.findOne('c').exec(true);
                    const deletedDoc = await doc.remove();
                    const deletedLwt = deletedDoc.toJSON(true)._meta.lwt;
                    await waitUntil(() => Date.now() > deletedLwt);
                    while (!await db.docs.storageInstance.cleanup(0)) { }
                    const deletedDocs = await db.docs.storageInstance.findDocumentsById(['c'], true);
                    assert.deepStrictEqual(deletedDocs, []);

                    await db.remove();
                });
                it('should be possible to re-create the collection with another primary key', async () => {
                    type DocType = { id: string; name: string; };
                    const schemaWithId: RxJsonSchema<DocType> = {
                        version: 0,
                        primaryKey: 'id',
                        type: 'object',
                        properties: {
                            id: { type: 'string', maxLength: 100 },
                            name: { type: 'string', maxLength: 100 }
                        },
                        required: ['id', 'name']
                    };
                    const schemaWithName: RxJsonSchema<DocType> = {
                        ...schemaWithId,
                        primaryKey: 'name'
                    };
                    const db = await createRxDatabase<{ human: RxCollection<DocType>; }>({
                        name: randomToken(10),
                        storage: config.storage.getStorage()
                    });
                    const collections = await db.addCollections({
                        human: { schema: schemaWithId }
                    });
                    await collections.human.insert({ id: 'a', name: 'x' });
                    await collections.human.remove();

                    const collections2 = await db.addCollections({
                        human: { schema: schemaWithName }
                    });
                    await collections2.human.insert({ id: 'b', name: 'y' });
                    const docs = await collections2.human.find({
                        selector: { name: { $gt: 'a' } }
                    }).exec();
                    assert.deepStrictEqual(docs.map(d => d.toJSON()), [{ id: 'b', name: 'y' }]);
                    const byPrimary = await collections2.human.findOne('y').exec(true);
                    assert.strictEqual(byPrimary.id, 'b');
                    await db.close();
                });
                it('should not contain document when re-creating', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage()
                    });
                    const collections = await db.addCollections({
                        human: {
                            schema: schemas.primaryHuman
                        }
                    });
                    const collection = collections.human;
                    await Promise.all(
                        new Array(5).fill(0)
                            .map(() => collection.insert(schemaObjects.humanData()))
                    );
                    const allDocs = await collection.find().exec();
                    assert.strictEqual(5, allDocs.length);
                    await collection.remove();

                    const collections2 = await db.addCollections({
                        human: {
                            schema: schemas.primaryHuman
                        }
                    });
                    const collection2 = collections2.human;
                    const noDocs = await collection2.find().exec();
                    assert.strictEqual(0, noDocs.length);
                    db.close();
                });
                it('should have deleted the local documents', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage()
                    });
                    const collections = await db.addCollections({
                        human: {
                            schema: schemas.primaryHuman,
                            localDocuments: true
                        }
                    });
                    const collection = collections.human;
                    const id = 'foobar';
                    await collection.insertLocal(id, { foo: 'bar' });

                    await collection.remove();

                    const collections2 = await db.addCollections({
                        human: {
                            schema: schemas.primaryHuman,
                            localDocuments: true
                        }
                    });
                    const collection2 = collections2.human;
                    const hasLocal = await collection2.getLocal(id);
                    assert.strictEqual(hasLocal, null);

                    await db.close();
                });
                it('should delete when older versions exist', async () => {
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: config.storage.getStorage()
                    });
                    const collections = await db.addCollections({
                        human: {
                            schema: schemas.primaryHuman
                        }
                    });
                    const collection = collections.human;

                    await Promise.all(
                        new Array(5).fill(0)
                            .map(() => collection.insert(schemaObjects.humanData()))
                    );
                    await collection.remove();

                    const otherSchema = clone(schemas.primaryHuman);
                    otherSchema.version = 1;
                    const collections2 = await db.addCollections({
                        human: {
                            schema: otherSchema,
                            migrationStrategies: {
                                1: function (doc: any) {
                                    return doc;
                                }
                            }
                        }
                    });
                    const collection2 = collections2.human;

                    const noDocs = await collection2.find().exec();
                    assert.strictEqual(noDocs.length, 0);
                    await Promise.all(
                        new Array(5).fill(0)
                            .map(() => collection2.insert(schemaObjects.humanData()))
                    );
                    const fiveDocs = await collection2.find().exec();
                    assert.strictEqual(fiveDocs.length, 5);
                    await collection2.remove();


                    const collections0Again = await db.addCollections({
                        human: {
                            schema: schemas.primaryHuman
                        }
                    });
                    const collection0Again = collections0Again.human;
                    const noDocs2 = await collection0Again.find().exec();
                    assert.strictEqual(noDocs2.length, 0);

                    db.close();
                });
            });
            describe('garbage collection', () => {
                it('should release a removed collection while the database stays open', async function () {
                    const gc = global.gc;
                    if (
                        !gc ||
                        config.storage.name.includes('random-delay')
                    ) {
                        return;
                    }
                    this.timeout(60 * 1000);
                    const db = await createRxDatabase<{ human: RxCollection<HumanDocumentType>; }>({
                        name: randomToken(10),
                        storage: config.storage.getStorage()
                    });

                    /**
                     * The collection is created and removed in its own function scope
                     * so that only the WeakRef points to it afterwards.
                     */
                    async function addAndRemoveCollection(): Promise<WeakRef<RxCollection<HumanDocumentType>>> {
                        const collections = await db.addCollections({
                            human: {
                                schema: schemas.human
                            }
                        });
                        await collections.human.insert(schemaObjects.humanData());
                        const docs = await collections.human.find().exec();
                        assert.strictEqual(docs.length, 1);
                        const ref = new WeakRef(collections.human);
                        await collections.human.remove();
                        return ref;
                    }
                    const weakRefs: WeakRef<RxCollection<HumanDocumentType>>[] = [];
                    for (let i = 0; i < 3; i++) {
                        weakRefs.push(await addAndRemoveCollection());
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

                    await db.close();
                });
                it('should release the change events that were emitted by collection.$', async function () {
                    const gc = global.gc;
                    if (
                        !gc ||
                        config.storage.name.includes('random-delay')
                    ) {
                        return;
                    }
                    this.timeout(60 * 1000);
                    const c = await humansCollection.create(0);

                    const weakRefs: WeakRef<RxChangeEvent<HumanDocumentType>>[] = [];
                    const sub = c.$.subscribe(ev => {
                        weakRefs.push(new WeakRef(ev));
                    });
                    for (let i = 0; i < 5; i++) {
                        await c.insert(schemaObjects.humanData());
                    }
                    await waitUntil(() => weakRefs.length === 5);

                    /**
                     * Later writes ensure that the first events
                     * are no longer the latest emitted ones.
                     */
                    for (let i = 0; i < 5; i++) {
                        await c.insert(schemaObjects.humanData());
                    }
                    await waitUntil(() => weakRefs.length === 10);

                    const intervalId = setInterval(() => gc(), 100);
                    try {
                        await waitUntil(
                            () => weakRefs.slice(0, 5).every(ref => !ref.deref()),
                            10 * 1000,
                            100
                        );
                    } finally {
                        clearInterval(intervalId);
                    }

                    sub.unsubscribe();
                    await c.database.close();
                });
            });
            describe('negative', () => {
                it('should not have the collection in the collections-list', async () => {
                    const c = await humansCollection.createPrimary(0);
                    const db = c.database;
                    const name = c.name;
                    await c.remove();
                    assert.strictEqual(undefined, db[name]);
                    c.database.close();
                });
            });
        });
        describe('.close()', () => {
            it('should close the collection only once when close() is called twice without awaiting', async () => {
                const c = await humansCollection.createPrimary(0);
                const db = c.database;
                const closedEvents: string[] = [];
                const sub = db.collections$.subscribe(event => {
                    if (event.type === 'CLOSED') {
                        closedEvents.push(event.collection.name);
                    }
                });

                const results = await Promise.all([
                    c.close(),
                    c.close()
                ]);
                assert.deepStrictEqual(results, [true, true]);
                assert.deepStrictEqual(closedEvents, [c.name]);
                assert.strictEqual(c.closed, true);

                assert.strictEqual(await c.close(), false);
                assert.deepStrictEqual(closedEvents, [c.name]);

                sub.unsubscribe();
                await db.close();
            });
        });
        describe('.findByIds()', () => {
            it('should not crash', async () => {
                const c = await humansCollection.create();
                const res = await c.findByIds([
                    'foo',
                    'bar'
                ]);
                assert.ok(res);
                c.database.close();
            });
            it('should find the documents', async () => {
                const c = await humansCollection.create(5);

                const docs = await c.find().exec();
                const ids = docs.map(d => d.primary);
                const res = await c.findByIds(ids).exec();

                assert.ok(res.has(docs[0].primary));
                assert.strictEqual(res.size, 5);

                c.database.close();
            });
            it('changing the returned Map must not change the results of later calls', async () => {
                const c = await humansCollection.create(3);
                const ids = (await c.find().exec()).map(d => d.primary);

                const first = await c.findByIds(ids).exec();
                first.delete(ids[0]);
                first.clear();

                const second = await c.findByIds(ids).exec();
                assert.deepStrictEqual(Array.from(second.keys()).sort(), ids.slice(0).sort());
                const emitted = await firstValueFrom(c.findByIds(ids).$);
                assert.strictEqual(emitted.size, 3);

                await c.database.close();
            });
            it('should find the documents when they are not in the docCache', async () => {
                const c = await humansCollection.create(5);
                const docs = await c.find().exec();
                const ids = docs.map(d => d.primary);

                // clear docCache
                ids.forEach(id => c._docCache.cacheItemByDocId.delete(id));

                const res = await c.findByIds(ids).exec();
                assert.strictEqual(res.size, 5);
                c.database.close();
            });
            it('we should be able to modify the documents', async () => {
                const c = await humansCollection.create(5);
                const docs = await c.find().exec();
                const ids = docs.map((d) => d.primary);

                await c.findByIds(ids).modify((doc) => {
                    doc.firstName = 'abcdefghi';
                    return doc;
                });

                const res = await c
                    .count({ selector: { firstName: 'abcdefghi' } })
                    .exec();
                assert.strictEqual(res, 5);
                c.database.close();
            });
            it('we should be able to patch the documents', async () => {
                const c = await humansCollection.create(5);
                const docs = await c.find().exec();
                const ids = docs.map((d) => d.primary);

                await c.findByIds(ids).patch({ firstName: 'abcdefghi' });

                const res = await c
                    .count({ selector: { firstName: 'abcdefghi' } })
                    .exec();
                assert.strictEqual(res, 5);
                c.database.close();
            });
            it('findByIds().modify() should return a Map, not an Array', async () => {
                const c = await humansCollection.create(5);
                const docs = await c.find().exec();
                const ids = docs.map((d) => d.primary);

                const result = await c.findByIds(ids).modify((doc) => {
                    doc.firstName = 'modified-map-test';
                    return doc;
                });

                // The return value must be a Map (matching RxQueryResult for findByIds)
                assert.ok(result instanceof Map, 'findByIds().modify() should return a Map but got ' + typeof result);
                assert.strictEqual(result.size, 5);

                // Each entry in the map should be keyed by primary and be a valid RxDocument
                for (const [key, doc] of result) {
                    assert.strictEqual(typeof key, 'string');
                    assert.strictEqual(doc.firstName, 'modified-map-test');
                }

                c.database.close();
            });
            it('findByIds().incrementalPatch() should return a Map, not an Array', async () => {
                const c = await humansCollection.create(5);
                const docs = await c.find().exec();
                const ids = docs.map((d) => d.primary);

                const result = await c.findByIds(ids).incrementalPatch({ firstName: 'patched-map-test' });

                // The return value must be a Map (matching RxQueryResult for findByIds)
                assert.ok(result instanceof Map, 'findByIds().incrementalPatch() should return a Map but got ' + typeof result);
                assert.strictEqual(result.size, 5);

                for (const [key, doc] of result) {
                    assert.strictEqual(typeof key, 'string');
                    assert.strictEqual(doc.firstName, 'patched-map-test');
                }

                c.database.close();
            });
            it('findByIds().remove() should return a Map, not crash', async () => {
                const c = await humansCollection.create(5);
                const docs = await c.find().exec();
                const ids = docs.map((d) => d.primary);

                const result = await c.findByIds(ids).remove();

                // The return value must be a Map (matching RxQueryResult for findByIds)
                assert.ok(result instanceof Map, 'findByIds().remove() should return a Map but got ' + typeof result);
                assert.strictEqual(result.size, 5);

                // All documents should now be deleted
                const remaining = await c.count().exec();
                assert.strictEqual(remaining, 0);

                c.database.close();
            });
            /**
             * @link https://github.com/pubkey/rxdb/issues/6148
             */
            it('#6148 using chained queries on a find-by-id-query should throw a proper error message', async () => {
                const c = await humansCollection.create();
                const query = c.findByIds([
                    'foo',
                    'bar'
                ]);

                await assertThrows(
                    () => query.where('foo'),
                    'RxError',
                    'QU17'
                );
                await assertThrows(
                    () => query.gt(5),
                    'RxError',
                    'QU17'
                );

                c.database.close();
            });
            it('should not be affected by mutating the input ids array', async () => {
                const c = await humansCollection.create(5);
                const docs = await c.find().exec();
                const ids = docs.map(d => d.primary);
                const query = c.findByIds(ids);

                // mutate the input array after creating the query
                const originalLength = ids.length;
                ids.push('non-existent-id');
                ids.splice(0, 1);

                // update a document to invalidate any cached results
                const docToUpdate = docs[0];
                await docToUpdate.incrementalPatch({ firstName: 'mutation-test' });

                const res = await query.exec();
                assert.strictEqual(res.size, originalLength);

                // verify the updated document is returned with fresh data
                const updatedDoc = res.get(docToUpdate.primary);
                assert.ok(updatedDoc);
                assert.strictEqual(updatedDoc.firstName, 'mutation-test');

                c.database.close();
            });
            it('should not return a deleted document when the ids array contains an id twice', async () => {
                const c = await humansCollection.create(2);
                const docs = await c.find().exec();
                const removeId = docs[0].primary;
                const keepId = docs[1].primary;
                const query = c.findByIds([removeId, keepId, removeId]);

                const before = await query.exec();
                assert.deepStrictEqual(Array.from(before.keys()).sort(), [removeId, keepId].sort());

                await docs[0].remove();

                const after = await query.exec();
                assert.deepStrictEqual(Array.from(after.keys()), [keepId]);

                const emitted = await firstValueFrom(query.$);
                assert.deepStrictEqual(Array.from(emitted.keys()), [keepId]);

                c.database.close();
            });
        });
    });
    describe('.findByIds.$()', () => {
        it('should not crash and emit a map', async () => {
            const c = await humansCollection.create(5);
            const docs = await c.find().exec();
            const ids = docs.map(d => d.primary);
            const res = await firstValueFrom(c.findByIds(ids).$);

            assert.ok(res);
            assert.ok(res instanceof Map);

            c.database.close();
        });
        it('should emit the correct initial values', async () => {
            const c = await humansCollection.create(5);

            const docs = await c.find().exec();
            const ids = docs.map(d => d.primary);
            const res = await firstValueFrom(c.findByIds(ids).$);

            assert.ok(res.has(docs[0].primary));
            assert.strictEqual(res.size, 5);

            c.database.close();
        });
        it('should merge the insert/update/delete event correctly', async () => {
            const c = await humansCollection.createPrimary(5);
            const docs = await c.find().exec();
            const ids = docs.map(d => d.primary);
            ids.push('foobar');
            const obs = c.findByIds(ids).$;
            await firstValueFrom(obs);

            // check insert
            const addData = schemaObjects.humanData();
            addData.passportId = 'foobar';
            await c.insert(addData);
            // insert whose id is not in ids-list should not affect anything
            await c.insert(schemaObjects.humanData());

            const res2 = await firstValueFrom(obs);
            assert.strictEqual(res2.size, 6);
            assert.ok(res2.has('foobar'));

            // check update
            addData.firstName = 'barfoo';
            await c.upsert(addData);
            const res3 = await firstValueFrom(obs);
            const getDoc = res3.get('foobar');
            assert.ok(getDoc);
            assert.strictEqual(getDoc.firstName, 'barfoo');

            // check delete
            await getDoc.remove();
            const res4 = await firstValueFrom(obs);
            assert.strictEqual(false, res4.has('foobar'));

            c.database.close();
        });
        it('should not emit again when the write does not change the result', async () => {
            for (const eventReduce of [false, true]) {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                    eventReduce,
                    liveQueryUpdateThrottleTime: 20
                });
                const collections = await db.addCollections({
                    humans: {
                        schema: schemas.primaryHuman
                    }
                });
                const c: RxCollection<HumanDocumentType> = collections.humans;
                await c.bulkInsert([
                    schemaObjects.humanData('id-b'),
                    schemaObjects.humanData('other')
                ]);
                const emitted: string[][] = [];
                const sub = c.findByIds(['id-b', 'id-a']).$.subscribe(result => {
                    emitted.push(
                        Array.from(result.values()).map(d => d.primary + '|' + d.revision).sort()
                    );
                });
                await waitUntil(() => emitted.length === 1);

                await c.insert(schemaObjects.humanData('id-a'));
                await waitUntil(() => emitted.length === 2);
                assert.strictEqual(emitted[1].length, 2);

                // more writes than the change event buffer contains, none of them changes the result
                const other = await c.findOne('other').exec(true);
                await other.incrementalPatch({ firstName: 'foobar' });
                await c.bulkInsert(
                    new Array(110).fill(0).map((_, i) => schemaObjects.humanData('unrelated' + i))
                );
                await c.find().exec();
                await wait(isFastMode() ? 100 : 200);

                assert.deepStrictEqual(emitted.slice(2), []);
                const execResult = await c.findByIds(['id-b', 'id-a']).exec();
                assert.strictEqual(execResult.size, 2);

                sub.unsubscribe();
                await db.remove();
            }
        });

    });
    describe('issues', () => {
        it('#528  default value ignored when 0', async () => {
            const schema = {
                version: 0,
                primaryKey: 'passportId',
                type: 'object',
                properties: {
                    passportId: {
                        type: 'string',
                        maxLength: 100
                    },
                    weight: {
                        type: 'number',
                        default: 0
                    }
                }
            };
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });
            const collections = await db.addCollections({
                humanx: {
                    schema
                }
            });
            const collection = collections.humanx;
            const doc = await collection.insert({
                passportId: randomToken(10)
            });
            assert.strictEqual(doc.weight, 0);
            db.close();
        });
        it('#596 Default value not applied when value is undefined', async () => {
            const schema = {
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
                    },
                    score: {
                        type: 'integer',
                        default: 100
                    }
                }
            };
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });
            const collections = await db.addCollections({
                humanx: {
                    schema
                }
            });
            const collection = collections.humanx;

            // insert a document
            await collection.insert({
                passportId: 'foobar',
                firstName: 'Bob',
                lastName: 'Kelso',
                age: 56,
                score: undefined
            });
            const myDocument = await collection
                .findOne()
                .where('firstName')
                .eq('Bob')
                .exec();
            assert.strictEqual(myDocument.score, 100);
            db.close();
        });
        it('#939 creating a collection mutates the given parameters-object', async () => {
            const schema = {
                version: 0,
                primaryKey: 'passportId',
                type: 'object',
                properties: {
                    passportId: {
                        type: 'string',
                        maxLength: 100
                    },
                    weight: {
                        type: 'number',
                        default: 0
                    }
                }
            };
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });

            const collectionParams = {
                schema,
                methods: {
                    foo() {
                        return 'bar';
                    }
                },
                statics: {
                    foo2() {
                        return 'bar2';
                    }
                }
            };
            const cloned = clone(collectionParams);
            await db.addCollections({
                humans: collectionParams
            });
            assert.deepStrictEqual(Object.keys(cloned), Object.keys(collectionParams));
            assert.deepStrictEqual(cloned, collectionParams);

            await db.close();

            // recreating with the same params-object should work
            const db2 = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
            });
            await db2.addCollections({
                humans: collectionParams
            });
            assert.deepStrictEqual(cloned, collectionParams);

            db2.close();
        });
        it('#3661 .findByIds.$() fires too often', async () => {
            const collection = await humansCollection.create(0);

            //  Record subscription
            const emitted: Map<string, RxDocumentData<HumanDocumentType>>[] = [];

            function createObject(id: string): RxDocumentData<HumanDocumentType> {
                const ret: RxDocumentData<HumanDocumentType> = Object.assign(
                    schemaObjects.humanData(),
                    {
                        passportId: id,
                        _deleted: false,
                        _attachments: {},
                        _meta: {
                            lwt: now()
                        },
                        _rev: '1-51b2fae5721cc4d3cf7392f19e6cc118'
                    }
                );
                return ret;
            }

            const matchingIds = ['a', 'b', 'c', 'd'];

            const sub = collection.findByIds(matchingIds).$.subscribe(data => {

                const m = new Map();
                Array
                    .from(data.entries())
                    .forEach(([id, doc]) => {
                        m.set(id, doc.toJSON(true));
                    });
                emitted.push(m);
            });

            //  test we have a map and no error
            await AsyncTestUtil.waitUntil(() => emitted.length > 0);
            await AsyncTestUtil.wait(100);

            /**
             * Should have emitted exactly once with an empty map
             * because we have no document at all in the storage.
             */
            assert.strictEqual(emitted.length, 1);

            /**
             * Non-existing documents should not be in the map at all
             * (also not with undefined value)
             */
            assert.strictEqual(emitted[0].size, 0);


            //  Simulate a write from a primitive replication
            await collection.storageInstance.bulkWrite(
                matchingIds
                    .map(id => {
                        const saveMe = createObject(id);
                        return {
                            document: saveMe
                        };
                    }),
                'collection-test'
            );

            // Now we should have more updates and at some point all documents
            // are in the result set.
            await AsyncTestUtil.waitUntil(() => lastOfArray(emitted)?.size === matchingIds.length);

            // wait a bit more
            await AsyncTestUtil.wait(isFastMode() ? 50 : 150);
            assert.strictEqual(lastOfArray(emitted)?.size, matchingIds.length);


            /**
             * Each emitted result must have a different result set
             * because findByIds.$ must only emit when data has actually changed.
             * We cannot just count the updates.length here because some RxStorage implementations
             * might return multiple RxChangeEventBulks for a single bulkWrite() operation
             * or do additional writes. So we have to check for the revisions+docId strings.
             */
            const resultIds = new Set<string>();
            emitted.forEach(oneResult => {
                let resultId = '';
                Array.from(oneResult.entries()).forEach(([docId, docData]) => {
                    resultId += docId + '|' + docData._rev + '-';
                });
                if (resultIds.has(resultId)) {
                    throw new Error('duplicate result ' + resultId);
                } else {
                    resultIds.add(resultId);
                }
            });

            // should have the same result set as running findByIds() once.
            const singleQueryDocs = await collection.findByIds(matchingIds).exec();

            const lastEmit = lastOfArray(emitted) as Map<string, RxDocumentData<HumanDocumentType>>;
            const singleResultPlain = matchingIds.map(id => getFromMapOrThrow(singleQueryDocs, id).toJSON(true));
            const observedResultPlain = matchingIds.map(id => getFromMapOrThrow(lastEmit, id));
            assert.deepStrictEqual(singleResultPlain, observedResultPlain);

            //  And contains the right data
            assert.strictEqual(lastEmit.get('a')?.passportId, 'a');
            assert.strictEqual(lastEmit.get('b')?.passportId, 'b');
            assert.strictEqual(lastEmit.get('c')?.passportId, 'c');
            assert.strictEqual(lastEmit.get('d')?.passportId, 'd');

            //  Let's try to update something different that should be ignored
            const sizeBeforeRandomInserts = lastOfArray(emitted)?.size;
            await collection.storageInstance.bulkWrite(
                [
                    createObject('e'),
                    createObject('f'),
                    createObject('g'),
                    createObject('h')
                ].map(document => ({ document })),
                'collection-test'
            );

            //  Wait a bit to see if we catch anything
            await wait(isFastMode() ? 100 : 300);
            const sizeAfterRandomInserts = lastOfArray(emitted)?.size;

            //  Verify that the subscription has not been triggered and no error has been added
            assert.strictEqual(sizeBeforeRandomInserts, sizeAfterRandomInserts);
            assert(sizeBeforeRandomInserts !== undefined);

            // clean up afterwards
            sub.unsubscribe();
            collection.database.close();
        });
    });
});
