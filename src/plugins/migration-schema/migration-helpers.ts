import { BehaviorSubject } from 'rxjs';
import {
    INTERNAL_CONTEXT_COLLECTION,
    getPrimaryKeyOfInternalDocument
} from '../../rx-database-internal-store.ts';
import { getPreviousVersions } from '../../rx-schema.ts';
import type {
    ById,
    InternalStoreCollectionDocType,
    InternalStoreDocType,
    RxCollection,
    RxAttachmentWriteData,
    RxDatabase,
    RxDocumentData
} from '../../types/index.d.ts';
import {
    PROMISE_RESOLVE_FALSE,
    PROMISE_RESOLVE_NULL,
    clone,
    flatClone,
    getFromMapOrCreate,
    toPromise
} from '../utils/index.ts';
import { RxMigrationState } from './rx-migration-state.ts';

export async function getOldCollectionMeta(
    migrationState: RxMigrationState
): Promise<RxDocumentData<InternalStoreCollectionDocType> | undefined> {
    const collectionDocKeys = getPreviousVersions(migrationState.collection.schema.jsonSchema)
        .map(version => migrationState.collection.name + '-' + version);

    const found = await migrationState.database.internalStore.findDocumentsById(
        collectionDocKeys.map(key => getPrimaryKeyOfInternalDocument(
            key,
            INTERNAL_CONTEXT_COLLECTION
        )),
        false
    );


    /**
     * It can happen that a previous migration was canceled or the browser was reloaded
     * and on the next startup a new migration was added.
     * So we can have multiple collection states with different versions.
     * In this case, use the one with the lowest version number and start
     * migrating from this one upwards.
     */
    const foundById: ById<RxDocumentData<InternalStoreDocType>> = {};
    found.forEach(f => foundById[f.key] = f);
    const oldest = collectionDocKeys.find(key => foundById[key]);
    return oldest ? foundById[oldest] : undefined;
}


/**
 * runs the doc-data through all following migrationStrategies
 * so it will match the newest schema.
 * @throws Error if final doc does not match final schema or migrationStrategy crashes
 * @return final object or null if migrationStrategy deleted it
 */
export function migrateDocumentData(
    collection: RxCollection,
    docSchemaVersion: number,
    docData: any
): Promise<any | null> {
    /**
     * We cannot deep-clone Blob or Buffer
     * so we just flat clone it here
     * and attach it to the deep cloned document data.
     */
    const attachmentsBefore = flatClone(docData._attachments);
    const dataBefore = new Map<string, Blob>();
    if (attachmentsBefore) {
        Object.entries(attachmentsBefore).forEach(([id, attachment]) => {
            if ((attachment as RxAttachmentWriteData).data) {
                dataBefore.set(id, (attachment as RxAttachmentWriteData).data);
            }
        });
    }
    const mutateableDocData = clone(docData);
    const meta = mutateableDocData._meta;
    const deleted = mutateableDocData._deleted;
    delete mutateableDocData._deleted;
    delete mutateableDocData._meta;
    mutateableDocData._attachments = attachmentsBefore;

    let nextVersion = docSchemaVersion + 1;

    /**
     * Track attachments across chained strategies so that each strategy
     * receives the document matching the public `WithAttachments<DocData>`
     * contract, even when an earlier strategy returned a fresh object that
     * did not forward `_attachments`. A strategy that explicitly rewrites
     * `_attachments` still wins because its value is carried forward as
     * the new baseline.
     */
    let currentAttachments = attachmentsBefore;

    // run the document through migrationStrategies
    let currentPromise = Promise.resolve(mutateableDocData);
    while (nextVersion <= collection.schema.version) {
        const version = nextVersion;
        currentPromise = currentPromise.then(docOrNull => runStrategyIfNotNull(
            collection,
            version,
            docOrNull
        )).then(docOrNull => {
            if (docOrNull !== null) {
                if (typeof docOrNull._attachments === 'undefined') {
                    docOrNull._attachments = currentAttachments;
                } else {
                    currentAttachments = docOrNull._attachments;
                }
            }
            return docOrNull;
        });
        nextVersion++;
    }

    return currentPromise.then(async (doc) => {
        if (doc === null) {
            return PROMISE_RESOLVE_NULL;
        }

        if (doc._attachments) {
            await Promise.all(
                Object.entries(doc._attachments).map(async ([id, attachment]) => {
                    const data = (attachment as RxAttachmentWriteData).data;
                    if (data && dataBefore.get(id) !== data) {
                        (attachment as RxAttachmentWriteData).digest = await collection.database.hashFunction(data);
                    }
                })
            );
        }

        if (meta) {
            doc._meta = meta;
        }
        doc._deleted = deleted;
        return doc;
    });
}

export function runStrategyIfNotNull(
    collection: RxCollection,
    version: number,
    docOrNull: any | null
): Promise<any | null> {
    if (docOrNull === null) {
        return PROMISE_RESOLVE_NULL;
    } else {
        const ret = collection.migrationStrategies[version](docOrNull, collection);
        const retPromise = toPromise(ret);
        return retPromise;
    }
}

/**
 * returns true if a migration is needed
 */
export async function mustMigrate(
    migrationState: RxMigrationState
): Promise<boolean> {
    if (migrationState.collection.schema.version === 0) {
        return PROMISE_RESOLVE_FALSE;
    }
    const oldColDoc = await getOldCollectionMeta(migrationState);
    return !!oldColDoc;
}
export const MIGRATION_DEFAULT_BATCH_SIZE = 200;

/**
 * With multiInstance: true, only the leader tab runs the migration.
 * The leader refreshes the migration status document every
 * `heartbeatInterval` milliseconds. When the status document of a migration
 * was not written for `timeout` milliseconds, the waiting tabs assume
 * that the leader is frozen, throttled or discarded by the browser
 * and take over the migration.
 * @link https://github.com/pubkey/rxdb/issues/9191
 */
export const MIGRATION_LEADER_TIMING = {
    timeout: 60 * 1000,
    heartbeatInterval: 5 * 1000
};

export function setMigrationLeaderTiming(
    timeout: number,
    heartbeatInterval: number = Math.max(1, Math.floor(timeout / 4))
) {
    MIGRATION_LEADER_TIMING.timeout = timeout;
    MIGRATION_LEADER_TIMING.heartbeatInterval = heartbeatInterval;
}


export type MigrationStateWithCollection = {
    collection: RxCollection;
    migrationState: RxMigrationState;
};

export const DATA_MIGRATION_STATE_SUBJECT_BY_DATABASE = new WeakMap<RxDatabase, BehaviorSubject<RxMigrationState[]>>();
export function addMigrationStateToDatabase(
    migrationState: RxMigrationState
) {
    const allSubject = getMigrationStateByDatabase(migrationState.database);
    const allList = allSubject.getValue().slice(0);
    allList.push(migrationState);
    allSubject.next(allList);
}
export function removeMigrationStateFromDatabase(
    migrationState: RxMigrationState
) {
    const allSubject = DATA_MIGRATION_STATE_SUBJECT_BY_DATABASE.get(migrationState.database);
    if (!allSubject || allSubject.isStopped) {
        return;
    }
    const allList = allSubject.getValue().filter(state => state !== migrationState);
    allSubject.next(allList);
}
export function getMigrationStateByDatabase(database: RxDatabase): BehaviorSubject<RxMigrationState[]> {
    return getFromMapOrCreate(
        DATA_MIGRATION_STATE_SUBJECT_BY_DATABASE,
        database,
        () => new BehaviorSubject<RxMigrationState[]>([])
    );
}

/**
 * Complete on database close
 * so people do not have to unsubscribe
 */
export function onDatabaseClose(database: RxDatabase) {
    const subject = DATA_MIGRATION_STATE_SUBJECT_BY_DATABASE.get(database);
    if (subject) {
        subject.complete();
    }
}
