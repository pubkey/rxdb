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
    hasPremiumFlag,
    blobToBase64String,
    createBlobFromBase64
} from '../../index.ts';
import { BehaviorSubject, Observable, Subject, filter, firstValueFrom } from 'rxjs';
import type { RxStorageSQLite } from './index.ts';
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

function getColumnFromResultRow(row: any, name: string, index: number): string {
    return Array.isArray(row) ? row[index] : row[name];
}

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

    public get attachmentsTableName(): string {
        return this.tableName + '-attachments';
    }



    constructor(
        public readonly storage: RxStorageSQLite,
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

        if (!shownNonPremiumLog) {
            shownNonPremiumLog = true;
            if (!(await hasPremiumFlag())) {
                console.warn(
                    [
                        '-------------- RxDB SQLite Storage ---------------------------------------',
                        'You are using the free SQLite RxStorage of the RxDB core https://rxdb.info/rx-storage-sqlite.html?console=sqlite ',
                        'It has no limit on the number of documents or write operations.',
                        'While this is a great option, we want to let you know that there is a faster SQLite storage available in our premium plugins: getRxStoragePremiumSQLite().',
                        'On node:sqlite it is 130x faster for serial inserts, 266x faster for serial reads by id and 22x faster for counts, and 1.4x to 4.5x faster for queries and bulk operations.',
                        'Measurement: https://rxdb.info/rx-storage-sqlite.html?console=sqlite-speed#core-version-vs-premium-version',
                        'For professional users and production environments, we highly recommend considering it to enhance performance and reliability.',
                        ' https://rxdb.info/premium/?console=sqlite ',
                        'Free and paid storages for each runtime: https://rxdb.info/storage-per-runtime.html?console=sqlite-runtimes',
                        'If you already purchased premium access, import the SQLite storage from rxdb-premium/plugins/storage-sqlite',
                        'and disable this log by calling the setPremiumFlag() function from rxdb-premium/plugins/shared.',
                        '----------------------------------------------------------------------------'
                    ].join('\n')
                );
            }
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

                    if (this.schema.attachments) {
                        const attachmentsTable = this.attachmentsTableName;
                        const attachmentWrites = categorized.attachmentsAdd.concat(categorized.attachmentsUpdate);
                        for (const attachment of attachmentWrites) {
                            const base64 = await blobToBase64String(attachment.attachmentData.data);
                            writePromises.push(
                                this.run(
                                    database,
                                    {
                                        query: `INSERT OR REPLACE INTO "${attachmentsTable}" (documentId, attachmentId, digest, type, data) VALUES (?, ?, ?, ?, ?)`,
                                        params: [
                                            attachment.documentId,
                                            attachment.attachmentId,
                                            attachment.digest,
                                            attachment.attachmentData.type,
                                            base64
                                        ],
                                        context: {
                                            method: 'bulkWrite attachments',
                                            data: attachment.documentId
                                        }
                                    }
                                )
                            );
                        }
                        categorized.attachmentsRemove.forEach(attachment => {
                            writePromises.push(
                                this.run(
                                    database,
                                    {
                                        query: `DELETE FROM "${attachmentsTable}" WHERE documentId = ? AND attachmentId = ?`,
                                        params: [
                                            attachment.documentId,
                                            attachment.attachmentId
                                        ],
                                        context: {
                                            method: 'bulkWrite attachments remove',
                                            data: attachment.documentId
                                        }
                                    }
                                )
                            );
                        });
                    }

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
        if (this.schema.attachments) {
            await this.all(
                database,
                {
                    query: `DELETE FROM "${this.attachmentsTableName}" WHERE documentId NOT IN (SELECT id FROM "${this.tableName}")`,
                    params: [],
                    context: {
                        method: 'cleanup attachments',
                        data: minimumDeletedTime
                    }
                }
            );
        }
        return true;
    }

    async getAttachmentData(
        documentId: string,
        attachmentId: string,
        digest: string
    ): Promise<Blob> {
        const database = await this.internals.databasePromise;
        const result = await this.all(
            database,
            {
                query: `SELECT digest, type, data FROM "${this.attachmentsTableName}" WHERE documentId = ? AND attachmentId = ?`,
                params: [documentId, attachmentId],
                context: {
                    method: 'getAttachmentData',
                    data: documentId
                }
            }
        );
        const row = result[0];
        if (!row || !digest || getColumnFromResultRow(row, 'digest', 0) !== digest) {
            throw newRxError('SQL1', {
                documentId,
                attachmentId
            });
        }
        return createBlobFromBase64(
            getColumnFromResultRow(row, 'data', 2),
            getColumnFromResultRow(row, 'type', 1)
        );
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
                if (this.schema.attachments) {
                    await this.run(
                        database,
                        {
                            query: `DROP TABLE IF EXISTS "${this.attachmentsTableName}"`,
                            params: [],
                            context: {
                                method: 'remove attachments',
                                data: this.attachmentsTableName
                            }
                        }
                    );
                }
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
                getSQLiteConnectionName(this.settings, this.databaseName),
                this.storage.settings.sqliteBasics
            );
        })();
        return this.closed;

    }
}

/**
 * Name under which the connection of a database is opened and closed.
 */
function getSQLiteConnectionName(
    settings: SQLiteStorageSettings,
    databaseName: string
): string {
    return (settings.databaseNamePrefix ? settings.databaseNamePrefix : '') + '_trial_' + databaseName;
}

export async function createSQLiteStorageInstance<RxDocType>(
    storage: RxStorageSQLite,
    params: RxStorageInstanceCreationParams<RxDocType, SQLiteInstanceCreationOptions>,
    settings: SQLiteStorageSettings
): Promise<RxStorageInstanceSQLite<RxDocType>> {
    const sqliteBasics = settings.sqliteBasics;
    const tableName = params.collectionName + '-' + params.schema.version;


    const internals: Partial<SQLiteInternals> = {};
    const useDatabaseName = getSQLiteConnectionName(settings, params.databaseName);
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
                if (params.schema.attachments) {
                    await sqliteBasics.run(
                        database,
                        {
                            query: `
                            CREATE TABLE IF NOT EXISTS "${tableName}-attachments"(
                                documentId TEXT NOT NULL,
                                attachmentId TEXT NOT NULL,
                                digest TEXT NOT NULL,
                                type TEXT NOT NULL,
                                data TEXT NOT NULL,
                                PRIMARY KEY (documentId, attachmentId)
                            );
                            `,
                            params: [],
                            context: {
                                method: 'createSQLiteStorageInstance create attachments table',
                                data: params.databaseName
                            }
                        }
                    );
                }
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
