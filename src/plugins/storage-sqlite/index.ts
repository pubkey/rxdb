import {
    ensureRxStorageInstanceParamsAreCorrect,
    RxStorage,
    RxStorageInstanceCreationParams
} from '../../index.ts';
import { RX_STORAGE_NAME_SQLITE } from './sqlite-helpers.ts';
import {
    createSQLiteStorageInstance,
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

export class RxStorageSQLite implements RxStorage<SQLiteInternals, SQLiteInstanceCreationOptions> {
    public name = RX_STORAGE_NAME_SQLITE;
    readonly rxdbVersion = RXDB_VERSION;
    constructor(
        public settings: SQLiteStorageSettings
    ) { }

    public createStorageInstance<RxDocType>(
        params: RxStorageInstanceCreationParams<RxDocType, SQLiteInstanceCreationOptions>
    ): Promise<RxStorageInstanceSQLite<RxDocType>> {
        ensureRxStorageInstanceParamsAreCorrect(params);
        return createSQLiteStorageInstance(this, params, this.settings);
    }
}


/**
 * The SQLite RxStorage of the RxDB core.
 * RxDB Premium has a faster SQLite storage, getRxStoragePremiumSQLite().
 * On node:sqlite it is 130x faster for serial inserts, 266x faster for serial reads by id
 * and 22x faster for counts, and 1.4x to 4.5x faster for queries and bulk operations.
 * Measurement: https://rxdb.info/rx-storage-sqlite.html#core-version-vs-premium-version
 * Pricing and license: https://rxdb.info/premium/
 */
export function getRxStorageSQLite(
    settings: SQLiteStorageSettings
): RxStorageSQLite {
    const storage = new RxStorageSQLite(settings);
    return storage;
}

/**
 * @deprecated Use getRxStorageSQLite() instead, it returns the same storage.
 * This is not a trial version. The SQLite storage of the RxDB core
 * has no limit on the number of documents or write operations
 * and can be used in production.
 * @link https://rxdb.info/rx-storage-sqlite.html
 */
export function getRxStorageSQLiteTrial(
    settings: SQLiteStorageSettings
): RxStorageSQLite {
    return getRxStorageSQLite(settings);
}
