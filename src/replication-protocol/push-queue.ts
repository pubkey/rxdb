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
 * The itemId must not be longer than 4 chars,
 * see getRxReplicationMetaInstanceSchema().
 */
export const PUSH_QUEUE_ITEM_ID = 'push';

/**
 * The rows are stored inside of the docData field because that is the field
 * which is encrypted when the replicated schema has encrypted fields.
 * The key starts with an underscore so that
 * it can never be equal to a field of the replicated schema.
 */
export const PUSH_QUEUE_ROWS_KEY = '_pushQueue';

/**
 * All attachments of the queued documents are stored
 * in the _attachments field of the single queue document.
 * The length prefix ensures that two different combinations
 * of document id and attachment id never have the same id.
 */
export function getPushQueueAttachmentId(docId: string, attachmentId: string): string {
    return docId.length + '|' + docId + '|' + attachmentId;
}

type QueueAttachments = { [id: string]: RxAttachmentData | RxAttachmentWriteData; };

type PushQueueDoc = RxDocumentData<RxStorageReplicationMeta<any, any>>;

function getRowsOfQueueDoc<RxDocType>(
    doc?: PushQueueDoc
): RxReplicationPushQueueRow<RxDocType>[] {
    return doc && doc.docData ? doc.docData[PUSH_QUEUE_ROWS_KEY] : [];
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
        state.pushQueue.loaded = state.input.metaInstance.findDocumentsById([
            getComposedPrimaryKeyOfDocumentData(
                state.input.metaInstance.schema,
                {
                    isCheckpoint: '1',
                    itemId: PUSH_QUEUE_ITEM_ID
                }
            )
        ], false).then(result => {
            state.pushQueue.doc = result[0];
        });
    }
    return state.pushQueue.loaded;
}

export async function getPushQueueRows<RxDocType>(
    state: RxStorageInstanceReplicationState<RxDocType>
): Promise<ById<RxReplicationPushQueueRow<RxDocType>>> {
    const ret: ById<RxReplicationPushQueueRow<RxDocType>> = Object.create(null);
    if (!state.skipStoringPullMeta) {
        await loadPushQueue(state);
        getRowsOfQueueDoc<RxDocType>(state.pushQueue.doc).forEach(row => {
            ret[(row.newDocumentState as any)[state.primaryPath]] = row;
        });
    }
    return ret;
}

async function getPushQueueWriteRow(
    state: RxStorageInstanceReplicationState<any>,
    rows: RxReplicationPushQueueRow<any>[],
    addAttachments: QueueAttachments
): Promise<BulkWriteRow<RxStorageReplicationMeta<any, any>>> {
    const previous = state.pushQueue.doc;
    const attachments: QueueAttachments = {};
    if (state.hasAttachments) {
        rows.forEach(row => {
            const docId: string = row.newDocumentState[state.primaryPath];
            Object.entries(row.newDocumentState._attachments as QueueAttachments).forEach(([attachmentId, stub]) => {
                const id = getPushQueueAttachmentId(docId, attachmentId);
                const source = [addAttachments, previous ? previous._attachments : {}]
                    .find(from => hasOwnProperty(from, id) && from[id].digest === stub.digest);
                if (source) {
                    setOwnProperty(attachments, id, source[id]);
                }
            });
        });
    }
    const document: PushQueueDoc = {
        id: '',
        isCheckpoint: '1',
        itemId: PUSH_QUEUE_ITEM_ID,
        docData: { [PUSH_QUEUE_ROWS_KEY]: rows },
        _deleted: false,
        _attachments: attachments as any,
        _meta: getDefaultRxDocumentMeta(),
        _rev: getDefaultRevision()
    };
    document.id = getComposedPrimaryKeyOfDocumentData(state.input.metaInstance.schema, document);
    document._meta.lwt = now();
    document._rev = createRevision(await state.checkpointKey, previous);
    return { previous, document };
}

/**
 * Changes the queue and writes the given meta rows in the same bulkWrite() call.
 * Other instances can run the same replication on the same meta instance,
 * so on a conflict the change is applied again on top of the stored queue.
 * Returns false if the queue was not stored because the replication is canceled.
 */
function updatePushQueue<RxDocType>(
    state: RxStorageInstanceReplicationState<RxDocType>,
    change: (rows: RxReplicationPushQueueRow<RxDocType>[]) => RxReplicationPushQueueRow<RxDocType>[],
    addAttachments: QueueAttachments,
    otherMetaRows: BulkWriteRow<RxStorageReplicationMeta<RxDocType, any>>[],
    context: string
): Promise<boolean> {
    const result = state.pushQueue.writeQueue.then(async () => {
        await loadPushQueue(state);
        let useOtherRows = otherMetaRows;
        while (!state.events.canceled.getValue()) {
            const queueRow = await getPushQueueWriteRow(
                state,
                change(getRowsOfQueueDoc(state.pushQueue.doc)),
                addAttachments
            );
            if (state.events.canceled.getValue()) {
                return false;
            }
            const writeRows = useOtherRows.concat(queueRow);
            const writeResult = await state.input.metaInstance.bulkWrite(writeRows, context);
            const queueError = writeResult.error.find(err => err.documentId === queueRow.document.id);
            if (!queueError) {
                const written = getWrittenDocumentsFromBulkWriteResponse(
                    'id' as any,
                    writeRows,
                    writeResult
                ).find(doc => doc.id === queueRow.document.id);
                state.pushQueue.doc = stripAttachmentsDataFromDocument(written as any) as any;
                return true;
            }
            if (queueError.status !== 409) {
                throw queueError;
            }
            state.pushQueue.doc = queueError.documentInDb as any;
            useOtherRows = [];
        }
        return false;
    });
    state.pushQueue.writeQueue = result.then(() => { }, () => { });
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
        stored => {
            // rows that are added from now on need another write
            if (state.pushQueue.pendingAdd === newPendingAdd) {
                state.pushQueue.pendingAdd = undefined;
            }
            const ids = new Set(newPendingAdd.rows.map(row => (row.newDocumentState as any)[primaryPath]));
            return stored
                .filter(row => !ids.has((row.newDocumentState as any)[primaryPath]))
                .concat(newPendingAdd.rows);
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
        stored => stored.filter(row => forkRevisionById.get(
            (row.newDocumentState as any)[state.primaryPath]
        ) !== row.forkRevision),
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
    const queueDoc = state.pushQueue.doc;
    if (state.hasAttachments && queueDoc) {
        await Promise.all(
            Object.entries(docState._attachments as QueueAttachments).map(async ([attachmentId, attachment]) => {
                const id = getPushQueueAttachmentId((docState as any)[state.primaryPath], attachmentId);
                const stored = hasOwnProperty(queueDoc._attachments, id) ? queueDoc._attachments[id] : undefined;
                if (stored && stored.digest === attachment.digest) {
                    (attachment as RxAttachmentWriteData).data = await state.input.metaInstance.getAttachmentData(
                        queueDoc.id,
                        id,
                        stored.digest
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
 * Runs the document states of the queue through the given migration function.
 * Rows where the migration returns null are removed
 * because these documents no longer exist after the migration.
 */
export async function migratePushQueueDocData(
    docData: any,
    migrateState: (docState: any) => Promise<any | null>
): Promise<any> {
    const rows = await Promise.all(
        (docData[PUSH_QUEUE_ROWS_KEY] as RxReplicationPushQueueRow<any>[]).map(async (row) => {
            const newDocumentState = await migrateState(row.newDocumentState);
            if (!newDocumentState) {
                return;
            }
            const migratedRow: RxReplicationPushQueueRow<any> = {
                newDocumentState,
                forkRevision: row.forkRevision
            };
            const assumedMasterState = row.assumedMasterState ? await migrateState(row.assumedMasterState) : undefined;
            if (assumedMasterState) {
                migratedRow.assumedMasterState = assumedMasterState;
            }
            return migratedRow;
        })
    );
    return { [PUSH_QUEUE_ROWS_KEY]: rows.filter(row => !!row) };
}
