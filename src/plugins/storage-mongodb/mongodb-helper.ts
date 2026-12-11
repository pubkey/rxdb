import type {
    FilledMangoQuery,
    MangoQuerySelector,
    MangoQuerySortPart,
    RxDocumentData,
    RxJsonSchema
} from '../../types/index.d.ts';
import {
    Sort as MongoSort,
    MongoClient
} from 'mongodb';
import { RXDB_VERSION, flatClone } from '../utils/index.ts';
import { MongoDBPreparedQuery, MongoQuerySelector } from './mongodb-types.ts';
import {
    getPrimaryFieldOfPrimaryKey,
    getSchemaByObjectPath
} from '../../rx-schema-helper.ts';
export const RX_STORAGE_NAME_MONGODB = 'mongodb';

export const MONGO_OPTIONS_DRIVER_INFO = {
    driverInfo: {
        name: 'RxDB',
        version: RXDB_VERSION
    }
};

/**
 * MongoDB uses the _id field by itself (max 12 bytes)
 * so we have to substitute the _id field if
 * it is used in the RxDocType.
 */
export const MONGO_ID_SUBSTITUTE_FIELDNAME = '__id';

export function primarySwapMongoDBQuerySelector<RxDocType>(
    primaryKey: keyof RxDocType,
    selector: MangoQuerySelector<RxDocType>
): MongoQuerySelector<RxDocType> {
    if (primaryKey !== '_id') {
        return flatClone(selector) as any;
    }
    if (Array.isArray(selector)) {
        return selector.map(item => primarySwapMongoDBQuerySelector(primaryKey, item)) as any;
    } else if (typeof selector === 'object') {
        const ret: any = {};
        Object.entries(selector).forEach(([k, v]) => {
            if (k === primaryKey) {
                ret[MONGO_ID_SUBSTITUTE_FIELDNAME] = v;
            } else {
                if (k.startsWith('$')) {
                    ret[k] = primarySwapMongoDBQuerySelector(primaryKey, v as any);
                } else {
                    ret[k] = v;
                }
            }
        });
        return ret;
    } else {
        return selector;
    }
}


export function prepareMongoDBQuery<RxDocType>(
    schema: RxJsonSchema<RxDocumentData<RxDocType>>,
    mutateableQuery: FilledMangoQuery<RxDocType>
) {
    const primaryKey = getPrimaryFieldOfPrimaryKey(schema.primaryKey) as any;
    const superset = getMongoDBSelectorSuperset(mutateableQuery.selector);
    const preparedQuery: MongoDBPreparedQuery<RxDocType> = {
        query: mutateableQuery,
        mongoSelector: primarySwapMongoDBQuerySelector(
            primaryKey,
            superset.selector
        ),
        mongoSort: swapToMongoSort(mutateableQuery.sort),
        selectorExact: superset.exact,
        sortExact: isMongoDBSortExact(schema, mutateableQuery.sort)
    };
    return preparedQuery;
};

function isPlainValue(value: any): boolean {
    const type = typeof value;
    return type === 'string' || type === 'number' || type === 'boolean';
}

function isOperatorObject(value: any): boolean {
    return !!value &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        Object.keys(value).length > 0 &&
        Object.keys(value).every(key => key.startsWith('$'));
}

/**
 * Returns true if MongoDB evaluates the operator
 * with the given value in the same way as the RxDB query matcher.
 * Known differences are:
 * - $eq, $ne, $in and $nin with an object value: MongoDB also compares the order of the object keys.
 * - $gte and $lte with null: MongoDB also matches documents where the field is missing.
 * - $type: MongoDB also matches arrays that contain a value of the type.
 * - $mod: MongoDB truncates decimal numbers before the division.
 * Operators that are not listed here are handled as not exact
 * so that the query matcher decides about them.
 */
function isExactMongoDBOperator(
    operator: string,
    value: any,
    operators: any
): boolean {
    switch (operator) {
        case '$eq':
        case '$ne':
            return value === null || isPlainValue(value);
        case '$in':
        case '$nin':
            return Array.isArray(value) && value.every(v => v === null || isPlainValue(v));
        case '$gt':
        case '$gte':
        case '$lt':
        case '$lte':
            return isPlainValue(value);
        case '$exists':
            return typeof value === 'boolean';
        case '$size':
            return typeof value === 'number';
        case '$regex':
            return typeof value === 'string';
        case '$options':
            return typeof value === 'string' && typeof operators.$regex === 'string';
        case '$not':
            return isExactMongoDBCondition(value);
        case '$elemMatch':
            return isOperatorObject(value) ?
                isExactMongoDBCondition(value) :
                !!value && typeof value === 'object' && getMongoDBSelectorSuperset(value).exact;
        default:
            return false;
    }
}

function isExactMongoDBCondition(operators: any): boolean {
    return isOperatorObject(operators) &&
        Object.entries(operators).every(([operator, value]) => isExactMongoDBOperator(operator, value, operators));
}

/**
 * MongoDB and the RxDB query matcher do not evaluate all operators in the same way.
 * To get the same query results on all RxStorages, only the parts of the selector
 * that MongoDB evaluates in the same way are sent to MongoDB.
 * The other parts are removed so that the returned selector matches the same documents or more.
 * If exact is false, the query matcher must run on the documents that MongoDB returns.
 */
export function getMongoDBSelectorSuperset<RxDocType>(
    selector: MangoQuerySelector<RxDocType>
): {
    selector: MangoQuerySelector<RxDocType>;
    exact: boolean;
} {
    const ret: any = {};
    let exact = true;
    Object.entries(selector as any).forEach(([key, value]: [string, any]) => {
        if (key === '$and' || key === '$or') {
            /**
             * A document that matches all (or one) of the sub-selectors
             * also matches all (or one) of their supersets.
             */
            const parts = (value as any[]).map(part => getMongoDBSelectorSuperset(part));
            if (!parts.every(part => part.exact)) {
                exact = false;
            }
            ret[key] = parts.map(part => part.selector);
        } else if (key === '$nor') {
            if ((value as any[]).every(part => getMongoDBSelectorSuperset(part).exact)) {
                ret[key] = value;
            } else {
                exact = false;
            }
        } else if (key.startsWith('$')) {
            exact = false;
        } else if (value === null || isPlainValue(value)) {
            ret[key] = value;
        } else if (isOperatorObject(value)) {
            const exactOperators: any = {};
            Object.entries(value).forEach(([operator, operatorValue]) => {
                if (isExactMongoDBOperator(operator, operatorValue, value)) {
                    exactOperators[operator] = operatorValue;
                } else {
                    exact = false;
                }
            });
            if (Object.keys(exactOperators).length > 0) {
                ret[key] = exactOperators;
            }
        } else {
            exact = false;
        }
    });
    return {
        selector: ret,
        exact
    };
}

/**
 * MongoDB handles a missing field like null when it sorts,
 * the RxDB sort comparator puts missing fields before null values.
 * So MongoDB can only sort the documents when
 * no sort field can be missing in one document and null in another one.
 */
export function isMongoDBSortExact<RxDocType>(
    schema: RxJsonSchema<RxDocumentData<RxDocType>>,
    sort?: MangoQuerySortPart<RxDocType>[]
): boolean {
    if (!sort) {
        return true;
    }
    const primaryKey = getPrimaryFieldOfPrimaryKey(schema.primaryKey) as any;
    return sort.every(sortPart => {
        const key = Object.keys(sortPart)[0];
        if (key === primaryKey) {
            return true;
        }
        const schemaPart = getSchemaByObjectPath(schema, key);
        if (!schemaPart || !schemaPart.type) {
            return false;
        }
        const types = (Array.isArray(schemaPart.type) ? schemaPart.type : [schemaPart.type]) as string[];
        if (!types.includes('null')) {
            return true;
        }
        return !key.includes('.') &&
            !!schema.required &&
            (schema.required as string[]).includes(key);
    });
}


export function swapMongoToRxDoc<RxDocType>(
    docData: any
): RxDocumentData<RxDocType> {
    docData = flatClone(docData);
    if ((docData as any)[MONGO_ID_SUBSTITUTE_FIELDNAME]) {
        const value = (docData as any)[MONGO_ID_SUBSTITUTE_FIELDNAME];
        delete (docData as any)[MONGO_ID_SUBSTITUTE_FIELDNAME];
        (docData as any)._id = value;
    } else {
        delete (docData as any)._id;
    }
    return docData;
}

export function swapRxDocToMongo<RxDocType>(
    docData: RxDocumentData<RxDocType>
): any {
    docData = flatClone(docData);
    if ((docData as any)._id) {
        const value = (docData as any)._id;
        delete (docData as any)._id;
        (docData as any)[MONGO_ID_SUBSTITUTE_FIELDNAME] = value;
    }
    return docData;
}

export function swapToMongoSort<RxDocType>(
    sort: MangoQuerySortPart<RxDocType>[]
): MongoSort {
    const ret: any = {};
    sort.forEach(sortPart => {
        const [key, direction] = Object.entries(sortPart)[0];
        const mongoKey = key === '_id' ? MONGO_ID_SUBSTITUTE_FIELDNAME : key;
        const mongoDirection = direction === 'asc' ? 1 : -1;
        ret[mongoKey] = mongoDirection;
    });
    return ret;
}

export function getMongoDBIndexName(index: string[]): string {
    return index.join('|');
}

export const MONGO_CLIENT_CACHE = new Map<string, { client: MongoClient, refCount: number, promise: Promise<MongoClient>, closeTimeout?: ReturnType<typeof setTimeout> }>();

export async function getMongoDBClient(connection: string): Promise<MongoClient> {
    let cached = MONGO_CLIENT_CACHE.get(connection);
    if (!cached) {
        const client = new MongoClient(connection, MONGO_OPTIONS_DRIVER_INFO);
        cached = {
            client,
            refCount: 1,
            promise: client.connect().then(() => client)
        };
        MONGO_CLIENT_CACHE.set(connection, cached);
        return cached.promise;
    }
    cached.refCount++;
    if (cached.closeTimeout) {
        clearTimeout(cached.closeTimeout);
        cached.closeTimeout = undefined;
    }
    return cached.promise;
}

export async function closeMongoDBClient(connection: string): Promise<void> {
    const cached = MONGO_CLIENT_CACHE.get(connection);
    if (cached) {
        cached.refCount--;
        if (cached.refCount === 0) {
            if (cached.closeTimeout) {
                clearTimeout(cached.closeTimeout);
            }
            cached.closeTimeout = setTimeout(() => {
                const innerCached = MONGO_CLIENT_CACHE.get(connection);
                if (innerCached && innerCached.refCount === 0) {
                    MONGO_CLIENT_CACHE.delete(connection);
                    innerCached.client.close().catch(() => { });
                }
            }, 2000); // 2 second delay to allow reuse
        }
    }
}
