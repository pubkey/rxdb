import { INDEX_MAX, INDEX_MIN } from '../../query-planner.ts';
import { createTopKDocumentsCollector, getQueryMatcher, getSortComparator } from '../../rx-query-helper.ts';
import type {
    PreparedQuery,
    QueryMatcher,
    RxDocumentData,
    RxQueryPlan,
    RxStorageQueryResult
} from '../../types/index.d.ts';
import {
    dexieReplaceIfStartsWithPipe,
    DEXIE_DOCS_TABLE_NAME,
    fromDexieToStorage
} from './dexie-helper.ts';
import type { RxStorageInstanceDexie } from './rx-storage-instance-dexie.ts';

export function mapKeyForKeyRange(k: any) {
    if (k === INDEX_MIN) {
        return -Infinity;
    } else if (k === INDEX_MAX) {
        /**
         * In IndexedDB an array key is sorted after all
         * strings and numbers, also after the strings
         * that start with the INDEX_MAX character.
         */
        return [];
    } else {
        return k;
    }
}

function rangeFieldToBooleanSubstitute(
    booleanIndexes: string[],
    fieldName: string,
    value: any
) {
    if (booleanIndexes.includes(fieldName)) {
        const newValue = value === INDEX_MAX || value === true ? '1' : '0';
        return newValue;
    } else {
        return value;
    }
}

export function getKeyRangeByQueryPlan(
    booleanIndexes: string[],
    queryPlan: RxQueryPlan,
    IDBKeyRange?: any
) {
    if (!IDBKeyRange) {
        if (typeof window === 'undefined') {
            throw new Error('IDBKeyRange missing');
        } else {
            IDBKeyRange = window.IDBKeyRange;
        }
    }

    const startKeys = queryPlan.startKeys
        .map((v, i) => {
            const fieldName = queryPlan.index[i];
            return rangeFieldToBooleanSubstitute(booleanIndexes, fieldName, v);
        })
        .map(mapKeyForKeyRange);
    const endKeys = queryPlan.endKeys
        .map((v, i) => {
            const fieldName = queryPlan.index[i];
            return rangeFieldToBooleanSubstitute(booleanIndexes, fieldName, v);
        })
        .map(mapKeyForKeyRange);

    const isSingleFieldIndex = queryPlan.index.length === 1;
    const keyRange = IDBKeyRange.bound(
        isSingleFieldIndex ? startKeys[0] : startKeys,
        isSingleFieldIndex ? endKeys[0] : endKeys,
        !queryPlan.inclusiveStart,
        !queryPlan.inclusiveEnd
    );
    return keyRange;
}

/**
 * Dexie.js stores the primary key as key of the object store
 * and creates single field indexes without brackets.
 */
export function getIndexByQueryPlan(
    store: any,
    primaryPath: string,
    queryPlanFields: string[]
) {
    const dexieFields = queryPlanFields.map(field => dexieReplaceIfStartsWithPipe(field));
    if (dexieFields.length > 1) {
        return store.index('[' + dexieFields.join('+') + ']');
    } else if (queryPlanFields[0] === primaryPath) {
        return store;
    } else {
        return store.index(dexieFields[0]);
    }
}


/**
 * Runs mango queries over the Dexie.js database.
 */
export async function dexieQuery<RxDocType>(
    instance: RxStorageInstanceDexie<RxDocType>,
    preparedQuery: PreparedQuery<RxDocType>
): Promise<RxStorageQueryResult<RxDocType>> {
    const state = await instance.internals;
    const query = preparedQuery.query;

    const skip = query.skip ? query.skip : 0;
    /**
     * Use typeof so an explicit `limit: 0` from the mango query is
     * honored. The previous truthy check treated `0` as "no limit"
     * and returned all matching documents.
     */
    const limit = typeof query.limit === 'number' ? query.limit : Infinity;
    const skipPlusLimit = skip + limit;
    const queryPlan = preparedQuery.queryPlan;

    let queryMatcher: QueryMatcher<RxDocumentData<RxDocType>> | false = false;
    if (!queryPlan.selectorSatisfiedByIndex) {
        queryMatcher = getQueryMatcher(
            instance.schema,
            preparedQuery.query
        );
    }
    let keyRange;
    try {
        keyRange = getKeyRangeByQueryPlan(
            state.booleanIndexes,
            queryPlan,
            (state.dexieDb as any)._options.IDBKeyRange
        );
    } catch (err: any) {
        if (err.name === 'DataError') {
            return { documents: [] };
        }
        throw err;
    }

    const queryPlanFields: string[] = queryPlan.index;

    /**
     * When the index does not provide the sort order,
     * the cursor has to visit every document in the range,
     * but only the first skip+limit documents in sort order are kept.
     */
    const collector = queryPlan.sortSatisfiedByIndex
        ? undefined
        : createTopKDocumentsCollector<RxDocumentData<RxDocType>>(
            getSortComparator(instance.schema, preparedQuery.query),
            skip,
            query.limit
        );

    let rows: any[] = [];
    await state.dexieDb.transaction(
        'r',
        state.dexieTable,
        async (dexieTx: any) => {
            /**
             * Here we use the native IndexedDB transaction
             * to get the cursor.
             * Maybe we should not leave Dexie.js API and find
             * a way to create the cursor with Dexie.js.
             */
            const tx = (dexieTx as any).idbtrans;

            // const nativeIndexedDB = state.dexieDb.backendDB();
            // const trans = nativeIndexedDB.transaction([DEXIE_DOCS_TABLE_NAME], 'readonly');

            const store = tx.objectStore(DEXIE_DOCS_TABLE_NAME);
            const index = getIndexByQueryPlan(store, instance.primaryPath, queryPlanFields);
            const cursorReq = index.openCursor(keyRange);
            await new Promise<void>((res, rej) => {
                cursorReq.onerror = () => rej(cursorReq.error);
                cursorReq.onsuccess = function (e: any) {
                    const cursor = e.target.result;
                    if (cursor) {
                        // We have a record in cursor.value
                        const docData = fromDexieToStorage<RxDocType>(state.booleanIndexes, cursor.value);
                        if (!queryMatcher || queryMatcher(docData)) {
                            if (collector) {
                                collector.push(docData);
                            } else {
                                rows.push(docData);
                            }
                        }

                        /**
                         * If we do not have to manually sort
                         * and have enough documents,
                         * we can abort iterating over the cursor
                         * because we already have every relevant document.
                         */
                        if (
                            queryPlan.sortSatisfiedByIndex &&
                            rows.length === skipPlusLimit
                        ) {
                            res();
                        } else {
                            cursor.continue();
                        }
                    } else {
                        // Iteration complete
                        res();
                    }
                };
            });


        }
    );


    if (collector) {
        rows = collector.getResult();
    } else {
        // apply skip and limit boundaries.
        rows = rows.slice(skip, skipPlusLimit);
    }

    /**
     * Comment this in for debugging to check all fields in the database.
     */
    // const docsInDb = await state.dexieTable.filter(queryMatcher).toArray();
    // let documents = docsInDb
    //     .map(docData => stripDexieKey(docData))
    //     .sort(sortComparator);
    // if (preparedQuery.skip) {
    //     documents = documents.slice(preparedQuery.skip);
    // }
    // if (preparedQuery.limit && documents.length > preparedQuery.limit) {
    //     documents = documents.slice(0, preparedQuery.limit);
    // }



    return {
        documents: rows
    };
}


export async function dexieCount<RxDocType>(
    instance: RxStorageInstanceDexie<RxDocType>,
    preparedQuery: PreparedQuery<RxDocType>
): Promise<number> {
    const state = await instance.internals;
    const queryPlan = preparedQuery.queryPlan;
    const queryPlanFields: string[] = queryPlan.index;

    let keyRange;
    try {
        keyRange = getKeyRangeByQueryPlan(
            state.booleanIndexes,
            queryPlan,
            (state.dexieDb as any)._options.IDBKeyRange
        );
    } catch (err: any) {
        if (err.name === 'DataError') {
            return 0;
        }
        throw err;
    }
    let count: number = -1;
    await state.dexieDb.transaction(
        'r',
        state.dexieTable,
        async (dexieTx: any) => {
            const tx = (dexieTx as any).idbtrans;
            const store = tx.objectStore(DEXIE_DOCS_TABLE_NAME);
            const index = getIndexByQueryPlan(store, instance.primaryPath, queryPlanFields);
            const request = index.count(keyRange);
            count = await new Promise<number>((res, rej) => {
                request.onsuccess = function () {
                    res(request.result);
                };
                request.onerror = (err: any) => rej(err);
            });
        }
    );
    return count;
}
