import type {
    BulkWriteRow,
    ById,
    RxAttachmentData,
    RxAttachmentWriteData,
    RxDocumentData,
    RxReplicationPushQueueRow,
    RxStorageInstanceReplicationState,
    RxStorageReplicationMeta
} from '../types/index.d.ts';
import {
    clone,
    createRevision,
    flatClone,
    getDefaultRevision,
    getDefaultRxDocumentMeta,
    hasOwnProperty,
    now,
    PROMISE_RESOLVE_FALSE,
    PROMISE_RESOLVE_VOID,
    setOwnProperty
} from '../plugins/utils/index.ts';
import { fillWriteDataForAttachmentsChange } from '../plugins/attachments/index.ts';
import { getComposedPrimaryKeyOfDocumentData } from '../rx-schema-helper.ts';
import {
    getWrittenDocumentsFromBulkWriteResponse,
    stripAttachmentsDataFromDocument
} from '../rx-storage-helper.ts';

/**
 * The push queue contains all rows that have been sent to the master
 * but where the master has not answered yet.
 * It is stored in the meta instance next to the checkpoints, so that after a restart
 * the same rows can be sent again before any newer state of these documents.
 *
 * Some storages limit the size of a single document,
 * so the queue is split into multiple queue documents.
 * This is the itemId of the first one.
 * The itemIds must not be longer than 4 chars,
 * see getRxReplicationMetaInstanceSchema().
 */
export const PUSH_QUEUE_ITEM_ID = 'push';

/**
 * When a queue document has reached this JSON length,
 * the next entries are stored in another one.
 */
const PUSH_QUEUE_DOC_MAX_LENGTH = 20 * 1000;

/**
 * The entries are stored inside of the docData field because that is the field
 * which is encrypted when the replicated schema has encrypted fields.
 * The keys start with an underscore so that
 * they can never be equal to a field of the replicated schema.
 */
export const PUSH_QUEUE_ROWS_KEY = '_pushQueue';

/**
 * The first queue document contains the number of queue documents.
 */
const PUSH_QUEUE_DOC_COUNT_KEY = '_pushQueueDocs';

/**
 * All attachments of the queued documents are stored
 * in the _attachments field of the queue document that contains the pushed state.
 * The length prefix ensures that two different combinations
 * of document id and attachment id never have the same id.
 */
export function getPushQueueAttachmentId(docId: string, attachmentId: string): string {
    return docId.length + '|' + docId + '|' + attachmentId;
}

type QueueAttachments = { [id: string]: RxAttachmentData | RxAttachmentWriteData; };

type PushQueueDoc = RxDocumentData<RxStorageReplicationMeta<any, any>>;

/**
 * The pushed state and the assumed master state of a row are stored
 * as two entries, so that a queue document
 * does not have to contain two states of the same big document.
 */
type PushQueueEntry = {
    newDocumentState: any;
    forkRevision: string;
} | {
    assumedMasterState: any;
};

function getItemId(index: number): string {
    return index === 0 ? PUSH_QUEUE_ITEM_ID : 'q' + index.toString(36).padStart(3, '0');
}

function getQueueDocId(state: RxStorageInstanceReplicationState<any>, index: number): string {
    return getComposedPrimaryKeyOfDocumentData(
        state.input.metaInstance.schema,
        {
            isCheckpoint: '1',
            itemId: getItemId(index)
        }
    );
}

export function isPushQueueDocument(metaDoc: any): boolean {
    return metaDoc.isCheckpoint === '1' &&
        !!metaDoc.docData &&
        hasOwnProperty(metaDoc.docData, PUSH_QUEUE_ROWS_KEY);
}

function getEntries(doc?: PushQueueDoc): PushQueueEntry[] {
    return doc && doc.docData ? doc.docData[PUSH_QUEUE_ROWS_KEY] : [];
}

async function readPushQueue(
    state: RxStorageInstanceReplicationState<any>
): Promise<void> {
    const metaInstance = state.input.metaInstance;
    const docs = await metaInstance.findDocumentsById([getQueueDocId(state, 0)], false);
    const count: number = docs[0] ? (docs[0].docData as any)[PUSH_QUEUE_DOC_COUNT_KEY] : 0;
    if (count > 1) {
        const ids = new Array(count - 1).fill(0).map((_, i) => getQueueDocId(state, i + 1));
        const others = new Map((await metaInstance.findDocumentsById(ids, false)).map(doc => [doc.id, doc]));
        ids.forEach((id, i) => docs[i + 1] = others.get(id) as any);
    }
    state.pushQueue.docs = docs;
}

/**
 * Reads the stored queue once.
 * Afterwards the queue is kept in the memory of the replication state.
 */
export function loadPushQueue(
    state: RxStorageInstanceReplicationState<any>
): Promise<void> {
    if (!state.pushQueue.loaded) {
        /**
         * The meta instance might already be removed
         * when the replication was canceled.
         */
        if (state.events.canceled.getValue()) {
            return PROMISE_RESOLVE_VOID;
        }
        state.pushQueue.loaded = readPushQueue(state);
    }
    return state.pushQueue.loaded;
}

export async function getPushQueueRows<RxDocType>(
    state: RxStorageInstanceReplicationState<RxDocType>
): Promise<ById<RxReplicationPushQueueRow<RxDocType>>> {
    const ret: ById<RxReplicationPushQueueRow<RxDocType>> = Object.create(null);
    if (!state.skipStoringPullMeta) {
        await loadPushQueue(state);
        const assumedMasterStates = new Map<string, any>();
        state.pushQueue.docs.forEach(doc => getEntries(doc).forEach(entry => {
            if ('newDocumentState' in entry) {
                ret[entry.newDocumentState[state.primaryPath]] = flatClone(entry);
            } else {
                assumedMasterStates.set(entry.assumedMasterState[state.primaryPath], entry.assumedMasterState);
            }
        }));
        assumedMasterStates.forEach((assumedMasterState, docId) => {
            if (ret[docId]) {
                ret[docId].assumedMasterState = assumedMasterState;
            }
        });
    }
    return ret;
}

async function getPushQueueWriteRow(
    state: RxStorageInstanceReplicationState<any>,
    index: number,
    entries: PushQueueEntry[],
    count: number,
    addAttachments: QueueAttachments
): Promise<BulkWriteRow<RxStorageReplicationMeta<any, any>>> {
    const previous = state.pushQueue.docs[index];
    const attachments: QueueAttachments = {};
    if (state.hasAttachments) {
        entries.forEach(entry => {
            if (!('newDocumentState' in entry)) {
                return;
            }
            const docId: string = entry.newDocumentState[state.primaryPath];
            Object.entries(entry.newDocumentState._attachments as QueueAttachments).forEach(([attachmentId, stub]) => {
                const id = getPushQueueAttachmentId(docId, attachmentId);
                const source = [addAttachments, previous ? previous._attachments : {}]
                    .find(from => hasOwnProperty(from, id) && from[id].digest === stub.digest);
                if (source) {
                    setOwnProperty(attachments, id, source[id]);
                }
            });
        });
    }
    const docData: any = { [PUSH_QUEUE_ROWS_KEY]: entries };
    if (index === 0) {
        docData[PUSH_QUEUE_DOC_COUNT_KEY] = count;
    }
    const document: PushQueueDoc = {
        id: getQueueDocId(state, index),
        isCheckpoint: '1',
        itemId: getItemId(index),
        docData,
        _deleted: false,
        _attachments: attachments as any,
        _meta: getDefaultRxDocumentMeta(),
        _rev: getDefaultRevision()
    };
    document._meta.lwt = now();
    document._rev = createRevision(await state.checkpointKey, previous);
    return { previous, document };
}

/**
 * Removes the entries of the given documents and adds the new ones.
 * Entries never move to another queue document because
 * their attachments are stored in there.
 * Returns the new entries of the changed queue documents by their index.
 */
function getChangedEntries(
    state: RxStorageInstanceReplicationState<any>,
    removeIds: Set<string>,
    addRows: RxReplicationPushQueueRow<any>[]
): Map<number, PushQueueEntry[]> {
    const docs = state.pushQueue.docs;
    const changed = new Map<number, PushQueueEntry[]>();
    docs.forEach((doc, index) => {
        const entries = getEntries(doc);
        const keep = entries.filter(entry => !removeIds.has(
            ('newDocumentState' in entry ? entry.newDocumentState : entry.assumedMasterState)[state.primaryPath]
        ));
        if (keep.length !== entries.length) {
            changed.set(index, keep);
        }
    });

    let currentIndex = -1;
    let currentEntries: PushQueueEntry[] = [];
    let currentLength = Infinity;
    const add = (entry: PushQueueEntry) => {
        const entryLength = JSON.stringify(entry).length;
        while (currentLength > 0 && currentLength + entryLength > PUSH_QUEUE_DOC_MAX_LENGTH) {
            currentIndex++;
            currentEntries = (changed.get(currentIndex) || getEntries(docs[currentIndex])).slice(0);
            currentLength = currentEntries.length === 0 ? 0 : JSON.stringify(currentEntries).length;
        }
        currentEntries.push(entry);
        currentLength = currentLength + entryLength;
        changed.set(currentIndex, currentEntries);
    };
    addRows.forEach(row => {
        add({ newDocumentState: row.newDocumentState, forkRevision: row.forkRevision });
        if (row.assumedMasterState) {
            add({ assumedMasterState: row.assumedMasterState });
        }
    });
    return changed;
}

/**
 * Changes the queue and writes the given meta rows in the same bulkWrite() call.
 * Other instances can run the same replication on the same meta instance,
 * so on a conflict the change is applied again on top of the stored queue.
 * Returns false if the queue was not stored because the replication is canceled.
 */
function updatePushQueue<RxDocType>(
    state: RxStorageInstanceReplicationState<RxDocType>,
    getChange: () => Promise<{
        removeIds: Set<string>;
        addRows: RxReplicationPushQueueRow<RxDocType>[];
    }>,
    addAttachments: QueueAttachments,
    otherMetaRows: BulkWriteRow<RxStorageReplicationMeta<RxDocType, any>>[],
    context: string
): Promise<boolean> {
    const queue = state.pushQueue;
    const result = queue.writeQueue.then(async () => {
        await loadPushQueue(state);
        let useOtherRows = otherMetaRows;
        while (!state.events.canceled.getValue()) {
            const change = await getChange();
            const changedEntries = getChangedEntries(state, change.removeIds, change.addRows);
            const count = Math.max(queue.docs.length, ...Array.from(changedEntries.keys()).map(index => index + 1));
            if (count > queue.docs.length && !changedEntries.has(0)) {
                changedEntries.set(0, getEntries(queue.docs[0]));
            }
            const queueRows = new Map<number, BulkWriteRow<RxStorageReplicationMeta<any, any>>>();
            await Promise.all(
                Array.from(changedEntries.entries()).map(async ([index, entries]) => {
                    queueRows.set(index, await getPushQueueWriteRow(state, index, entries, count, addAttachments));
                })
            );
            if (state.events.canceled.getValue()) {
                return false;
            }
            const writeRows = useOtherRows.concat(Array.from(queueRows.values()));
            if (writeRows.length === 0) {
                return true;
            }
            const writeResult = await state.input.metaInstance.bulkWrite(writeRows, context);
            const errors = new Map(writeResult.error.map(error => [error.documentId, error]));
            const written = new Map(
                getWrittenDocumentsFromBulkWriteResponse('id' as any, writeRows, writeResult)
                    .map(doc => [doc.id, doc])
            );
            const conflicts = new Map<number, PushQueueDoc>();
            queueRows.forEach((row, index) => {
                const error = errors.get(row.document.id);
                if (!error) {
                    queue.docs[index] = stripAttachmentsDataFromDocument(written.get(row.document.id) as any) as any;
                } else if (error.status === 409) {
                    conflicts.set(index, error.documentInDb as any);
                } else {
                    throw error;
                }
            });
            if (conflicts.size === 0) {
                return true;
            }
            if (state.events.canceled.getValue()) {
                return false;
            }
            await readPushQueue(state);
            conflicts.forEach((doc, index) => {
                if (!queue.docs[index]) {
                    queue.docs[index] = doc;
                }
            });
            useOtherRows = [];
        }
        return false;
    });
    queue.writeQueue = result.then(() => { }, () => { });
    return result;
}

export function addToPushQueue<RxDocType>(
    state: RxStorageInstanceReplicationState<RxDocType>,
    rows: RxReplicationPushQueueRow<RxDocType>[]
): Promise<boolean> {
    const primaryPath = state.primaryPath;
    const addAttachments: QueueAttachments = {};
    const addRows = rows.map(row => {
        const useRow: RxReplicationPushQueueRow<RxDocType> = {
            newDocumentState: row.newDocumentState,
            forkRevision: row.forkRevision
        };
        if (row.assumedMasterState) {
            useRow.assumedMasterState = row.assumedMasterState;
        }
        if (state.hasAttachments) {
            Object.entries(row.newDocumentState._attachments as QueueAttachments).forEach(([attachmentId, attachment]) => {
                if ((attachment as RxAttachmentWriteData).data) {
                    setOwnProperty(
                        addAttachments,
                        getPushQueueAttachmentId((row.newDocumentState as any)[primaryPath], attachmentId),
                        attachment
                    );
                }
            });
            useRow.newDocumentState = stripAttachmentsDataFromDocument(useRow.newDocumentState as any) as any;
        }
        return useRow;
    });
    /**
     * The batches of one upstream cycle are sent in parallel.
     * Their rows are collected and stored with a single write.
     */
    const pendingAdd = state.pushQueue.pendingAdd;
    if (pendingAdd) {
        addRows.forEach(row => pendingAdd.rows.push(row));
        Object.entries(addAttachments).forEach(([id, attachment]) => setOwnProperty(pendingAdd.attachments, id, attachment));
        return pendingAdd.stored;
    }
    const newPendingAdd = {
        rows: addRows,
        attachments: addAttachments,
        stored: PROMISE_RESOLVE_FALSE as Promise<boolean>
    };
    state.pushQueue.pendingAdd = newPendingAdd;
    newPendingAdd.stored = updatePushQueue(
        state,
        () => {
            // rows that are added from now on need another write
            if (state.pushQueue.pendingAdd === newPendingAdd) {
                state.pushQueue.pendingAdd = undefined;
            }
            return Promise.resolve({
                removeIds: new Set(newPendingAdd.rows.map(row => (row.newDocumentState as any)[primaryPath])),
                addRows: newPendingAdd.rows
            });
        },
        newPendingAdd.attachments,
        [],
        'replication-up-add-to-push-queue'
    );
    return newPendingAdd.stored;
}

/**
 * Removes the rows for which the master has answered.
 * A row that was stored for another state of the same document is kept.
 */
export function removeFromPushQueue<RxDocType>(
    state: RxStorageInstanceReplicationState<RxDocType>,
    forkRevisionById: Map<string, string>,
    otherMetaRows: BulkWriteRow<RxStorageReplicationMeta<RxDocType, any>>[] = []
): Promise<boolean> {
    return updatePushQueue(
        state,
        async () => {
            const rows = await getPushQueueRows(state);
            return {
                removeIds: new Set(Object.keys(rows).filter(docId => forkRevisionById.get(docId) === rows[docId].forkRevision)),
                addRows: []
            };
        },
        {},
        otherMetaRows,
        'replication-up-write-meta'
    );
}

/**
 * Returns the document state that must be sent again,
 * together with the data of its stored attachments.
 */
export async function getPushQueueDocumentState<RxDocType>(
    state: RxStorageInstanceReplicationState<RxDocType>,
    row: RxReplicationPushQueueRow<RxDocType>
): Promise<RxReplicationPushQueueRow<RxDocType>['newDocumentState']> {
    const docState = clone(row.newDocumentState);
    if (state.hasAttachments) {
        await Promise.all(
            Object.entries(docState._attachments as QueueAttachments).map(async ([attachmentId, attachment]) => {
                const id = getPushQueueAttachmentId((docState as any)[state.primaryPath], attachmentId);
                const queueDoc = state.pushQueue.docs.find(doc =>
                    doc && hasOwnProperty(doc._attachments, id) && doc._attachments[id].digest === attachment.digest
                );
                if (queueDoc) {
                    (attachment as RxAttachmentWriteData).data = await state.input.metaInstance.getAttachmentData(
                        queueDoc.id,
                        id,
                        attachment.digest
                    );
                }
            })
        );
        return fillWriteDataForAttachmentsChange(
            state.primaryPath,
            state.input.forkInstance,
            docState,
            row.assumedMasterState
        );
    }
    return docState;
}

/**
 * Runs the document states of a queue document through the given migration function.
 * States where the migration returns null are removed
 * because these documents no longer exist after the migration.
 */
export async function migratePushQueueDocData(
    docData: any,
    migrateState: (docState: any) => Promise<any | null>
): Promise<any> {
    const entries = await Promise.all(
        (docData[PUSH_QUEUE_ROWS_KEY] as PushQueueEntry[]).map(async (entry) => {
            const key = 'newDocumentState' in entry ? 'newDocumentState' : 'assumedMasterState';
            const migrated = await migrateState((entry as any)[key]);
            return migrated ? Object.assign({}, entry, { [key]: migrated }) : undefined;
        })
    );
    return Object.assign({}, docData, { [PUSH_QUEUE_ROWS_KEY]: entries.filter(entry => !!entry) });
}
