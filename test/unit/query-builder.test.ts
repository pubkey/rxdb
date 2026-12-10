import assert from 'assert';
import { assertThrows } from 'async-test-util';

import {
    addRxPlugin,
    type MangoQuery
} from '../../plugins/core/index.mjs';

import {
    NoSqlQueryBuilder,
    createQueryBuilder,
    RxDBQueryBuilderPlugin
} from '../../plugins/query-builder/index.mjs';
addRxPlugin(RxDBQueryBuilderPlugin);

import { humansCollection, schemas } from '../../plugins/test-utils/index.mjs';

import './config.ts';

/**
 * This tests the plugin 'query-builder'
 */
describe('query-builder.test.js', () => {
    describe('NoSqlQueryBuilder', () => {
        it('should make a basic roundtrip', () => {
            const startQuery: MangoQuery = {
                selector: {
                    age: {
                        $gt: 4
                    },
                    name: {
                        $ne: 'alice'
                    }
                },
                sort: [{ name: 'asc' }, { lastname: 'desc' }],
                skip: 3,
                limit: 2
            };

            // check initial json
            const builder: NoSqlQueryBuilder = createQueryBuilder(startQuery);
            const initialJson = builder.toJSON();
            assert.deepStrictEqual(startQuery, initialJson.query);

            // check built json
            const builder2 = createQueryBuilder();
            builder2
                .where('age').gt(4)
                .where('name').ne('alice')
                .skip(startQuery.skip as number)
                .limit(startQuery.limit as number)
                .sort({ name: 'asc', lastname: 'desc' });
            const builtJson = builder2.toJSON();
            assert.deepStrictEqual(startQuery, builtJson.query);
        });
        it('should work with only the selector', () => {
            const startQuery: MangoQuery = {
                selector: {
                    age: {
                        $gt: 5
                    },
                    name: {
                        $ne: 'alice'
                    }
                }
            };
            // check initial json
            const builder: NoSqlQueryBuilder = createQueryBuilder(startQuery);
            const initialJson = builder.toJSON();
            assert.deepStrictEqual(startQuery, initialJson.query);

            // check built json
            const builder2 = createQueryBuilder();
            builder2
                .where('age').gt(5)
                .where('name').ne('alice');
            const builtJson = builder2.toJSON();
            assert.deepStrictEqual(startQuery, builtJson.query);
        });
        it('should have path', () => {
            const path = 'foobar';
            const builder2 = createQueryBuilder();
            builder2
                .where('age').gt(6)
                .where('name').ne('alice')
                .where(path);
            const builtJson = builder2.toJSON();
            assert.strictEqual(builtJson.path, path);
        });
        it('should work with big equal number', () => {
            const startQuery: MangoQuery = {
                selector: {
                    age: {
                        $gt: -999999999999999
                    }
                },
                sort: [{ age: 'asc' }]
            };
            // check initial json
            const builder: NoSqlQueryBuilder = createQueryBuilder(startQuery);
            const initialJson = builder.toJSON();
            assert.deepStrictEqual(startQuery, initialJson.query);

            // check built json
            const builder2 = createQueryBuilder();
            builder2
                .where('age')
                .gt(-999999999999999)
                .sort('age');
            const builtJson = builder2.toJSON();
            assert.deepStrictEqual(startQuery, builtJson.query);
        });

        it('eq() should use $eq operator so it can coexist with other operators on the same field', () => {
            // Using eq() should store as { $eq: value } not as a raw primitive,
            // so that chaining another operator on the same field does not silently
            // overwrite the equality condition.
            const builder = createQueryBuilder();
            builder
                .where('age').eq(25)
                .where('age').gt(20);
            const result = builder.toJSON();
            assert.deepStrictEqual(result.query.selector, {
                age: {
                    $eq: 25,
                    $gt: 20
                }
            });
        });
        it('equals() should use $eq operator so it can coexist with other operators on the same field', () => {
            const builder = createQueryBuilder();
            builder
                .where('age').equals(25)
                .where('age').gt(20);
            const result = builder.toJSON();
            assert.deepStrictEqual(result.query.selector, {
                age: {
                    $eq: 25,
                    $gt: 20
                }
            });
        });
        it('operator followed by eq() should preserve both conditions', () => {
            const builder = createQueryBuilder();
            builder
                .where('age').gt(20)
                .where('age').eq(25);
            const result = builder.toJSON();
            assert.deepStrictEqual(result.query.selector, {
                age: {
                    $gt: 20,
                    $eq: 25
                }
            });
        });
        it('selector shorthand value should be preserved when chaining another operator on the same field', () => {
            // When a selector uses shorthand syntax (e.g., { age: 5 } instead of { age: { $eq: 5 } }),
            // chaining another operator on the same field should preserve the implicit equality condition.
            const builder = createQueryBuilder<{ age: number; }>({
                selector: {
                    age: 5
                }
            });
            builder.where('age').gt(3);
            const result = builder.toJSON();
            assert.deepStrictEqual(result.query.selector, {
                age: {
                    $eq: 5,
                    $gt: 3
                }
            });
        });
        it('selector shorthand null value should be preserved when chaining another operator', () => {
            const builder = createQueryBuilder<{ name: string | null; }>({
                selector: {
                    name: null
                }
            });
            builder.where('name').ne('bar');
            const result = builder.toJSON();
            assert.deepStrictEqual(result.query.selector, {
                name: {
                    $eq: null,
                    $ne: 'bar'
                }
            });
        });
    });
    describe('RxQuery', () => {
        it('limit(0) must return zero documents, also when more building steps are chained', async () => {
            const c = await humansCollection.create(3);

            assert.strictEqual((await c.find().limit(0).exec()).length, 0);
            assert.strictEqual((await c.find().where('age').gte(0).limit(0).exec()).length, 0);

            const chainedQueries = [
                c.find().limit(0).sort('passportId'),
                c.find().limit(0).skip(1),
                c.find().limit(0).where('age').gte(0),
                c.find({ selector: {}, limit: 0 }).sort('-passportId').skip(1)
            ];
            for (const query of chainedQueries) {
                assert.strictEqual(query.mangoQuery.limit, 0);
                assert.strictEqual((await query.exec()).length, 0);
            }

            // a later limit() replaces the limit 0
            const limitOne = await c.find().limit(0).limit(1).exec();
            assert.strictEqual(limitOne.length, 1);

            c.database.close();
        });
        it('limit() with a negative value must throw', async () => {
            const c = await humansCollection.create(1);
            await assertThrows(() => c.find().limit(-1), 'RxError', 'QU23');
            await assertThrows(() => c.find().where('age').gte(0).sort('age').limit(-5), 'RxError', 'QU23');
            await assertThrows(() => c.find({ selector: {}, limit: 2 }).limit(-1), 'RxError', 'QU23');
            c.database.close();
        });
        it('should merge an operator into a selector shorthand value via .where(object)', async () => {
            const c = await humansCollection.create(0);
            await c.bulkInsert([
                { passportId: 'a', firstName: 'Alice', lastName: 'A', age: 5 },
                { passportId: 'b', firstName: 'Bob', lastName: 'B', age: 7 },
                { passportId: 'c', firstName: 'Carol', lastName: 'C', age: 7 }
            ]);

            const shorthandFirst = await c.find({
                selector: {
                    age: 7
                }
            }).where({
                age: {
                    $gt: 3
                }
            }).exec();
            assert.deepStrictEqual(shorthandFirst.map(d => d.passportId), ['b', 'c']);

            const operatorFirst = await c.find({
                selector: {
                    age: {
                        $lt: 7
                    }
                }
            }).where({
                age: 7
            }).exec();
            assert.deepStrictEqual(operatorFirst.map(d => d.passportId), []);

            c.database.close();
        });
        it('should keep a selector shorthand value when exists() or elemMatch() is chained on the same field', async () => {
            const c = await humansCollection.create(0);
            await c.bulkInsert([
                { passportId: 'a', firstName: 'Alice', lastName: 'A', age: 0 },
                { passportId: 'b', firstName: 'Bob', lastName: 'B', age: 7 },
                { passportId: 'c', firstName: 'Carol', lastName: 'C', age: 7 }
            ]);

            const existsQuery = c.find({
                selector: {
                    age: 7
                }
            }).where('age').exists(true);
            assert.deepStrictEqual(existsQuery.mangoQuery.selector, {
                age: {
                    $eq: 7,
                    $exists: true
                }
            });
            const existsResult = await existsQuery.exec();
            assert.deepStrictEqual(existsResult.map(d => d.passportId), ['b', 'c']);

            const falsyShorthandResult = await c.find({
                selector: {
                    age: 0
                }
            }).where('age').exists(true).exec();
            assert.deepStrictEqual(falsyShorthandResult.map(d => d.passportId), ['a']);

            const elemMatchQuery = c.find({
                selector: {
                    age: 7
                }
            }).where('age').elemMatch({ $gt: 3 });
            assert.deepStrictEqual(elemMatchQuery.mangoQuery.selector, {
                age: {
                    $eq: 7,
                    $elemMatch: {
                        $gt: 3
                    }
                }
            });

            c.database.close();
        });
        it('should keep or replace an array shorthand value when an operator is chained on the same field', async () => {
            const c = await humansCollection.createBySchema(schemas.simpleArrayHero);
            await c.bulkInsert([
                { name: 'a', skills: ['x', 'y'] },
                { name: 'b', skills: ['z'] }
            ]);

            const sizeQuery = c.find({
                selector: {
                    skills: ['x', 'y']
                }
            }).where('skills').size(3);
            assert.deepStrictEqual(sizeQuery.mangoQuery.selector, {
                skills: {
                    $eq: ['x', 'y'],
                    $size: 3
                }
            });
            assert.deepStrictEqual(await sizeQuery.exec(), []);

            const eqQuery = c.find({
                selector: {
                    skills: ['x', 'y']
                }
            }).where('skills').eq(['z']);
            assert.deepStrictEqual(eqQuery.mangoQuery.selector, {
                skills: {
                    $eq: ['z']
                }
            });
            const eqResult = await eqQuery.exec();
            assert.deepStrictEqual(eqResult.map(d => d.name), ['b']);

            c.database.close();
        });
        it('should keep or replace an object shorthand value when an operator is chained on the same field', async () => {
            const c = await humansCollection.createBySchema(schemas.humanSubIndex);
            await c.bulkInsert([
                { passportId: 'a', other: { age: 5 } },
                { passportId: 'b', other: { age: 7 } }
            ]);

            const neQuery = c.find({
                selector: {
                    other: { age: 5 }
                }
            }).where('other').ne({ age: 7 });
            assert.deepStrictEqual(neQuery.mangoQuery.selector, {
                other: {
                    $eq: { age: 5 },
                    $ne: { age: 7 }
                }
            });
            const neResult = await neQuery.exec();
            assert.deepStrictEqual(neResult.map(d => d.passportId), ['a']);

            const existsResult = await c.find({
                selector: {
                    other: { age: 5 }
                }
            }).where('other').exists(true).exec();
            assert.deepStrictEqual(existsResult.map(d => d.passportId), ['a']);

            const eqResult = await c.find({
                selector: {
                    other: { age: 5 }
                }
            }).where('other').eq({ age: 7 }).exec();
            assert.deepStrictEqual(eqResult.map(d => d.passportId), ['b']);

            const mergeResult = await c.find({
                selector: {
                    other: { age: 5 }
                }
            }).where({
                other: { $ne: { age: 7 } }
            }).exec();
            assert.deepStrictEqual(mergeResult.map(d => d.passportId), ['a']);

            c.database.close();
        });
        it('should merge a null operator value via .where(object)', async () => {
            const c = await humansCollection.create(0);
            await c.bulkInsert([
                { passportId: 'a', firstName: 'Alice', lastName: 'A', age: 5 },
                { passportId: 'b', firstName: 'Bob', lastName: 'B', age: 7 }
            ]);

            const query = c.find().where({
                firstName: {
                    $ne: 'Alice'
                }
            }).where({
                firstName: {
                    $ne: null
                }
            });
            assert.deepStrictEqual(query.mangoQuery.selector, {
                firstName: {
                    $ne: null
                }
            });
            const result = await query.exec();
            assert.deepStrictEqual(result.map(d => d.passportId), ['a', 'b']);

            const sameAsMango = await c.find({
                selector: {
                    firstName: {
                        $ne: null
                    }
                }
            }).exec();
            assert.deepStrictEqual(sameAsMango.map(d => d.passportId), ['a', 'b']);

            c.database.close();
        });
        it('mod() should use all given arguments to build the $mod condition', async () => {
            const c = await humansCollection.create(0);
            await c.bulkInsert([
                { passportId: 'a', firstName: 'Alice', lastName: 'A', age: 5 },
                { passportId: 'b', firstName: 'Bob', lastName: 'B', age: 6 },
                { passportId: 'c', firstName: 'Carol', lastName: 'C', age: 7 }
            ]);

            const withPath = c.find().mod('age', 2, 0);
            assert.deepStrictEqual(withPath.mangoQuery.selector, { age: { $mod: [2, 0] } });
            const withPathDocs = await withPath.exec();
            assert.deepStrictEqual(withPathDocs.map(d => d.passportId), ['b']);

            const afterWhere = c.find().where('age').mod(2, 1);
            assert.deepStrictEqual(afterWhere.mangoQuery.selector, { age: { $mod: [2, 1] } });
            const afterWhereDocs = await afterWhere.exec();
            assert.deepStrictEqual(afterWhereDocs.map(d => d.passportId), ['a', 'c']);

            const withArray = await c.find().where('age').mod([2, 0]).exec();
            assert.deepStrictEqual(withArray.map(d => d.passportId), ['b']);

            const builder = createQueryBuilder().where('age').mod(2, 0);
            assert.deepStrictEqual(builder.toJSON().query.selector, { age: { $mod: [2, 0] } });

            c.database.close();
        });
        it('should keep the index of the query when more building steps are chained', async () => {
            const c = await humansCollection.createBySchema(schemas.humanAgeIndex);
            await c.bulkInsert([
                { passportId: 'a', firstName: 'Alice', lastName: 'A', age: 9 },
                { passportId: 'b', firstName: 'Bob', lastName: 'B', age: 5 },
                { passportId: 'c', firstName: 'Carol', lastName: 'C', age: 7 }
            ]);

            const jsonQuery = c.findOne({
                selector: {
                    firstName: {
                        $gt: 'A'
                    }
                },
                index: ['age']
            });
            const chainedQuery = c.findOne({
                selector: {},
                index: ['age']
            }).where('firstName').gt('A');

            assert.deepStrictEqual(chainedQuery.mangoQuery.index, ['age']);
            const jsonDoc = await jsonQuery.exec(true);
            const chainedDoc = await chainedQuery.exec(true);
            assert.strictEqual(jsonDoc.passportId, 'b');
            assert.strictEqual(chainedDoc.passportId, 'b');

            const chainedFind = await c.find({
                selector: {},
                index: ['age']
            }).skip(1).limit(1).exec();
            assert.deepStrictEqual(chainedFind.map(d => d.passportId), ['c']);

            const builder = createQueryBuilder({ selector: {}, index: ['age'] }).where('age').gt(1);
            assert.deepStrictEqual(builder.toJSON().query.index, ['age']);

            c.database.close();
        });
        it('should chain sort() onto the sort of the given query when an equal query is in the query cache', async () => {
            const c = await humansCollection.createBySchema(schemas.humanAgeIndex);
            await c.bulkInsert([
                { passportId: 'a', firstName: 'Bob', lastName: 'A', age: 5 },
                { passportId: 'b', firstName: 'Alice', lastName: 'B', age: 1 }
            ]);

            await c.find({
                selector: { age: { $gte: 0 } },
                index: ['age']
            }).exec();

            const query = c.find({
                selector: { age: { $gte: 0 } },
                index: ['age'],
                sort: [{ age: 'asc' }]
            }).sort('-firstName');

            assert.deepStrictEqual(query.mangoQuery.sort, [{ age: 'asc' }, { firstName: 'desc' }]);
            const result = await query.exec();
            assert.deepStrictEqual(result.map(d => d.passportId), ['b', 'a']);

            c.database.close();
        });
        it('should not have an all() method because $all is not a supported query operator', async () => {
            const c = await humansCollection.create(0);
            const query = c.find();
            assert.strictEqual(typeof (query as any).all, 'undefined');
            assert.strictEqual(typeof (createQueryBuilder() as any).all, 'undefined');
            c.database.close();
        });
    });
});
