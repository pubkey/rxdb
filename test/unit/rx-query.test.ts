import assert from 'assert';
import AsyncTestUtil, { assertThrows, waitUntil } from 'async-test-util';
import config from './config.ts';
import clone from 'clone';

import {
    schemaObjects,
    schemas,
    humansCollection,
    isNode,
    isFastMode,
    HumanDocumentType
} from '../../plugins/test-utils/index.mjs';

import {
    isRxQuery,
    createRxDatabase,
    RxCollection,
    RxQuery,
    RxJsonSchema,
    RxError,
    MangoQuery,
    MangoQueryNoLimit,
    promiseWait,
    randomToken,
    ensureNotFalsy,
    deepFreeze,
    addRxPlugin,
    randomDelayStorage,
    deepEqual
} from '../../plugins/core/index.mjs';
import { RxDBUpdatePlugin } from '../../plugins/update/index.mjs';
addRxPlugin(RxDBUpdatePlugin);
import { RxDBQueryBuilderPlugin } from '../../plugins/query-builder/index.mjs';
addRxPlugin(RxDBQueryBuilderPlugin);

import { firstValueFrom } from 'rxjs';
import { wrappedValidateAjvStorage } from '../../plugins/validate-ajv/index.mjs';
import { getRxStorageMemory } from '../../plugins/storage-memory/index.mjs';

describe('rx-query.test.ts', () => {
    describe('.constructor', () => {
        it('should throw dev-mode error on wrong query object', async () => {
            const col = await humansCollection.create(0);

            await AsyncTestUtil.assertThrows(
                () => col.find({ foo: 'bar' } as any),
                'RxTypeError',
                'no valid query params'
            );

            col.database.close();
        });
        it('should throw error when custom index not in schema indexes', async () => {
            const col = await humansCollection.create(0);
            await AsyncTestUtil.assertThrows(
                () => col.find({
                    selector: {},
                    index: ['f', 'o', 'b', 'a', 'r']
                }).getPreparedQuery(),
                'RxError',
                'not in schem'
            );
            col.database.close();
        });
        it('should NOT throw error when custom index is in schema indexes', async () => {
            const col = await humansCollection.createAgeIndex(0);
            col.find({
                selector: {},
                index: ['age']
            }).getPreparedQuery();
            col.database.close();
        });
    });
    describe('.toJSON()', () => {
        it('should produce the correct selector-object', async () => {
            const col = await humansCollection.create(0);
            const q = col.find()
                .where('firstName').ne('Alice')
                .where('age').gt(18).lt(67)
                .limit(10)
                .sort('-age');
            const queryObj = q.mangoQuery;
            assert.deepStrictEqual(queryObj, {
                selector: {
                    firstName: {
                        '$ne': 'Alice'
                    },
                    age: {
                        '$gt': 18,
                        '$lt': 67
                    }
                },
                sort: [{
                    age: 'desc'
                }],
                limit: 10
            });
            col.database.close();
        });
    });
    describe('.toString()', () => {
        it('should get a valid string-representation', async () => {
            const col = await humansCollection.create(0);
            const q = col.find()
                .where('firstName').ne('Alice')
                .where('age').gt(18).lt(67)
                .limit(10)
                .sort('-age');
            const str = q.toString();
            const mustString = '{"op":"find","other":{"queryBuilderPath":"age"},"query":{"limit":10,"selector":{"age":{"$gt":18,"$lt":67},"firstName":{"$ne":"Alice"}},"skip":0,"sort":[{"age":"desc"},{"passportId":"asc"}]},"sort":[{"age":"desc"}]}';
            assert.strictEqual(str, mustString);
            const str2 = q.toString();
            assert.strictEqual(str2, mustString);

            col.database.close();
        });
        it('should get a valid string-representation with two sort params', async () => {
            const col = await humansCollection.createAgeIndex();
            const q = col.find().sort({
                passportId: 'desc', age: 'desc'
            });
            const str = q.toString();
            const mustString = '{"op":"find","other":{},"query":{"selector":{},"skip":0,"sort":[{"passportId":"desc"},{"age":"desc"}]},"sort":[{"passportId":"desc"},{"age":"desc"}]}';
            assert.strictEqual(str, mustString);
            const str2 = q.toString();
            assert.strictEqual(str2, mustString);

            col.database.close();
        });
        it('ISSUE #190: should contain the regex', async () => {
            const col = await humansCollection.create(0);
            const queryWithoutRegex = col.find();
            const queryWithRegex = queryWithoutRegex.where('firstName').regex('foobar');
            const queryString = queryWithRegex.toString();

            assert.ok(queryString.includes('foobar'));
            col.database.close();
        });
        it('same queries should return the same string', async () => {
            const col1 = await humansCollection.create(0);
            const col2 = await humansCollection.create(0);

            const query1 = col1.find()
                .where('age').gt(10)
                .where('firstName').ne('foobar')
                .sort('passportId').toString();

            const query2 = col2.find()
                .where('age').gt(10)
                .where('firstName').ne('foobar')
                .sort('passportId').toString();

            assert.strictEqual(query1, query2);
            col1.database.close();
            col2.database.close();
        });
        it('same queries should return the same string even if on same collection', async () => {
            const col = await humansCollection.create(0);

            const query1 = col.find()
                .where('age').gt(10)
                .where('firstName').ne('foobar')
                .sort('passportId').toString();

            const query2 = col.find()
                .where('age').gt(10)
                .where('firstName').ne('foobar')
                .sort('passportId').toString();

            assert.strictEqual(query1, query2);
            col.database.close();
        });
    });
    describe('immutable', () => {
        it('should not be the same object (sort)', async () => {
            const col = await humansCollection.create(0);
            const q = col.find()
                .where('firstName').ne('Alice')
                .where('age').gt(18).lt(67)
                .limit(10)
                .sort('-age');
            const q2 = q.sort('firstName');
            assert.ok(isRxQuery(q2));
            assert.notStrictEqual(q, q2);
            col.database.close();
        });
        it('should not be the same object (where)', async () => {
            const col = await humansCollection.create(0);
            const q = col.find()
                .where('firstName').ne('Alice')
                .where('age').gt(18).lt(67)
                .limit(10)
                .sort('-age');
            const q2 = q.where('firstName').eq('foobar');
            assert.ok(isRxQuery(q2));
            assert.notStrictEqual(q, q2);
            assert.ok(q.id < q2.id);
            col.database.close();
        });
    });
    describe('QueryCache.js', () => {
        it('return the same object', async () => {
            const col = await humansCollection.create(0);
            const q = col.find()
                .where('firstName').ne('Alice')
                .where('age').gt(18).lt(67)
                .limit(10)
                .sort('-age');
            const q2 = col.find()
                .where('firstName').ne('Alice')
                .where('age').gt(18).lt(67)
                .limit(10)
                .sort('-age');

            assert.deepStrictEqual(q, q2);
            assert.strictEqual(q.id, q2.id);
            col.database.close();
        });
        it('should return the same object after exec', async () => {
            const col = await humansCollection.createPrimary(0);
            const docData = schemaObjects.simpleHumanData();
            await col.insert(docData);
            const query = col.findOne(docData.passportId);
            await query.exec();
            const query2 = col.findOne(docData.passportId);
            await query2.exec();
            assert.strictEqual(query.id, query2.id);
            col.database.close();
        });
        it('should have the correct amount of cached queries', async () => {
            const col = await humansCollection.create(0);
            const q3 = col.find()
                .where('firstName').ne('Bob');
            assert.ok(q3);
            const q = col.find()
                .where('firstName').ne('Alice');
            assert.ok(q);
            const q2 = col.find()
                .where('firstName').ne('Bob');
            assert.ok(q2);
            assert.strictEqual(col._queryCache._map.size, 4);
            col.database.close();
        });
        it('return another object', async () => {
            const col = await humansCollection.create(0);
            const q = col.find()
                .where('firstName').ne('Alice')
                .where('age').gt(18).lt(67)
                .limit(10)
                .sort('-age');
            const q2 = col.find()
                .where('firstName').ne('foobar')
                .where('age').gt(18).lt(67)
                .limit(10)
                .sort('-age');

            assert.notStrictEqual(q, q2);
            assert.notStrictEqual(q.id, q2.id);
            col.database.close();
        });
        it('ISSUE: ensure its the same query', async () => {
            const col = await humansCollection.create(0);

            const query1 = col.find()
                .where('age').gt(10)
                .where('firstName').ne('foobar')
                .sort('passportId');

            const query2 = col.find()
                .where('age').gt(10)
                .where('firstName').ne('foobar')
                .sort('passportId');

            assert.ok(query1 === query2);
            col.database.close();
        });

        it('should distinguish between different sort-orders', async () => {
            const col = await humansCollection.create(0);
            const q = col.find()
                .where('firstName').ne('Alice')
                .where('age').gt(18).lt(67)
                .limit(10)
                .sort('-age')
                .sort('firstName');
            const q2 = col.find()
                .where('firstName').ne('Alice')
                .where('age').gt(18).lt(67)
                .limit(10)
                .sort('firstName')
                .sort('-age');

            assert.notStrictEqual(q, q2);
            assert.notStrictEqual(q.id, q2.id);
            col.database.close();
        });
        it('should not change the results of a query when the given query object is mutated afterwards', async () => {
            const col = await humansCollection.createPrimary(0);
            type DocType = typeof col extends RxCollection<infer T> ? T : never;
            await col.bulkInsert(['doc-a', 'doc-b', 'doc-c', 'doc-d'].map((passportId, idx) => ({
                passportId,
                firstName: idx % 2 === 0 ? 'even' : 'odd',
                lastName: 'foobar',
                age: 20 + idx
            })));
            const ids = (docs: { passportId: string; }[]) => docs.map(d => d.passportId);

            // paging loop that reuses one query object
            const pagingQuery: MangoQuery<DocType> = {
                selector: {},
                sort: [{ passportId: 'asc' }],
                skip: 0,
                limit: 2
            };
            const pages = [0, 1].map(page => {
                pagingQuery.skip = page * 2;
                return col.find(pagingQuery);
            });
            assert.deepStrictEqual(ids(await pages[0].exec()), ['doc-a', 'doc-b']);
            assert.deepStrictEqual(ids(await pages[1].exec()), ['doc-c', 'doc-d']);
            assert.deepStrictEqual(
                ids(await col.find({ selector: {}, sort: [{ passportId: 'asc' }], skip: 0, limit: 2 }).exec()),
                ['doc-a', 'doc-b']
            );

            // live query where the object gets another selector
            const liveQuery: MangoQuery<DocType> = {
                selector: { firstName: 'even' },
                sort: [{ passportId: 'asc' }]
            };
            const emitted: string[][] = [];
            const sub = col.find(liveQuery).$.subscribe(docs => emitted.push(ids(docs)));
            liveQuery.selector = { firstName: 'odd' };
            await waitUntil(() => emitted.length === 1);
            await col.insert({ passportId: 'doc-e', firstName: 'odd', lastName: 'foobar', age: 30 });
            await col.insert({ passportId: 'doc-f', firstName: 'even', lastName: 'foobar', age: 31 });
            await waitUntil(() => emitted.length === 2);
            sub.unsubscribe();
            assert.deepStrictEqual(emitted, [['doc-a', 'doc-c'], ['doc-a', 'doc-c', 'doc-f']]);

            // query by primary key, object changed after the first exec()
            const byIdQuery: MangoQuery<DocType> = { selector: { passportId: { $in: ['doc-a'] } } };
            assert.deepStrictEqual(ids(await col.find(byIdQuery).exec()), ['doc-a']);
            byIdQuery.selector = { passportId: { $in: ['doc-b', 'doc-c'] } };
            assert.deepStrictEqual(ids(await col.find(byIdQuery).exec()), ['doc-b', 'doc-c']);
            await col.findOne('doc-a').patch({ age: 50 });
            assert.deepStrictEqual(
                ids(await col.find({ selector: { passportId: { $in: ['doc-a'] } } }).exec()),
                ['doc-a']
            );

            // array inside of the selector changed before the first exec()
            const idList = ['doc-d'];
            const idListQuery = col.find({ selector: { passportId: { $in: idList } } });
            idList.push('doc-b');
            assert.deepStrictEqual(ids(await idListQuery.exec()), ['doc-d']);
            assert.deepStrictEqual(
                ids(await col.find({ selector: { passportId: { $in: ['doc-d'] } } }).exec()),
                ['doc-d']
            );

            // findOne() with a reused object
            const findOneQuery: MangoQueryNoLimit<DocType> = { selector: { passportId: 'doc-a' } };
            const findOne = col.findOne(findOneQuery);
            ensureNotFalsy(findOneQuery.selector).passportId = 'doc-b';
            assert.strictEqual(ensureNotFalsy(await findOne.exec()).passportId, 'doc-a');

            col.database.close();
        });
    });
    describe('result caching', () => {
        /**
         * The object stored in the query cache should be
         * exact the same as the object used in a document data.
         * This ensures that we do not use double the memory
         * by storing the data multiple times.
         */
        it('should reuse the cached result object in the document', async () => {
            const col = await humansCollection.create(1);
            const query = col.find({
                selector: {
                    firstName: {
                        $ne: 'foobar'
                    }
                }
            });
            const docs = await query.exec();
            const doc = docs[0];
            if (!doc) {
                throw new Error('doc missing');
            }

            const docDataObject = doc._data;
            const inQueryCacheObject = ensureNotFalsy(query._result).docsData[0];

            assert.ok(
                docDataObject === inQueryCacheObject
            );

            col.database.close();
        });
    });
    describe('.doesDocMatchQuery()', () => {
        it('should match', async () => {
            const col = await humansCollection.create(0);
            const q = col.find().where('firstName').ne('foobar');
            const docData = schemaObjects.humanData();
            assert.ok(q.doesDocumentDataMatch(docData));
            col.database.close();
        });
        it('should not match', async () => {
            const col = await humansCollection.create(0);
            const q = col.find().where('firstName').ne('foobar');
            const docData = schemaObjects.humanData();
            docData.firstName = 'foobar';
            assert.strictEqual(false, q.doesDocumentDataMatch(docData));
            col.database.close();
        });
        it('should match ($gt)', async () => {
            const col = await humansCollection.create(0);
            const q = col.find().where('age').gt(1);
            const docData = schemaObjects.humanData();
            docData.age = 5;
            assert.ok(q.doesDocumentDataMatch(docData));
            col.database.close();
        });
        it('should not match ($gt)', async () => {
            const col = await humansCollection.create(0);
            const q = col.find().where('age').gt(100);
            const docData = schemaObjects.humanData();
            docData.age = 5;
            assert.strictEqual(false, q.doesDocumentDataMatch(docData));
            col.database.close();
        });
        it('BUG: this should match', async () => {
            const col = await humansCollection.create(0);
            const q = col.find();

            const docData = {
                passportId: 'foobar',
                color: 'green',
                hp: 100,
                maxHP: 767,
                name: 'asdfsadf',
                _rev: '1-971bfd0b8749eb33b6aae7f6c0dc2cd4'
            };

            assert.strictEqual(true, q.doesDocumentDataMatch(docData));
            col.database.close();
        });
    });
    describe('.exec()', () => {
        it('reusing exec should not make a execOverDatabase', async () => {
            const col = await humansCollection.create(2);
            const q = col.find().where('passportId').ne('Alice');


            let results = await q.exec();
            assert.strictEqual(results.length, 2);
            assert.strictEqual(q._execOverDatabaseCount, 1);

            await promiseWait(5);
            results = await q.exec();
            assert.strictEqual(results.length, 2);
            assert.strictEqual(q._execOverDatabaseCount, 1);

            col.database.close();
        });
        it('should execOverDatabase when still subscribed and changeEvent comes in', async () => {
            const col = await humansCollection.create(0);

            await col.bulkInsert([
                schemaObjects.humanData('aaa'),
                schemaObjects.humanData('bbb')
            ]);


            /**
             * This query can never handled by event-reduce
             * because we later insert a new document at the bottom
             */
            const query = col.find({
                selector: {},
                sort: [{ passportId: 'desc' }],
                limit: 1
            });

            const fired: any[] = [];
            const sub1 = query.$.subscribe(res => {
                fired.push(res);
            });
            await AsyncTestUtil.waitUntil(() => fired.length === 1, 1000);

            assert.strictEqual(query._execOverDatabaseCount, 1);
            assert.strictEqual(query._latestChangeEvent, 2);

            const addObj = schemaObjects.humanData('zzz');
            await col.insert(addObj);
            assert.strictEqual(query.collection._changeEventBuffer.getCounter(), 3);

            await AsyncTestUtil.waitUntil(() => query._latestChangeEvent === 3, 1000);
            assert.strictEqual(query._latestChangeEvent, 3);

            await AsyncTestUtil.waitUntil(() => {
                return fired.length === 2;
            }, 1000);
            assert.strictEqual(fired[1].pop().passportId, addObj.passportId);
            sub1.unsubscribe();
            col.database.close();
        });
        it('reusing exec should execOverDatabase when change happened that cannot be optimized', async () => {
            const col = await humansCollection.create(0);
            const doc1 = schemaObjects.humanData('0-aaaaaaaaaaaaaaaaaaaaaaaaaaa');
            const doc2 = schemaObjects.humanData('2-aaaaaaaaaaaaaaaaaaaaaaaaaaa');
            await col.bulkInsert([doc1, doc2]);

            // it is assumed that this query can never handled by event-reduce
            const q = col.find()
                .where('firstName').ne('AliceFoobar')
                .sort('passportId')
                .skip(1);

            let results = await q.exec();
            assert.strictEqual(results.length, 1);
            assert.strictEqual(q._execOverDatabaseCount, 1);
            assert.strictEqual(q._latestChangeEvent, 2);

            const addDoc = schemaObjects.humanData();

            // set _id to first value to force a re-exec-over database
            addDoc.passportId = '1-aaaaaaaaaaaaaaaaaaaaaaaaaaa';
            addDoc.firstName = 'NotAliceFoobar';

            await col.insert(addDoc);
            assert.strictEqual(q.collection._changeEventBuffer.getCounter(), 3);

            assert.strictEqual(q._latestChangeEvent, 2);

            await promiseWait(1);
            results = await q.exec();
            assert.strictEqual(results.length, 2);
            assert.strictEqual(q._execOverDatabaseCount, 2);

            col.database.close();
        });
        it('querying fast should still return the same RxDocument', async () => {
            if (
                !isNode
            ) {
                return;
            }
            // use a 'slow' adapter because memory might be to fast
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
            });
            const cols = await db.addCollections({
                humans: {
                    schema: schemas.human
                }
            });
            const c = cols.humans;
            await c.insert(schemaObjects.humanData());

            const query1 = c.findOne().where('age').gt(0);
            const query2 = c.findOne().where('age').gt(1);
            const docs = await Promise.all([
                query1.exec(),
                query2.exec()
            ]);
            assert.ok(docs[0] === docs[1]);

            db.close();
        });
        it('querying after insert should always return the correct amount', async () => {
            const col = await humansCollection.create(0);

            const amount = isFastMode() ? 10 : 50;
            const query = col.find({
                selector: {
                    age: {
                        $gt: 1
                    }
                }
            });
            let inserted = 0;
            while (inserted < amount) {
                const docData = schemaObjects.humanData();
                docData.age = 10;
                await col.insert(docData);
                inserted = inserted + 1;
                const results = await query.exec();
                assert.strictEqual(results.length, inserted);
            }

            col.database.close();
        });
        it('should not make more requests then needed', async () => {
            const col = await humansCollection.createPrimary(0);
            const docData = schemaObjects.simpleHumanData();
            const otherData = () => {
                const data = clone(docData);
                data.firstName = AsyncTestUtil.randomString();
                return data;
            };
            await col.insert(docData);

            const emitted = [];
            const query = col.findOne(docData.passportId);
            query.$.subscribe((data: any) => emitted.push(data.toJSON()));

            await AsyncTestUtil.waitUntil(() => emitted.length === 1);
            assert.strictEqual(query._execOverDatabaseCount, 1);

            const doc = await query.exec();
            assert.ok(doc);
            assert.strictEqual(query._execOverDatabaseCount, 1);

            await col.upsert(otherData());
            await AsyncTestUtil.waitUntil(() => emitted.length === 2);
            assert.strictEqual(query._execOverDatabaseCount, 1);

            await col.incrementalUpsert(otherData());
            await AsyncTestUtil.waitUntil(() => emitted.length === 3);
            assert.strictEqual(query._execOverDatabaseCount, 1);

            await Promise.all(
                new Array(2)
                    .fill(0)
                    .map(() => otherData())
                    .map(data => col.incrementalUpsert(data))
            );
            await AsyncTestUtil.waitUntil(() => emitted.length === 5);
            assert.strictEqual(query._execOverDatabaseCount, 1);

            await Promise.all(
                new Array(10)
                    .fill(0)
                    .map(() => otherData())
                    .map(data => col.incrementalUpsert(data))
            );
            await AsyncTestUtil.waitUntil(() => emitted.length === 15);
            assert.strictEqual(query._execOverDatabaseCount, 1);

            col.database.close();
        });
        it('should not make more requests then needed on incremental upsert', async () => {
            const col = await humansCollection.createPrimary(0);
            const docData = schemaObjects.simpleHumanData();
            let count = 0;
            const otherData = () => {
                const data = clone(docData);
                data.firstName = '' + count;
                count++;
                return data;
            };

            const emitted = [];
            const query = col.findOne(docData.passportId);
            query.$.subscribe(doc => {
                if (!doc) emitted.push(null);
                else emitted.push(doc.toJSON());
            });

            await Promise.all(
                new Array(10)
                    .fill(0)
                    .map(() => otherData())
                    .map(data => col.incrementalUpsert(data))
            );

            assert.strictEqual(query._execOverDatabaseCount, 1);
            col.database.close();
        });
        it('exec from other database-instance', async () => {
            if (!config.storage.hasPersistence) {
                return;
            }
            const dbName = randomToken(10);
            const schema = schemas.averageSchema();
            const db = await createRxDatabase({
                name: dbName,
                eventReduce: true,
                storage: config.storage.getStorage(),
            });
            const cols = await db.addCollections({
                human: {
                    schema
                }
            });
            const col = cols.human;

            await Promise.all(
                new Array(10)
                    .fill(0)
                    .map(() => schemaObjects.averageSchemaData())
                    .map(data => col.insert(data))
            );

            await db.close();

            const db2 = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
                eventReduce: true,
                ignoreDuplicate: true
            });
            const cols2 = await db2.addCollections({
                human: {
                    schema
                }
            });
            const col2 = cols2.human;

            const allDocs = await col2.find().exec();
            assert.strictEqual(allDocs.length, 10);

            db2.close();
        });
        describe('.$ when the collection gets closed', () => {
            type ObserveState = {
                emitted: number;
                completed: number;
                errors: any[];
            };
            function observeQueries(c: RxCollection<HumanDocumentType>) {
                const queries: RxQuery<HumanDocumentType, any>[] = [
                    c.find(),
                    c.findOne(),
                    c.count()
                ];
                const states: ObserveState[] = queries.map(query => {
                    const state: ObserveState = {
                        emitted: 0,
                        completed: 0,
                        errors: []
                    };
                    query.$.subscribe({
                        next: () => state.emitted++,
                        error: err => state.errors.push(err),
                        complete: () => state.completed++
                    });
                    return state;
                });
                return { queries, states };
            }
            function assertCompletedWithoutError(states: ObserveState[]) {
                states.forEach(state => {
                    assert.deepStrictEqual(state.errors, []);
                    assert.strictEqual(state.completed, 1);
                });
            }

            const closeFunctions: {
                [name: string]: (c: RxCollection<HumanDocumentType>) => Promise<any>;
            } = {
                'collection.close()': c => c.close(),
                'database.close()': c => c.database.close(),
                'collection.remove()': c => c.remove(),
                'database.remove()': c => c.database.remove()
            };
            Object.entries(closeFunctions).forEach(([name, closeFunction]) => {
                it('find().$, findOne().$ and count().$ must complete on ' + name, async () => {
                    const c = await humansCollection.create(2);
                    const { queries, states } = observeQueries(c);
                    await waitUntil(() => states.every(state => state.emitted === 1));

                    await closeFunction(c);
                    assertCompletedWithoutError(states);

                    // a subscription that is made after the close, completes directly.
                    const lateStates: ObserveState[] = queries.map(query => {
                        const state: ObserveState = {
                            emitted: 0,
                            completed: 0,
                            errors: []
                        };
                        query.$.subscribe({
                            next: () => state.emitted++,
                            error: err => state.errors.push(err),
                            complete: () => state.completed++
                        });
                        return state;
                    });
                    await promiseWait(50);
                    assertCompletedWithoutError(lateStates);
                    lateStates.forEach(state => assert.strictEqual(state.emitted, 0));

                    // nothing is emitted after the close.
                    states.forEach(state => assert.strictEqual(state.emitted, 1));

                    await c.database.close();
                });
            });
            it('closing directly after a write must complete the observables without an error', async () => {
                const closeNames = ['collection.close()', 'database.close()'];
                for (const name of closeNames) {
                    const c = await humansCollection.create(2);
                    const { states } = observeQueries(c);

                    /**
                     * The write is not awaited, so the queries
                     * are still running when the close starts.
                     */
                    const writePromise = c.insert(schemaObjects.humanData()).catch(() => { });
                    await closeFunctions[name](c);
                    await writePromise;

                    assertCompletedWithoutError(states);
                    const emittedAtClose = states.map(state => state.emitted);
                    await promiseWait(100);
                    assertCompletedWithoutError(states);
                    assert.deepStrictEqual(states.map(state => state.emitted), emittedAtClose);

                    await c.database.close();
                }
            });
        });
        it('exec(true) should throw if missing', async () => {
            const c = await humansCollection.create(0);

            await AsyncTestUtil.assertThrows(
                () => c.findOne().exec(true),
                'RxError',
                'throwIfMissing'
            );

            c.database.close();
        });
        it('exec(true) should throw used with non-findOne', async () => {
            const c = await humansCollection.create(0);
            await AsyncTestUtil.assertThrows(
                () => c.find().exec(true),
                'RxError',
                'findOne'
            );
            c.database.close();
        });

        /**
         * Helper to track storageInstance.query() calls.
         * Returns a callback that increments counter.
         */
        function setupQueryTracking(storageInstance: any) {
            let queryCalls = 0;
            const queryBefore = storageInstance.query.bind(storageInstance);
            storageInstance.query = function (preparedQuery: any) {
                queryCalls = queryCalls + 1;
                return queryBefore(preparedQuery);
            };
            return {
                queryCalls: () => queryCalls,
                reset: () => {
                    queryCalls = 0;
                }
            };
        }

        it('isFindOneByIdQuery(): .findOne(documentId) should use RxStorage().findDocumentsById() instead of RxStorage().query()', async () => {
            const c = await humansCollection.create();
            const docData = schemaObjects.humanData();
            const docId = 'foobar';
            docData.passportId = docId;
            await c.insert(docData);

            // Track query calls
            const tracker = setupQueryTracking(c.storageInstance);

            // findOne(id) — should use the fast path (string id)
            const q1 = c.findOne(docId);
            assert.strictEqual(q1.isFindOneByIdQuery, docId);
            await q1.exec();

            // find({ selector: { passportId: docId }, limit: 1 }) — fast path (string id)
            const q2 = c.find({ selector: { passportId: docId }, limit: 1 });
            assert.strictEqual(q2.isFindOneByIdQuery, docId);
            await q2.exec();

            // find({ selector: { passportId: { $eq: docId } }, limit: 1 }) — fast path (string id)
            const q3 = c.find({ selector: { passportId: { $eq: docId } }, limit: 1 });
            assert.strictEqual(q3.isFindOneByIdQuery, docId);
            await q3.exec();

            // find({ selector: { passportId: { $eq: docId } } }) — fast path (string id), no limit needed for $eq
            const q4 = c.find({ selector: { passportId: { $eq: docId } } });
            assert.strictEqual(q4.isFindOneByIdQuery, docId);
            await q4.exec();

            // find with $in array — fast path (array of ids)
            const q5 = c.find({ selector: { passportId: { $in: [docId, 'foobar'] } } });
            assert.deepStrictEqual(q5.isFindOneByIdQuery, [docId, 'foobar']);
            await q5.exec();

            // find without primary key constraint — should NOT use the fast path
            const q6 = c.find({ selector: { firstName: 'Alice' } });
            assert.strictEqual(q6.isFindOneByIdQuery, false);

            assert.strictEqual(tracker.queryCalls(), 0);
            c.database.close();
        });
        it('isFindOneByIdQuery(): additional operators alongside $in/$eq on primary key are applied via queryMatcher', async () => {
            const c = await humansCollection.create(0);
            const docs = [
                schemaObjects.humanData('aa'),
                schemaObjects.humanData('bb'),
                schemaObjects.humanData('cc'),
            ];
            docs[0].firstName = 'Alice';
            docs[1].firstName = 'Alice';
            docs[2].firstName = 'Bob';
            await c.bulkInsert(docs);

            // Track query calls
            const tracker = setupQueryTracking(c.storageInstance);

            // query with $in + additional operator on the primary key — still uses fast path
            const q1 = c.find({
                selector: {
                    passportId: {
                        $in: ['aa', 'bb', 'cc'],
                        $ne: 'bb'
                    }
                }
            });
            assert.deepStrictEqual(q1.isFindOneByIdQuery, ['aa', 'bb', 'cc']);
            const result = await q1.exec();
            // 'bb' should be excluded by the $ne operator via queryMatcher
            const ids = result.map(d => d.passportId).sort();
            assert.deepStrictEqual(ids, ['aa', 'cc']);

            // query with $eq + additional operator on the primary key — still uses fast path
            const q2 = c.find({
                selector: {
                    passportId: {
                        $eq: 'aa',
                        $ne: 'aa'
                    }
                }
            });
            assert.strictEqual(q2.isFindOneByIdQuery, 'aa');
            const result2 = await q2.exec();
            // 'aa' should be excluded by the $ne operator via queryMatcher
            assert.strictEqual(result2.length, 0);

            // No additional storage.query() calls should have been made (still using findDocumentsById fast path)
            assert.strictEqual(tracker.queryCalls(), 0);

            // A query without primary key must flow through to storage.query()
            const q3 = c.find({ selector: { firstName: 'Alice' } });
            assert.strictEqual(q3.isFindOneByIdQuery, false);
            tracker.reset();
            await q3.exec();
            assert.ok(tracker.queryCalls() >= 1);

            c.database.close();
        });
        it('isFindOneByIdQuery(): other selectors alongside primary key $in/$eq are applied via queryMatcher', async () => {
            const c = await humansCollection.create(0);
            const docs = [
                schemaObjects.humanData('aa'),
                schemaObjects.humanData('bb'),
                schemaObjects.humanData('cc'),
            ];
            docs[0].firstName = 'Alice';
            docs[0].age = 25;
            docs[1].firstName = 'Alice';
            docs[1].age = 30;
            docs[2].firstName = 'Bob';
            docs[2].age = 35;
            await c.bulkInsert(docs);

            // Track query calls
            const tracker = setupQueryTracking(c.storageInstance);

            // query with primary key $in + other selector — still uses fast path but filters via queryMatcher
            const q1 = c.find({
                selector: {
                    passportId: {
                        $in: ['aa', 'bb', 'cc']
                    },
                    age: {
                        $gt: 28
                    }
                }
            });
            assert.deepStrictEqual(q1.isFindOneByIdQuery, ['aa', 'bb', 'cc']);
            const result = await q1.exec();
            // only 'bb' (age 30) and 'cc' (age 35) should be returned
            const ids = result.map(d => d.passportId).sort();
            assert.deepStrictEqual(ids, ['bb', 'cc']);

            // query with primary key $eq + other selector — still uses fast path but filters via queryMatcher
            const q2 = c.find({
                selector: {
                    passportId: 'aa',
                    firstName: 'Alice'
                }
            });
            assert.strictEqual(q2.isFindOneByIdQuery, 'aa');
            const result2 = await q2.exec();
            // 'aa' should match all conditions
            assert.strictEqual(result2.length, 1);
            assert.strictEqual(result2[0].passportId, 'aa');

            // No additional storage.query() calls should have been made (still using findDocumentsById fast path)
            assert.strictEqual(tracker.queryCalls(), 0);

            c.database.close();
        });
        it('isFindOneByIdQuery(): query without primary key constraint must use storage.query()', async () => {
            const c = await humansCollection.create(0);
            const docs = [
                schemaObjects.humanData('aa'),
                schemaObjects.humanData('bb'),
                schemaObjects.humanData('cc'),
            ];
            docs[0].firstName = 'Alice';
            docs[0].age = 25;
            docs[1].firstName = 'Alice';
            docs[1].age = 30;
            docs[2].firstName = 'Bob';
            docs[2].age = 35;
            await c.bulkInsert(docs);

            // Track query calls
            const tracker = setupQueryTracking(c.storageInstance);

            // query without primary key — must use storage.query()
            const q1 = c.find({
                selector: {
                    firstName: 'Alice',
                    age: { $gt: 28 }
                }
            });
            assert.strictEqual(q1.isFindOneByIdQuery, false);
            const result = await q1.exec();
            // should find 'bb' with age 30
            assert.strictEqual(result.length, 1);
            assert.strictEqual(result[0].passportId, 'bb');

            // storage.query() MUST have been called at least once
            assert.ok(tracker.queryCalls() >= 1);

            c.database.close();
        });
        it('isFindOneByIdQuery(): sort is applied correctly in the fast path', async () => {
            const c = await humansCollection.create(0);
            const docs = [
                schemaObjects.humanData('aa'),
                schemaObjects.humanData('bb'),
                schemaObjects.humanData('cc'),
            ];
            docs[0].age = 25;
            docs[1].age = 35;
            docs[2].age = 30;
            await c.bulkInsert(docs);

            // Track query calls
            const tracker = setupQueryTracking(c.storageInstance);

            // query with $in + sort — should use fast path and apply sort
            const q1 = c.find({
                selector: {
                    passportId: { $in: ['cc', 'aa', 'bb'] }
                },
                sort: [{ age: 'asc' }]
            });
            assert.deepStrictEqual(q1.isFindOneByIdQuery, ['cc', 'aa', 'bb']);
            const result = await q1.exec();
            // Should be sorted by age: aa(25), cc(30), bb(35)
            assert.strictEqual(result[0].passportId, 'aa');
            assert.strictEqual(result[1].passportId, 'cc');
            assert.strictEqual(result[2].passportId, 'bb');

            // No storage.query() calls should have been made
            assert.strictEqual(tracker.queryCalls(), 0);

            c.database.close();
        });
        it('isFindOneByIdQuery(): limit is applied correctly in the fast path', async () => {
            const c = await humansCollection.create(0);
            const docs = [
                schemaObjects.humanData('aa'),
                schemaObjects.humanData('bb'),
                schemaObjects.humanData('cc'),
            ];
            await c.bulkInsert(docs);

            // Track query calls
            const tracker = setupQueryTracking(c.storageInstance);

            // query with $in + limit — should use fast path and apply limit
            const q1 = c.find({
                selector: {
                    passportId: { $in: ['aa', 'bb', 'cc'] }
                },
                limit: 2
            });
            assert.deepStrictEqual(q1.isFindOneByIdQuery, ['aa', 'bb', 'cc']);
            const result = await q1.exec();
            // Should return at most 2 documents
            assert.strictEqual(result.length, 2);

            // No storage.query() calls should have been made
            assert.strictEqual(tracker.queryCalls(), 0);

            c.database.close();
        });
        it('isFindOneByIdQuery(): skip is applied correctly in the fast path', async () => {
            const c = await humansCollection.create(0);
            const docs = [
                schemaObjects.humanData('aa'),
                schemaObjects.humanData('bb'),
                schemaObjects.humanData('cc'),
            ];
            docs[0].age = 25;
            docs[1].age = 35;
            docs[2].age = 30;
            await c.bulkInsert(docs);

            // Track query calls
            const tracker = setupQueryTracking(c.storageInstance);

            // query with $in + skip + sort — should use fast path and apply skip after sort
            const q1 = c.find({
                selector: {
                    passportId: { $in: ['aa', 'bb', 'cc'] }
                },
                sort: [{ age: 'asc' }],
                skip: 1
            });
            assert.deepStrictEqual(q1.isFindOneByIdQuery, ['aa', 'bb', 'cc']);
            const result = await q1.exec();
            // Sorted by age asc: aa(25), cc(30), bb(35)
            // Skip 1: cc(30), bb(35)
            assert.strictEqual(result.length, 2);
            assert.strictEqual(result[0].passportId, 'cc');
            assert.strictEqual(result[1].passportId, 'bb');

            // No storage.query() calls should have been made
            assert.strictEqual(tracker.queryCalls(), 0);

            c.database.close();
        });
        it('isFindOneByIdQuery(): sort + skip + limit all applied correctly in the fast path', async () => {
            const c = await humansCollection.create(0);
            const docs = [
                schemaObjects.humanData('aa'),
                schemaObjects.humanData('bb'),
                schemaObjects.humanData('cc'),
                schemaObjects.humanData('dd'),
                schemaObjects.humanData('ee'),
            ];
            docs[0].age = 25;
            docs[1].age = 35;
            docs[2].age = 30;
            docs[3].age = 20;
            docs[4].age = 40;
            await c.bulkInsert(docs);

            // Track query calls
            const tracker = setupQueryTracking(c.storageInstance);

            // query with $in + sort + skip + limit
            const q1 = c.find({
                selector: {
                    passportId: { $in: ['aa', 'bb', 'cc', 'dd', 'ee'] }
                },
                sort: [{ age: 'asc' }],
                skip: 1,
                limit: 2
            });
            assert.deepStrictEqual(q1.isFindOneByIdQuery, ['aa', 'bb', 'cc', 'dd', 'ee']);
            const result = await q1.exec();
            // Sorted by age: dd(20), aa(25), cc(30), bb(35), ee(40)
            // Skip 1: aa(25), cc(30), bb(35), ee(40)
            // Limit 2: aa(25), cc(30)
            assert.strictEqual(result.length, 2);
            assert.strictEqual(result[0].passportId, 'aa');
            assert.strictEqual(result[0].age, 25);
            assert.strictEqual(result[1].passportId, 'cc');
            assert.strictEqual(result[1].age, 30);

            // No storage.query() calls should have been made (fast path used)
            assert.strictEqual(tracker.queryCalls(), 0);

            c.database.close();
        });
        it('isFindOneByIdQuery(): sort + skip + limit results are consistent with expectations', async () => {
            const c = await humansCollection.create(0);
            const docs = [
                schemaObjects.humanData('aa'),
                schemaObjects.humanData('bb'),
                schemaObjects.humanData('cc'),
                schemaObjects.humanData('dd'),
            ];
            docs[0].age = 25;
            docs[1].age = 35;
            docs[2].age = 30;
            docs[3].age = 20;
            await c.bulkInsert(docs);

            // Track query calls
            const tracker = setupQueryTracking(c.storageInstance);

            // Query using the fast path with operator filtering + sort + skip + limit
            const q1 = c.find({
                selector: {
                    passportId: { $in: ['aa', 'bb', 'cc', 'dd'] },
                    age: { $gt: 22 }
                },
                sort: [{ age: 'desc' }],
                skip: 1,
                limit: 1
            });
            const result = await q1.exec();

            // Sorted descending by age: bb(35), cc(30), aa(25), skip 1 = cc(30) and aa(25), limit 1 = cc(30)
            // With $gt: 22 filter, we have: bb(35), cc(30), aa(25) -> skip 1 -> cc(30), aa(25) -> limit 1 -> cc(30)
            assert.strictEqual(result.length, 1);
            assert.strictEqual(result[0].passportId, 'cc');
            assert.strictEqual(result[0].age, 30);

            // No storage.query() calls should have been made (fast path used)
            assert.strictEqual(tracker.queryCalls(), 0);

            c.database.close();
        });
        it('isFindOneByIdQuery(): find with primary key + skip + limit 1 respects skip order', async () => {
            const c = await humansCollection.create(0);
            const docs = [
                schemaObjects.humanData('aa'),
                schemaObjects.humanData('bb'),
                schemaObjects.humanData('cc'),
            ];
            docs[0].age = 25;
            docs[1].age = 35;
            docs[2].age = 30;
            await c.bulkInsert(docs);

            // Track query calls
            const tracker = setupQueryTracking(c.storageInstance);

            // find with primary key $in + skip + sort + limit - simulates findOne with skip
            // (user might do this and expect it to work like storageInstance.query)
            const q1 = c.find({
                selector: {
                    passportId: { $in: ['aa', 'bb', 'cc'] }
                },
                sort: [{ age: 'asc' }],
                skip: 1,
                limit: 1
            });
            assert.deepStrictEqual(q1.isFindOneByIdQuery, ['aa', 'bb', 'cc']);
            const result = await q1.exec();
            // Sorted by age asc: aa(25), cc(30), bb(35)
            // Skip 1: cc(30), bb(35)
            // Limit 1: cc(30)
            assert.strictEqual(result.length, 1);
            assert.strictEqual(result[0].passportId, 'cc');
            assert.strictEqual(result[0].age, 30);

            // No storage.query() calls should have been made (fast path used)
            assert.strictEqual(tracker.queryCalls(), 0);

            c.database.close();
        });
        it('isFindOneByIdQuery(): find with primary key + sort + limit 1 (findOne behavior) returns first, after sort', async () => {
            const c = await humansCollection.create(0);
            const docs = [
                schemaObjects.humanData('aa'),
                schemaObjects.humanData('bb'),
                schemaObjects.humanData('cc'),
            ];
            docs[0].age = 25;
            docs[1].age = 35;
            docs[2].age = 30;
            await c.bulkInsert(docs);

            // Track query calls
            const tracker = setupQueryTracking(c.storageInstance);

            // find with primary key $in + sort + limit 1 (findOne behavior)
            // Should use fast path and respect sort order when returning first result
            const q1 = c.find({
                selector: {
                    passportId: { $in: ['cc', 'aa', 'bb'] }
                },
                sort: [{ age: 'asc' }],
                limit: 1
            });
            assert.deepStrictEqual(q1.isFindOneByIdQuery, ['cc', 'aa', 'bb']);
            const result = await q1.exec();
            // Sorted by age asc: aa(25), cc(30), bb(35) -> limit 1 = aa(25)
            assert.strictEqual(result.length, 1);
            assert.strictEqual(result[0].passportId, 'aa');
            assert.strictEqual(result[0].age, 25);

            // No storage.query() calls should have been made
            assert.strictEqual(tracker.queryCalls(), 0);

            c.database.close();
        });
        it('must use the limit of the query when the given query object gets another limit afterwards', async () => {
            const c = await humansCollection.create(5);
            const queryObj: MangoQuery<HumanDocumentType> = {
                selector: {},
                sort: [{ passportId: 'asc' }],
                limit: 2
            };
            const query = c.find(queryObj);
            queryObj.limit = 0;
            assert.strictEqual((await query.exec()).length, 2);

            // the result is updated by the event-reduce algorithm
            await c.insert(schemaObjects.humanData('!!!!-first'));
            const result = await query.exec();
            assert.strictEqual(result.length, 2);
            assert.strictEqual(result[0].passportId, '!!!!-first');

            c.database.close();
        });
        it('limit: 0 must return zero documents together with selector, sort, skip and index', async () => {
            const c = await humansCollection.create(5);
            const queries: MangoQuery<HumanDocumentType>[] = [
                { selector: { age: { $gte: 0 } }, limit: 0 },
                { selector: {}, sort: [{ age: 'desc' }], limit: 0 },
                { selector: {}, skip: 2, limit: 0 },
                { selector: {}, sort: [{ passportId: 'asc' }], skip: 1, limit: 0 },
                { selector: { firstName: { $gt: '' } }, index: ['firstName'], limit: 0 }
            ];
            for (const query of queries) {
                const result = await c.find(query).exec();
                assert.strictEqual(result.length, 0, JSON.stringify(query));
            }

            c.database.close();
        });
        it('limit: 0 must return zero documents when the query selects by primary key', async () => {
            const c = await humansCollection.create(0);
            await c.bulkInsert([
                schemaObjects.humanData('aa'),
                schemaObjects.humanData('bb'),
                schemaObjects.humanData('cc')
            ]);
            const queries: MangoQuery<HumanDocumentType>[] = [
                { selector: { passportId: 'aa' }, limit: 0 },
                { selector: { passportId: { $eq: 'aa' } }, limit: 0 },
                { selector: { passportId: { $in: ['aa', 'bb', 'cc'] } }, limit: 0 },
                { selector: { passportId: { $in: ['aa', 'bb', 'cc'] } }, sort: [{ passportId: 'desc' }], skip: 1, limit: 0 },
                { selector: { passportId: { $in: ['aa', 'bb'] }, age: { $gte: 0 } }, limit: 0 }
            ];
            for (const query of queries) {
                const result = await c.find(query).exec();
                assert.strictEqual(result.length, 0, JSON.stringify(query));
            }

            // the same queries without the limit return documents
            const withoutLimit = await c.find({ selector: { passportId: { $in: ['aa', 'bb', 'cc'] } } }).exec();
            assert.strictEqual(withoutLimit.length, 3);

            c.database.close();
        });
        it('a live query with limit: 0 must stay empty after writes', async () => {
            const c = await humansCollection.create(2);
            const emitted: string[][] = [];
            const emittedById: string[][] = [];
            const sub = c.find({
                selector: {},
                sort: [{ passportId: 'asc' }],
                limit: 0
            }).$.subscribe(docs => emitted.push(docs.map(d => d.passportId)));
            const subById = c.find({
                selector: { passportId: { $in: ['aa', 'bb'] } },
                limit: 0
            }).$.subscribe(docs => emittedById.push(docs.map(d => d.passportId)));
            await waitUntil(() => emitted.length === 1 && emittedById.length === 1);

            await c.insert(schemaObjects.humanData('aa'));
            const docB = await c.insert(schemaObjects.humanData('bb'));
            const patchedDocB = await docB.incrementalPatch({ age: 99 });
            await patchedDocB.remove();

            // a query without a limit is used to know that the writes have been handled
            const all = await c.find({ selector: { passportId: { $in: ['aa', 'bb'] } } }).exec();
            assert.deepStrictEqual(all.map(d => d.passportId), ['aa']);
            await promiseWait(50);

            assert.deepStrictEqual(emitted, [[]]);
            assert.deepStrictEqual(emittedById, [[]]);
            const resultById = await c.find({ selector: { passportId: 'aa' }, limit: 0 }).exec();
            assert.strictEqual(resultById.length, 0);

            sub.unsubscribe();
            subById.unsubscribe();
            c.database.close();
        });
        it('a negative limit must throw when the query is created', async () => {
            const c = await humansCollection.create(1);
            for (const limit of [-1, -5, -0.5, -Number.MAX_SAFE_INTEGER]) {
                await assertThrows(() => c.find({ selector: {}, limit }), 'RxError', 'QU23');
                await assertThrows(() => c.find({ selector: {}, sort: [{ age: 'asc' }], skip: 1, limit }), 'RxError', 'QU23');
                await assertThrows(() => c.find({ selector: { passportId: 'aa' }, limit }), 'RxError', 'QU23');
                await assertThrows(() => c.find({ selector: { passportId: { $in: ['aa', 'bb'] } }, limit }), 'RxError', 'QU23');
            }
            const error = await assertThrows(() => c.find({ selector: {}, limit: -1 }), 'RxError', 'QU23');
            assert.strictEqual((error as RxError).parameters.collection, c.name);

            // the collection still works
            const result = await c.find({ selector: {}, limit: 1 }).exec();
            assert.strictEqual(result.length, 1);

            c.database.close();
        });
        it('find({ limit: 0 }) must return an empty result set', async () => {
            const c = await humansCollection.create(3);

            // Sanity check: without a limit we get all three docs back.
            const all = await c.find().exec();
            assert.strictEqual(all.length, 3);

            const result = await c.find({
                selector: {},
                limit: 0
            }).exec();
            assert.strictEqual(
                result.length,
                0,
                'find({ limit: 0 }) must return zero documents, got ' + result.length
            );

            c.database.close();
        });

    });
    describe('updates to the result of the query', () => {
        describe('RxQuery.update()', () => {
            it('updates a value on a query', async () => {
                const c = await humansCollection.create(2);
                const query = c.find();
                const updateResult = await query.update({
                    $set: {
                        firstName: 'new first name'
                    }
                });
                assert.strictEqual(updateResult.length, 2);

                // the returned docs must the at the "latest" revision
                for (const doc of updateResult) {
                    const latest = doc.getLatest();
                    assert.ok(latest === doc, 'doc must be latest');
                    assert.strictEqual(doc.isInstanceOfRxDocument, true);
                }
                const docs = await query.exec();
                for (const doc of docs) {
                    assert.strictEqual(doc._data.firstName, 'new first name');
                    assert.strictEqual(doc.isInstanceOfRxDocument, true);
                }
                c.database.close();
            });
            it('$unset a value on a query', async () => {
                const c = await humansCollection.create(2);
                const query = c.find();
                await query.update({
                    $unset: {
                        age: ''
                    }
                });
                const docs = await query.exec();
                for (const doc of docs)
                    assert.strictEqual(doc._data.age, undefined);
                c.database.close();
            });
            it('dont crash when findOne with no result', async () => {
                const c = await humansCollection.create(2);
                const query = c.findOne().where('age').gt(1000000);
                const updateResult = await query.update({
                    $set: {
                        firstName: 'new first name'
                    }
                });
                assert.strictEqual(updateResult, null);
                const doc = await query.exec();
                assert.strictEqual(doc, null);
                c.database.close();
            });
            it('update and remove in one atomic write', async () => {
                const c = await humansCollection.create(2);
                const query = c.find().where('age').gt(-1);
                const updateResult = await query.update({
                    $set: {
                        firstName: 'aaa',
                        _deleted: true,
                    }
                });

                updateResult.forEach(d => {
                    assert.strictEqual(d.firstName, 'aaa');
                    assert.ok(d.deleted);
                });

                const docsAfter = await c.find().exec();
                assert.strictEqual(docsAfter.length, 0);

                c.database.close();
            });
        });
        describe('RxQuery.patch()', () => {
            it('updates a value on a query', async () => {
                const c = await humansCollection.create(2);
                const query = c.find();
                const updateResult = await query.patch({
                    firstName: 'new first name'
                });
                // the returned docs must the at the "latest" revision
                for (const doc of updateResult) {
                    const latest = doc.getLatest();
                    assert.ok(latest === doc, 'doc must be latest');
                    assert.strictEqual(doc.isInstanceOfRxDocument, true);
                }
                const docs = await query.exec();
                for (const doc of docs) {
                    assert.strictEqual(doc._data.firstName, 'new first name');
                    assert.strictEqual(doc.isInstanceOfRxDocument, true);
                }
                c.database.close();
            });
            it('dont crash when findOne with no result', async () => {
                const c = await humansCollection.create(2);
                const query = c.findOne().where('age').gt(1000000);
                await query.patch({
                    firstName: 'new first name'
                });
                const doc = await query.exec();
                assert.strictEqual(doc, null);
                c.database.close();
            });
        });
        describe('RxQuery.modify()', () => {
            it('updates a value on a query', async () => {
                const c = await humansCollection.create(2);
                const query = c.find();
                const updateResult = await query.modify(docData => {
                    docData.firstName = 'new first name';
                    return docData;
                });
                // the returned docs must the at the "latest" revision
                for (const doc of updateResult) {
                    const latest = doc.getLatest();
                    assert.ok(latest === doc, 'doc must be latest');
                    assert.strictEqual(doc.isInstanceOfRxDocument, true);
                }
                const docs = await query.exec();
                for (const doc of docs) {
                    assert.strictEqual(doc._data.firstName, 'new first name');
                    assert.strictEqual(doc.isInstanceOfRxDocument, true);
                }
                c.database.close();
            });
            it('unset a value on a query', async () => {
                const c = await humansCollection.create(2);
                const query = c.find();
                await query.modify(d => {
                    delete d.age;
                    return d;
                });
                const docs = await query.exec();
                for (const doc of docs) {
                    assert.strictEqual(doc._data.age, undefined);
                }
                c.database.close();
            });
        });
        describe('incremental functions', () => {
            it('.incrementalPatch()', async () => {
                const c = await humansCollection.create(2);
                const query = c.find();
                const updateResult = await query.incrementalPatch({
                    firstName: 'new first name'
                });
                // the returned docs must the at the "latest" revision
                for (const doc of updateResult) {
                    const latest = doc.getLatest();
                    assert.ok(latest === doc, 'doc must be latest');
                    assert.strictEqual(doc.isInstanceOfRxDocument, true);
                }
                const docs = await query.exec();
                for (const doc of docs) {
                    assert.strictEqual(doc._data.firstName, 'new first name');
                    assert.strictEqual(doc.isInstanceOfRxDocument, true);
                }
                c.database.close();
            });
            it('.incrementalModify()', async () => {
                const c = await humansCollection.create(2);
                const query = c.find();
                const updateResult = await query.incrementalModify(docData => {
                    docData.firstName = 'new first name';
                    return docData;
                });
                // the returned docs must the at the "latest" revision
                for (const doc of updateResult) {
                    const latest = doc.getLatest();
                    assert.ok(latest === doc, 'doc must be latest');
                    assert.strictEqual(doc.isInstanceOfRxDocument, true);
                }
                const docs = await query.exec();
                for (const doc of docs) {
                    assert.strictEqual(doc._data.firstName, 'new first name');
                    assert.strictEqual(doc.isInstanceOfRxDocument, true);
                }
                c.database.close();
            });
        });
        describe('count queries', () => {
            it('must throw QU21 in dev-mode on all update and remove functions', async () => {
                for (const documentAmount of [2, 0]) {
                    const c = await humansCollection.create(documentAmount);
                    const calls: (() => Promise<number>)[] = [
                        () => c.count().remove(),
                        () => c.count().incrementalRemove(),
                        () => c.count().patch({ firstName: 'foobar' }),
                        () => c.count().incrementalPatch({ firstName: 'foobar' }),
                        () => c.count().modify(docData => docData),
                        () => c.count().incrementalModify(docData => docData),
                        () => c.count().update({ $set: { firstName: 'foobar' } })
                    ];
                    for (const call of calls) {
                        await assertThrows(
                            () => call(),
                            'RxError',
                            'QU21'
                        );
                    }
                    assert.strictEqual(await c.count().exec(), documentAmount);
                    c.database.close();
                }
            });
        });
    });
    describe('issues', () => {
        new Array(isFastMode() ? 1 : 2)
            .fill(0).forEach((_v, runIdx) => {

                /**
                 * @link https://github.com/pubkey/rxdb/pull/7864
                 */
                it('query.$ emits after insert with async storage (run ' + runIdx + ')', async () => {
                    const memStorage = getRxStorageMemory();
                    /**
                     * Simulate a real async storage (Dexie/SQLite) where a
                     * read transaction started before a write commits does
                     * not see the written data. The write event has already
                     * been emitted and buffered in ChangeEventBuffer while
                     * queryCollection() awaits the slow query(). When
                     * queryCollection() calls getCounter(), processTasks()
                     * advances the counter past the event. _latestChangeEvent
                     * is set to this advanced counter. The next _ensureEqual
                     * (queued by the insert event) sees _isResultsInSync()
                     * return true and short-circuits. The subscriber never
                     * sees the inserted document.
                     *
                     * We achieve this by capturing the query result
                     * synchronously (before any concurrent write), then
                     * waiting (so a write+event can happen), then returning
                     * the stale captured result. The key: we capture BEFORE
                     * ensurePersistence runs for the concurrent write.
                     */
                    let pendingQueryResolve: ((result: any) => void) | null = null;
                    let stallFirstHumansQuery = true;
                    const staleQueryStorage = Object.assign({}, memStorage, {
                        name: 'stale-query-' + memStorage.name,
                        async createStorageInstance(params: any) {
                            const instance = await memStorage.createStorageInstance(params);
                            if (params.collectionName === 'humans') {
                                const originalQuery = instance.query.bind(instance);
                                instance.query = function (preparedQuery: any) {
                                    const currentResult = originalQuery(preparedQuery);
                                    if (stallFirstHumansQuery) {
                                        stallFirstHumansQuery = false;
                                        return new Promise((res) => {
                                            pendingQueryResolve = () => res(currentResult);
                                        });
                                    }
                                    return currentResult;
                                };
                            }
                            return instance;
                        }
                    });
                    const db = await createRxDatabase({
                        name: randomToken(10),
                        storage: wrappedValidateAjvStorage({ storage: staleQueryStorage }),
                        eventReduce: false
                    });
                    const collections = await db.addCollections({
                        humans: { schema: schemas.human }
                    });
                    const c = collections.humans;

                    const emissions: any[][] = [];
                    const sub = c.find().sort('passportId').$.subscribe(results => {
                        emissions.push(results);
                    });

                    // wait for query() to be called and stall
                    await waitUntil(() => pendingQueryResolve !== null);

                    // insert a doc while query() is stalled.
                    // bulkWrite emits the event synchronously -> gets buffered.
                    await c.insert(schemaObjects.humanData('test-' + runIdx));

                    // now resolve the stalled query() with stale data (no doc)
                    const resolveStalledQuery = pendingQueryResolve as any;
                    pendingQueryResolve = null;
                    resolveStalledQuery(undefined);

                    await waitUntil(() => {
                        const last = emissions[emissions.length - 1];
                        return last && last.length === 1;
                    }, 10000, 10);
                    const lastEmission = emissions[emissions.length - 1];
                    assert.strictEqual(
                        lastEmission.length,
                        1,
                        'expected 1 doc but got ' + lastEmission.length +
                        ' after ' + emissions.length + ' total emissions, ' +
                        'lengths=' + JSON.stringify(emissions.map(e => e.length))
                    );

                    sub.unsubscribe();
                    db.close();
                });
            });
        it('exec() must resolve in bounded time and stay correct while other writes are running on a slow storage', async function () {
            this.timeout(120 * 1000);
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: wrappedValidateAjvStorage({
                    storage: randomDelayStorage({
                        storage: getRxStorageMemory(),
                        delayTimeBefore: () => 20,
                        delayTimeAfter: () => 0
                    })
                }),
                eventReduce: true
            });
            const collections = await db.addCollections({
                humans: { schema: schemas.human }
            });
            const c = collections.humans;

            const expectedIds = new Set<string>();
            const initialDocs = new Array(10).fill(0).map((_v, idx) => schemaObjects.humanData('initial-' + idx));
            await c.bulkInsert(initialDocs);
            initialDocs.forEach(d => expectedIds.add(d.passportId));

            const findQuery = c.find().sort('passportId');
            const limitQuery = c.find({ sort: [{ passportId: 'asc' }], limit: 5 });
            const countQuery = c.count();

            let lastFindEmit: string[] = [];
            let lastLimitEmit: string[] = [];
            let lastCountEmit = -1;
            const subs = [
                findQuery.$.subscribe(docs => lastFindEmit = docs.map(d => d.primary)),
                limitQuery.$.subscribe(docs => lastLimitEmit = docs.map(d => d.primary)),
                countQuery.$.subscribe(count => lastCountEmit = count)
            ];

            /**
             * Writes that match the queries, so that an event
             * which is applied twice or not at all changes the results.
             */
            let stopWriter = false;
            let writeCount = 0;
            const writer = (async () => {
                while (!stopWriter) {
                    const id = 'write-' + (writeCount++).toString().padStart(6, '0');
                    const doc = await c.insert(schemaObjects.humanData(id));
                    expectedIds.add(id);
                    if (writeCount % 3 === 0) {
                        await doc.remove();
                        expectedIds.delete(id);
                    }
                    if (writeCount % 4 === 0) {
                        const removeId = 'initial-' + (writeCount / 4);
                        const removeDoc = await c.findOne(removeId).exec();
                        if (removeDoc) {
                            await removeDoc.remove();
                            expectedIds.delete(removeId);
                        }
                    }
                    await promiseWait(5);
                }
            })();

            const maxExecTime = 10 * 1000;
            const execInTime = async <T>(run: () => Promise<T>): Promise<T | 'timeout'> => {
                let timeout: ReturnType<typeof setTimeout> | undefined;
                const result = await Promise.race([
                    run(),
                    new Promise<'timeout'>(res => {
                        timeout = setTimeout(() => res('timeout'), maxExecTime);
                    })
                ]);
                clearTimeout(timeout);
                return result;
            };

            /**
             * The observed queries get one more run queued by each change event.
             * An exec() must not wait for all of them, so the number of runs over the database
             * during a single exec() is counted. This does not depend on the speed of the timers.
             * At most, the queued run that is already running finishes its 4 runs
             * and the run of the exec() itself does 4 more.
             */
            const observedQueries = [findQuery, limitQuery, countQuery];
            let maxRunsPerExec = 0;
            let timedOut = false;
            try {
                for (let i = 0; i < 3 && !timedOut; i++) {
                    const runs = [
                        () => findQuery.exec(),
                        () => limitQuery.exec(),
                        () => countQuery.exec(),
                        () => c.find({ selector: { age: { $gt: i } } }).exec()
                    ];
                    for (const run of runs) {
                        const runsBefore = observedQueries.map(q => q._execOverDatabaseCount);
                        if (await execInTime<unknown>(run) === 'timeout') {
                            timedOut = true;
                            break;
                        }
                        observedQueries.forEach((q, idx) => {
                            maxRunsPerExec = Math.max(maxRunsPerExec, q._execOverDatabaseCount - runsBefore[idx]);
                        });
                    }
                }
            } finally {
                stopWriter = true;
                await writer;
            }
            assert.strictEqual(timedOut, false, 'exec() did not resolve while writes are running');
            assert.ok(writeCount > 5, 'writes must have been running, got ' + writeCount);
            assert.ok(maxRunsPerExec <= 8, 'a single exec() must not wait for more than 8 runs over the database, got ' + maxRunsPerExec);

            const expectedSorted = Array.from(expectedIds).sort();
            const findResult = await findQuery.exec();
            assert.deepStrictEqual(findResult.map(d => d.primary), expectedSorted);
            const limitResult = await limitQuery.exec();
            assert.deepStrictEqual(limitResult.map(d => d.primary), expectedSorted.slice(0, 5));
            assert.strictEqual(await countQuery.exec(), expectedSorted.length);

            await waitUntil(() => lastFindEmit.length === expectedSorted.length && lastCountEmit === expectedSorted.length, 10000, 20);
            // give wrongly applied events time to arrive
            await promiseWait(200);
            assert.deepStrictEqual(lastFindEmit, expectedSorted);
            assert.deepStrictEqual(lastLimitEmit, expectedSorted.slice(0, 5));
            assert.strictEqual(lastCountEmit, expectedSorted.length);

            subs.forEach(sub => sub.unsubscribe());
            await db.close();
        });
        /**
         * @link https://github.com/pubkey/rxdb/pull/7497
         */
        it('#7497 findOne subscription + exec does not return correct result', async () => {
            const c = await humansCollection.create(1);
            const doc = await c.findOne().exec(true);
            const query = c.findOne().sort({ age: 'asc' });

            const subscription = query.$.subscribe(() => {
            });

            await doc.remove();

            const foundDoc = await query.exec();


            if (foundDoc !== null) {
                throw new Error(
                    'BUG REPRODUCED: Query returned a document when it should return null after removal. Document: ' +
                    JSON.stringify(foundDoc?.toJSON())
                );
            }

            subscription.unsubscribe();
            c.database.close();
        });
        /**
         * @link https://github.com/pubkey/rxdb/issues/6792#issuecomment-2624555824
         */
        it('#6792 queries must never contain an undefined property', async () => {
            const c = await humansCollection.create(0);

            await assertThrows(
                () => c.find({
                    selector: {
                        firstName: undefined
                    }
                }).exec(),
                'RxError',
                'QU19'
            );

            await assertThrows(
                () => c.find({
                    selector: {
                        firstName: {
                            $eq: undefined
                        }
                    }
                }).exec(),
                'RxError',
                'QU19'
            );

            c.database.close();
        });
        it('should throw on non-finite numbers because a query can only contain values that are valid JSON', async () => {
            const c = await humansCollection.create(0);
            const nonFiniteNumbers = [NaN, Infinity, -Infinity];
            for (const value of nonFiniteNumbers) {
                const invalidQueries: MangoQueryNoLimit<HumanDocumentType>[] = [
                    { selector: { age: value } },
                    { selector: { age: { $gt: value } } },
                    { selector: { age: { $in: [1, value] } } },
                    { selector: { age: { $not: { $lt: value } } } },
                    { selector: { $or: [{ age: 1 }, { age: { $gt: value } }] } },
                    { selector: { $and: [{ firstName: 'foobar' }, { $nor: [{ age: { $lte: value } }] }] } }
                ];
                for (const query of invalidQueries) {
                    await assertThrows(() => c.find(query), 'RxError', 'QU22');
                    await assertThrows(() => c.findOne(query), 'RxError', 'QU22');
                }
                await assertThrows(() => c.find({ selector: {}, skip: value }), 'RxError', 'QU22');
                await assertThrows(() => c.find({ selector: {}, limit: value }), 'RxError', 'QU22');
                await assertThrows(() => c.count({ selector: { age: { $gt: value } } }), 'RxError', 'QU22');
                await assertThrows(() => c.find().limit(value), 'RxError', 'QU22');
                await assertThrows(() => c.find().where('age').gt(value), 'RxError', 'QU22');
            }

            const error = await assertThrows(
                () => c.find({ selector: { $or: [{ age: 1 }, { age: { $gt: -Infinity } }] } }),
                'RxError',
                'QU22'
            );
            assert.strictEqual((error as RxError).parameters.path, 'selector.$or.1.age.$gt');

            const validQueries: MangoQuery<HumanDocumentType>[] = [
                { selector: { age: { $gt: -Number.MAX_VALUE, $lt: Number.MAX_VALUE } } },
                { selector: { age: { $in: [0, -1.5, Number.MAX_SAFE_INTEGER, Number.MIN_VALUE] } } },
                { selector: { $or: [{ age: 1e300 }, { age: { $lte: -1e300 } }] }, skip: 0, limit: Number.MAX_SAFE_INTEGER }
            ];
            for (const query of validQueries) {
                await c.find(query).exec();
            }
            await c.findOne({ selector: { age: { $gt: -Number.MAX_VALUE } } }).exec();

            c.database.close();
        });
        it('should throw on other values that JSON cannot represent and accept all values that are valid JSON', async () => {
            const c = await humansCollection.create(0);
            class CustomValue {
                public foo = 'bar';
            }
            const nonJsonValues: unknown[] = [
                new Date(),
                BigInt(1),
                () => 'foobar',
                Symbol('foobar'),
                new Map([['foo', 'bar']]),
                new Set(['foobar']),
                new CustomValue()
            ];
            /**
             * These values are not allowed by the typings of the query,
             * so the queries have to be cast to check the runtime behavior.
             */
            for (const value of nonJsonValues) {
                const invalidQueries = [
                    { selector: { firstName: value } },
                    { selector: { firstName: { $eq: value } } },
                    { selector: { firstName: { $in: ['foobar', value] } } },
                    { selector: { $or: [{ firstName: 'foobar' }, { lastName: { $ne: value } }] } },
                    { selector: {}, sort: [{ firstName: value }] },
                    { selector: {}, index: value }
                ] as MangoQueryNoLimit<HumanDocumentType>[];
                for (const query of invalidQueries) {
                    await assertThrows(() => c.find(query), 'RxError', 'QU22');
                    await assertThrows(() => c.findOne(query), 'RxError', 'QU22');
                }
                await assertThrows(
                    () => c.find({ selector: {}, skip: value } as MangoQuery<HumanDocumentType>),
                    'RxError',
                    'QU22'
                );
                await assertThrows(
                    () => c.find({ selector: {}, limit: value } as MangoQuery<HumanDocumentType>),
                    'RxError',
                    'QU22'
                );
                await assertThrows(
                    () => c.count({ selector: { firstName: value } } as MangoQuery<HumanDocumentType>),
                    'RxError',
                    'QU22'
                );
            }

            const validQueries: MangoQueryNoLimit<HumanDocumentType>[] = [
                { selector: { lastName: { $ne: null } } },
                { selector: { lastName: { $in: ['foobar', ''] }, age: { $exists: true } } },
                { selector: { firstName: { $regex: '^foo.*bar$', $options: 'i' } } },
                { selector: { $and: [{ $or: [{ firstName: { $not: { $regex: 'foo' } } }, { age: { $gte: 0 } }] }] } },
                { selector: {}, sort: [{ age: 'desc' }, { passportId: 'asc' }] }
            ];
            for (const query of validQueries) {
                await c.find(query).exec();
                await c.findOne(query).exec();
            }
            await c.find({ selector: { lastName: { $ne: null } }, skip: 1, limit: 2 }).exec();

            c.database.close();
        });
        it('must throw QU19 instead of a TypeError when the primary key in the selector is undefined', async () => {
            const c = await humansCollection.create(0);
            const maybeId: string | undefined = undefined;

            await assertThrows(
                () => c.find({
                    selector: {
                        passportId: maybeId
                    }
                }).exec(),
                'RxError',
                'QU19'
            );
            await assertThrows(
                () => c.findOne({
                    selector: {
                        passportId: maybeId
                    }
                }).exec(),
                'RxError',
                'QU19'
            );

            c.database.close();
        });
        it('should throw when a sort field uses the bracket notation for an array index', async () => {
            const c = await humansCollection.create(0);
            await assertThrows(
                () => c.find({
                    selector: {},
                    sort: [{ 'foo.bar[3]': 'asc' }]
                }).exec(),
                'RxError',
                'QU20'
            );
            await assertThrows(
                () => c.find({
                    selector: {},
                    sort: [{ 'firstName[0]': 'asc' }]
                }).exec(),
                'RxError',
                'QU20'
            );
            c.database.close();
        });
        it('#278 queryCache breaks when pointer out of bounds', async () => {
            if (config.storage.name === 'sqlite-trial') {
                return;
            }
            const c = await humansCollection.createPrimary(0);

            /**
             * Use unique primary keys, random ones can collide
             * and then the bulkInsert() fails with COL22.
             */
            // insert some docs
            const insertAmount = 100;
            await c.bulkInsert(
                new Array(insertAmount)
                    .fill(0)
                    .map((_v, idx) => schemaObjects.humanData('first-' + idx, idx))
            );

            // make and exec query
            const query = c.find();
            const docs = await query.exec();
            assert.strictEqual(docs.length, insertAmount);

            // produces changeEvents
            await c.bulkInsert(
                new Array(300) // higher than ChangeEventBuffer.limit
                    .fill(0)
                    .map((_v, idx) => schemaObjects.humanData('second-' + idx))
            );

            // re-exec query
            const docs2 = await query.exec();
            assert.strictEqual(docs2.length, 400);

            // try same with upserts
            const docData = new Array(200)
                .fill(0)
                .map((_v, idx) => schemaObjects.humanData('third-' + idx));
            await c.bulkInsert(docData);

            const docs3 = await query.exec();
            assert.strictEqual(docs3.length, 600);

            let docData2 = clone(docData);
            // because we have no bulkUpsert, we only upsert 10 docs to speed up the test.
            docData2 = docData2.slice(0, 10);
            docData2.forEach((doc: any) => doc.lastName = doc.lastName + '1');
            await Promise.all(
                docData2.map(doc => c.upsert(doc))
            );

            const docs4 = await query.exec();
            assert.strictEqual(docs4.length, 600);

            c.database.remove();
        });
        it('#585 sort by sub-path not working', async () => {
            const schema = {
                version: 0,
                type: 'object',
                primaryKey: 'id',
                keyCompression: false,
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    },
                    info: {
                        type: 'object',
                        properties: {
                            title: {
                                type: 'string',
                                maxLength: 100
                            },
                        },
                        required: ['title']
                    }
                },
                required: ['id', 'info'],
                indexes: ['info.title']
            };
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
            });
            const cols = await db.addCollections({
                humans: {
                    schema
                }
            });
            const col = cols.humans;

            await col.insert({
                id: '1',
                info: {
                    title: 'bbtest'
                }
            });
            await col.insert({
                id: '2',
                info: {
                    title: 'aatest'
                }
            });
            await col.insert({
                id: '3',
                info: {
                    title: 'cctest'
                }
            });

            const query = col
                .find()
                .sort('info.title');
            const foundDocs = await query.exec();
            assert.strictEqual(foundDocs.length, 3);
            assert.strictEqual(foundDocs[0].info.title, 'aatest');

            const foundDocsDesc = await col
                .find()
                .sort('-info.title')
                .exec();
            assert.strictEqual(foundDocsDesc.length, 3);
            assert.strictEqual(foundDocsDesc[0].info.title, 'cctest');

            db.remove();
        });
        it('#698 Same query producing a different result', async () => {
            const mySchema: RxJsonSchema<{ id: string; event_id: number; user_id: string; created_at: number; }> = {
                version: 0,
                keyCompression: false,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    },
                    event_id: {
                        type: 'number'
                    },
                    user_id: {
                        type: 'string'
                    },
                    created_at: {
                        type: 'number',
                        minimum: 0,
                        maximum: 10000000000000000,
                        multipleOf: 1
                    }
                },
                indexes: ['created_at'],
                required: ['created_at']
            };
            const collection = await humansCollection.createBySchema(mySchema);

            await collection.insert({
                id: randomToken(12),
                event_id: 1,
                user_id: '6',
                created_at: 1337
            });
            await collection.insert({
                id: randomToken(12),
                event_id: 2,
                user_id: '6',
                created_at: 1337
            });


            const selector = {
                $and: [{
                    event_id: {
                        $eq: 2
                    }
                }, {
                    user_id: {
                        $eq: '6'
                    }
                },
                {
                    created_at: {
                        $gt: 0
                    }
                }, {
                    user_id: {
                        $eq: '6'
                    }
                },
                {
                    created_at: {
                        $gt: 0
                    }
                }
                ]
            };

            const resultDocs1 = await collection
                .find({
                    selector
                })
                .exec();
            const resultData1: any[] = resultDocs1.map(doc => doc.toJSON());

            const resultDocs2 = await collection
                .find()
                .where('event_id').eq(2)
                .where('user_id').eq('6')
                .where('created_at').gt(0)
                .exec();
            const resultData2 = resultDocs2.map(doc => doc.toJSON());

            assert.strictEqual(resultData1.length, 1);
            assert.strictEqual(resultData1[0]['event_id'], 2);
            assert.deepStrictEqual(resultData1, resultData2);

            collection.database.close();
        });
        it('698#issuecomment-402604237 mutating a returned array should not affect exec-calls afterwards', async () => {
            const c = await humansCollection.create(2);
            const query = c.find();

            // exec-calls
            const result1: any = await query.exec();
            assert.strictEqual(result1.length, 2);
            result1.push({
                foo: 'bar'
            });
            const result2 = await query.exec();
            assert.strictEqual(result2.length, 2);

            c.database.close();

            // subscriptions
            const c2 = await humansCollection.create(2);
            const query2 = c2.find();
            const res1: any = await firstValueFrom(query2.$);
            res1.push({
                foo: 'bar'
            });
            const res2 = await firstValueFrom(query2.$);
            assert.strictEqual(res2.length, 2);

            c2.database.close();
        });
        it('#815 Allow null value for strings', async () => {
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
                        type: ['string', 'null']
                    },
                    age: {
                        type: 'integer',
                        minimum: 0,
                        maximum: 150
                    }
                }
            };

            // generate a random database-name
            const name = randomToken(10);

            // create a database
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
            const collection = collections.mycollection;

            // insert a document
            await collection.insert({
                passportId: 'foobar',
                firstName: 'Bob1',
                age: 56
            });
            await collection.insert({
                passportId: 'foobaz',
                firstName: 'Bob2',
                lastName: null,
                age: 56
            });

            const queryOK = collection.find();
            const docsOK = await queryOK.exec();
            assert.strictEqual(docsOK.length, 2);

            db.close();
        });
        /**
         * via gitter at 11 November 2019 10:10
         */
        it('gitter: query with regex does not return correct results', async () => {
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
                        type: ['string', 'null']
                    }
                }
            };
            const db = await createRxDatabase({
                name: randomToken(10),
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
            const collection = collections.mycollection;

            // insert documents
            await collection.bulkInsert([
                {
                    passportId: 'doc1',
                    firstName: 'John',
                    lastName: 'Doe'
                }, {
                    passportId: 'doc2',
                    firstName: 'Martin',
                    lastName: 'Smith'
                }
            ]);
            const allDocs = await collection.find().exec();
            assert.strictEqual(allDocs.length, 2);

            // test 1 with RegExp object
            const result1 = await collection.find({
                selector: {
                    lastName: {
                        $regex: '^Doe$',
                        $options: 'i'
                    }
                }
            }).exec();

            // test 2 with regex string
            const result2 = await collection.find({
                selector: {
                    lastName: { $regex: '^Doe$' }
                }
            }).exec();


            // both results should only have the doc1
            assert.strictEqual(result1.length, 1);
            assert.strictEqual(result1[0].passportId, 'doc1');
            assert.deepStrictEqual(
                result1.map(d => d.toJSON()),
                result2.map(d => d.toJSON())
            );

            db.remove();
        });
        it('#2071 RxCollection.findOne().exec() returns deleted document while find().exec() not', async () => {
            const c = await humansCollection.create(1);

            // delete it
            const doc = await c.findOne();
            await doc.remove();

            // now find() returns empty array
            const docs = await c.find().exec();
            assert.strictEqual(docs.length, 0);

            // findOne() still returns the deleted object
            const doc2 = await c.findOne().exec();
            assert.strictEqual(doc2, null);

            c.database.remove();
        });
        it('#2213 prepareQuery should handle all comparison operators', async () => {
            const collection = await humansCollection.createAgeIndex(0);
            await collection.insert({
                passportId: 'foobar',
                firstName: 'Bob',
                lastName: 'Kelso',
                age: 56
            });

            await collection.insert({
                passportId: 'foobar2',
                firstName: 'Bob2',
                lastName: 'Kelso2',
                age: 58
            });

            const myDocument = await collection.findOne({
                selector: {
                    age: {
                        $gte: 57,
                    },
                },
                sort: [{ age: 'asc' }]
            }).exec(true);

            assert.strictEqual(myDocument.age, 58);

            collection.database.remove();
        });
        it('should not mutate the query input', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                eventReduce: false
            });
            const schema = clone(schemas.human);
            schema.keyCompression = false;

            const cols = await db.addCollections({
                humans: {
                    schema
                }
            });
            const c = cols.humans;



            const docDataMatching = schemaObjects.humanData('docMatching');
            docDataMatching.age = 42;
            await c.insert(docDataMatching);

            const docDataNotMatching = schemaObjects.humanData('docNotMatching');
            docDataNotMatching.age = 99;
            await c.insert(docDataNotMatching);

            /**
             * Deep freeze the params so that it will throw
             * at the first place it is mutated.
             */
            const queryParams = deepFreeze({
                selector: {
                    age: 42
                }
            });
            const queryMatching = c.find(queryParams);
            const queryMatchingOne = c.findOne(queryParams);
            if (queryMatching.mangoQuery.limit) {
                throw new Error('queryMatching must not have a limit ' + JSON.stringify(queryMatching.mangoQuery));
            }
            const res1 = await queryMatching.exec();
            const resOne1 = await queryMatchingOne.exec();
            assert.strictEqual(res1.length, 1);
            assert.ok(resOne1);
            assert.strictEqual(resOne1.age, 42);
            db.close();
        });
        /**
        * via gitter @sfordjasiri 27.8.2020 10:27
        */

        it('gitter: mutating find-params causes different results', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                eventReduce: false
            });
            const schema = clone(schemas.human);
            schema.keyCompression = false;

            const cols = await db.addCollections({
                humans: {
                    schema
                }
            });
            const c = cols.humans;



            const docDataMatching = schemaObjects.humanData('docMatching');
            docDataMatching.age = 42;
            await c.insert(docDataMatching);

            const docDataNotMatching = schemaObjects.humanData('docNotMatching');
            docDataNotMatching.age = 99;
            await c.insert(docDataNotMatching);


            const queryParams = {
                selector: {
                    age: 42
                }
            };
            const queryMatching = c.find(queryParams);
            const queryMatchingOne = c.findOne(queryParams);
            if (queryMatching.mangoQuery.limit) {
                throw new Error('queryMatching must not have a limit ' + JSON.stringify(queryMatching.mangoQuery));
            }
            const res1 = await queryMatching.exec();
            const resOne1 = await queryMatchingOne.exec();
            assert.strictEqual(res1.length, 1);
            assert.ok(resOne1);
            assert.strictEqual(resOne1.age, 42);

            queryParams.selector.age = 0;

            // trigger a write so the results are not cached
            const addData = schemaObjects.humanData('a-trigger-write');
            addData.age = 55;
            await c.insert(addData);

            const res2 = await queryMatching.exec();
            const resOne2 = await queryMatchingOne.exec();

            assert.strictEqual(res2.length, 1);
            assert.ok(res2);
            assert.strictEqual(resOne2.age, 42);

            db.close();
        });

        it('#3498 RxQuery returns outdated result in second subscription', async () => {
            const schema = {
                version: 0,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    },
                    field: {
                        type: 'boolean'
                    }
                }
            } as const;
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                eventReduce: true,
                ignoreDuplicate: true
            });
            const collection = (await db.addCollections({
                collection: {
                    schema
                }
            })).collection;

            const doc = await collection.insert({ id: 'testid', field: false });

            // Bug only happens the second time the query is used
            const result1 = await collection.find({ selector: { field: false } }).exec();
            assert.strictEqual(result1.length, 1);

            await doc.update({
                $set: {
                    field: true
                }
            });

            const obs = collection.find({ selector: { field: false } }).$;
            const result2a: any[][] = [];
            const result2b: any[][] = [];
            const sub2 = obs.subscribe((d) => result2b.push(d));
            const sub1 = obs.subscribe((d) => result2a.push(d));

            await promiseWait(5);

            sub1.unsubscribe();
            sub2.unsubscribe();

            assert.strictEqual(Math.max(...result2a.map(r => r.length)), 0);
            assert.strictEqual(Math.max(...result2b.map(r => r.length)), 0);

            db.close();
        });
        it('#3631 Sorting a query adds in deleted documents', async () => {
            const c = await humansCollection.createAgeIndex(1);
            const doc = await c.findOne().exec(true);
            await doc.remove();

            const queryResult = await c.find({
                selector: {},
                sort: [
                    { age: 'asc' }
                ]
            }).exec();

            // should not have found the deleted document
            assert.strictEqual(queryResult.length, 0);

            c.database.close();
        });
        it('#4552 $elemMatch query not working when there are many documents in the collection', async () => {
            const c = await humansCollection.createNested(100);
            const result = await c.find({
                selector: {
                    mainSkill: {
                        $elemMatch: {
                            name: {
                                $eq: 'foobar'
                            }
                        }
                    }
                }
            }).exec();
            assert.strictEqual(result.length, 0);
            c.database.remove();
        });
        it('$elemMatch with an operator-level $not must not change the operator values', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });
            const collections = await db.addCollections({
                items: {
                    schema: {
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
                                items: {
                                    type: 'string'
                                }
                            }
                        },
                        required: ['id', 'tags']
                    }
                }
            });
            await collections.items.bulkInsert([
                { id: 'a', tags: ['b'] },
                { id: 'b', tags: ['0'] },
                { id: 'c', tags: ['abc'] }
            ]);

            const gteResult = await collections.items.find({
                selector: {
                    tags: {
                        $elemMatch: {
                            $not: {
                                $gte: 'a'
                            }
                        }
                    }
                }
            }).exec();
            assert.deepStrictEqual(gteResult.map(d => d.id), ['b']);

            const regexResult = await collections.items.find({
                selector: {
                    tags: {
                        $elemMatch: {
                            $not: {
                                $regex: '^a'
                            }
                        }
                    }
                }
            }).exec();
            assert.deepStrictEqual(regexResult.map(d => d.id), ['a', 'b']);

            await db.close();
        });
        it('#4586 query-builder copies other param', async () => {
            const col = await humansCollection.create(0);
            const q = col.find();
            const key = 'some-plugin-key';
            const data = 'some-plugin-data';
            q.other[key] = data;

            const newQ = q.where('firstName').ne('Alice');

            assert.strictEqual(newQ.other[key], data);

            col.database.close();
        });
        it('#4773 should not return deleted documents when queried by a primary key', async () => {
            const c = await humansCollection.create();
            const docData = schemaObjects.humanData();
            await c.insert(docData);
            const doc = await c.findOne(docData.passportId).exec();
            assert.ok(doc);
            await c.findOne(docData.passportId).remove();
            const doc2 = await c.findOne(docData.passportId).exec();
            assert.strictEqual(doc2, null);
            const doc3 = await c.findOne({ selector: { passportId: { $eq: [docData.passportId] } } }).exec();
            assert.strictEqual(doc3, null);
            const docs = await c.find({ selector: { passportId: docData.passportId } }).exec();
            assert.strictEqual(docs.length, 0);
            c.database.close();
        });
        it('primaryKey with value "constructor", breaks .findOne()', async () => {
            const mySchema = {
                version: 0,
                primaryKey: 'passportId',
                type: 'object',
                properties: {
                    passportId: {
                        type: 'string',
                        maxLength: 100
                    }
                }
            };
            const db = await createRxDatabase({
                name: randomToken(10),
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
            const collection = collections.mycollection;

            let has = await collection.findOne('constructor').exec();
            assert.ok(!has);
            has = await collection.findOne('toString').exec();
            assert.ok(!has);

            const byId = await collection.findByIds(['constructor']).exec();
            assert.ok(!byId.has('constructor'));

            db.close();
        });
        it('findOne().remove() should return null when no document matches instead of crashing', async () => {
            const c = await humansCollection.create(0);
            // No documents in the collection, so findOne() returns null.
            // Calling .remove() on the query should return null, not throw.
            const result = await c.findOne().remove();
            assert.strictEqual(result, null);
            c.database.close();
        });
        it('findOne().remove() with selector matching no document should return null', async () => {
            const c = await humansCollection.create(5);
            // Use a selector that matches no document
            const result = await c.findOne({
                selector: {
                    firstName: { $eq: 'does-not-exist-at-all' }
                }
            }).remove();
            assert.strictEqual(result, null);
            c.database.close();
        });
        it('findOne().remove(true) should throw when no document matches', async () => {
            const c = await humansCollection.create(0);
            await assertThrows(
                () => c.findOne().remove(true),
                'RxError',
                'QU10'
            );
            c.database.close();
        });
        it('findOne().remove(true) should succeed when a document matches', async () => {
            const c = await humansCollection.create(1);
            const result = await c.findOne().remove(true);
            assert.ok(result);
            assert.strictEqual(result.deleted, true);
            c.database.close();
        });
        it('find().remove() and findByIds().remove() should throw CONFLICT when a document was changed concurrently', async () => {
            const c = await humansCollection.create(1);
            const doc = await c.findOne().exec(true);
            // the hook writes the document after the query results have been fetched
            c.preRemove(async (_data, rxDocument) => {
                await rxDocument.incrementalPatch({ firstName: randomToken(10) });
            }, false);

            const docError = await doc.remove().then(() => undefined, err => err);
            assert.strictEqual(ensureNotFalsy(docError).code, 'CONFLICT');

            const findError = await c.find().remove().then(() => undefined, err => err);
            assert.strictEqual(ensureNotFalsy(findError).code, 'CONFLICT');
            assert.strictEqual(findError.parameters.id, doc.primary);

            const findByIdsError = await c.findByIds([doc.primary]).remove().then(() => undefined, err => err);
            assert.strictEqual(ensureNotFalsy(findByIdsError).code, 'CONFLICT');

            const stillThere = await c.findOne().exec(true);
            assert.strictEqual(stillThere.deleted, false);
            c.database.close();
        });
    });
    describe('sort by nested field', () => {
        it('should not throw when a parent object of the sort field is null', async () => {
            type DocType = {
                id: string;
                address: {
                    city: string;
                } | null;
            };
            const schema: RxJsonSchema<DocType> = {
                version: 0,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    },
                    address: {
                        type: ['object', 'null'],
                        properties: {
                            city: {
                                type: 'string'
                            }
                        },
                        required: ['city']
                    }
                },
                required: ['id', 'address']
            };
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });
            const collections = await db.addCollections({
                docs: {
                    schema
                }
            });
            const collection = collections.docs;
            await collection.bulkInsert([
                { id: 'a', address: { city: 'Tokyo' } },
                { id: 'b', address: null },
                { id: 'c', address: { city: 'Berlin' } }
            ]);

            const query = collection.find({
                sort: [{ 'address.city': 'asc' }]
            });
            const results = await query.exec();
            assert.deepStrictEqual(
                results.map(d => d.id).sort(),
                ['a', 'b', 'c']
            );
            assert.deepStrictEqual(
                results.filter(d => d.address !== null).map(d => d.id),
                ['c', 'a']
            );

            /**
             * Inserting a document with a null parent object
             * while the query is subscribed must also work.
             */
            const emitted: string[][] = [];
            const sub = query.$.subscribe(docs => emitted.push(docs.map(d => d.id)));
            await waitUntil(() => emitted.length === 1);
            await collection.insert({ id: 'd', address: null });
            await collection.insert({ id: 'e', address: { city: 'Amsterdam' } });
            await waitUntil(() => {
                const last = emitted[emitted.length - 1];
                return last.length === 5;
            });
            const lastResult = await query.exec();
            assert.deepStrictEqual(
                lastResult.filter(d => d.address !== null).map(d => d.id),
                ['e', 'c', 'a']
            );

            sub.unsubscribe();
            await db.close();
        });
    });
    describe('sort by object or array field', () => {
        it('should use the next sort field when the values of an object or array field are equal', async () => {
            type DocType = {
                id: string;
                name: string;
                tags: string[];
                assignee: {
                    name: string;
                };
            };
            const schema: RxJsonSchema<DocType> = {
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
                    },
                    tags: {
                        type: 'array',
                        items: {
                            type: 'string'
                        }
                    },
                    assignee: {
                        type: 'object',
                        properties: {
                            name: {
                                type: 'string'
                            }
                        }
                    }
                },
                required: ['id', 'name', 'tags', 'assignee']
            };
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });
            const collections = await db.addCollections({
                todos: {
                    schema
                }
            });
            const collection = collections.todos;
            await collection.bulkInsert([
                { id: 'todo1', name: 'a', tags: ['rxdb'], assignee: { name: 'Alice' } },
                { id: 'todo2', name: 'c', tags: ['rxdb'], assignee: { name: 'Alice' } },
                { id: 'todo3', name: 'b', tags: ['rxdb'], assignee: { name: 'Alice' } }
            ]);

            for (const field of ['assignee', 'tags'] as const) {
                const asc = await collection.find({
                    sort: [{ [field]: 'asc' }, { name: 'asc' }]
                }).exec();
                assert.deepStrictEqual(asc.map(d => d.name), ['a', 'b', 'c'], field);

                const desc = await collection.find({
                    sort: [{ [field]: 'asc' }, { name: 'desc' }]
                }).exec();
                assert.deepStrictEqual(desc.map(d => d.name), ['c', 'b', 'a'], field);
            }

            const query = collection.find({
                sort: [{ assignee: 'asc' }, { name: 'desc' }]
            });
            const emitted: string[][] = [];
            const sub = query.$.subscribe(docs => emitted.push(docs.map(d => d.name)));
            await waitUntil(() => emitted.length === 1);
            await collection.insert({ id: 'todo4', name: 'd', tags: ['rxdb'], assignee: { name: 'Alice' } });
            await waitUntil(() => emitted[emitted.length - 1].length === 4);
            assert.deepStrictEqual(emitted[emitted.length - 1], ['d', 'c', 'b', 'a']);

            sub.unsubscribe();
            await db.close();
        });
        it('a live query with skip and limit must not error when a document with an equal object or array value is inserted', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });
            const collections = await db.addCollections({
                todos: {
                    schema: {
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
                                items: {
                                    type: 'string'
                                }
                            },
                            assignee: {
                                type: 'object',
                                properties: {
                                    name: {
                                        type: 'string'
                                    }
                                }
                            }
                        },
                        required: ['id', 'tags', 'assignee']
                    }
                }
            });
            const collection = collections.todos;
            await collection.bulkInsert([
                { id: 'todo1', tags: ['rxdb'], assignee: { name: 'Alice' } },
                { id: 'todo2', tags: ['rxdb'], assignee: { name: 'Alice' } },
                { id: 'todo3', tags: ['rxdb'], assignee: { name: 'Alice' } },
                { id: 'todo4', tags: ['rxdb'], assignee: { name: 'Alice' } }
            ]);

            let insertId = 5;
            for (const field of ['assignee', 'tags'] as const) {
                for (const direction of ['asc', 'desc'] as const) {
                    const query = collection.find({
                        sort: [{ [field]: direction }],
                        limit: 2,
                        skip: 1
                    });
                    const emitted: string[][] = [];
                    const errors: any[] = [];
                    const sub = query.$.subscribe({
                        next: docs => emitted.push(docs.map(d => d.id)),
                        error: err => errors.push(err)
                    });
                    await waitUntil(() => emitted.length === 1);
                    await collection.insert({ id: 'todo' + insertId++, tags: ['rxdb'], assignee: { name: 'Alice' } });

                    const expected = (await query.exec()).map(d => d.id);
                    await waitUntil(() => errors.length > 0 || deepEqual(emitted[emitted.length - 1], expected));
                    assert.deepStrictEqual(errors, [], field + ' ' + direction);
                    sub.unsubscribe();
                }
            }

            await db.close();
        });
    });
});
