import {
    RxJsonSchema,
    RxStorageInstanceCreationParams,
    RxStorageInstance,
    getPrimaryFieldOfPrimaryKey,
    EventBulk,
    RxStorageChangeEvent,
    RxDocumentData,
    BulkWriteRow,
    RxStorageBulkWriteResponse,
    RxStorageQueryResult,
    categorizeBulkWriteRows,
    ensureNotFalsy,
    StringKeys,
    addRxStorageMultiInstanceSupport,
    RxStorageDefaultCheckpoint,
    CategorizeBulkWriteRowsOutput,
    RxStorageCountResult,
    promiseWait,
    getQueryMatcher,
    PreparedQuery,
    hasPremiumFlag
} from '../../index.ts';
import { BehaviorSubject, Observable, Subject, filter, firstValueFrom } from 'rxjs';
import type { RxStorageSQLiteTrial } from './index.ts';
import {
    closeDatabaseConnection,
    ensureParamsCountIsCorrect,
    getDatabaseConnection,
    getSQLiteUpdateSQL,
    RX_STORAGE_NAME_SQLITE,
    sqliteTransaction,
    getDataFromResultRow,
    getSQLiteInsertSQL,
    TX_QUEUE_BY_DATABASE
} from './sqlite-helpers.ts';
import type {
    SQLiteBasics,
    SQLiteInstanceCreationOptions,
    SQLiteInternals,
    SQLiteQueryWithParams,
    SQLiteStorageSettings
} from './sqlite-types.ts';
import { createTopKDocumentsCollector, getSortComparator } from '../../rx-query-helper.ts';
import { newRxError } from '../../rx-error.ts';
let shownNonPremiumLog = false;
let instanceId = 0;

/**
 * Limits of the free trial SQLite storage, counted per
 * collection instance until the collection is closed:
 * - 500 non-deleted documents, error SQL2.
 * - 500 operations, error SQL3. Queries, reads and writes all count,
 *   so 250 single inserts reach the limit.
 * The trial storage also has no indexes and no attachments.
 * Deleted documents are kept as tombstones for the replication but do
 * NOT count towards the document limit.
 * The production SQLite storage is part of RxDB Premium:
 * @link https://rxdb.info/premium/
 */
export const TRIAL_SQLITE_DOCUMENT_LIMIT = 500;
export const TRIAL_SQLITE_OPERATION_LIMIT = 500;
/**
 * Ratio of the limits at which a warning is logged once per collection instance.
 */
const TRIAL_SQLITE_WARN_RATIO = 0.8;

export class RxStorageInstanceSQLite<RxDocType> implements RxStorageInstance<
    RxDocType,
    SQLiteInternals,
    SQLiteInstanceCreationOptions,
    RxStorageDefaultCheckpoint
> {
    public readonly primaryPath: StringKeys<RxDocType>;
    private changes$: Subject<EventBulk<RxStorageChangeEvent<RxDocumentData<RxDocType>>, RxStorageDefaultCheckpoint>> = new Subject();
    public readonly instanceId = instanceId++;
    public closed?: Promise<void>;

    public sqliteBasics: SQLiteBasics<any>;

    public readonly openWriteCount$ = new BehaviorSubject(0);


    private opCount = 0;
    private shownLimitWarning = false;

    constructor(
        public readonly storage: RxStorageSQLiteTrial,
        public readonly databaseName: string,
        public readonly collectionName: string,
        public readonly schema: Readonly<RxJsonSchema<RxDocumentData<RxDocType>>>,
        public readonly internals: SQLiteInternals,
        public readonly options: Readonly<SQLiteInstanceCreationOptions>,
        public readonly settings: SQLiteStorageSettings,
        public readonly tableName: string,
        public readonly devMode: boolean
    ) {
        this.sqliteBasics = storage.settings.sqliteBasics;
        this.primaryPath = getPrimaryFieldOfPrimaryKey(this.schema.primaryKey) as any;
    }


    run(
        db: any,
        queryWithParams: SQLiteQueryWithParams
    ) {
        if (this.devMode) {
            ensureParamsCountIsCorrect(queryWithParams);
        }
        return this.sqliteBasics.run(db, queryWithParams);
    }
    all(
        db: any,
        queryWithParams: SQLiteQueryWithParams
    ) {
        if (this.devMode) {
            ensureParamsCountIsCorrect(queryWithParams);
        }

        this.opCount = this.opCount + 1;
        if (this.opCount > TRIAL_SQLITE_OPERATION_LIMIT) {
            throw newRxError('SQL3');
        }

        return this.sqliteBasics.all(db, queryWithParams);
    }

    /**
     * @link https://medium.com/@JasonWyatt/squeezing-performance-from-sqlite-insertions-971aff98eef2
     */
    async bulkWrite(
        documentWrites: BulkWriteRow<RxDocType>[],
        context: string
    ): Promise<RxStorageBulkWriteResponse<RxDocType>> {
        this.openWriteCount$.next(this.openWriteCount$.getValue() + 1);
        try {
            return await this.runBulkWrite(documentWrites, context);
        } finally {
            this.openWriteCount$.next(this.openWriteCount$.getValue() - 1);
        }
    }

    private async runBulkWrite(
        documentWrites: BulkWriteRow<RxDocType>[],
        context: string
    ): Promise<RxStorageBulkWriteResponse<RxDocType>> {
        const database = await this.internals.databasePromise;
        const ret: RxStorageBulkWriteResponse<RxDocType> = {
            error: []
        };
        const writePromises: Promise<any>[] = [];
        let categorized: CategorizeBulkWriteRowsOutput<RxDocType> = {} as any;

        const isPremium = await hasPremiumFlag();
        if (
            !shownNonPremiumLog &&
            !isPremium
        ) {
            console.warn(
                [
                    '-------------- RxDB SQLite Trial Storage ---------------------------------',
                    'You are using the trial version of the SQLite RxStorage: https://rxdb.info/rx-storage-sqlite.html?console=sqlite-trial',
                    'It is made for evaluation and prototypes, not for production. The limits per collection instance are ' +
                    TRIAL_SQLITE_DOCUMENT_LIMIT + ' non-deleted documents and ' + TRIAL_SQLITE_OPERATION_LIMIT +
                    ' operations (queries, reads and writes all count).',
                    'It has no indexes and no attachments, and it runs queries in memory.',
                    'When a limit is reached, the error SQL2 (documents) or SQL3 (operations) is thrown.',
                    'Free and paid storages for each runtime: https://rxdb.info/storage-per-runtime.html?console=sqlite-trial-runtimes',
                    'The SQLite storage for production is part of RxDB Premium. Pricing and license: https://rxdb.info/premium/?console=sqlite',
                    'If you already have premium access, import the SQLite storage from rxdb-premium/plugins/storage-sqlite',
                    'and disable this message by calling setPremiumFlag() from rxdb-premium/plugins/shared.',
                    '----------------------------------------------------------------------------'
                ].join('\n')
            );
            shownNonPremiumLog = true;
        } else {
            shownNonPremiumLog = true;
        }

        await sqliteTransaction(
            database,
            this.sqliteBasics,
            async () => {
                if (this.closed) {
                    throw new Error('SQLite.bulkWrite(' + context + ') already closed ' + this.tableName + ' context: ' + context);
                }
                const result = await this.all(
                    database,
                    {
                        query: `SELECT data FROM "${this.tableName}"`,
                        params: [],
                        context: {
                            method: 'bulkWrite',
                            data: documentWrites
                        }
                    }
                );

                const docsInDb: Map<RxDocumentData<RxDocType>[StringKeys<RxDocType>], RxDocumentData<RxDocType>> = new Map();
                result.forEach(docSQLResult => {
                    const doc = JSON.parse(getDataFromResultRow(docSQLResult));
                    const id = doc[this.primaryPath];
                    docsInDb.set(id, doc);
                });
                categorized = categorizeBulkWriteRows(
                    this,
                    this.primaryPath,
                    docsInDb,
                    documentWrites,
                    context
                );
                ret.error = categorized.errors;

                /**
                 * Deleted documents are kept as tombstones for the replication
                 * but must NOT count towards the trial document limit.
                 * Therefore we count the resulting amount of non-deleted documents.
                 */
                let liveDocCount = 0;
                docsInDb.forEach(doc => {
                    if (!doc._deleted) {
                        liveDocCount = liveDocCount + 1;
                    }
                });
                categorized.bulkInsertDocs.forEach(row => {
                    if (!row.document._deleted) {
                        liveDocCount = liveDocCount + 1;
                    }
                });
                categorized.bulkUpdateDocs.forEach(row => {
                    const previous = docsInDb.get(row.document[this.primaryPath]);
                    const wasLive = !!previous && !previous._deleted;
                    const isLive = !row.document._deleted;
                    if (wasLive && !isLive) {
                        liveDocCount = liveDocCount - 1;
                    } else if (!wasLive && isLive) {
                        liveDocCount = liveDocCount + 1;
                    }
                });

                if (
                    !isPremium &&
                    !this.shownLimitWarning &&
                    (
                        liveDocCount >= Math.floor(TRIAL_SQLITE_DOCUMENT_LIMIT * TRIAL_SQLITE_WARN_RATIO) ||
                        this.opCount >= Math.floor(TRIAL_SQLITE_OPERATION_LIMIT * TRIAL_SQLITE_WARN_RATIO)
                    )
                ) {
                    this.shownLimitWarning = true;
                    console.warn(
                        [
                            '-------------- RxDB SQLite Trial Storage - Limit Almost Reached ----------------',
                            'The trial SQLite RxStorage of the collection ' + this.collectionName + ' is close to its limits.',
                            'Current usage: ' + liveDocCount + ' / ' + TRIAL_SQLITE_DOCUMENT_LIMIT + ' documents and ' +
                            this.opCount + ' / ' + TRIAL_SQLITE_OPERATION_LIMIT + ' operations.',
                            'When a limit is reached, reads and writes throw the error SQL2 (documents) or SQL3 (operations).',
                            'This warning is printed once per collection instance.',
                            'The SQLite storage for production is part of RxDB Premium. Pricing and license: https://rxdb.info/premium/?console=sqlite-trial-limit',
                            '--------------------------------------------------------------------------------'
                        ].join('\n')
                    );
                }

                if (liveDocCount > TRIAL_SQLITE_DOCUMENT_LIMIT) {
                    throw newRxError('SQL2');
                }

                try {
                    categorized.bulkInsertDocs.forEach(row => {
                        const insertQuery = getSQLiteInsertSQL(
                            this.tableName,
                            this.primaryPath as any,
                            row.document
                        );
                        writePromises.push(
                            this.all(
                                database,
                                {
                                    query: insertQuery.query,
                                    params: insertQuery.params,
                                    context: {
                                        method: 'bulkWrite',
                                        data: categorized
                                    }
                                }
                            )
                        );
                    });

                    categorized.bulkUpdateDocs.forEach(row => {
                        const updateQuery = getSQLiteUpdateSQL<RxDocType>(
                            this.tableName,
                            this.primaryPath,
                            row
                        );
                        writePromises.push(
                            this.run(
                                database,
                                updateQuery
                            )
                        );
                    });

                    await Promise.all(writePromises);
                } catch (err) {
                    /**
                     * All started statements must be settled before the
                     * transaction is rolled back, otherwise they would run
                     * outside of the transaction and be stored anyway.
                     */
                    await Promise.allSettled(writePromises);
                    throw err;
                }

                // close transaction
                if (this.closed) {
                    return 'ROLLBACK';
                } else {
                    return 'COMMIT';
                }
            },
            {
                databaseName: this.databaseName,
                collectionName: this.collectionName
            }
        );

        if (categorized && categorized.eventBulk.events.length > 0) {
            const lastState = ensureNotFalsy(categorized.newestRow).document;
            categorized.eventBulk.checkpoint = {
                id: lastState[this.primaryPath],
                lwt: lastState._meta.lwt
            };
            this.changes$.next(categorized.eventBulk);
        }

        return ret;
    }


    async query(
        originalPreparedQuery: PreparedQuery<RxDocType>
    ): Promise<RxStorageQueryResult<RxDocType>> {

        const database = await this.internals.databasePromise;



        const query = originalPreparedQuery.query;
        const skip = query.skip ? query.skip : 0;
        const queryMatcher = getQueryMatcher(
            this.schema,
            query as any
        );
        /**
         * All rows are read and matched in JavaScript, but only
         * the first skip+limit documents in sort order are kept.
         */
        const collector = createTopKDocumentsCollector<RxDocumentData<RxDocType>>(
            getSortComparator(this.schema, query as any),
            skip,
            query.limit
        );
        const subResult = await this.all(
            database,
            {
                query: 'SELECT data FROM "' + this.tableName + '"',
                params: [],
                context: {
                    method: 'query',
                    data: originalPreparedQuery
                }
            }
        );
        subResult.forEach(row => {
            const docData = JSON.parse(getDataFromResultRow(row));
            if (queryMatcher(docData)) {
                collector.push(docData);
            }
        });
        return {
            documents: collector.getResult()
        };
    }
    async count(
        originalPreparedQuery: PreparedQuery<RxDocType>
    ): Promise<RxStorageCountResult> {
        const results = await this.query(originalPreparedQuery);
        return {
            count: results.documents.length,
            mode: 'fast'
        };
    }


    async findDocumentsById(
        ids: string[],
        withDeleted: boolean
    ): Promise<RxDocumentData<RxDocType>[]> {
        const database = await this.internals.databasePromise;

        if (this.closed) {
            throw new Error('SQLite.findDocumentsById() already closed ' + this.tableName);
        }

        const result = await this.all(
            database,
            {
                query: `SELECT data FROM "${this.tableName}"`,
                params: [],
                context: {
                    method: 'findDocumentsById',
                    data: ids
                }
            }
        );
        const ret: RxDocumentData<RxDocType>[] = [];
        for (let i = 0; i < result.length; ++i) {
            const resultRow = result[i];
            const doc: RxDocumentData<RxDocType> = JSON.parse(getDataFromResultRow(resultRow));
            if (
                ids.includes((doc as any)[this.primaryPath]) &&
                (
                    withDeleted || !doc._deleted
                )
            ) {
                ret.push(doc);
            }
        }
        return ret;
    }

    changeStream(): Observable<EventBulk<RxStorageChangeEvent<RxDocumentData<RxDocType>>, RxStorageDefaultCheckpoint>> {
        return this.changes$.asObservable();
    }

    async cleanup(minimumDeletedTime: number): Promise<boolean> {
        await promiseWait(0);
        await promiseWait(0);
        const database = await this.internals.databasePromise;

        /**
         * Purge deleted documents
         */
        const minTimestamp = new Date().getTime() - minimumDeletedTime;
        await this.all(
            database,
            {
                query: `
                    DELETE FROM
                        "${this.tableName}"
                    WHERE
                        deleted = 1
                        AND
                        lastWriteTime < ?
                `,
                params: [
                    minTimestamp
                ],
                context: {
                    method: 'cleanup',
                    data: minimumDeletedTime
                }
            }
        );
        return true;
    }

    async getAttachmentData(_documentId: string, _attachmentId: string): Promise<Blob> {
        throw newRxError('SQL1');
    }

    async remove(): Promise<void> {
        if (this.closed) {
            throw new Error('closed already');
        }
        const database = await this.internals.databasePromise;
        /**
         * The DROP TABLE must run inside of a transaction so that it
         * goes through TX_QUEUE_BY_DATABASE. All storage instances of one
         * database share a single connection and adapters like expo-sqlite
         * throw SQLITE_LOCKED when two statements run on it at the same time.
         */
        await sqliteTransaction(
            database,
            this.sqliteBasics,
            async () => {
                await this.run(
                    database,
                    {
                        query: `DROP TABLE IF EXISTS "${this.tableName}"`,
                        params: [],
                        context: {
                            method: 'remove',
                            data: this.tableName
                        }
                    }
                );
                return 'COMMIT';
            },
            {
                databaseName: this.databaseName,
                collectionName: this.collectionName
            }
        );
        return this.close();
    }

    async close(): Promise<void> {
        const queue = TX_QUEUE_BY_DATABASE.get(await this.internals.databasePromise);
        if (queue) {
            await queue;
        }

        if (this.closed) {
            return this.closed;
        }
        this.closed = (async () => {
            await firstValueFrom(this.openWriteCount$.pipe(filter((v: number) => v === 0)));
            const database = await this.internals.databasePromise;

            /**
             * First get a transaction
             * to ensure currently running operations
             * are finished
             */
            await sqliteTransaction(
                database,
                this.sqliteBasics,
                () => {
                    return Promise.resolve('COMMIT');
                }
            ).catch(() => { });
            this.changes$.complete();
            await closeDatabaseConnection(
                getSQLiteTrialConnectionName(this.settings, this.databaseName),
                this.storage.settings.sqliteBasics
            );
        })();
        return this.closed;

    }
}

/**
 * Name under which the connection of a database is opened and closed.
 */
function getSQLiteTrialConnectionName(
    settings: SQLiteStorageSettings,
    databaseName: string
): string {
    return (settings.databaseNamePrefix ? settings.databaseNamePrefix : '') + '_trial_' + databaseName;
}

export async function createSQLiteTrialStorageInstance<RxDocType>(
    storage: RxStorageSQLiteTrial,
    params: RxStorageInstanceCreationParams<RxDocType, SQLiteInstanceCreationOptions>,
    settings: SQLiteStorageSettings
): Promise<RxStorageInstanceSQLite<RxDocType>> {
    const sqliteBasics = settings.sqliteBasics;
    const tableName = params.collectionName + '-' + params.schema.version;


    if (params.schema.attachments) {
        throw newRxError('SQL1');
    }

    const internals: Partial<SQLiteInternals> = {};
    const useDatabaseName = getSQLiteTrialConnectionName(settings, params.databaseName);
    internals.databasePromise = getDatabaseConnection(
        storage.settings.sqliteBasics,
        useDatabaseName
    ).then(async (database) => {
        await sqliteTransaction(
            database,
            sqliteBasics,
            async () => {
                const tableQuery = `
                CREATE TABLE IF NOT EXISTS "${tableName}"(
                    id TEXT NOT NULL PRIMARY KEY UNIQUE,
                    revision TEXT,
                    deleted BOOLEAN NOT NULL CHECK (deleted IN (0, 1)),
                    lastWriteTime INTEGER NOT NULL,
                    data json
                );
                `;
                await sqliteBasics.run(
                    database,
                    {
                        query: tableQuery,
                        params: [],
                        context: {
                            method: 'createSQLiteStorageInstance create tables',
                            data: params.databaseName
                        }
                    }
                );
                return 'COMMIT';
            },
            {
                indexCreation: false,
                databaseName: params.databaseName,
                collectionName: params.collectionName
            }
        );
        return database;
    });

    const instance = new RxStorageInstanceSQLite(
        storage,
        params.databaseName,
        params.collectionName,
        params.schema,
        internals as any,
        params.options,
        settings,
        tableName,
        params.devMode
    );

    await addRxStorageMultiInstanceSupport(
        RX_STORAGE_NAME_SQLITE,
        params,
        instance
    );

    return instance;
}
