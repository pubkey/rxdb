import assert from 'assert';

import config from './config.ts';
import {
    RxJsonSchema,
    randomToken,
    MangoQuery,
    fillWithDefaultSettings,
    normalizeMangoQuery,
    now,
    getPrimaryFieldOfPrimaryKey,
    clone,
    getQueryPlan,
    deepFreeze,
    getQueryMatcher,
    getSortComparator,
    createRxDatabase,
    prepareQuery,
    ensureNotFalsy,
    RxCollection,
    RxEventReduceOptions,
    MangoQuerySelector,
    batchArray
} from '../../plugins/core/index.mjs';
import {
    schemaObjects,
    EXAMPLE_REVISION_1,
    EXAMPLE_REVISION_2,
    HumanDocumentType,
    human,
    schemas,
    nestedHuman,
    humanMinimal,
    SimpleHeroArrayDocumentType
} from '../../plugins/test-utils/index.mjs';
import { wrappedValidateAjvStorage } from '../../plugins/validate-ajv/index.mjs';
import {
    HeroArrayDocumentType,
    NestedHumanDocumentType,
    SimpleHumanV3DocumentType

} from '../../src/plugins/test-utils/schema-objects.ts';

const TEST_CONTEXT = 'rx-storage-query-correctness.test.ts';

/**
 * Each query is run on an RxDatabase without and with the result window buffer.
 * The buffer sizes are fixed, so that also the small limits of these tests use a buffer.
 */
const RESULT_WINDOW_BUFFER_VARIANTS: { name: string; eventReduce: false | RxEventReduceOptions; }[] = [
    {
        name: 'without EventReduce',
        eventReduce: false
    },
    {
        name: 'with result window buffer of size 0',
        eventReduce: {
            resultWindowBuffer: () => ({ skip: 0, limit: 0 })
        }
    },
    {
        name: 'with result window buffer of size 1',
        eventReduce: {
            resultWindowBuffer: () => ({ skip: 1, limit: 1 })
        }
    },
    {
        name: 'with result window buffer of size 2',
        eventReduce: {
            resultWindowBuffer: () => ({ skip: 2, limit: 2 })
        }
    }
];
describe('rx-storage-query-correctness.test.ts', () => {
    type TestCorrectQueriesInput<RxDocType> = {
        notRunIfTrue?: () => boolean;
        testTitle: string;
        schema: RxJsonSchema<RxDocType>;
        data: RxDocType[];
        queries: ({
            info: string;
            query: MangoQuery<RxDocType>;
            expectedResultDocIds: string[];
            /**
             * If this is set, we expect the output
             * of the RxDB query planner to have
             * set selectorSatisfiedByIndex as the given value.
             */
            selectorSatisfiedByIndex?: boolean;
        } | undefined)[];
    };
    function withIndexes<RxDocType>(
        schema: RxJsonSchema<RxDocType>,
        indexes: string[][]
    ): RxJsonSchema<RxDocType> {
        schema = clone(schema);
        schema.indexes = indexes;

        const indexFields = indexes.flat();
        const required = ensureNotFalsy(schema.required);
        if (required) {
            indexFields.forEach(indexField => {
                if (!required.includes(indexField as any)) {
                    (required as any).push(indexField);
                }
                const topLevelField = indexField.split('.')[0];
                if (!required.includes(topLevelField as any)) {
                    (required as any).push(topLevelField);
                }
            });
        }

        return schema;
    }
    function testCorrectQueries<RxDocType>(
        input: TestCorrectQueriesInput<RxDocType>
    ) {

        if (input.notRunIfTrue && input.notRunIfTrue()) {
            return;
        }


        it(input.testTitle, async () => {
            const schema = fillWithDefaultSettings(clone(input.schema));
            const primaryPath = getPrimaryFieldOfPrimaryKey(schema.primaryKey);
            const storageInstance = await config.storage.getStorage().createStorageInstance<RxDocType>({
                databaseInstanceToken: randomToken(10),
                databaseName: randomToken(12),
                collectionName: randomToken(12),
                schema,
                options: {},
                multiInstance: false,
                devMode: true
            });


            const rawDocsData = input.data.map(row => {
                const writeData = Object.assign(
                    {},
                    row,
                    {
                        _deleted: false,
                        _attachments: {},
                        _meta: {
                            lwt: now()
                        },
                        _rev: EXAMPLE_REVISION_1
                    }
                );
                return writeData;
            });
            const bulkWriteResult = await storageInstance.bulkWrite(
                rawDocsData.map(document => ({ document })),
                TEST_CONTEXT
            );
            if (bulkWriteResult.error.length > 0) {
                throw new Error('bulkWrite(' + input.testTitle + ') error: ' + JSON.stringify(bulkWriteResult.error, null, 4));
            }

            /**
             * Run the RxCollection queries with and without the result window buffer
             * of event-reduce, to ensure both return the same results.
             */
            const variants = await Promise.all(RESULT_WINDOW_BUFFER_VARIANTS.map(async (variant) => {
                const database = await createRxDatabase({
                    name: randomToken(10),
                    storage: wrappedValidateAjvStorage({
                        storage: config.storage.getStorage()
                    }),
                    allowSlowCount: true,
                    eventReduce: variant.eventReduce
                });
                const collections = await database.addCollections({
                    test: {
                        schema: input.schema
                    }
                });
                const collection: RxCollection<RxDocType> = collections.test;
                await collection.bulkInsert(input.data);
                return {
                    name: variant.name,
                    database,
                    collection
                };
            }));

            /**
             * Returns the result ids of the query
             * computed in memory from the given documents.
             */
            function getStaticsResultIds(query: MangoQuery<RxDocType>, docs: typeof rawDocsData): string[] {
                const queryForStorage = clone(query) as MangoQuery<RxDocType>;
                if (!queryForStorage.selector) {
                    queryForStorage.selector = {};
                }
                (queryForStorage.selector as any)._deleted = false;
                const normalizedQuery = normalizeMangoQuery(schema, queryForStorage);
                const skip = normalizedQuery.skip ? normalizedQuery.skip : 0;
                const limit = normalizedQuery.limit ? normalizedQuery.limit : Infinity;
                const queryMatcher = getQueryMatcher(schema, normalizedQuery);
                const sortComparator = getSortComparator(schema, normalizedQuery);
                return docs.slice(0)
                    .filter(d => queryMatcher(d as any))
                    .sort(sortComparator as any)
                    .slice(skip, skip + limit)
                    .map(d => (d as any)[primaryPath]);
            }

            for (const queryData of input.queries) {
                if (!queryData) {
                    continue;
                }

                const queryForStorage = clone(queryData.query) as MangoQuery<RxDocType>;
                if (!queryForStorage.selector) {
                    queryForStorage.selector = {};
                }
                (queryForStorage.selector as any)._deleted = false;
                if (queryForStorage.index) {
                    (queryForStorage.index as any).unshift('_deleted');
                }
                const normalizedQuery = deepFreeze(normalizeMangoQuery(schema, queryForStorage));
                const skip = normalizedQuery.skip ? normalizedQuery.skip : 0;
                const limit = normalizedQuery.limit ? normalizedQuery.limit : Infinity;
                const skipPlusLimit = skip + limit;

                const preparedQuery = prepareQuery<RxDocType>(
                    schema,
                    normalizedQuery
                );

                // Test output of RxStorageStatics
                const queryMatcher = getQueryMatcher(schema, normalizedQuery);
                const sortComparator = getSortComparator(schema, normalizedQuery);
                const staticsResult = rawDocsData.slice(0)
                    .filter(d => queryMatcher(d))
                    .sort(sortComparator)
                    .slice(skip, skipPlusLimit);
                const resultStaticsIds = staticsResult.map(d => (d as any)[primaryPath]);
                try {
                    assert.deepStrictEqual(resultStaticsIds, queryData.expectedResultDocIds);
                } catch (err) {
                    console.log('WRONG QUERY RESULTS FROM STATICS: ' + queryData.info);
                    console.dir({
                        queryData,
                        resultStaticsIds
                    });

                    throw err;
                }


                // Test correct selectorSatisfiedByIndex
                if (typeof queryData.selectorSatisfiedByIndex !== 'undefined') {
                    const queryPlan = getQueryPlan(schema, normalizedQuery);
                    try {
                        assert.strictEqual(
                            queryPlan.selectorSatisfiedByIndex,
                            queryData.selectorSatisfiedByIndex
                        );
                    } catch (err) {
                        console.log('WRONG selectorSatisfiedByIndex IN QUERY PLAN: ' + queryData.info);
                        console.dir(queryData);
                        console.dir(queryPlan);
                        throw err;
                    }
                }

                // Test output of RxStorageInstance.query();
                const resultFromStorage = await storageInstance.query(preparedQuery);
                const resultIds = resultFromStorage.documents.map(d => (d as any)[primaryPath]);
                try {
                    assert.deepStrictEqual(resultIds, queryData.expectedResultDocIds);
                } catch (err) {
                    console.log('WRONG QUERY RESULTS FROM RxStorageInstance.query(): ' + queryData.info);
                    console.dir({
                        resultIds,
                        expectedResultDocIds: queryData.expectedResultDocIds,
                        resultFromStorage: resultFromStorage.documents,
                        queryData,
                        preparedQuery
                    });
                    throw err;
                }

                // Test output of RxCollection.find()
                for (const variant of variants) {
                    const rxQuery = variant.collection.find(queryData.query);
                    const resultFromCollection = await rxQuery.exec();
                    const resultFromCollectionIds = resultFromCollection.map(d => d.primary);
                    try {
                        assert.deepStrictEqual(resultFromCollectionIds, queryData.expectedResultDocIds);
                    } catch (err) {
                        console.log('WRONG QUERY RESULTS FROM RxCollection.find() ' + variant.name + ': ' + queryData.info);
                        console.dir({
                            queryData,
                            resultFromCollectionIds,
                            preparedQuery: rxQuery.getPreparedQuery()
                        });
                        throw err;
                    }
                    const byId = await variant.collection.findByIds(resultFromCollectionIds).exec();
                    resultFromCollectionIds.forEach(id => assert.ok(byId.has(id), 'findById must have same output'));
                }


                // Test output of .count()
                if (
                    !queryData.query.limit &&
                    !queryData.query.skip
                ) {
                    const countResult = await storageInstance.count(preparedQuery);
                    try {
                        assert.strictEqual(
                            countResult.count,
                            queryData.expectedResultDocIds.length
                        );
                    } catch (err) {
                        console.log('WRONG QUERY RESULTS FROM .count(): ' + queryData.info);
                        console.dir(queryData);
                        throw err;
                    }
                }
            }

            /**
             * Remove all documents one by one and then insert them again.
             * After each write, every query must return the same results
             * with and without the result window buffer, as computed in memory.
             * The queries are subscribed, so the same RxQuery instances
             * are updated by event-reduce instead of running again.
             */
            const queries = input.queries.filter(q => !!q).map(q => ensureNotFalsy(q));
            const liveQueries = variants.map(variant => queries.map(queryData => {
                const rxQuery = variant.collection.find(queryData.query);
                return {
                    queryData,
                    rxQuery,
                    sub: rxQuery.$.subscribe()
                };
            }));
            const presentIds = new Set<string>(rawDocsData.map(d => (d as any)[primaryPath]));
            async function ensureAllQueriesCorrect(context: string) {
                const currentDocs = rawDocsData.filter(d => presentIds.has((d as any)[primaryPath]));
                for (let variantIndex = 0; variantIndex < variants.length; variantIndex++) {
                    for (const liveQuery of liveQueries[variantIndex]) {
                        const expected = getStaticsResultIds(liveQuery.queryData.query, currentDocs);
                        const resultIds = (await liveQuery.rxQuery.exec()).map(d => d.primary);
                        try {
                            assert.deepStrictEqual(resultIds, expected);
                        } catch (err) {
                            console.log('WRONG QUERY RESULTS ' + context + ' ' + variants[variantIndex].name + ': ' + liveQuery.queryData.info);
                            console.dir({
                                query: liveQuery.queryData.query,
                                resultIds,
                                expected
                            });
                            throw err;
                        }
                    }
                }
            }
            await ensureAllQueriesCorrect('before writes');
            for (const docData of input.data) {
                const id: string = (docData as any)[primaryPath];
                for (const variant of variants) {
                    const doc = await variant.collection.findOne(id).exec(true);
                    await doc.remove();
                }
                presentIds.delete(id);
                await ensureAllQueriesCorrect('after removing ' + id);
            }
            for (const docData of input.data) {
                const id: string = (docData as any)[primaryPath];
                for (const variant of variants) {
                    await variant.collection.insert(docData);
                }
                presentIds.add(id);
                await ensureAllQueriesCorrect('after inserting ' + id);
            }
            liveQueries.flat().forEach(liveQuery => liveQuery.sub.unsubscribe());

            await Promise.all([
                ...variants.map(variant => variant.database.remove()),
                storageInstance.close()
            ]);
        });
    }

    testCorrectQueries<HumanDocumentType>({
        testTitle: '$gt/$gte',
        data: [
            schemaObjects.humanData('aa', 10, 'alice'),
            schemaObjects.humanData('bb', 20, 'bob'),
            /**
             * One must have a longer id
             * because we had many bugs around how padLeft
             * works on custom indexes.
             */
            schemaObjects.humanData('cc-looong-id', 30, 'carol'),
            schemaObjects.humanData('dd', 40, 'dave'),
            schemaObjects.humanData('ee', 50, 'eve')
        ],
        schema: withIndexes(human, [
            ['age'],
            ['age', 'firstName'],
            ['firstName'],
            ['passportId']
        ]),
        queries: [
            {
                info: 'normal $gt by number',
                query: {
                    selector: {
                        age: {
                            $gt: 20
                        }
                    },
                    sort: [{ age: 'asc' }]
                },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: [
                    'cc-looong-id',
                    'dd',
                    'ee'
                ]
            },
            {
                info: 'normal $gte',
                query: {
                    selector: {
                        age: {
                            $gte: 20
                        }
                    },
                    sort: [{ age: 'asc' }]
                },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: [
                    'bb',
                    'cc-looong-id',
                    'dd',
                    'ee'
                ]
            },
            {
                info: '$gt on primary key',
                query: {
                    selector: {
                        passportId: {
                            $gt: 'dd'
                        }
                    },
                    sort: [{ passportId: 'asc' }]
                },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: [
                    'ee'
                ]
            },
            {
                info: '$gt and $gte on same field',
                query: {
                    selector: {
                        age: {
                            $gte: 40,
                            $gt: 19,
                        },
                    },
                    sort: [{ age: 'asc' }]
                },
                expectedResultDocIds: [
                    'dd',
                    'ee'
                ]
            },
            {
                info: 'sort by something that is not in the selector',
                query: {
                    selector: {
                        age: {
                            $gt: 20
                        }
                    },
                    sort: [{ passportId: 'asc' }]
                },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: [
                    'cc-looong-id',
                    'dd',
                    'ee'
                ]
            },
            {
                info: 'with string comparison',
                query: {
                    selector: {
                        firstName: {
                            $gt: 'bob'
                        }
                    }
                },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: [
                    'cc-looong-id',
                    'dd',
                    'ee'
                ]
            },
            {
                info: 'compare more than one field',
                query: {
                    selector: {
                        age: {
                            $gt: 20
                        },
                        firstName: {
                            $gt: 'a'
                        }
                    }
                },
                selectorSatisfiedByIndex: false,
                expectedResultDocIds: [
                    'cc-looong-id',
                    'dd',
                    'ee'
                ]
            }
        ]
    });
    testCorrectQueries<HumanDocumentType>({
        testTitle: '$lt/$lte',
        data: [
            schemaObjects.humanData('aa', 10, 'alice'),
            schemaObjects.humanData('bb', 20, 'bob'),
            /**
             * One must have a longer id
             * because we had many bugs around how padLeft
             * works on custom indexes.
             */
            schemaObjects.humanData('cc-looong-id', 30, 'carol'),
            schemaObjects.humanData('dd', 40, 'dave'),
            schemaObjects.humanData('ee', 50, 'eve')
        ],
        schema: withIndexes(human, [
            ['age'],
            ['age', 'firstName'],
            ['firstName'],
            ['passportId']
        ]),
        queries: [
            {
                info: 'normal $lt',
                query: {
                    selector: {
                        age: {
                            $lt: 40
                        }
                    },
                    sort: [{ age: 'asc' }]
                },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: [
                    'aa',
                    'bb',
                    'cc-looong-id'
                ]
            },
            {
                info: 'normal $lte',
                query: {
                    selector: {
                        age: {
                            $lte: 40
                        }
                    },
                    sort: [{ age: 'asc' }]
                },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: [
                    'aa',
                    'bb',
                    'cc-looong-id',
                    'dd'
                ]
            },
            {
                info: 'sort by something that is not in the selector',
                query: {
                    selector: {
                        age: {
                            $lt: 40
                        }
                    },
                    sort: [{ passportId: 'asc' }]
                },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: [
                    'aa',
                    'bb',
                    'cc-looong-id'
                ]
            },
            {
                /**
                 * @link https://github.com/pubkey/rxdb/pull/4751
                 */
                info: '$lt on primaryKey',
                query: {
                    selector: {
                        passportId: {
                            $lt: 'bb'
                        }
                    },
                    sort: [{ passportId: 'asc' }]
                },
                expectedResultDocIds: [
                    'aa'
                ]
            },
            {
                info: 'compare more than one field',
                query: {
                    selector: {
                        age: {
                            $lt: 40
                        },
                        firstName: {
                            $lt: 'd'
                        }
                    }
                },
                selectorSatisfiedByIndex: false,
                expectedResultDocIds: [
                    'aa',
                    'bb',
                    'cc-looong-id'
                ]
            }
        ]
    });
    testCorrectQueries<NestedHumanDocumentType>({
        testTitle: 'nested properties',
        data: [
            schemaObjects.nestedHumanData({
                passportId: 'aaa',
                mainSkill: {
                    level: 6,
                    name: 'zzz'
                }
            }),
            schemaObjects.nestedHumanData({
                passportId: 'bbb',
                mainSkill: {
                    level: 4,
                    name: 'ttt'
                }
            }),
            schemaObjects.nestedHumanData({
                passportId: 'ccc',
                mainSkill: {
                    level: 3,
                    name: 'ccc'
                }
            })
        ],
        schema: withIndexes(nestedHuman, [
            ['mainSkill.level'],
            ['mainSkill.name']
        ]),
        queries: [
            {
                info: 'sort by nested mainSkill.name',
                query: {
                    selector: {
                    },
                    sort: [{ 'mainSkill.name': 'asc' }]
                },
                expectedResultDocIds: [
                    'ccc',
                    'bbb',
                    'aaa'
                ]
            },
            {
                info: 'sort by nested mainSkill.name descending',
                query: {
                    selector: {
                    },
                    sort: [{ 'mainSkill.name': 'desc' }]
                },
                expectedResultDocIds: [
                    'aaa',
                    'bbb',
                    'ccc'
                ]
            }
        ]
    });
    testCorrectQueries<SimpleHumanV3DocumentType>({
        testTitle: '$or',
        data: [
            schemaObjects.simpleHumanV3Data({
                passportId: 'aaa',
                oneOptional: 'A'
            }),
            schemaObjects.simpleHumanV3Data({
                passportId: 'bbb',
                oneOptional: 'B'
            }),
            schemaObjects.simpleHumanV3Data({
                passportId: 'ccc'
            })
        ],
        schema: withIndexes(humanMinimal, [
        ]),
        queries: [
            {
                info: 'match A or B',
                query: {
                    selector: {
                        $or: [
                            {
                                passportId: 'aaa'
                            },
                            {
                                passportId: 'bbb'
                            }
                        ]
                    },
                    sort: [{ 'passportId': 'asc' }]
                },
                expectedResultDocIds: [
                    'aaa',
                    'bbb'
                ]
            },
            {
                info: 'match with optional field',
                query: {
                    selector: {
                        passportId: {
                            $eq: 'ccc'
                        },
                        $or: [
                            {
                                oneOptional: {
                                    $ne: 'foobar1'
                                }
                            },
                            {
                                oneOptional: {
                                    $ne: 'foobar2'
                                }
                            }
                        ]
                    },
                    sort: [{ 'passportId': 'asc' }]
                },
                expectedResultDocIds: [
                    'ccc'
                ]
            },
            {
                info: 'match non on non-existing optional field',
                query: {
                    selector: {
                        passportId: {
                            $eq: 'foobar'
                        },
                        $or: [
                            {
                                oneOptional: {
                                    $ne: 'foobar1'
                                }
                            },
                            {
                                oneOptional: {
                                    $ne: 'foobar2'
                                }
                            }
                        ]
                    },
                    sort: [{ 'passportId': 'asc' }]
                },
                expectedResultDocIds: []
            }
        ]
    });
    testCorrectQueries<HumanDocumentType>({
        testTitle: '$in',
        data: [
            schemaObjects.humanData('aa', 10, 'alice'),
            schemaObjects.humanData('bb', 20, 'bob'),
            schemaObjects.humanData('cc', 30, 'carol'),
            schemaObjects.humanData('dd', 40, 'dave'),
            schemaObjects.humanData('ee', 50, 'eve')
        ],
        schema: schemas.human,
        queries: [
            {
                info: 'get first',
                query: {
                    selector: {
                        firstName: {
                            $in: ['alice']
                        },
                    },
                    sort: [{ passportId: 'asc' }]
                },
                expectedResultDocIds: [
                    'aa'
                ]
            },
            {
                info: 'get by multiple',
                query: {
                    selector: {
                        firstName: {
                            $in: ['alice', 'bob']
                        },
                    },
                    sort: [{ passportId: 'asc' }]
                },
                expectedResultDocIds: [
                    'aa',
                    'bb'
                ]
            },
            {
                info: 'get none matching',
                query: {
                    selector: {
                        firstName: {
                            $in: ['foobar', 'barfoo']
                        },
                    },
                    sort: [{ passportId: 'asc' }]
                },
                expectedResultDocIds: []
            },
            {
                info: 'get by primary key',
                query: {
                    selector: {
                        passportId: {
                            $in: ['aa', 'cc', 'ee']
                        }
                    }
                },
                expectedResultDocIds: ['aa', 'cc', 'ee']
            }
        ]
    });
    /**
     * @link https://github.com/pubkey/rxdb/issues/8631
     * The query planner uses the min/max of the $in values
     * as scan range on the index. Documents whose value lies
     * inside that range without being one of the $in values
     * must still be filtered out.
     */
    testCorrectQueries<HumanDocumentType>({
        testTitle: '$in with index use',
        data: [
            schemaObjects.humanData('aa', 3, 'aaron'),
            schemaObjects.humanData('bb', 10, 'aaron'),
            schemaObjects.humanData('cc', 4, 'carol'),
            schemaObjects.humanData('dd', 2, 'dave'),
            schemaObjects.humanData('ee', 1, 'jack'),
            schemaObjects.humanData('ff', 30, 'zoe')
        ],
        schema: withIndexes(human, [
            ['firstName', 'age']
        ]),
        queries: [
            {
                info: '$in combined with range operator and desc sort',
                query: {
                    selector: {
                        firstName: {
                            $in: ['aaron', 'jack', 'carol']
                        },
                        age: {
                            $lt: 5
                        }
                    },
                    sort: [
                        { age: 'desc' },
                        { passportId: 'asc' }
                    ],
                    index: ['firstName', 'age'],
                    limit: 50
                },
                selectorSatisfiedByIndex: false,
                expectedResultDocIds: [
                    'cc',
                    'aa',
                    'ee'
                ]
            },
            {
                info: '$in values that span the whole index range',
                query: {
                    selector: {
                        firstName: {
                            $in: ['aaron', 'zoe']
                        }
                    },
                    sort: [{ passportId: 'asc' }],
                    index: ['firstName', 'age']
                },
                selectorSatisfiedByIndex: false,
                expectedResultDocIds: [
                    'aa',
                    'bb',
                    'ff'
                ]
            },
            {
                info: '$in with mixed value types must not use the min/max bounds',
                query: {
                    selector: {
                        firstName: {
                            $in: ['aaron', 42]
                        } as any
                    },
                    sort: [{ passportId: 'asc' }],
                    index: ['firstName', 'age']
                },
                selectorSatisfiedByIndex: false,
                expectedResultDocIds: [
                    'aa',
                    'bb'
                ]
            }
        ]
    });
    /**
     * $in must not only work on strings but also on
     * arrays.
     */
    testCorrectQueries<SimpleHeroArrayDocumentType>({
        testTitle: '$in for array fields named skills',
        data: [
            { name: 'alice', skills: ['a', 'b', 'c'] },
            { name: 'bob', skills: ['c', 'd', 'e'] }
        ],
        schema: schemas.simpleArrayHero,
        queries: [
            {
                info: 'get first',
                query: {
                    selector: {
                        skills: {
                            $in: ['a']
                        },
                    }
                },
                expectedResultDocIds: [
                    'alice'
                ]
            },
            {
                info: 'get by multiple',
                query: {
                    selector: {
                        skills: {
                            $in: ['c']
                        },
                    }
                },
                expectedResultDocIds: [
                    'alice',
                    'bob'
                ]
            },
            {
                info: 'get none matching',
                query: {
                    selector: {
                        skills: {
                            $in: ['aa']
                        },
                    }
                },
                expectedResultDocIds: []
            }
        ]
    });
    testCorrectQueries<HumanDocumentType>({
        testTitle: '$nin',
        data: [
            schemaObjects.humanData('aa', 10, 'alice'),
            schemaObjects.humanData('bb', 20, 'bob'),
            schemaObjects.humanData('cc', 30, 'carol')
        ],
        schema: schemas.human,
        queries: [
            {
                info: 'get all but first',
                query: {
                    selector: {
                        firstName: {
                            $nin: ['alice']
                        },
                    },
                    sort: [{ passportId: 'asc' }]
                },
                expectedResultDocIds: [
                    'bb',
                    'cc'
                ]
            },
            {
                info: 'get all but multiple',
                query: {
                    selector: {
                        firstName: {
                            $nin: ['alice', 'bob']
                        },
                    },
                    sort: [{ passportId: 'asc' }]
                },
                expectedResultDocIds: [
                    'cc'
                ]
            },
            {
                info: 'get all matching',
                query: {
                    selector: {
                        firstName: {
                            $nin: ['foobar', 'barfoo']
                        },
                    },
                    sort: [{ passportId: 'asc' }]
                },
                expectedResultDocIds: [
                    'aa',
                    'bb',
                    'cc'
                ]
            },
            {
                info: 'get by primary key',
                query: {
                    selector: {
                        passportId: {
                            $nin: ['aa', 'cc']
                        }
                    }
                },
                expectedResultDocIds: ['bb']
            }
        ]
    });
    testCorrectQueries<HeroArrayDocumentType>({
        testTitle: '$elemMatch/$size',
        data: [
            {
                name: 'foo1',
                skills: [
                    {
                        name: 'bar1',
                        damage: 10
                    },
                    {
                        name: 'bar2',
                        damage: 5
                    },
                ],
            },
            {
                name: 'foo2',
                skills: [
                    {
                        name: 'bar3',
                        damage: 10
                    },
                    {
                        name: 'bar4',
                        damage: 10
                    },
                ],
            },
            {
                name: 'foo3',
                skills: [
                    {
                        name: 'bar5',
                        damage: 5
                    },
                ],
            }
        ],
        schema: schemas.heroArray,
        queries: [
            {
                info: '$elemMatch',
                query: {
                    selector: {
                        skills: {
                            $elemMatch: {
                                damage: 5
                            }
                        },
                    },
                    sort: [{ name: 'asc' }]
                },
                selectorSatisfiedByIndex: false,
                expectedResultDocIds: [
                    'foo1',
                    'foo3'
                ]
            },
            {
                info: '$elemMatch with other operator',
                query: {
                    selector: {
                        name: {
                            $eq: 'foo3'
                        },
                        skills: {
                            $elemMatch: {
                                damage: 5
                            }
                        },
                    },
                    sort: [{ name: 'asc' }]
                },
                selectorSatisfiedByIndex: false,
                expectedResultDocIds: [
                    'foo3'
                ]
            },
            {
                info: '$elemMatch with regex operator payload',
                query: {
                    selector: {
                        skills: {
                            $elemMatch: {
                                name: {
                                    $regex: '^bar[13]$',
                                    $options: 'i'
                                }
                            }
                        },
                    },
                    sort: [{ name: 'asc' }]
                },
                selectorSatisfiedByIndex: false,
                expectedResultDocIds: [
                    'foo1',
                    'foo2'
                ]
            },
            {
                info: '$elemMatch with nested logical operator',
                query: {
                    selector: {
                        skills: {
                            $elemMatch: {
                                $or: [
                                    {
                                        damage: 5
                                    },
                                    {
                                        name: {
                                            $regex: '^bar4$'
                                        }
                                    }
                                ]
                            }
                        },
                    },
                    sort: [{ name: 'asc' }]
                },
                selectorSatisfiedByIndex: false,
                expectedResultDocIds: [
                    'foo1',
                    'foo2',
                    'foo3'
                ]
            },
            {
                info: '$size',
                query: {
                    selector: {
                        skills: {
                            $size: 1
                        },
                    },
                    sort: [{ name: 'asc' }]
                },
                selectorSatisfiedByIndex: false,
                expectedResultDocIds: [
                    'foo3'
                ]
            },
        ]
    });
    testCorrectQueries({
        testTitle: '$elemMatch nested arrays with regex',
        data: [
            {
                id: 'a',
                groups: [
                    {
                        name: 'admins',
                        tags: ['Owner', 'Ops']
                    },
                    {
                        name: 'users',
                        tags: ['read']
                    }
                ]
            },
            {
                id: 'b',
                groups: [
                    {
                        name: 'guests',
                        tags: ['ops']
                    }
                ]
            },
            {
                id: 'c',
                groups: [
                    {
                        name: 'admins',
                        tags: ['audit']
                    }
                ]
            }
        ],
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: {
                    type: 'string',
                    maxLength: 100
                },
                groups: {
                    type: 'array',
                    items: {
                        type: 'object',
                        properties: {
                            name: {
                                type: 'string'
                            },
                            tags: {
                                type: 'array',
                                items: {
                                    type: 'string'
                                }
                            }
                        }
                    }
                }
            },
            required: ['id', 'groups']
        },
        queries: [
            {
                info: '$elemMatch on normal object array fields',
                query: {
                    selector: {
                        groups: {
                            $elemMatch: {
                                name: 'admins'
                            }
                        }
                    },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: [
                    'a',
                    'c'
                ]
            },
            {
                info: 'nested $elemMatch with regex/$options payload',
                query: {
                    selector: {
                        groups: {
                            $elemMatch: {
                                tags: {
                                    $elemMatch: {
                                        $regex: '^ops$',
                                        $options: 'i'
                                    }
                                }
                            }
                        }
                    },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: [
                    'a',
                    'b'
                ]
            }
        ]
    });
    testCorrectQueries({
        testTitle: '$eq operator',
        data: [
            {
                id: 'zero',
                nonPrimaryString: 'zero',
                integer: 0,
                number: 0,
                boolean: false,
                null: 'not-null'
            },
            {
                id: 'one',
                nonPrimaryString: 'one',
                integer: 1,
                number: 1,
                boolean: true,
                null: null
            },
            {
                id: 'two',
                nonPrimaryString: 'two',
                integer: 2,
                number: 2,
                boolean: false,
                null: 'not-null'
            }
        ],
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: {
                    type: 'string',
                    maxLength: 100
                },
                nonPrimaryString: {
                    type: 'string'
                },
                integer: {
                    type: 'integer'
                },
                number: {
                    type: 'number'
                },
                boolean: {
                    type: 'boolean'
                },
                null: {
                    type: ['null', 'string']
                }
            },
            indexes: [
                // boolean indexing was broken on some storages
                'boolean'
            ],
            required: [
                'id',
                'nonPrimaryString',
                'integer',
                'number',
                'boolean'
            ],
        },
        queries: [
            {
                info: '$eq primary key',
                query: {
                    selector: {
                        id: {
                            $eq: 'one'
                        }
                    },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: [
                    'one'
                ]
            },
            {
                info: '$eq non-primary string',
                query: {
                    selector: {
                        nonPrimaryString: {
                            $eq: 'one'
                        }
                    },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: [
                    'one'
                ]
            },
            {
                info: '$eq integer',
                query: {
                    selector: {
                        integer: {
                            $eq: 1
                        }
                    },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: [
                    'one'
                ]
            },
            {
                info: '$eq number',
                query: {
                    selector: {
                        number: {
                            $eq: 1
                        }
                    },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: [
                    'one'
                ]
            },
            {
                info: '$eq boolean',
                query: {
                    selector: {
                        boolean: {
                            $eq: true
                        }
                    },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: [
                    'one'
                ]
            },
            {
                info: '$eq null',
                query: {
                    selector: {
                        null: {
                            $eq: null
                        }
                    },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: [
                    'one'
                ]
            },
            {
                info: '$or with $eq null',
                query: {
                    selector: {
                        $or: [
                            {
                                null: null
                            },
                            {
                                null: 'not-null',
                                id: 'two',
                            }
                        ]
                    },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: [
                    'one',
                    'two'
                ]
            }
        ]
    });
    /**
     * @link https://github.com/pubkey/rxdb/issues/4571
     */
    testCorrectQueries({
        testTitle: '$eq operator with composite primary key',
        data: [
            {
                id: 'one',
                key: 'one|1|1',
                string: 'one',
                number: 1,
                integer: 1,
            },
            {
                id: 'two',
                key: 'two|1|1',
                string: 'two',
                number: 1,
                integer: 1,
            },
            {
                id: 'three',
                key: 'one|2|1',
                string: 'one',
                number: 2,
                integer: 1,
            },
        ],
        schema: {
            version: 0,
            indexes: ['string', ['number', 'integer']],
            primaryKey: {
                key: 'key',
                fields: ['string', 'number', 'integer'],
                separator: '|',
            },
            type: 'object',
            properties: {
                key: {
                    maxLength: 100,
                    type: 'string',
                },
                id: {
                    maxLength: 100,
                    type: 'string',
                },
                string: {
                    maxLength: 50,
                    type: 'string',
                },
                number: {
                    type: 'number',
                    minimum: 0,
                    maximum: 100,
                    multipleOf: 1,
                },
                integer: {
                    type: 'integer',
                    minimum: 0,
                    maximum: 100,
                    multipleOf: 1,
                },
            },
            required: ['id', 'key', 'string', 'number', 'integer'],
        },
        queries: [
            {
                info: '$eq primary key 2',
                query: {
                    selector: {
                        id: {
                            $eq: 'one',
                        },
                    },
                    sort: [{ id: 'asc' }],
                },
                expectedResultDocIds: ['one|1|1'],
            },
            {
                info: '$eq by key',
                query: {
                    selector: {
                        key: {
                            $eq: 'one|1|1',
                        },
                    },
                    sort: [{ id: 'asc' }],
                },
                expectedResultDocIds: ['one|1|1'],
            },
            {
                info: '$eq by composite key fields',
                query: {
                    selector: {
                        $and: [
                            {
                                string: {
                                    $eq: 'one',
                                },
                            },
                            {
                                number: {
                                    $eq: 1,
                                },
                                integer: {
                                    $eq: 1,
                                },
                            },
                        ],
                    },
                    sort: [{ number: 'desc', integer: 'desc' }],
                },
                expectedResultDocIds: ['one|1|1'],
            },
        ],
    });
    /**
     * @link https://github.com/pubkey/rxdb/issues/5273
     */
    testCorrectQueries<{
        id: string;
        hasHighlights: number;
        lastOpenedAt: number;
        exists: number;
    }>({
        testTitle: 'issue: compound index has wrong range',
        data: [
            {
                id: '1',
                exists: 1,
                hasHighlights: 1,
                lastOpenedAt: 1600000000000
            },
            {
                id: '2',
                exists: 1,
                hasHighlights: 1,
                lastOpenedAt: 1700000000000
            }
        ],
        schema: {
            version: 0,
            indexes: [
                ['exists', 'hasHighlights', 'lastOpenedAt']
            ],
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: {
                    type: 'string',
                    maxLength: 1
                },
                hasHighlights: {
                    type: 'integer',
                    minimum: 0,
                    maximum: 1,
                    multipleOf: 1
                },
                lastOpenedAt: {
                    type: 'integer',
                    minimum: 0,
                    maximum: Number.MAX_SAFE_INTEGER,
                    multipleOf: 1,
                },
                exists: {
                    type: 'integer',
                    minimum: 0,
                    maximum: 1,
                    multipleOf: 1
                },
            },
            required: ['id', 'hasHighlights', 'lastOpenedAt', 'exists']
        },
        queries: [
            {
                info: 'multiple operators',
                query: {
                    selector: {
                        exists: 1,
                        lastOpenedAt: {
                            $gte: 1600000000000,
                            $lte: 1650000000000
                        }
                    }
                },
                selectorSatisfiedByIndex: false,
                expectedResultDocIds: ['1']
            },
            {
                info: 'multiple operators 2',
                query: {
                    selector: {
                        exists: 1,
                        lastOpenedAt: {
                            $gte: 1600000000000
                        }
                    }
                },
                selectorSatisfiedByIndex: false,
                expectedResultDocIds: ['1', '2']
            },
            {
                info: 'all operators in index',
                query: {
                    selector: {
                        exists: 1,
                        hasHighlights: 1,
                        lastOpenedAt: {
                            $gte: 1600000000000
                        }
                    }
                },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: ['1', '2']
            }
        ],
    });
    testCorrectQueries({
        testTitle: '$type',
        data: [
            {
                foo: '1',
                bar: 'test'
            },
            {
                foo: '2',
                bar: 2.0
            }
        ],
        schema: {
            version: 0,
            primaryKey: 'foo',
            type: 'object',
            properties: {
                foo: {
                    type: 'string',
                    maxLength: 100
                },
                bar: {
                    oneOf: [
                        {
                            type: 'string'
                        },
                        {
                            type: 'number'
                        }
                    ]
                },
            },
            required: ['foo', 'bar'],
        },
        queries: [
            {
                info: '$type string',
                query: {
                    selector: {
                        bar: {
                            $type: 'string'
                        }
                    },
                    sort: [{ foo: 'asc' }]
                },
                expectedResultDocIds: [
                    '1'
                ]
            },
            {
                info: '$type number',
                query: {
                    selector: {
                        bar: {
                            $type: 'number'
                        }
                    },
                    sort: [{ foo: 'asc' }]
                },
                expectedResultDocIds: [
                    '2'
                ]
            },
        ]
    });
    testCorrectQueries<{
        _id: string;
        name: string;
        gender: string;
        age: number;
    }>({
        testTitle: 'issue: wrong results on complex index',
        data: [
            {
                '_id': 'nogljngyvo',
                'name': 'cjbovwbzjx',
                'gender': 'f',
                'age': 18
            },
            {
                '_id': 'zmbznyggnu',
                'name': 'rpjljekeoy',
                'gender': 'm',
                'age': 3
            },
            {
                '_id': 'hauezldqea',
                'name': 'ckjndqrthh',
                'gender': 'f',
                'age': 20
            },
            {
                '_id': 'utarwoqkav',
                'name': 'thfubuvqwr',
                'gender': 'm',
                'age': 12
            }
        ],
        schema: {
            primaryKey: '_id',
            type: 'object',
            version: 0,
            properties: {
                _id: {
                    type: 'string',
                    maxLength: 20
                },
                name: {
                    type: 'string',
                    maxLength: 20
                },
                gender: {
                    type: 'string',
                    enum: ['f', 'm', 'x'],
                    maxLength: 1
                },
                age: {
                    type: 'number',
                    minimum: 0,
                    maximum: 100,
                    multipleOf: 1
                }
            },
            required: [
                '_id',
                'name',
                'gender',
                'age'
            ],
            indexes: [
                [
                    'name',
                    'gender',
                    'age',
                    '_id'
                ],
                [
                    'gender',
                    'age',
                    'name',
                    '_id'
                ],
                [
                    'age',
                    'name',
                    'gender',
                    '_id'
                ]
            ]
        },
        queries: [
            {
                info: 'complex query on index',
                query: {
                    'selector': {
                        'gender': {
                            '$gt': 'x'
                        },
                        'name': {
                            '$lt': 'hqybnsozrv'
                        }
                    },
                    'sort': [
                        {
                            'gender': 'asc'
                        },
                        {
                            'age': 'asc'
                        },
                        {
                            '_id': 'asc'
                        }
                    ],
                    'index': [
                        'name',
                        'gender',
                        'age',
                        '_id'
                    ]
                },
                expectedResultDocIds: []
            },
            {
                info: 'complex query on end of index',
                query: {
                    'selector': {
                        'gender': {
                            '$lt': 'x',
                            '$lte': 'm'
                        },
                    },
                    'sort': [
                        {
                            'age': 'asc'
                        },
                        {
                            'name': 'asc'
                        },
                        {
                            '_id': 'asc'
                        }

                    ],
                    'index': [
                        'gender',
                        'age',
                        'name',
                        '_id'

                    ]
                },
                expectedResultDocIds: ['zmbznyggnu', 'utarwoqkav', 'nogljngyvo', 'hauezldqea']
            },
            {
                info: 'had wrong index string on upper bound',
                query: {
                    'selector': {
                        'age': {
                            '$gte': 4,
                            '$lte': 20
                        },
                        'gender': {
                            '$lt': 'm'
                        },

                    },
                    'sort': [
                        {
                            'name': 'asc'
                        },
                        {
                            '_id': 'asc'
                        }
                    ],
                    'index': [
                        'age',
                        'name',
                        'gender',
                        '_id'
                    ]
                },
                expectedResultDocIds: ['nogljngyvo', 'hauezldqea']
            },
            {
                info: 'had wrong index string on upper bound for $eq',
                query: {
                    'selector': {
                        'age': {
                            '$lte': 12
                        },
                        'gender': {
                            '$lt': 'x',
                            '$eq': 'm'
                        },
                    },
                    'sort': [
                        {
                            '_id': 'asc'
                        }
                    ],
                    'index': [
                        'gender',
                        'age',
                        'name',
                        '_id'
                    ]
                },
                expectedResultDocIds: ['utarwoqkav', 'zmbznyggnu']
            },
        ],
    });

    testCorrectQueries<{
        _id: string;
        name: string;
        gender: string;
        age: number;
    }>({
        testTitle: 'issue: wrong results using skip and limit',
        data: [
            {
                '_id': 'aaaaaa',
                'name': 'odvxvubzto',
                'gender': 'f',
                'age': 7
            },
            {
                '_id': 'bbbbbb',
                'name': 'ftudnsnyek',
                'gender': 'f',
                'age': 14
            },
            {
                '_id': 'cccccc',
                'name': 'ollytrnxkr',
                'gender': 'f',
                'age': 3
            },
            {
                '_id': 'dddddd',
                'name': 'sxzsplrctw',
                'gender': 'f',
                'age': 15
            },
            {
                '_id': 'eeeeee',
                'name': 'gwhtwjinib',
                'gender': 'm',
                'age': 9
            }
        ],
        schema: {
            primaryKey: '_id',
            type: 'object',
            version: 0,
            properties: {
                _id: {
                    type: 'string',
                    maxLength: 20
                },
                name: {
                    type: 'string',
                    maxLength: 20
                },
                gender: {
                    type: 'string',
                    enum: ['f', 'm', 'x'],
                    maxLength: 1
                },
                age: {
                    type: 'number',
                    minimum: 0,
                    maximum: 100,
                    multipleOf: 1
                }
            },
            indexes: [
                [
                    '_id'
                ],
            ]
        },
        queries: [
            {
                info: 'use skip + limit, expecting no results',
                query: {
                    'selector': {
                        'gender': {
                            '$eq': 'f'
                        },
                        'name': {
                            '$gt': 'baavgagzmr',
                            '$lte': 'mzahchkldk'
                        }
                    },
                    'skip': 1,
                    'limit': 5,
                    'sort': [
                        {
                            'gender': 'asc'
                        },
                        {
                            '_id': 'asc'
                        }
                    ],
                    'index': [
                        '_id'
                    ]
                },
                expectedResultDocIds: []
            },
            {
                info: 'use skip + limit, expecting one specific result',
                query: {
                    'selector': {
                        'age': {
                            '$gt': 3
                        },
                        'name': {
                            '$gt': 'enjpqcusiu',
                            '$lt': 'ircrnmjhkd'
                        }
                    },
                    'skip': 1,
                    'limit': 9,
                    'sort': [
                        {
                            'gender': 'asc'
                        },
                        {
                            '_id': 'asc'
                        }
                    ],
                    'index': [
                        '_id'
                    ]
                },
                expectedResultDocIds: ['eeeeee']
            },
        ],
    });
    /**
     * @link https://github.com/pubkey/rxdb/pull/6643
     */
    testCorrectQueries<{
        id: string;
        numberIndex?: number;
    }>({
        testTitle: 'issue: Inserting without an optional index field causes unexpected behavior',
        /**
         * IndexedDB has some non-indexable types, so this does not work in dexie.
         * @link https://github.com/pubkey/rxdb/pull/6643#issuecomment-2505310082
         */
        notRunIfTrue: () => config.storage.name.includes('dexie'),
        data: [
            {
                'id': 'aa',
                'numberIndex': 2,
            },
            {
                'id': 'bb'
            },
            {
                'id': 'cc',
                'numberIndex': 5,
            }
        ],
        schema: {
            primaryKey: 'id',
            type: 'object',
            version: 0,
            properties: {
                id: {
                    type: 'string',
                    maxLength: 20
                },
                numberIndex: {
                    type: 'number',
                    minimum: 1,
                    maximum: 40,
                    multipleOf: 1,
                }
            },
            indexes: ['numberIndex']
        },
        queries: [
            {
                info: 'without selector',
                query: {
                    'selector': {},
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: [
                    'aa',
                    'bb',
                    'cc'
                ]
            },
            {
                info: 'without selector and numberIndex',
                query: {
                    'selector': {},
                    sort: [{ numberIndex: 'asc' }]
                },
                expectedResultDocIds: [
                    'bb',
                    'aa',
                    'cc'
                ]
            }
        ],
    });
    /**
     * @link https://github.com/pubkey/rxdb/issues/6792
     * @link https://github.com/pubkey/rxdb/issues/6792#issuecomment-2624555824
     */
    testCorrectQueries<SimpleHumanV3DocumentType>({
        testTitle: 'Using undefined in a selector must have the same result in all storages',
        data: [
            {
                passportId: 'there',
                oneOptional: 'opt',
                age: 10
            },
            {
                passportId: 'not-there',
                // oneOptional: undefined,
                age: 10
            }
        ],
        schema: schemas.humanMinimal,
        queries: [
            {
                info: 'oneOptional is null',
                query: {
                    'selector': {
                        oneOptional: null
                    } as any,
                    sort: [{ passportId: 'asc' }]
                },
                expectedResultDocIds: [
                    'not-there'
                ]
            },
            {
                info: 'oneOptional does not exist in selector',
                query: {
                    'selector': {},
                    sort: [{ passportId: 'asc' }]
                },
                expectedResultDocIds: [
                    'not-there',
                    'there'
                ]
            },
            {
                info: 'oneOptional is empty object',
                query: {
                    'selector': {
                        oneOptional: {}
                    },
                    sort: [{ passportId: 'asc' }]
                },
                expectedResultDocIds: []
            },
        ],
    });
    testCorrectQueries<{ id: string; name?: string; age?: number; done: boolean; }>({
        testTitle: 'null in a selector on optional indexed fields',
        /**
         * Dexie does not allow indexes on optional fields.
         * @link https://github.com/pubkey/rxdb/pull/6643#issuecomment-2505310082
         */
        notRunIfTrue: () => config.storage.name.includes('dexie'),
        data: [
            { id: 'd1', name: 'alice', age: 10, done: false },
            { id: 'd2', done: true },
            { id: 'd3', name: '', age: 0, done: false }
        ],
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 100 },
                name: { type: 'string', maxLength: 100 },
                age: { type: 'number', minimum: 0, maximum: 100, multipleOf: 1 },
                done: { type: 'boolean' }
            },
            required: ['id', 'done'],
            indexes: ['name', 'age', ['done', 'name']]
        },
        queries: [
            {
                info: 'string $eq null',
                query: { selector: { name: { $eq: null } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d2'],
                selectorSatisfiedByIndex: false
            },
            {
                info: 'number $eq null',
                query: { selector: { age: { $eq: null } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d2'],
                selectorSatisfiedByIndex: false
            },
            {
                info: 'compound index with $eq null',
                query: { selector: { done: true, name: { $eq: null } }, index: ['done', 'name'], sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d2'],
                selectorSatisfiedByIndex: false
            },
            {
                info: 'string $gt null',
                query: { selector: { name: { $gt: null } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: []
            }
        ]
    });
    testCorrectQueries<{ id: string; name: string; age: number; done: boolean; }>({
        testTitle: 'null in a selector on required indexed fields',
        data: [
            { id: 'd1', name: 'alice', age: 10, done: false },
            { id: 'd2', name: '', age: 0, done: true }
        ],
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 100 },
                name: { type: 'string', maxLength: 100 },
                age: { type: 'number', minimum: 0, maximum: 100, multipleOf: 1 },
                done: { type: 'boolean' }
            },
            required: ['id', 'name', 'age', 'done'],
            indexes: ['name', 'age', 'done']
        },
        queries: [
            {
                info: 'string $eq null',
                query: { selector: { name: { $eq: null } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: [],
                selectorSatisfiedByIndex: false
            },
            {
                info: 'number $eq null',
                query: { selector: { age: { $eq: null } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: [],
                selectorSatisfiedByIndex: false
            },
            {
                info: 'boolean $eq null',
                query: { selector: { done: { $eq: null } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: [],
                selectorSatisfiedByIndex: false
            }
        ]
    });

    /**
     * Edge cases for number comparison operators specifically
     * at exact boundary values — verifying that `$gt` with the
     * exact value of a stored document never returns that document,
     * and `$gte` always does. Tests minimum and maximum stored values.
     */
        testCorrectQueries<{
            id: string;
            score: number;
        }>({
            testTitle: 'number comparison at exact boundary values including min/max',
            data: [
                { id: 'aa', score: 0 },
                { id: 'bb', score: 1 },
                { id: 'cc', score: 50 },
                { id: 'dd', score: 99 },
                { id: 'ee', score: 100 }
            ],
            schema: {
                primaryKey: 'id',
                type: 'object',
                version: 0,
                properties: {
                    id: { type: 'string', maxLength: 20 },
                    score: { type: 'number', minimum: 0, maximum: 100, multipleOf: 1 }
                },
                required: ['id', 'score'],
                indexes: ['score']
            },
            queries: [
                {
                    info: '$gt at the minimum stored value excludes it',
                    query: {
                        selector: { score: { $gt: 0 } },
                        sort: [{ score: 'asc' }]
                    },
                    selectorSatisfiedByIndex: true,
                    expectedResultDocIds: ['bb', 'cc', 'dd', 'ee']
                },
                {
                    info: '$gte at the minimum stored value includes it',
                    query: {
                        selector: { score: { $gte: 0 } },
                        sort: [{ score: 'asc' }]
                    },
                    selectorSatisfiedByIndex: true,
                    expectedResultDocIds: ['aa', 'bb', 'cc', 'dd', 'ee']
                },
                {
                    info: '$lt at the maximum stored value excludes it',
                    query: {
                        selector: { score: { $lt: 100 } },
                        sort: [{ score: 'asc' }]
                    },
                    selectorSatisfiedByIndex: true,
                    expectedResultDocIds: ['aa', 'bb', 'cc', 'dd']
                },
                {
                    info: '$lte at the maximum stored value includes it',
                    query: {
                        selector: { score: { $lte: 100 } },
                        sort: [{ score: 'asc' }]
                    },
                    selectorSatisfiedByIndex: true,
                    expectedResultDocIds: ['aa', 'bb', 'cc', 'dd', 'ee']
                },
                {
                    info: '$gt at an intermediate value excludes it',
                    query: {
                        selector: { score: { $gt: 50 } },
                        sort: [{ score: 'asc' }]
                    },
                    selectorSatisfiedByIndex: true,
                    expectedResultDocIds: ['dd', 'ee']
                },
                {
                    info: '$lt at an intermediate value excludes it',
                    query: {
                        selector: { score: { $lt: 50 } },
                        sort: [{ score: 'asc' }]
                    },
                    selectorSatisfiedByIndex: true,
                    expectedResultDocIds: ['aa', 'bb']
                },
                {
                    info: 'single document range with $gte + $lte at same value',
                    query: {
                        selector: { score: { $gte: 50, $lte: 50 } },
                        sort: [{ score: 'asc' }]
                    },
                    expectedResultDocIds: ['cc']
                },
                {
                    info: 'empty range with $gt + $lt at same value',
                    query: {
                        selector: { score: { $gt: 50, $lt: 50 } },
                        sort: [{ score: 'asc' }]
                    },
                    expectedResultDocIds: []
                },
                {
                    info: '$gt at the maximum stored value returns empty',
                    query: {
                        selector: { score: { $gt: 100 } },
                        sort: [{ score: 'asc' }]
                    },
                    selectorSatisfiedByIndex: true,
                    expectedResultDocIds: []
                },
                {
                    info: '$lt at the minimum stored value returns empty',
                    query: {
                        selector: { score: { $lt: 0 } },
                        sort: [{ score: 'asc' }]
                    },
                    selectorSatisfiedByIndex: true,
                    expectedResultDocIds: []
                }
            ]
        });

    testCorrectQueries<{
        id: string;
        temperature: number;
    }>({
        testTitle: 'negative decimal numbers sort and query correctly',
        data: [
            { id: 'a', temperature: -1.9 },
            { id: 'b', temperature: -1.5 },
            { id: 'c', temperature: -1.1 },
            { id: 'd', temperature: -1.0 },
            { id: 'e', temperature: 0.0 },
            { id: 'f', temperature: 1.1 },
            { id: 'g', temperature: 1.5 }
        ],
        schema: {
            primaryKey: 'id',
            type: 'object',
            version: 0,
            properties: {
                id: { type: 'string', maxLength: 20 },
                temperature: { type: 'number', minimum: -100, maximum: 100, multipleOf: 0.01 }
            },
            required: ['id', 'temperature'],
            indexes: ['temperature']
        },
        queries: [
            {
                info: 'sort ascending returns negative decimals in correct order',
                query: {
                    selector: { temperature: { $gte: -2 } },
                    sort: [{ temperature: 'asc' }]
                },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: ['a', 'b', 'c', 'd', 'e', 'f', 'g']
            },
            {
                info: '$gt on a negative decimal excludes smaller values',
                query: {
                    selector: { temperature: { $gt: -1.5 } },
                    sort: [{ temperature: 'asc' }]
                },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: ['c', 'd', 'e', 'f', 'g']
            },
            {
                info: '$lt on a negative decimal excludes larger values',
                query: {
                    selector: { temperature: { $lt: -1.0 } },
                    sort: [{ temperature: 'asc' }]
                },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: ['a', 'b', 'c']
            },
            {
                info: 'range query with negative decimal bounds',
                query: {
                    selector: { temperature: { $gte: -1.5, $lte: -1.1 } },
                    sort: [{ temperature: 'asc' }]
                },
                expectedResultDocIds: ['b', 'c']
            }
        ]
    });

    testCorrectQueries<{
        id: string;
        amount: number;
    }>({
        testTitle: 'indexed number with a multipleOf that is printed in exponent notation',
        data: [
            { id: 'a', amount: 0.75 },
            { id: 'b', amount: 0.5 },
            { id: 'c', amount: 0.25 },
            { id: 'd', amount: 1.5 },
            { id: 'e', amount: 1.25 },
            { id: 'f', amount: 0.00000001 },
            { id: 'g', amount: 0.00000002 },
            { id: 'h', amount: 0.50000002 }
        ],
        schema: {
            primaryKey: 'id',
            type: 'object',
            version: 0,
            properties: {
                id: { type: 'string', maxLength: 20 },
                amount: { type: 'number', minimum: 0, maximum: 1000, multipleOf: 0.00000001 }
            },
            required: ['id', 'amount'],
            indexes: ['amount']
        },
        queries: [
            {
                info: 'sort ascending by the decimals',
                query: {
                    selector: {},
                    sort: [{ amount: 'asc' }]
                },
                expectedResultDocIds: ['f', 'g', 'c', 'b', 'h', 'a', 'e', 'd']
            },
            {
                info: '$gt compares the decimals',
                query: {
                    selector: { amount: { $gt: 0.5 } },
                    sort: [{ amount: 'asc' }]
                },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: ['h', 'a', 'e', 'd']
            },
            {
                info: '$lt compares the decimals',
                query: {
                    selector: { amount: { $lt: 1.5 } },
                    sort: [{ amount: 'asc' }]
                },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: ['f', 'g', 'c', 'b', 'h', 'a', 'e']
            },
            {
                info: 'range on the smallest step',
                query: {
                    selector: { amount: { $gt: 0.00000001, $lte: 0.00000002 } },
                    sort: [{ amount: 'asc' }]
                },
                expectedResultDocIds: ['g']
            }
        ]
    });

    testCorrectQueries<{
        id: string;
        score: number;
    }>({
        testTitle: 'compound index with decimal numbers preserves correct sort order',
        data: [
            { id: 'a', score: 0 },
            { id: 'b', score: 1 },
            { id: 'c', score: 2 },
            { id: 'd', score: 3 },
            { id: 'e', score: 4 },
            { id: 'f', score: 5 }
        ],
        schema: {
            primaryKey: 'id',
            type: 'object',
            version: 0,
            properties: {
                id: { type: 'string', maxLength: 20 },
                score: { type: 'number', minimum: -10, maximum: 10, multipleOf: 0.1 }
            },
            required: ['id', 'score'],
            indexes: ['score']
        },
        queries: [
            {
                info: '$gt on integer value with decimal-precision index',
                query: {
                    selector: { score: { $gt: 2 } },
                    sort: [{ score: 'asc' }]
                },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: ['d', 'e', 'f']
            },
            {
                info: '$lt on integer value with decimal-precision index',
                query: {
                    selector: { score: { $lt: 3 } },
                    sort: [{ score: 'asc' }]
                },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: ['a', 'b', 'c']
            },
            {
                info: '$gte/$lte range with decimal-precision index',
                query: {
                    selector: { score: { $gte: 1, $lte: 4 } },
                    sort: [{ score: 'asc' }]
                },
                expectedResultDocIds: ['b', 'c', 'd', 'e']
            }
        ]
    });

    testCorrectQueries<{
        id: string;
        status: string;
        age: number;
    }>({
        testTitle: 'enum field with $eq should be sort-irrelevant and return correct results',
        data: [
            { id: '1', status: 'active', age: 30 },
            { id: '2', status: 'inactive', age: 10 },
            { id: '3', status: 'active', age: 10 },
            { id: '4', status: 'active', age: 50 },
            { id: '5', status: 'pending', age: 20 },
        ],
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: {
                    type: 'string',
                    maxLength: 100
                },
                status: {
                    type: 'string',
                    enum: ['active', 'inactive', 'pending'],
                    maxLength: 20
                },
                age: {
                    type: 'integer',
                    minimum: 0,
                    maximum: 150,
                    multipleOf: 1
                }
            },
            indexes: [
                ['status', 'age']
            ],
            required: ['id', 'status', 'age']
        },
        queries: [
            {
                info: 'enum $eq with sort on next index field returns correct results in order',
                query: {
                    selector: {
                        status: { $eq: 'active' }
                    },
                    sort: [{ age: 'asc' }]
                },
                expectedResultDocIds: ['3', '1', '4']
            }
        ]
    });

    /**
     * getStartIndexStringFromUpperBound() incorrectly mapped INDEX_MIN to '1'
     * for boolean fields, widening the index range when a preceding field
     * used exclusive bounds ($gt/$lt). With selectorSatisfiedByIndex=true,
     * boundary documents were returned without per-document filtering.
     */
    testCorrectQueries<{ id: string; age: number; isActive: boolean; }>({
        testTitle: '$gt/$lt on field before boolean index field should not include boundary docs',
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: {
                    type: 'string',
                    maxLength: 100
                },
                age: {
                    type: 'integer',
                    minimum: 0,
                    maximum: 150,
                    multipleOf: 1
                },
                isActive: {
                    type: 'boolean'
                }
            },
            indexes: [
                ['age', 'isActive']
            ],
            required: ['id', 'age', 'isActive']
        },
        data: [
            { id: 'a', age: 10, isActive: true },
            { id: 'b', age: 30, isActive: true },
            { id: 'c', age: 30, isActive: false },
            { id: 'd', age: 50, isActive: false },
            { id: 'e', age: 50, isActive: true },
            { id: 'f', age: 70, isActive: false }
        ],
        queries: [
            {
                info: '$gt/$lt exclusive bounds must not include boundary age values',
                query: {
                    selector: {
                        age: { $gt: 20, $lt: 50 }
                    },
                    sort: [{ age: 'asc' }]
                },
                expectedResultDocIds: ['b', 'c'],
                selectorSatisfiedByIndex: true
            }
        ]
    });

    testCorrectQueries({
        testTitle: 'string fields with control characters (codepoint < 32) must be found by queries',
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: {
                    type: 'string',
                    maxLength: 100
                },
                name: {
                    type: 'string',
                    maxLength: 100
                },
                age: {
                    type: 'integer',
                    minimum: 0,
                    maximum: 150,
                    multipleOf: 1
                }
            },
            indexes: [
                ['name'],
                ['age', 'name']
            ],
            required: ['id', 'name', 'age']
        },
        data: [
            { id: 'tab-name', name: '\tAlice', age: 30 },
            { id: 'newline-name', name: '\nBob', age: 25 },
            { id: 'normal-name', name: 'Carol', age: 35 },
            { id: 'space-name', name: ' Dave', age: 40 }
        ],
        queries: [
            {
                info: 'find all documents including those with control characters in string fields',
                query: {
                    selector: {},
                    sort: [{ name: 'asc' }]
                },
                expectedResultDocIds: ['tab-name', 'newline-name', 'space-name', 'normal-name']
            },
            {
                info: 'control character strings with $gte should be found',
                query: {
                    selector: {
                        name: { $gte: '\t' }
                    },
                    sort: [{ name: 'asc' }]
                },
                expectedResultDocIds: ['tab-name', 'newline-name', 'space-name', 'normal-name']
            },
            {
                info: 'compound index: $gt on first field must not leak docs via control chars in second field',
                query: {
                    selector: {
                        age: { $gt: 30 }
                    },
                    sort: [{ age: 'asc' }]
                },
                expectedResultDocIds: ['normal-name', 'space-name']
            }
        ]
    });

    testCorrectQueries<{ id: string; score: number; }>({
        testTitle: 'range bound outside the schema minimum/maximum must still match the boundary documents',
        data: [
            { id: 'aa', score: 0 },
            { id: 'bb', score: 1 },
            { id: 'cc', score: 50 },
            { id: 'dd', score: 99 },
            { id: 'ee', score: 100 }
        ],
        schema: {
            version: 0,
            indexes: [['score']],
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 2 },
                score: { type: 'number', minimum: 0, maximum: 100, multipleOf: 1 }
            },
            required: ['id', 'score']
        },
        queries: [
            {
                info: '$gt below the schema minimum must include the minimum document',
                query: { selector: { score: { $gt: -10 } }, sort: [{ score: 'asc' }] },
                expectedResultDocIds: ['aa', 'bb', 'cc', 'dd', 'ee']
            },
            {
                info: '$lt above the schema maximum must include the maximum document',
                query: { selector: { score: { $lt: 110 } }, sort: [{ score: 'asc' }] },
                expectedResultDocIds: ['aa', 'bb', 'cc', 'dd', 'ee']
            },
            {
                info: '$gt at the exact minimum must still exclude it',
                query: { selector: { score: { $gt: 0 } }, sort: [{ score: 'asc' }] },
                expectedResultDocIds: ['bb', 'cc', 'dd', 'ee']
            },
            {
                info: '$lt at the exact maximum must still exclude it',
                query: { selector: { score: { $lt: 100 } }, sort: [{ score: 'asc' }] },
                expectedResultDocIds: ['aa', 'bb', 'cc', 'dd']
            }
        ]
    });

    testCorrectQueries<{ id: string; score: number; }>({
        testTitle: 'query value that is not a multipleOf step or outside the schema minimum/maximum of an indexed integer field',
        data: [
            { id: 'aa', score: 0 },
            { id: 'bb', score: 4 },
            { id: 'cc', score: 5 },
            { id: 'dd', score: 10 }
        ],
        schema: {
            version: 0,
            indexes: [['score']],
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 2 },
                score: { type: 'integer', minimum: 0, maximum: 10, multipleOf: 1 }
            },
            required: ['id', 'score']
        },
        queries: [
            {
                info: '$lt between two steps',
                query: { selector: { score: { $lt: 4.5 } }, sort: [{ score: 'asc' }] },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: ['aa', 'bb']
            },
            {
                info: '$lte between two steps',
                query: { selector: { score: { $lte: 4.5 } }, sort: [{ score: 'asc' }] },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: ['aa', 'bb']
            },
            {
                info: '$gte between two steps',
                query: { selector: { score: { $gte: 4.5 } }, sort: [{ score: 'asc' }] },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: ['cc', 'dd']
            },
            {
                info: '$gt between two steps',
                query: { selector: { score: { $gt: 4.5 } }, sort: [{ score: 'asc' }] },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: ['cc', 'dd']
            },
            {
                info: '$gt and $lt between two steps',
                query: { selector: { score: { $gt: 3.5, $lt: 5.5 } }, sort: [{ score: 'asc' }] },
                expectedResultDocIds: ['bb', 'cc']
            },
            {
                info: '$eq between two steps',
                query: { selector: { score: 4.5 }, sort: [{ score: 'asc' }] },
                expectedResultDocIds: []
            },
            {
                info: '$eq above the maximum',
                query: { selector: { score: 11 }, sort: [{ score: 'asc' }] },
                expectedResultDocIds: []
            },
            {
                info: '$eq below the minimum',
                query: { selector: { score: -1 }, sort: [{ score: 'asc' }] },
                expectedResultDocIds: []
            },
            {
                info: '$lte below the minimum',
                query: { selector: { score: { $lte: -1 } }, sort: [{ score: 'asc' }] },
                expectedResultDocIds: []
            },
            {
                info: '$gte above the maximum',
                query: { selector: { score: { $gte: 20 } }, sort: [{ score: 'asc' }] },
                expectedResultDocIds: []
            },
            {
                info: '$gte below the minimum and $lte above the maximum',
                query: { selector: { score: { $gte: -5, $lte: 20 } }, sort: [{ score: 'asc' }] },
                expectedResultDocIds: ['aa', 'bb', 'cc', 'dd']
            },
            {
                info: '$gte on a step',
                query: { selector: { score: { $gte: 4 } }, sort: [{ score: 'asc' }] },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: ['bb', 'cc', 'dd']
            }
        ]
    });
    testCorrectQueries<{ id: string; score: number; }>({
        testTitle: 'query value between the steps of an indexed number field with a decimal multipleOf',
        data: [
            { id: 'aa', score: -1 },
            { id: 'bb', score: -0.5 },
            { id: 'cc', score: 0.5 },
            { id: 'dd', score: 1 }
        ],
        schema: {
            version: 0,
            indexes: [['score']],
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 2 },
                score: { type: 'number', minimum: -10, maximum: 10, multipleOf: 0.5 }
            },
            required: ['id', 'score']
        },
        queries: [
            {
                info: '$gt slightly below a step',
                query: { selector: { score: { $gt: 0.46 } }, sort: [{ score: 'asc' }] },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: ['cc', 'dd']
            },
            {
                info: '$lt slightly above a step',
                query: { selector: { score: { $lt: 0.54 } }, sort: [{ score: 'asc' }] },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: ['aa', 'bb', 'cc']
            },
            {
                info: '$gte slightly above a negative step',
                query: { selector: { score: { $gte: -0.46 } }, sort: [{ score: 'asc' }] },
                expectedResultDocIds: ['cc', 'dd']
            },
            {
                info: '$lte slightly below a negative step',
                query: { selector: { score: { $lte: -0.54 } }, sort: [{ score: 'asc' }] },
                expectedResultDocIds: ['aa']
            },
            {
                info: '$eq slightly above a step',
                query: { selector: { score: 0.52 }, sort: [{ score: 'asc' }] },
                expectedResultDocIds: []
            },
            {
                info: '$eq on a step',
                query: { selector: { score: 0.5 }, sort: [{ score: 'asc' }] },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: ['cc']
            }
        ]
    });

    testCorrectQueries<{ id: string; price: number; }>({
        testTitle: 'query value with a floating point error next to a step of an indexed number field',
        data: [
            { id: 'aa', price: 0.2 },
            { id: 'bb', price: 0.3 },
            { id: 'cc', price: 0.4 }
        ],
        schema: {
            version: 0,
            indexes: [['price']],
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 2 },
                price: { type: 'number', minimum: 0, maximum: 100, multipleOf: 0.1 }
            },
            required: ['id', 'price']
        },
        queries: [
            {
                info: '$gte slightly above a step',
                query: { selector: { price: { $gte: 0.1 + 0.2 } }, sort: [{ price: 'asc' }] },
                expectedResultDocIds: ['cc']
            },
            {
                info: '$lt slightly above a step',
                query: { selector: { price: { $lt: 0.1 + 0.2 } }, sort: [{ price: 'asc' }] },
                expectedResultDocIds: ['aa', 'bb']
            },
            {
                info: '$eq slightly above a step',
                query: { selector: { price: 0.1 + 0.2 }, sort: [{ price: 'asc' }] },
                expectedResultDocIds: []
            },
            {
                info: '$lte slightly below a step',
                query: { selector: { price: { $lte: 0.7 - 0.4 } }, sort: [{ price: 'asc' }] },
                expectedResultDocIds: ['aa']
            },
            {
                info: '$gte on a step',
                query: { selector: { price: { $gte: 0.3 } }, sort: [{ price: 'asc' }] },
                selectorSatisfiedByIndex: true,
                expectedResultDocIds: ['bb', 'cc']
            }
        ]
    });
    it('number query value that no document can have on a compound index must return no documents', async () => {
        type TodoDocType = { id: string; name: string; priority: number; };
        const todoSchema = (index: string[]): RxJsonSchema<TodoDocType> => ({
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 100 },
                name: { type: 'string', maxLength: 100 },
                priority: { type: 'number', minimum: 1, maximum: 10, multipleOf: 1 }
            },
            required: ['id', 'name', 'priority'],
            indexes: [index]
        });
        const todos: TodoDocType[] = [
            { id: 'todo1', name: 'Learn RxDB', priority: 8 },
            { id: 'todo2', name: 'Buy groceries', priority: 3 },
            { id: 'todo3', name: 'Set up replication', priority: 10 },
            { id: 'todo4', name: 'Clean the kitchen', priority: 1 },
            { id: 'todo5', name: 'Write tests', priority: 10 },
            { id: 'todo6', name: 'Learn RxDB', priority: 1 }
        ];

        type Condition<T> = { operators: Record<string, T | T[]>; matches: (value: T) => boolean; };
        const priorityConditions: Condition<number>[] = [];
        [-3, 0, 1, 4.5, 8, 10, 10.5, 12].forEach(v => {
            priorityConditions.push(
                { operators: { $eq: v }, matches: p => p === v },
                { operators: { $gt: v }, matches: p => p > v },
                { operators: { $gte: v }, matches: p => p >= v },
                { operators: { $lt: v }, matches: p => p < v },
                { operators: { $lte: v }, matches: p => p <= v }
            );
        });
        [[12, 13], [-3, 0], [0, 12], [4.5], [0, 8], [10, 12]].forEach(values => {
            priorityConditions.push({ operators: { $in: values }, matches: p => values.includes(p) });
        });
        priorityConditions.push(
            { operators: { $gt: 12, $lt: 20 }, matches: () => false },
            { operators: { $gte: -5, $lte: 0 }, matches: () => false },
            { operators: { $gte: 0, $lte: 12 }, matches: () => true }
        );
        const nameConditions: (Condition<string> | undefined)[] = [
            undefined,
            { operators: { $eq: 'Learn RxDB' }, matches: n => n === 'Learn RxDB' },
            { operators: { $gt: 'A' }, matches: n => n > 'A' },
            { operators: { $gte: 'Learn RxDB' }, matches: n => n >= 'Learn RxDB' },
            { operators: { $lt: 'z' }, matches: n => n < 'z' },
            { operators: { $lte: 'Learn RxDB' }, matches: n => n <= 'Learn RxDB' }
        ];

        const wrong: string[] = [];
        const createDatabase = async (allowSlowCount: boolean) => {
            const database = await createRxDatabase<{
                numberFirst: RxCollection<TodoDocType>;
                numberLast: RxCollection<TodoDocType>;
            }>({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                allowSlowCount
            });
            await database.addCollections({
                numberFirst: { schema: todoSchema(['priority', 'name']) },
                numberLast: { schema: todoSchema(['name', 'priority']) }
            });
            await database.numberFirst.bulkInsert(todos);
            await database.numberLast.bulkInsert(todos);
            return database;
        };

        /**
         * The queries are spread over several databases because the trial
         * SQLite storage only allows 500 operations per storage instance.
         */
        for (const priorityConditionsBatch of batchArray(priorityConditions, 15)) {
            const myDatabase = await createDatabase(true);
            /**
             * The queries run in parallel so that the test
             * also finishes in time on a storage with slow reads.
             */
            const checks: Promise<void>[] = [];
            for (const collection of [myDatabase.numberFirst, myDatabase.numberLast]) {
                for (const priorityCondition of priorityConditionsBatch) {
                    for (const nameCondition of nameConditions) {
                        const selector: MangoQuerySelector<TodoDocType> = { priority: priorityCondition.operators };
                        if (nameCondition) {
                            selector.name = nameCondition.operators;
                        }
                        const expected = todos
                            .filter(todo => priorityCondition.matches(todo.priority))
                            .filter(todo => !nameCondition || nameCondition.matches(todo.name))
                            .map(todo => todo.id)
                            .sort();
                        checks.push((async () => {
                            const [found, count] = await Promise.all([
                                collection.find({ selector }).exec(),
                                collection.count({ selector }).exec()
                            ]);
                            const foundIds = found.map(doc => doc.id).sort();
                            if (
                                JSON.stringify(foundIds) !== JSON.stringify(expected) ||
                                count !== expected.length
                            ) {
                                wrong.push([
                                    collection.name,
                                    JSON.stringify(selector),
                                    'find: ' + JSON.stringify(foundIds),
                                    'count: ' + count,
                                    'expected: ' + JSON.stringify(expected)
                                ].join(' | '));
                            }
                        })());
                    }
                }
            }
            await Promise.all(checks);
            await myDatabase.remove();
        }

        /**
         * A value outside of the range must not turn
         * a count() that uses the index into a slow count.
         * With the name range, only the index that starts with
         * the number field can count without the query matcher.
         */
        const noSlowCountDatabase = await createDatabase(false);
        for (const collection of [noSlowCountDatabase.numberFirst, noSlowCountDatabase.numberLast]) {
            for (const priority of [8, 12, 0, 4.5]) {
                for (const nameCondition of [nameConditions[1], nameConditions[2]]) {
                    if (nameCondition === nameConditions[2] && collection === noSlowCountDatabase.numberLast) {
                        continue;
                    }
                    const selector: MangoQuerySelector<TodoDocType> = {
                        priority,
                        name: ensureNotFalsy(nameCondition).operators
                    };
                    const expected = todos.filter(
                        todo => todo.priority === priority && ensureNotFalsy(nameCondition).matches(todo.name)
                    ).length;
                    const count = await collection.count({ selector }).exec().catch(err => 'error ' + err.code);
                    if (count !== expected) {
                        wrong.push([
                            collection.name,
                            JSON.stringify(selector),
                            'count without allowSlowCount: ' + count,
                            'expected: ' + expected
                        ].join(' | '));
                    }
                }
            }
        }
        await noSlowCountDatabase.remove();
        assert.deepStrictEqual(wrong, []);
    });

    /**
     * @link https://github.com/pubkey/rxdb/issues/9371
     */
    testCorrectQueries<{ id: string; a?: string | null; b?: string | null; }>({
        testTitle: '$nor operator',
        data: [
            { id: 'd1', a: 'x', b: null },
            { id: 'd2', a: 'x', b: 'z' },
            { id: 'd3' },
            { id: 'd4', a: null },
            { id: 'd5', a: 'y' }
        ],
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 10 },
                a: { type: ['string', 'null'] },
                b: { type: ['string', 'null'] }
            },
            required: ['id']
        },
        queries: [
            {
                info: '$nor with a multi-field sub-selector',
                query: {
                    selector: { $nor: [{ a: 'x', b: null }] },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['d2', 'd3', 'd4', 'd5']
            },
            {
                info: 'De Morgan rewrite of the $nor query returns the same result',
                query: {
                    selector: { $or: [{ a: { $ne: 'x' } }, { b: { $ne: null } }] },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['d2', 'd3', 'd4', 'd5']
            },
            {
                info: '$nor with multiple sub-selectors matches documents with missing or null fields',
                query: {
                    selector: { $nor: [{ a: 'x' }, { a: 'y' }] },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['d3', 'd4']
            },
            {
                info: '$nor with $exists',
                query: {
                    selector: { $nor: [{ a: { $exists: true } }] },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['d3']
            },
            {
                info: '$nor inside of $and',
                query: {
                    selector: { $and: [{ $nor: [{ a: 'y' }] }, { a: { $ne: null } }] },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['d1', 'd2']
            },
            {
                info: '$nor inside of $or',
                query: {
                    selector: { $or: [{ $nor: [{ a: 'x' }] }, { b: 'z' }] },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['d2', 'd3', 'd4', 'd5']
            },
            {
                info: '$nor inside of $and with a $ne on the primary key',
                query: { selector: { $and: [{ $nor: [{ a: 'y' }] }, { id: { $ne: 'd4' } }] }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd2', 'd3']
            },
            {
                info: '$not with $eq',
                query: { selector: { a: { $not: { $eq: 'x' } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d3', 'd4', 'd5']
            },
            {
                info: '$not with $in',
                query: { selector: { a: { $not: { $in: ['x', 'y'] } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d3', 'd4']
            },
            {
                info: '$not with $regex',
                query: { selector: { a: { $not: { $regex: '^x' } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d3', 'd4', 'd5']
            },
            {
                info: '$nor with $regex',
                query: { selector: { $nor: [{ a: { $regex: '^y' } }] }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd2', 'd3', 'd4']
            }
        ]
    });

    /**
     * The character U+FFFF is used as the "no bound" marker
     * of the query planner. Documents and queries that contain
     * that character must give the same results as without an index.
     */
    testCorrectQueries<{ id: string; f: string; g: string; }>({
        testTitle: 'string values that contain the INDEX_MAX character',
        data: [
            { id: 'a', f: '\uffff', g: 'x' },
            { id: 'b', f: '\uffffa', g: '\uffff' },
            { id: 'c', f: 'x', g: '\uffffa' },
            { id: 'd', f: 'x\uffff', g: 'a' }
        ],
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 10 },
                f: { type: 'string', maxLength: 5 },
                g: { type: 'string', maxLength: 5 }
            },
            required: ['id', 'f', 'g'],
            indexes: ['f', ['g', 'f']]
        },
        queries: [
            {
                info: '$eq with the INDEX_MAX character',
                query: {
                    selector: { f: '\uffff' },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['a']
            },
            {
                info: '$gte with the INDEX_MAX character',
                query: {
                    selector: { f: { $gte: '\uffff' } },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['a', 'b']
            },
            {
                info: '$gt with the INDEX_MAX character',
                query: {
                    selector: { f: { $gt: '\uffff' } },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['b']
            },
            {
                info: '$lte with the INDEX_MAX character',
                query: {
                    selector: { f: { $lte: '\uffff' } },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['a', 'c', 'd']
            },
            {
                info: '$lt with the INDEX_MAX character',
                query: {
                    selector: { f: { $lt: '\uffff' } },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['c', 'd']
            },
            {
                info: '$in with the INDEX_MAX character',
                query: {
                    selector: { f: { $in: ['\uffff'] } },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['a']
            },
            {
                info: 'range without upper bound',
                query: {
                    selector: { f: { $gt: 'x' } },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['a', 'b', 'd']
            },
            {
                info: 'sort by the field with the INDEX_MAX character',
                query: {
                    selector: {},
                    sort: [{ f: 'asc' }]
                },
                expectedResultDocIds: ['c', 'd', 'a', 'b']
            },
            {
                info: 'compound index with $eq on the first and $gt on the second field',
                query: {
                    selector: { g: '\uffff', f: { $gt: 'x' } },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['b']
            },
            {
                info: 'compound index with $gt on the first field',
                query: {
                    selector: { g: { $gt: '\uffff' }, f: { $lte: 'x' } },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['c']
            },
            {
                info: 'compound index with $lt on the first field',
                query: {
                    selector: { g: { $lt: '\uffff' }, f: { $gte: 'x' } },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['a', 'd']
            }
        ]
    });

    /**
     * Missing fields and fields with the value null
     * must be handled the same way on all storages.
     * @link https://github.com/pubkey/rxdb/issues/9371
     */
    testCorrectQueries<{ id: string; a?: string | null; b?: string | null; }>({
        testTitle: '$exists, $nin, $eq and $ne on missing and null fields',
        data: [
            { id: 'd1', a: 'x', b: null },
            { id: 'd2', a: 'x', b: 'z' },
            { id: 'd3' },
            { id: 'd4', a: null },
            { id: 'd5', a: 'y' },
            { id: 'd6', a: '' }
        ],
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 10 },
                a: { type: ['string', 'null'] },
                b: { type: ['string', 'null'] }
            },
            required: ['id']
        },
        queries: [
            {
                info: '$exists: true matches fields with the value null',
                query: { selector: { a: { $exists: true } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd2', 'd4', 'd5', 'd6']
            },
            {
                info: '$exists: false matches only missing fields',
                query: { selector: { a: { $exists: false } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d3']
            },
            {
                info: '$exists: true on a field that is null in one document',
                query: { selector: { b: { $exists: true } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd2']
            },
            {
                info: '$exists: false on a field that is null in one document',
                query: { selector: { b: { $exists: false } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d3', 'd4', 'd5', 'd6']
            },
            {
                info: '$nin matches missing and null fields',
                query: { selector: { a: { $nin: ['y'] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd2', 'd3', 'd4', 'd6']
            },
            {
                info: '$nin with multiple values matches missing and null fields',
                query: { selector: { a: { $nin: ['x', 'y'] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d3', 'd4', 'd6']
            },
            {
                info: '$nin with null excludes missing and null fields',
                query: { selector: { a: { $nin: ['y', null] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd2', 'd6']
            },
            {
                info: '$nin with only null',
                query: { selector: { a: { $nin: [null] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd2', 'd5', 'd6']
            },
            {
                info: '$ne matches missing and null fields',
                query: { selector: { a: { $ne: 'y' } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd2', 'd3', 'd4', 'd6']
            },
            {
                info: '$eq: null matches missing and null fields',
                query: { selector: { a: { $eq: null } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d3', 'd4']
            },
            {
                info: '$ne: null matches only fields with a value',
                query: { selector: { a: { $ne: null } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd2', 'd5', 'd6']
            }
        ]
    });

    testCorrectQueries<{ id: string; name?: string | null; age?: number | null; }>({
        testTitle: '$regex, $not and $mod on plain fields',
        data: [
            { id: 'd1', name: 'Alice', age: 10 },
            { id: 'd2', name: 'alice', age: 15 },
            { id: 'd3', name: 'Bob', age: 20 },
            { id: 'd4' },
            { id: 'd5', name: null, age: null },
            { id: 'd6', name: 'Carol', age: 21 }
        ],
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 10 },
                name: { type: ['string', 'null'] },
                age: { type: ['number', 'null'] }
            },
            required: ['id']
        },
        queries: [
            {
                info: '$regex is case sensitive by default',
                query: { selector: { name: { $regex: '^a' } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d2']
            },
            {
                info: '$regex with $options i',
                query: { selector: { name: { $regex: '^a', $options: 'i' } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd2']
            },
            {
                info: '$regex in the middle of the string',
                query: { selector: { name: { $regex: 'o' } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d3', 'd6']
            },
            {
                info: '$not with $eq matches missing and null fields',
                query: { selector: { name: { $not: { $eq: 'Bob' } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd2', 'd4', 'd5', 'd6']
            },
            {
                info: '$not with $regex',
                query: { selector: { name: { $not: { $regex: '^a', $options: 'i' } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d3', 'd4', 'd5', 'd6']
            },
            {
                info: '$not with $gt matches missing and null fields',
                query: { selector: { age: { $not: { $gt: 15 } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd2', 'd4', 'd5']
            },
            {
                info: '$not with $in',
                query: { selector: { age: { $not: { $in: [10, 20] } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d2', 'd4', 'd5', 'd6']
            },
            {
                info: '$mod with remainder 0',
                query: { selector: { age: { $gte: 0, $mod: [5, 0] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd2', 'd3']
            },
            {
                info: '$mod with remainder 1',
                query: { selector: { age: { $mod: [10, 1] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d6']
            },
            {
                info: '$mod combined with a range',
                query: { selector: { $and: [{ age: { $mod: [5, 0] } }, { age: { $gt: 10 } }] }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d2', 'd3']
            }
        ]
    });

    type TestDocType = {
        key: string;
        stringValue: string;
        numberValue: number;
        nes: {
            ted: string;
        };
        list: {
            stringValue: string;
            numberValue: number;
        }[];
    };
    const testDocSchema: RxJsonSchema<TestDocType> = {
        version: 0,
        primaryKey: 'key',
        type: 'object',
        properties: {
            key: { type: 'string', maxLength: 50 },
            stringValue: { type: 'string', maxLength: 150 },
            numberValue: { type: 'number', minimum: 0, maximum: 1000, multipleOf: 1 },
            nes: {
                type: 'object',
                properties: { ted: { type: 'string', maxLength: 10 } },
                required: ['ted'],
                additionalProperties: false
            },
            list: {
                type: 'array',
                items: {
                    type: 'object',
                    additionalProperties: false,
                    properties: {
                        stringValue: { type: 'string', maxLength: 50 },
                        numberValue: { type: 'number', minimum: 0, maximum: 1000, multipleOf: 1 }
                    },
                    required: ['stringValue', 'numberValue']
                }
            }
        },
        required: ['key', 'stringValue', 'numberValue', 'nes', 'list'],
        indexes: [['stringValue'], ['numberValue'], ['numberValue', 'stringValue']],
        additionalProperties: false
    };
    function testDocData(key: string, stringValue: string, numberValue: number): TestDocType {
        return {
            key,
            stringValue,
            numberValue,
            nes: { ted: 'ted' },
            list: [{ stringValue: 'l' + key, numberValue }]
        };
    }
    async function createTestDocStorageInstance() {
        const schema = fillWithDefaultSettings(clone(testDocSchema));
        const storageInstance = await config.storage.getStorage().createStorageInstance<TestDocType>({
            databaseInstanceToken: randomToken(10),
            databaseName: randomToken(12),
            collectionName: randomToken(12),
            schema,
            options: {},
            multiInstance: false,
            devMode: true
        });
        const writeTestDocs = async (docs: TestDocType[]) => {
            const result = await storageInstance.bulkWrite(
                docs.map(doc => ({
                    document: Object.assign({}, doc, {
                        _deleted: false,
                        _attachments: {},
                        _meta: { lwt: now() },
                        _rev: EXAMPLE_REVISION_1
                    })
                })),
                TEST_CONTEXT
            );
            assert.deepStrictEqual(result.error, []);
        };
        return { schema, storageInstance, writeTestDocs };
    }
    it('should find the document by queries on its values and never find a deleted document', async () => {
        const { schema, storageInstance, writeTestDocs } = await createTestDocStorageInstance();
        await writeTestDocs([
            Object.assign(testDocData('foobar', 'aaa', 100), { nes: { ted: 'nested' } }),
            testDocData('deleteMe', 'should-be-deleted', 5)
        ]);
        const toDelete = (await storageInstance.findDocumentsById(['deleteMe'], false))[0];
        const deleteResult = await storageInstance.bulkWrite([{
            previous: toDelete,
            document: Object.assign({}, toDelete, {
                _deleted: true,
                _rev: EXAMPLE_REVISION_2,
                _meta: { lwt: now() }
            })
        }], TEST_CONTEXT);
        assert.deepStrictEqual(deleteResult.error, []);

        const matchingQueries: MangoQuery<TestDocType>[] = [
            { selector: {}, limit: 1 },
            { selector: { key: { $eq: 'foobar' } }, limit: 1 },
            { selector: { key: { $ne: 'not-existing' } }, limit: 1 },
            { selector: { key: 'foobar' }, limit: 1 },
            { selector: { numberValue: 100 }, limit: 1 },
            { selector: { $and: [{ numberValue: 100 }, { stringValue: 'aaa' }] }, limit: 1 },
            { selector: { $or: [{ numberValue: 1 }, { stringValue: 'aaa' }] }, limit: 1 },
            { selector: { key: { $in: ['foobar'] } } },
            { selector: { numberValue: { $gt: 10 } } },
            { selector: { numberValue: { $exists: true } } },
            { selector: { notExistingField: { $exists: false } } as any },
            { selector: { 'nes.ted': { $eq: 'nested' } } }
        ];
        const notMatchingQueries: MangoQuery<TestDocType>[] = [
            { selector: {}, skip: 1 }
        ];
        for (const [queries, expectedIds] of [
            [matchingQueries, ['foobar']],
            [notMatchingQueries, []]
        ] as const) {
            for (const query of queries) {
                const queryWithoutDeleted = clone(query);
                (queryWithoutDeleted.selector as any)._deleted = false;
                queryWithoutDeleted.sort = [{ key: 'asc' }];
                const preparedQuery = prepareQuery<TestDocType>(
                    schema,
                    normalizeMangoQuery(schema, queryWithoutDeleted)
                );
                const result = await storageInstance.query(preparedQuery);
                assert.deepStrictEqual(
                    result.documents.map(d => d.key),
                    expectedIds,
                    JSON.stringify(query)
                );
            }
        }
        await storageInstance.close();
    });
    it('count() must count the documents of multiple bulkWrite() calls', async () => {
        const { schema, storageInstance, writeTestDocs } = await createTestDocStorageInstance();
        await writeTestDocs([
            testDocData('aa', 'barfoo', 21),
            testDocData('bb', 'barfoo', 22)
        ]);
        await writeTestDocs([
            testDocData('ccc-looong-id', 'barfoo', 40),
            testDocData('dd', 'barfoo', 41),
            testDocData('ee', 'barfoo', 42)
        ]);
        const selectors: MangoQuerySelector<TestDocType>[] = [
            { _deleted: false } as any,
            { _deleted: false, numberValue: { $gt: 20 } } as any
        ];
        for (const selector of selectors) {
            const preparedQuery = prepareQuery<TestDocType>(
                schema,
                normalizeMangoQuery(schema, {
                    selector,
                    sort: [{ numberValue: 'asc' }]
                })
            );
            const countResult = await storageInstance.count(preparedQuery);
            assert.strictEqual(countResult.count, 5, JSON.stringify(selector));
            const queryResult = await storageInstance.query(preparedQuery);
            assert.strictEqual(queryResult.documents.length, 5, JSON.stringify(selector));
        }
        await storageInstance.close();
    });
    it('count() must return the same amount as query().documents.length (with limit)', async () => {
        const { schema, storageInstance, writeTestDocs } = await createTestDocStorageInstance();
        await writeTestDocs(
            new Array(10).fill(0).map((_, i) => testDocData('doc-' + i, 'barfoo', 20 + i))
        );
        const preparedQuery = prepareQuery<TestDocType>(
            schema,
            normalizeMangoQuery(schema, {
                selector: {
                    _deleted: { $eq: false },
                    numberValue: { $gte: 20 }
                } as any,
                sort: [
                    { _deleted: 'asc' } as any,
                    { numberValue: 'asc' },
                    { key: 'asc' }
                ],
                skip: 0,
                limit: 3
            })
        );
        const queryResult = await storageInstance.query(preparedQuery);
        const countResult = await storageInstance.count(preparedQuery);
        assert.strictEqual(countResult.count, queryResult.documents.length);
        assert.strictEqual(countResult.count, 3);
        await storageInstance.close();
    });
    it('#4773 should not return deleted documents when queried by a primary key', async () => {
        const database = await createRxDatabase<{ humans: RxCollection<HumanDocumentType>; }>({
            name: randomToken(10),
            storage: config.storage.getStorage()
        });
        await database.addCollections({ humans: { schema: schemas.human } });
        const docData = schemaObjects.humanData();
        await database.humans.insert(docData);
        const doc = await database.humans.findOne(docData.passportId).exec(true);
        await doc.remove();
        assert.strictEqual(await database.humans.findOne(docData.passportId).exec(), null);
        assert.strictEqual(
            await database.humans.findOne({ selector: { passportId: { $eq: [docData.passportId] as any } } }).exec(),
            null
        );
        assert.deepStrictEqual(await database.humans.find({ selector: { passportId: docData.passportId } }).exec(), []);
        await database.remove();
    });
    it('#4552 $elemMatch must not match any document when there are many documents in the collection', async () => {
        const database = await createRxDatabase<{ humans: RxCollection<NestedHumanDocumentType>; }>({
            name: randomToken(10),
            storage: config.storage.getStorage()
        });
        await database.addCollections({ humans: { schema: nestedHuman } });
        await database.humans.bulkInsert(
            new Array(100).fill(0).map(() => schemaObjects.nestedHumanData())
        );
        const selector: MangoQuerySelector<NestedHumanDocumentType> = {
            mainSkill: {
                $elemMatch: {
                    name: {
                        $eq: 'foobar'
                    }
                }
            }
        } as any;
        assert.deepStrictEqual(await database.humans.find({ selector }).exec(), []);
        await database.remove();
    });


    type NullFieldsDocType = {
        id: string;
        note?: string | null;
        nested?: { b?: string | null; };
        items?: { s?: string | null; }[];
    };
    const nullFieldsSchema: RxJsonSchema<NullFieldsDocType> = {
        version: 0,
        primaryKey: 'id',
        type: 'object',
        properties: {
            id: { type: 'string', maxLength: 100 },
            note: { type: ['string', 'null'] },
            nested: { type: 'object', properties: { b: { type: ['string', 'null'] } } },
            items: { type: 'array', items: { type: 'object', properties: { s: { type: ['string', 'null'] } } } }
        },
        required: ['id']
    };
    const nullFieldsDocs: NullFieldsDocType[] = [
        { id: 'todo1', note: 'x', nested: { b: 'x' }, items: [{ s: 'x' }] },
        { id: 'todo2', items: [{}] },
        { id: 'todo3', note: 'y', nested: { b: null }, items: [{ s: null }] },
        { id: 'todo4', note: null, nested: {}, items: [{ s: 'y' }] }
    ];
    testCorrectQueries<HumanDocumentType>({
        testTitle: 'sort by an indexed number field',
        data: [
            { passportId: 'foobar', firstName: 'Bob', lastName: 'Kelso', age: 56 },
            { passportId: 'foobar2', firstName: 'Bob2', lastName: 'Kelso2', age: 58 },
            { passportId: 'foobar3', firstName: 'Bob3', lastName: 'Kelso3', age: 57 }
        ],
        schema: schemas.humanAgeIndex,
        queries: [
            {
                info: 'first document with $gte sorted by the indexed field',
                query: { selector: { age: { $gte: 57 } }, sort: [{ age: 'asc' }], limit: 1 },
                expectedResultDocIds: ['foobar3']
            },
            {
                info: 'all documents sorted by the indexed field',
                query: { selector: {}, sort: [{ age: 'asc' }] },
                expectedResultDocIds: ['foobar', 'foobar3', 'foobar2']
            }
        ]
    });
    testCorrectQueries<TestDocType>({
        testTitle: 'queries on the fields of a document with nested objects and arrays',
        data: [
            testDocData('k01', 'barfoo', 10),
            testDocData('k02', 'apple', 51),
            testDocData('k03', 'Zeta', 75),
            testDocData('k04', 'zulu', 100),
            testDocData('k05', 'match', 2),
            testDocData('k06', 'a', 99),
            testDocData('k07', 'barfoo', 50),
            testDocData('k08', 'Alpha', 60),
            testDocData('k09', 'b', 51),
            testDocData('k10', 'match', 1)
        ],
        schema: testDocSchema,
        queries: [
            {
                info: '$gt on two indexed fields with a sort over the compound index',
                query: {
                    selector: { numberValue: { $gt: 50 }, stringValue: { $gt: 'a' } },
                    sort: [{ numberValue: 'asc' }, { stringValue: 'asc' }, { key: 'asc' }]
                },
                expectedResultDocIds: ['k02', 'k09', 'k04']
            },
            {
                info: 'skip and limit sorted by the primary key',
                query: { selector: {}, skip: 1, limit: 1, sort: [{ key: 'asc' }] },
                expectedResultDocIds: ['k02']
            },
            {
                info: '$nin on an indexed number field',
                query: { selector: { numberValue: { $nin: [2] } }, sort: [{ key: 'asc' }] },
                expectedResultDocIds: ['k01', 'k02', 'k03', 'k04', 'k06', 'k07', 'k08', 'k09', 'k10']
            },
            {
                info: '$gt on an indexed number field',
                query: { selector: { numberValue: { $gt: 20 } }, sort: [{ numberValue: 'asc' }] },
                expectedResultDocIds: ['k07', 'k02', 'k09', 'k08', 'k03', 'k06', 'k04']
            },
            {
                info: 'all documents',
                query: { selector: {} },
                expectedResultDocIds: ['k08', 'k03', 'k06', 'k02', 'k09', 'k01', 'k07', 'k05', 'k10', 'k04']
            }
        ]
    });
    testCorrectQueries<{ id: string; a?: string; }>({
        testTitle: '$or and $and with an empty sub-selector',
        data: [{ id: 'd1', a: 'x' }, { id: 'd2', a: 'y' }, { id: 'd3' }],
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: { id: { type: 'string', maxLength: 100 }, a: { type: 'string' } },
            required: ['id']
        },
        queries: [
            {
                info: '$or with an empty sub-selector',
                query: { selector: { $or: [{ a: 'x' }, {}] }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd2', 'd3']
            },
            {
                info: '$or with only empty sub-selectors',
                query: { selector: { $or: [{}, {}] }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd2', 'd3']
            },
            {
                info: '$and with an empty sub-selector inside of $or',
                query: { selector: { $or: [{ a: 'x' }, { $and: [{}, { a: 'y' }] }] }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd2']
            },
            {
                info: '$or with an empty sub-selector inside of $and',
                query: { selector: { $and: [{ a: 'y' }, { $or: [{}, { a: 'x' }] }] }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d2']
            },
            {
                info: '$or with an empty sub-selector inside of $nor',
                query: { selector: { $nor: [{ $or: [{}, { a: 'x' }] }] }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: []
            }
        ]
    });
    testCorrectQueries<{ id: string; a?: string | null; nested?: { b?: string | null; }; }>({
        testTitle: '$nin and $exists on missing, null and nested fields',
        data: [
            { id: 'd1', a: 'x', nested: { b: 'x' } },
            { id: 'd2', a: 'y', nested: { b: null } },
            { id: 'd3', nested: {} },
            { id: 'd4', a: null },
            { id: 'd5', a: '' }
        ],
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 100 },
                a: { type: ['string', 'null'] },
                nested: { type: 'object', properties: { b: { type: ['string', 'null'] } } }
            },
            required: ['id']
        },
        queries: [
            {
                info: '$nin with an empty array',
                query: { selector: { a: { $nin: [] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd2', 'd3', 'd4', 'd5']
            },
            {
                info: '$nin on a nested field',
                query: { selector: { 'nested.b': { $nin: ['x'] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d2', 'd3', 'd4', 'd5']
            },
            {
                info: '$exists: true on a nested field',
                query: { selector: { 'nested.b': { $exists: true } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd2']
            },
            {
                info: '$exists: false on a nested field',
                query: { selector: { 'nested.b': { $exists: false } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d3', 'd4', 'd5']
            },
            {
                info: '$exists: true on the primary key',
                query: { selector: { id: { $exists: true } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd2', 'd3', 'd4', 'd5']
            },
            {
                info: '$exists: false inside of $or',
                query: { selector: { $or: [{ a: { $exists: false } }, { a: 'x' }] }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd3']
            },
            {
                info: '$nin with null',
                query: { selector: { a: { $nin: ['y', null] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd5']
            },
            {
                info: '$ne',
                query: { selector: { a: { $ne: 'y' } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd3', 'd4', 'd5']
            }
        ]
    });
    testCorrectQueries<{ id: string; assignee: { name: string; email: string; }; }>({
        testTitle: '$eq, $in, $ne and $nin with an object value',
        data: [
            { id: 'todo1', assignee: { name: 'Alice', email: 'alice@example.com' } },
            { id: 'todo2', assignee: { email: 'alice@example.com', name: 'Alice' } },
            { id: 'todo3', assignee: { name: 'Bob', email: 'bob@example.com' } }
        ],
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 100 },
                assignee: { type: 'object', properties: { name: { type: 'string' }, email: { type: 'string' } } }
            },
            required: ['id', 'assignee']
        },
        queries: [
            {
                info: '$eq with an object value',
                query: {
                    selector: { assignee: { $eq: { name: 'Alice', email: 'alice@example.com' } } },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['todo1', 'todo2']
            },
            {
                info: '$in with an object value',
                query: {
                    selector: { assignee: { $in: [{ name: 'Alice', email: 'alice@example.com' }] } },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['todo1', 'todo2']
            },
            {
                info: '$ne with an object value',
                query: {
                    selector: { assignee: { $ne: { name: 'Alice', email: 'alice@example.com' } } },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['todo3']
            },
            {
                info: '$nin with an object value',
                query: {
                    selector: { assignee: { $nin: [{ name: 'Alice', email: 'alice@example.com' }] } },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['todo3']
            }
        ]
    });
    testCorrectQueries<{ id: string; meta: any; }>({
        testTitle: 'queries on fields inside of an object without defined properties',
        data: [
            { id: 'd1', meta: { tags: ['a', 'b'], v: 1 } },
            { id: 'd2', meta: { tags: 'a', v: 'x' } },
            { id: 'd3', meta: { tags: ['c'], v: [1, 2] } },
            { id: 'd4', meta: {} }
        ],
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: { id: { type: 'string', maxLength: 100 }, meta: { type: 'object' } },
            required: ['id', 'meta']
        },
        queries: [
            {
                info: '$eq on a field that is an array in some documents',
                query: { selector: { 'meta.tags': 'a' }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd2']
            },
            {
                info: '$in on a field that is an array in some documents',
                query: { selector: { 'meta.tags': { $in: ['a', 'c'] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd2', 'd3']
            },
            {
                info: '$ne on a field that is an array in some documents',
                query: { selector: { 'meta.tags': { $ne: 'a' } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d3', 'd4']
            },
            {
                info: '$eq on a field with values of different types',
                query: { selector: { 'meta.v': 1 }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd3']
            },
            {
                info: '$gt on a field with values of different types',
                query: { selector: { 'meta.v': { $gt: 0 } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd3']
            }
        ]
    });
    testCorrectQueries<{ id: string; tags: string[] | null; labels?: any; }>({
        testTitle: 'queries on a field that can be an array but has no plain array type',
        data: [
            { id: 'd1', tags: ['a', 'b'], labels: ['a', 'b'] },
            { id: 'd2', tags: null, labels: 'a' },
            { id: 'd3', tags: ['c'], labels: ['c'] },
            { id: 'd4', tags: [] }
        ],
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 100 },
                tags: { type: ['array', 'null'], items: { type: 'string' } },
                labels: {}
            },
            required: ['id', 'tags']
        },
        queries: [
            {
                info: '$eq on an array or null field',
                query: { selector: { tags: 'a' } as any, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1']
            },
            {
                info: '$in on an array or null field',
                query: { selector: { tags: { $in: ['a', 'c'] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd3']
            },
            {
                info: '$ne on an array or null field',
                query: { selector: { tags: { $ne: 'a' } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d2', 'd3', 'd4']
            },
            {
                info: '$gt on an array or null field',
                query: { selector: { tags: { $gt: 'b' } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d3']
            },
            {
                info: '$eq on a field without a type',
                query: { selector: { labels: 'a' }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd2']
            },
            {
                info: '$in on a field without a type',
                query: { selector: { labels: { $in: ['a', 'c'] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d1', 'd2', 'd3']
            },
            {
                info: '$ne on a field without a type',
                query: { selector: { labels: { $ne: 'a' } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d3', 'd4']
            }
        ]
    });
    testCorrectQueries<NullFieldsDocType>({
        testTitle: '$in with null on missing and null fields',
        data: nullFieldsDocs,
        schema: nullFieldsSchema,
        queries: [
            {
                info: '$in with null and a string',
                query: { selector: { note: { $in: [null, 'x'] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['todo1', 'todo2', 'todo4']
            },
            {
                info: '$in with only null',
                query: { selector: { note: { $in: [null] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['todo2', 'todo4']
            },
            {
                info: '$in without null',
                query: { selector: { note: { $in: ['x'] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['todo1']
            },
            {
                info: '$in with null on a nested field',
                query: { selector: { 'nested.b': { $in: [null] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['todo2', 'todo3', 'todo4']
            },
            {
                info: '$in with null and a string on a nested field',
                query: { selector: { 'nested.b': { $in: ['x', null] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['todo1', 'todo2', 'todo3', 'todo4']
            },
            {
                info: '$in with null inside of $or',
                query: { selector: { $or: [{ note: { $in: [null] } }, { note: 'y' }] }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['todo2', 'todo3', 'todo4']
            },
            {
                info: '$not with $in with null',
                query: { selector: { note: { $not: { $in: [null] } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['todo1', 'todo3']
            },
            {
                info: '$not with $in with null and a string',
                query: { selector: { note: { $not: { $in: [null, 'x'] } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['todo3']
            },
            {
                info: '$in with null inside of $elemMatch',
                query: { selector: { items: { $elemMatch: { s: { $in: [null] } } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['todo2', 'todo3']
            },
            {
                info: '$in with null and a string inside of $elemMatch',
                query: { selector: { items: { $elemMatch: { s: { $in: ['x', null] } } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['todo1', 'todo2', 'todo3']
            }
        ]
    });
    testCorrectQueries<NullFieldsDocType>({
        testTitle: '$gte and $lte with null',
        data: nullFieldsDocs,
        schema: nullFieldsSchema,
        queries: [
            {
                info: '$gte with null',
                query: { selector: { note: { $gte: null } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['todo4']
            },
            {
                info: '$lte with null',
                query: { selector: { note: { $lte: null } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['todo4']
            },
            {
                info: '$gt with null',
                query: { selector: { note: { $gt: null } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: []
            },
            {
                info: '$lt with null',
                query: { selector: { note: { $lt: null } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: []
            },
            {
                info: '$gte with null on a nested field',
                query: { selector: { 'nested.b': { $gte: null } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['todo3']
            },
            {
                info: '$lte with null on a nested field',
                query: { selector: { 'nested.b': { $lte: null } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['todo3']
            },
            {
                info: '$gte with null inside of $or',
                query: { selector: { $or: [{ note: { $gte: null } }, { note: 'y' }] }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['todo3', 'todo4']
            },
            {
                info: '$not with $lte with null',
                query: { selector: { note: { $not: { $lte: null } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['todo1', 'todo2', 'todo3']
            },
            {
                info: '$gte with null inside of $elemMatch',
                query: { selector: { items: { $elemMatch: { s: { $gte: null } } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['todo3']
            }
        ]
    });
    testCorrectQueries<{ id: string; note?: string | null; }>({
        testTitle: 'sort by a field that is missing or null',
        data: [{ id: 'a', note: null }, { id: 'b' }, { id: 'c', note: 'x' }, { id: 'd', note: null }, { id: 'e' }],
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: { id: { type: 'string', maxLength: 100 }, note: { type: ['string', 'null'] } },
            required: ['id']
        },
        queries: [
            {
                info: 'sort ascending puts missing fields before null values',
                query: { selector: {}, sort: [{ note: 'asc' }, { id: 'asc' }] },
                expectedResultDocIds: ['b', 'e', 'a', 'd', 'c']
            },
            {
                info: 'sort descending puts null values before missing fields',
                query: { selector: {}, sort: [{ note: 'desc' }, { id: 'asc' }] },
                expectedResultDocIds: ['c', 'a', 'd', 'b', 'e']
            }
        ]
    });
    testCorrectQueries<{ id: string; bar: string | null; expiresAt?: string | null; }>({
        testTitle: '$eq with null on fields that allow a string or null',
        data: [
            { id: 'a', bar: null, expiresAt: null },
            { id: 'b', bar: 'x', expiresAt: '2026-01-03T00:00:00.000Z' },
            { id: 'c', bar: 'y', expiresAt: '2026-01-01T00:00:00.000Z' }
        ],
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 100 },
                bar: { oneOf: [{ type: 'string' }, { type: 'null' }] },
                expiresAt: { type: ['string', 'null'], format: 'date-time' }
            },
            required: ['id', 'bar']
        },
        queries: [
            {
                info: '$eq: null on a oneOf field',
                query: { selector: { bar: { $eq: null } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['a']
            },
            {
                info: 'shorthand null on a date-time field',
                query: { selector: { expiresAt: null }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['a']
            },
            {
                info: '$or with $gt on a date-time field and null',
                query: {
                    selector: { $or: [{ expiresAt: { $gt: '2026-01-02T00:00:00.000Z' } }, { expiresAt: null }] },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['a', 'b']
            }
        ]
    });
    testCorrectQueries<{ name: string; age: number; }>({
        testTitle: '$eq on an integer field without minimum and maximum',
        data: [{ name: 'John', age: 30 }, { name: 'Jane', age: 31 }],
        schema: {
            version: 0,
            primaryKey: 'name',
            type: 'object',
            properties: { name: { type: 'string', maxLength: 40 }, age: { type: 'integer' } },
            required: ['name', 'age']
        },
        queries: [
            {
                info: '$eq on the integer field',
                query: { selector: { age: { $eq: 30 } } },
                expectedResultDocIds: ['John']
            }
        ]
    });

    type ArrayOperatorsDocType = {
        id: string;
        age?: number;
        tags?: string[];
        nums?: number[];
        items?: { n?: number; s?: string; sub?: number[]; }[];
        val?: any;
    };
    const arrayOperatorsSchema: RxJsonSchema<ArrayOperatorsDocType> = {
        version: 0,
        primaryKey: 'id',
        type: 'object',
        properties: {
            id: { type: 'string', maxLength: 100 },
            age: { type: 'number' },
            tags: { type: 'array', items: { type: 'string' } },
            nums: { type: 'array', items: { type: 'number' } },
            items: {
                type: 'array',
                items: {
                    type: 'object',
                    properties: {
                        n: { type: 'number' },
                        s: { type: 'string' },
                        sub: { type: 'array', items: { type: 'number' } }
                    }
                }
            },
            val: {}
        },
        required: ['id']
    };
    const arrayOperatorsDocs: ArrayOperatorsDocType[] = [
        { id: 'd01', age: 9, tags: ['a', 'b'], nums: [1, 2, 3], items: [{ n: 1, s: 'x' }, { n: 5, s: 'y', sub: [2, 4] }], val: 'str' },
        { id: 'd02', age: 10, tags: [], nums: [], items: [], val: 3 },
        { id: 'd03', age: 11.5, tags: ['c'], nums: [6, 7.5], items: [{ n: 6 }], val: 2.5 },
        { id: 'd04', age: -7, nums: [-4, 9], items: [{ s: 'x', sub: [] }], val: true },
        { id: 'd05', val: null },
        { id: 'd06', age: 0, tags: ['a'], nums: [0], items: [{ n: 0, s: 'z', sub: [1] }], val: { a: 1 } },
        { id: 'd07', age: 12, tags: ['a', 'b', 'c'], nums: [12, 15, 18], items: [{ n: 12, s: 'x' }, { n: 3, s: 'x' }], val: [1, 'two'] },
        { id: 'd08', age: 21, tags: ['b'], nums: [21], items: [{ n: 21, s: 'w', sub: [3, 6, 9] }], val: false },
        { id: 'd09', age: 3, tags: ['d', 'e'], nums: [3, 3], items: [{ n: 2, s: 'y' }, { n: 7, s: 'x' }], val: [] },
        { id: 'd10', age: 6, tags: ['a', 'z'], nums: [100], items: [{ n: 4, s: 'q', sub: [5] }], val: ['x'] }
    ];
    testCorrectQueries<ArrayOperatorsDocType>({
        testTitle: '$size on array fields',
        data: arrayOperatorsDocs,
        schema: arrayOperatorsSchema,
        queries: [
            {
                info: '{tags:{$size:0}}',
                query: { selector: { tags: { $size: 0 } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d02']
            },
            {
                info: '{tags:{$size:2}}',
                query: { selector: { tags: { $size: 2 } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01', 'd09', 'd10']
            },
            {
                info: '{nums:{$size:1}}',
                query: { selector: { nums: { $size: 1 } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d06', 'd08', 'd10']
            },
            {
                info: '{val:{$size:0}}',
                query: { selector: { val: { $size: 0 } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d09']
            },
            {
                info: '{tags:{$not:{$size:2}}}',
                query: { selector: { tags: { $not: { $size: 2 } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d02', 'd03', 'd04', 'd05', 'd06', 'd07', 'd08']
            },
            {
                info: '{age:{$gt:5},tags:{$size:1}}',
                query: { selector: { age: { $gt: 5 }, tags: { $size: 1 } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d03', 'd08']
            },
            {
                info: '{$or:[{tags:{$size:3}},{age:{$lt:0}}]}',
                query: { selector: { $or: [{ tags: { $size: 3 } }, { age: { $lt: 0 } }] }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d04', 'd07']
            }
        ]
    });
    testCorrectQueries<ArrayOperatorsDocType>({
        testTitle: '$type on a field with values of different types',
        data: arrayOperatorsDocs,
        schema: arrayOperatorsSchema,
        queries: [
            {
                info: '{val:{$type:string}}',
                query: { selector: { val: { $type: 'string' } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01']
            },
            {
                info: '{val:{$type:number}}',
                query: { selector: { val: { $type: 'number' } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d02', 'd03']
            },
            {
                info: '{val:{$type:boolean}}',
                query: { selector: { val: { $type: 'boolean' } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d04', 'd08']
            },
            {
                info: '{val:{$type:bool}}',
                query: { selector: { val: { $type: 'bool' } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d04', 'd08']
            },
            {
                info: '{val:{$type:null}}',
                query: { selector: { val: { $type: 'null' } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d05']
            },
            {
                info: '{val:{$type:object}}',
                query: { selector: { val: { $type: 'object' } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d06']
            },
            {
                info: '{val:{$type:array}}',
                query: { selector: { val: { $type: 'array' } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d07', 'd09', 'd10']
            },
            {
                info: '{val:{$type:[string,boolean]}}',
                query: { selector: { val: { $type: ['string', 'boolean'] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01', 'd04', 'd08']
            },
            {
                info: '{age:{$type:number}}',
                query: { selector: { age: { $type: 'number' } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01', 'd02', 'd03', 'd04', 'd06', 'd07', 'd08', 'd09', 'd10']
            },
            {
                info: '{tags:{$type:string}}',
                query: { selector: { tags: { $type: 'string' } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: []
            },
            {
                info: '{val:{$not:{$type:string}}}',
                query: { selector: { val: { $not: { $type: 'string' } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d02', 'd03', 'd04', 'd05', 'd06', 'd07', 'd08', 'd09', 'd10']
            },
            {
                info: '{$nor:[{val:{$type:number}}]}',
                query: { selector: { $nor: [{ val: { $type: 'number' } }] }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01', 'd04', 'd05', 'd06', 'd07', 'd08', 'd09', 'd10']
            },
            {
                info: '{val:{$type:int}}',
                query: { selector: { val: { $type: 'int' } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d02']
            },
            {
                info: '{val:{$type:2}}',
                query: { selector: { val: { $type: 2 } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01']
            }
        ]
    });
    testCorrectQueries<ArrayOperatorsDocType>({
        testTitle: '$mod on number and array fields',
        data: arrayOperatorsDocs,
        schema: arrayOperatorsSchema,
        queries: [
            {
                info: '{age:{$mod:[3,0]}}',
                query: { selector: { age: { $mod: [3, 0] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01', 'd06', 'd07', 'd08', 'd09', 'd10']
            },
            {
                info: '{age:{$mod:[2,1]}}',
                query: { selector: { age: { $mod: [2, 1] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01', 'd08', 'd09']
            },
            {
                info: '{age:{$mod:[5,-2]}}',
                query: { selector: { age: { $mod: [5, -2] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d04']
            },
            {
                info: '{age:{$mod:[-4,1]}}',
                query: { selector: { age: { $mod: [-4, 1] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01', 'd08']
            },
            {
                info: '{nums:{$mod:[3,0]}}',
                query: { selector: { nums: { $mod: [3, 0] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01', 'd03', 'd04', 'd06', 'd07', 'd08', 'd09']
            },
            {
                info: '{nums:{$mod:[2,1]}}',
                query: { selector: { nums: { $mod: [2, 1] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01', 'd04', 'd07', 'd08', 'd09']
            },
            {
                info: '{age:{$not:{$mod:[3,0]}}}',
                query: { selector: { age: { $not: { $mod: [3, 0] } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d02', 'd03', 'd04', 'd05']
            },
            {
                info: '{age:{$gt:0,$mod:[3,0]}}',
                query: { selector: { age: { $gt: 0, $mod: [3, 0] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01', 'd07', 'd08', 'd09', 'd10']
            },
            {
                info: '{age:{$mod:[2.5,1]}}',
                query: { selector: { age: { $mod: [2.5, 1] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d08', 'd10']
            },
            {
                info: '{val:{$mod:[3,0]}}',
                query: { selector: { val: { $mod: [3, 0] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d02', 'd05', 'd08']
            }
        ]
    });
    testCorrectQueries<ArrayOperatorsDocType>({
        testTitle: '$elemMatch on arrays of objects and numbers',
        data: arrayOperatorsDocs,
        schema: arrayOperatorsSchema,
        queries: [
            {
                info: '{items:{$elemMatch:{s:x}}}',
                query: { selector: { items: { $elemMatch: { s: 'x' } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01', 'd04', 'd07', 'd09']
            },
            {
                info: '{items:{$elemMatch:{n:{$gt:4}}}}',
                query: { selector: { items: { $elemMatch: { n: { $gt: 4 } } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01', 'd03', 'd07', 'd08', 'd09']
            },
            {
                info: '{items:{$elemMatch:{n:{$gt:1},s:x}}}',
                query: { selector: { items: { $elemMatch: { n: { $gt: 1 }, s: 'x' } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d07', 'd09']
            },
            {
                info: '{items:{$elemMatch:{n:{$exists:false}}}}',
                query: { selector: { items: { $elemMatch: { n: { $exists: false } } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d04']
            },
            {
                info: '{items:{$elemMatch:{s:{$in:[y,z]}}}}',
                query: { selector: { items: { $elemMatch: { s: { $in: ['y', 'z'] } } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01', 'd06', 'd09']
            },
            {
                info: '{items:{$elemMatch:{s:{$nin:[x,y]}}}}',
                query: { selector: { items: { $elemMatch: { s: { $nin: ['x', 'y'] } } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d03', 'd06', 'd08', 'd10']
            },
            {
                info: '{items:{$elemMatch:{s:{$ne:x}}}}',
                query: { selector: { items: { $elemMatch: { s: { $ne: 'x' } } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01', 'd03', 'd06', 'd08', 'd09', 'd10']
            },
            {
                info: '{items:{$elemMatch:{$or:[{n:0},{s:w}]}}}',
                query: {
                    selector: { items: { $elemMatch: { $or: [{ n: 0 }, { s: 'w' }] } } },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['d06', 'd08']
            },
            {
                info: '{items:{$elemMatch:{sub:{$size:2}}}}',
                query: { selector: { items: { $elemMatch: { sub: { $size: 2 } } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01']
            },
            {
                info: '{items:{$elemMatch:{sub:{$elemMatch:{$gt:4}}}}}',
                query: {
                    selector: { items: { $elemMatch: { sub: { $elemMatch: { $gt: 4 } } } } },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['d08', 'd10']
            },
            {
                info: '{items:{$elemMatch:{n:{$mod:[2,0]}}}}',
                query: { selector: { items: { $elemMatch: { n: { $mod: [2, 0] } } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d03', 'd06', 'd07', 'd09', 'd10']
            },
            {
                info: '{items:{$elemMatch:{n:{$type:number}}}}',
                query: { selector: { items: { $elemMatch: { n: { $type: 'number' } } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01', 'd03', 'd06', 'd07', 'd08', 'd09', 'd10']
            },
            {
                info: '{items:{$not:{$elemMatch:{s:x}}}}',
                query: { selector: { items: { $not: { $elemMatch: { s: 'x' } } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d02', 'd03', 'd05', 'd06', 'd08', 'd10']
            },
            {
                info: '{nums:{$elemMatch:{$gt:10}}}',
                query: { selector: { nums: { $elemMatch: { $gt: 10 } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d07', 'd08', 'd10']
            },
            {
                info: '{nums:{$elemMatch:{$gte:3,$lt:7}}}',
                query: { selector: { nums: { $elemMatch: { $gte: 3, $lt: 7 } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01', 'd03', 'd09']
            },
            {
                info: '{nums:{$elemMatch:{$in:[0,100]}}}',
                query: { selector: { nums: { $elemMatch: { $in: [0, 100] } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d06', 'd10']
            },
            {
                info: '{nums:{$elemMatch:{$mod:[2,1]}}}',
                query: { selector: { nums: { $elemMatch: { $mod: [2, 1] } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01', 'd04', 'd07', 'd08', 'd09']
            },
            {
                info: '{tags:{$elemMatch:{$eq:c}}}',
                query: { selector: { tags: { $elemMatch: { $eq: 'c' } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d03', 'd07']
            }
        ]
    });
    testCorrectQueries<ArrayOperatorsDocType>({
        testTitle: '$elemMatch and plain values on array fields',
        data: arrayOperatorsDocs,
        schema: arrayOperatorsSchema,
        queries: [
            {
                info: '{tags:{$elemMatch:{$ne:a}}}',
                query: { selector: { tags: { $elemMatch: { $ne: 'a' } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01', 'd03', 'd07', 'd08', 'd09', 'd10']
            },
            {
                info: '{age:{$lt:12},items:{$elemMatch:{s:x}},nums:{$size:2}}',
                query: {
                    selector: { age: { $lt: 12 }, items: { $elemMatch: { s: 'x' } }, nums: { $size: 2 } },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['d04', 'd09']
            },
            {
                info: '{items:{$elemMatch:{n:{$gt:4}},$size:1}}',
                query: { selector: { items: { $elemMatch: { n: { $gt: 4 } }, $size: 1 } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d03', 'd08']
            },
            {
                info: '{items:{$elemMatch:{sub:4}}}',
                query: { selector: { items: { $elemMatch: { sub: 4 } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01']
            },
            {
                info: '{items:{$elemMatch:{sub:{$gte:6}}}}',
                query: { selector: { items: { $elemMatch: { sub: { $gte: 6 } } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d08']
            },
            {
                info: '{items:{$elemMatch:{s:{$regex:^x}}}}',
                query: { selector: { items: { $elemMatch: { s: { $regex: '^x' } } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01', 'd04', 'd07', 'd09']
            },
            {
                info: '{items:{$elemMatch:{$eq:{n:6}}}}',
                query: { selector: { items: { $elemMatch: { $eq: { n: 6 } } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d03']
            },
            {
                info: '{val:{$elemMatch:{$eq:1}}}',
                query: { selector: { val: { $elemMatch: { $eq: 1 } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d07']
            }
        ]
    });
    testCorrectQueries<ArrayOperatorsDocType>({
        testTitle: 'plain values and comparison operators on array fields',
        data: arrayOperatorsDocs,
        schema: arrayOperatorsSchema,
        queries: [
            {
                info: '{tags:a}',
                query: { selector: { tags: 'a' } as any, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01', 'd06', 'd07', 'd10']
            },
            {
                info: '{tags:{$eq:b}}',
                query: { selector: { tags: { $eq: 'b' } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01', 'd07', 'd08']
            },
            {
                info: '{tags:{$ne:a}}',
                query: { selector: { tags: { $ne: 'a' } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d02', 'd03', 'd04', 'd05', 'd08', 'd09']
            },
            {
                info: '{nums:{$gt:20}}',
                query: { selector: { nums: { $gt: 20 } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d08', 'd10']
            },
            {
                info: '{tags:{$nin:[a]}}',
                query: { selector: { tags: { $nin: ['a'] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d02', 'd03', 'd04', 'd05', 'd08', 'd09']
            },
            {
                info: '{tags:{$in:[c,e]}}',
                query: { selector: { tags: { $in: ['c', 'e'] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d03', 'd07', 'd09']
            },
            {
                info: '{tags:{$nin:[a,b]}}',
                query: { selector: { tags: { $nin: ['a', 'b'] } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d02', 'd03', 'd04', 'd05', 'd09']
            },
            {
                info: '{nums:{$lte:0}}',
                query: { selector: { nums: { $lte: 0 } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d04', 'd06']
            },
            {
                info: '{nums:{$gt:5,$lt:8}}',
                query: { selector: { nums: { $gt: 5, $lt: 8 } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d03', 'd04']
            },
            {
                info: '{nums:3}',
                query: { selector: { nums: 3 } as any, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01', 'd09']
            },
            {
                info: '{nums:{$not:{$eq:3}}}',
                query: { selector: { nums: { $not: { $eq: 3 } } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d02', 'd03', 'd04', 'd05', 'd06', 'd07', 'd08', 'd10']
            },
            {
                info: '{items.s:x}',
                query: { selector: { 'items.s': 'x' } as any, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01', 'd04', 'd07', 'd09']
            },
            {
                info: '{items.n:{$gt:5}}',
                query: { selector: { 'items.n': { $gt: 5 } } as any, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d03', 'd07', 'd08', 'd09']
            },
            {
                info: '{tags:[a,b]}',
                query: { selector: { tags: ['a', 'b'] }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d01']
            },
            {
                info: '{tags:null}',
                query: { selector: { tags: null } as any, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['d04', 'd05']
            }
        ]
    });
    testCorrectQueries<{ id: string; name: string; age: number; }>({
        testTitle: '$regex combined with other operators, skip and limit',
        data: new Array(30).fill(0).map((_v, i) => ({
            id: 'doc' + String(i).padStart(3, '0'),
            name: (i % 2 === 0 ? 'alice' : 'bob') + i,
            age: i
        })),
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: { id: { type: 'string', maxLength: 100 }, name: { type: 'string' }, age: { type: 'number' } },
            required: ['id', 'name', 'age']
        },
        queries: [
            {
                info: '$regex together with $gt',
                query: { selector: { age: { $gt: 10 }, name: { $regex: '^alice' } }, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['doc012', 'doc014', 'doc016', 'doc018', 'doc020', 'doc022', 'doc024', 'doc026', 'doc028']
            },
            {
                info: '$regex inside of $or together with $gt',
                query: {
                    selector: { age: { $gt: 10 }, $or: [{ name: { $regex: '1$' } }, { age: 20 }] },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['doc011', 'doc020', 'doc021']
            },
            {
                info: '$regex inside of $and with skip and limit',
                query: {
                    selector: { $and: [{ age: { $lte: 20 } }, { name: { $regex: 'b' } }] },
                    sort: [{ id: 'asc' }],
                    skip: 2,
                    limit: 3
                },
                expectedResultDocIds: ['doc005', 'doc007', 'doc009']
            },
            {
                info: '$regex inside of $or',
                query: {
                    selector: { $or: [{ age: { $lte: 3 } }, { name: { $regex: '9$' } }] },
                    sort: [{ id: 'asc' }]
                },
                expectedResultDocIds: ['doc000', 'doc001', 'doc002', 'doc003', 'doc009', 'doc019', 'doc029']
            }
        ]
    });
    testCorrectQueries<{ id: string; name: string; assignee: { name: string; }; }>({
        testTitle: 'index on a nested field that is required on each level',
        data: [
            { id: 'todo1', name: 'Learn RxDB', assignee: { name: 'Alice' } },
            { id: 'todo2', name: 'Buy groceries', assignee: { name: 'Bob' } }
        ],
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 100 },
                name: { type: 'string' },
                assignee: {
                    type: 'object',
                    properties: { name: { type: 'string', maxLength: 100 } },
                    required: ['name']
                }
            },
            required: ['id', 'name', 'assignee'],
            indexes: ['assignee.name']
        },
        queries: [
            {
                info: 'all documents sorted by the primary key',
                query: { selector: {}, sort: [{ id: 'asc' }] },
                expectedResultDocIds: ['todo1', 'todo2']
            },
            {
                info: '$eq on the nested index field',
                query: { selector: { 'assignee.name': 'Bob' } },
                expectedResultDocIds: ['todo2']
            }
        ]
    });
    testCorrectQueries<{ id: string; tags: string[]; }>({
        testTitle: '$elemMatch with an operator-level $not',
        data: [{ id: 'a', tags: ['b'] }, { id: 'b', tags: ['0'] }, { id: 'c', tags: ['abc'] }],
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: { id: { type: 'string', maxLength: 100 }, tags: { type: 'array', items: { type: 'string' } } },
            required: ['id', 'tags']
        },
        queries: [
            {
                info: '$not with $gte',
                query: { selector: { tags: { $elemMatch: { $not: { $gte: 'a' } } } } },
                expectedResultDocIds: ['b']
            },
            {
                info: '$not with $regex',
                query: { selector: { tags: { $elemMatch: { $not: { $regex: '^a' } } } } },
                expectedResultDocIds: ['a', 'b']
            }
        ]
    });
    testCorrectQueries<HumanDocumentType>({
        testTitle: 'sort that matches the index order because of a $eq on the first index field',
        data: [
            { passportId: 'a', firstName: 'alice', lastName: 'x', age: 30 },
            { passportId: 'b', firstName: 'bob', lastName: 'x', age: 10 },
            { passportId: 'c', firstName: 'alice', lastName: 'x', age: 10 },
            { passportId: 'd', firstName: 'alice', lastName: 'x', age: 20 },
            { passportId: 'e', firstName: 'carol', lastName: 'x', age: 5 }
        ],
        schema: withIndexes(schemas.human, [['firstName', 'age']]),
        queries: [
            {
                info: '$eq on the first index field and sort by the second',
                query: { selector: { firstName: 'alice' }, sort: [{ age: 'asc' }] },
                expectedResultDocIds: ['c', 'd', 'a']
            }
        ]
    });

    testCorrectQueries<{ id: string; priority: number; tags: string[]; assignee: { name: string; }; }>({
        testTitle: 'sort on an array or object field must use the next sort field for equal values',
        data: [
            { id: 'todo1', priority: 8, tags: ['rxdb'], assignee: { name: 'Alice' } },
            { id: 'todo2', priority: 3, tags: ['rxdb'], assignee: { name: 'Alice' } },
            { id: 'todo3', priority: 1, tags: ['home'], assignee: { name: 'Bob' } }
        ],
        schema: {
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 10 },
                priority: { type: 'number', minimum: 0, maximum: 10, multipleOf: 1 },
                tags: { type: 'array', items: { type: 'string' } },
                assignee: {
                    type: 'object',
                    properties: { name: { type: 'string' } }
                }
            },
            required: ['id', 'priority', 'tags', 'assignee'],
            indexes: ['priority']
        },
        queries: [
            {
                info: 'sort by an array field',
                query: { selector: {}, sort: [{ tags: 'desc' }, { id: 'asc' }], index: ['priority'] },
                expectedResultDocIds: ['todo1', 'todo2', 'todo3']
            },
            {
                info: 'sort by an array field with limit',
                query: { selector: {}, sort: [{ tags: 'desc' }, { id: 'asc' }], index: ['priority'], limit: 1 },
                expectedResultDocIds: ['todo1']
            },
            {
                info: 'sort by an object field',
                query: { selector: {}, sort: [{ assignee: 'asc' }, { id: 'asc' }], index: ['priority'] },
                expectedResultDocIds: ['todo1', 'todo2', 'todo3']
            }
        ]
    });
});
