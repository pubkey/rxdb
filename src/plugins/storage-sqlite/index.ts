import {
    ensureRxStorageInstanceParamsAreCorrect,
    RxStorage,
    RxStorageInstanceCreationParams
} from '../../index.ts';
import { RX_STORAGE_NAME_SQLITE } from './sqlite-helpers.ts';
import {
    createSQLiteTrialStorageInstance,
    RxStorageInstanceSQLite
} from './sqlite-storage-instance.ts';
import type {
    SQLiteInternals,
    SQLiteInstanceCreationOptions,
    SQLiteStorageSettings
} from './sqlite-types.ts';
import { RXDB_VERSION } from '../utils/utils-rxdb-version.ts';


export * from './sqlite-helpers.ts';
export * from './sqlite-types.ts';
export * from './sqlite-storage-instance.ts';
export * from './sqlite-basics-helpers.ts';

export class RxStorageSQLiteTrial implements RxStorage<SQLiteInternals, SQLiteInstanceCreationOptions> {
    public name = RX_STORAGE_NAME_SQLITE;
    readonly rxdbVersion = RXDB_VERSION;
    constructor(
        public settings: SQLiteStorageSettings
    ) { }

    public createStorageInstance<RxDocType>(
        params: RxStorageInstanceCreationParams<RxDocType, SQLiteInstanceCreationOptions>
    ): Promise<RxStorageInstanceSQLite<RxDocType>> {
        ensureRxStorageInstanceParamsAreCorrect(params);
        return createSQLiteTrialStorageInstance(this, params, this.settings);
    }
}


/**
 * The trial version of the SQLite RxStorage, made for evaluation and prototypes.
 * Limits per collection instance: 500 non-deleted documents (error SQL2) and
 * 500 operations (error SQL3), where queries, reads and writes all count.
 * It has no indexes and no attachments, and it runs queries in memory.
 * The SQLite storage for production is part of RxDB Premium.
 * Pricing and license: https://rxdb.info/premium/
 * Free and paid storages for each runtime: https://rxdb.info/storage-per-runtime.html
 */
export function getRxStorageSQLite(
    settings: SQLiteStorageSettings
): RxStorageSQLiteTrial {
    const storage = new RxStorageSQLiteTrial(settings);
    return storage;
}

/**
 * @deprecated Use getRxStorageSQLite() instead, it returns the same storage.
 */
export function getRxStorageSQLiteTrial(
    settings: SQLiteStorageSettings
): RxStorageSQLiteTrial {
    return getRxStorageSQLite(settings);
}
