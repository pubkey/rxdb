import { RxReplicationWriteToMasterRow, WithDeletedAndAttachments } from '../../index.ts';
import { newRxError, newRxFetchError } from '../../rx-error.ts';
import { addUnchangedAttachmentsData, stripAllAttachmentDataForComparison } from '../../replication-protocol/helper.ts';
import { deepEqual, ensureNotFalsy } from '../utils/index.ts';
import { fetchDocumentContents, getDocumentFiles, insertDocumentFiles, updateDocumentFiles } from './document-handling.ts';
import { docIdFromFileName, fillFileIfEtagMatches, getDriveBaseUrl } from './microsoft-onedrive-helper.ts';
import type {
    OneDriveState,
    OneDriveItem
} from './microsoft-onedrive-types.ts';
import { DriveStructure } from './init.ts';

export const WAL_FILE_NAME = 'rxdb-wal.json';

// Batch insert limit in Graph api is often not fully restricted for files unless using batch endpoints, 
// a reasonable size is 100-250 to avoid timeout.
export const DRIVE_MAX_BULK_SIZE = 250;

export async function fetchConflicts<RxDocType>(
    oneDriveState: OneDriveState,
    init: DriveStructure,
    primaryPath: keyof WithDeletedAndAttachments<RxDocType>,
    writeRows: RxReplicationWriteToMasterRow<RxDocType>[]
) {
    if (writeRows.length > DRIVE_MAX_BULK_SIZE) {
        throw newRxError('ODR18', {
            args: {
                DRIVE_MAX_BULK_SIZE
            }
        });
    }

    const ids = writeRows.map(row => (row.newDocumentState as any)[primaryPath]);
    const filesMeta = await getDocumentFiles(
        oneDriveState,
        init,
        ids as string[]
    );
    const fileIdByDocId = new Map<string, string>();
    const fileIds: string[] = filesMeta.files.map((f) => {
        const fileId = ensureNotFalsy(f.id);
        const docId = docIdFromFileName(f.name);
        fileIdByDocId.set(docId, fileId);
        return fileId;
    });
    const contentsByFileId = await fetchDocumentContents<WithDeletedAndAttachments<RxDocType>>(
        oneDriveState,
        fileIds
    );

    const conflicts: WithDeletedAndAttachments<RxDocType>[] = [];
    const nonConflicts: RxReplicationWriteToMasterRow<RxDocType>[] = [];
    writeRows.forEach(row => {
        const docId = (row.newDocumentState as any)[primaryPath];
        let fileContent: undefined | WithDeletedAndAttachments<RxDocType>;
        const fileId = fileIdByDocId.get(docId);
        if (fileId) {
            fileContent = contentsByFileId.byId[fileId];
        }
        if (!fileContent) {
            nonConflicts.push(row);
        } else if (row.assumedMasterState) {
            if (!deepEqual(
                stripAllAttachmentDataForComparison(row.assumedMasterState),
                stripAllAttachmentDataForComparison(fileContent)
            )) {
                conflicts.push(fileContent);
            } else {
                nonConflicts.push({
                    ...row,
                    newDocumentState: addUnchangedAttachmentsData(row.newDocumentState, fileContent)
                });
            }
        } else if (!deepEqual(
            stripAllAttachmentDataForComparison(row.newDocumentState),
            stripAllAttachmentDataForComparison(fileContent)
        )) {
            conflicts.push(fileContent);
        } else {
            /**
             * Identical states are not a conflict: a push retry after
             * a partially flushed first attempt re-offers rows whose
             * document files already hold this exact content, because
             * the push now flushes its WAL inside its own transaction.
             */
            nonConflicts.push({
                ...row,
                newDocumentState: addUnchangedAttachmentsData(row.newDocumentState, fileContent)
            });
        }
    });

    if ((nonConflicts.length + conflicts.length) !== writeRows.length) {
        throw newRxError('SNH', {
            pushRows: writeRows,
            args: {
                nonConflicts,
                conflicts,
                contentsByFileId: contentsByFileId.byId
            }
        });
    }

    return {
        conflicts,
        nonConflicts
    };
}

export async function writeToWal<RxDocType>(
    oneDriveState: OneDriveState,
    init: DriveStructure,
    writeRows?: RxReplicationWriteToMasterRow<RxDocType>[]
) {
    const walFileId = init.walFile.fileId;
    const baseUrl = getDriveBaseUrl(oneDriveState);

    const metaUrl = `${baseUrl}/items/${encodeURIComponent(walFileId)}?$select=id,size,eTag`;

    /**
     * Bounded retries on a refused (412) fill, re-reading the
     * metadata each attempt, mirroring the Google Drive plugin's
     * COMMIT_CLEAR_ATTEMPTS retries in its transaction.ts (the
     * OneDrive commitTransaction has no retry loop of its own): a
     * metadata read lagging behind the last WAL write serves the
     * pre-write etag, so the first fill fails through no other
     * writer. The push writes the WAL twice per transaction (rows,
     * then clear), so a single lagged read must not stall it with
     * ODR19. Any other refusal throws.
     */
    const WAL_WRITE_ATTEMPTS = 3;
    let meta!: OneDriveItem;
    for (let attempt = 0; attempt < WAL_WRITE_ATTEMPTS; attempt++) {
        const metaRes = await fetch(metaUrl, {
            method: "GET",
            headers: {
                Authorization: `Bearer ${oneDriveState.authToken}`,
            },
        });
        if (!metaRes.ok) {
            throw await newRxFetchError(metaRes);
        }
        meta = await metaRes.json();
        const sizeNum = meta.size || 0;

        if (writeRows && sizeNum > 0) {
            throw newRxError("ODR19", {
                args: {
                    sizeNum,
                    walFileId,
                    meta,
                    writeRows: writeRows?.length
                }
            });
        }

        const etag = ensureNotFalsy(meta.eTag, 'etag missing');
        const writeResult = await fillFileIfEtagMatches(
            oneDriveState,
            walFileId,
            etag,
            writeRows
        );
        if (writeResult.status === 200 || writeResult.status === 201) {
            return;
        }
        if (writeResult.status !== 412) {
            throw newRxError("ODR19", {
                args: {
                    walFileId,
                    meta,
                    writeRows: writeRows?.length
                }
            });
        }
    }
    throw newRxError("ODR19", {
        args: {
            walFileId,
            meta,
            writeRows: writeRows?.length
        }
    });
}


export async function readWalContent<RxDocType>(
    oneDriveState: OneDriveState,
    init: DriveStructure,
): Promise<{
    etag: string;
    rows: RxReplicationWriteToMasterRow<RxDocType>[] | undefined;
}> {
    const walFileId = init.walFile.fileId;
    const baseUrl = getDriveBaseUrl(oneDriveState);
    const contentUrl = `${baseUrl}/items/${encodeURIComponent(walFileId)}/content`;

    const res = await fetch(contentUrl, {
        method: "GET",
        headers: {
            Authorization: `Bearer ${oneDriveState.authToken}`,
        },
    });

    if (!res.ok) {
        throw await newRxFetchError(res);
    }

    let etag = res.headers.get("etag") || res.headers.get("ETag");

    if (!etag) {
        const metaRes = await fetch(`${baseUrl}/items/${encodeURIComponent(walFileId)}?$select=eTag`, {
            headers: {
                Authorization: `Bearer ${oneDriveState.authToken}`,
            }
        });
        const meta: OneDriveItem = await metaRes.json();
        etag = meta.eTag;
    }

    const text = await res.text();

    if (!text || !text.trim()) {
        return {
            etag: ensureNotFalsy(etag),
            rows: undefined
        };
    }

    return {
        etag: ensureNotFalsy(etag),
        rows: JSON.parse(text) as RxReplicationWriteToMasterRow<RxDocType>[]
    };
}


/**
 * Here we read the WAL file content
 * and sort the content into the actual
 * document files.
 * Notice that when the JavaScript process
 * exists at any point here, we need to have
 * a recoverable state on the next run. So this
 * must be idempotent.
 */
export async function processWalFile<RxDocType>(
    oneDriveState: OneDriveState,
    init: DriveStructure,
    primaryPath: keyof RxDocType
) {
    const content = await readWalContent<RxDocType>(
        oneDriveState,
        init
    );
    if (!content.rows) {
        return;
    }
    await processWalRows(
        oneDriveState,
        init,
        primaryPath,
        content.rows
    );
}

/**
 * Materialize WAL rows into document files and clear the WAL, for
 * rows already in hand. The push path flushes the rows it just wrote
 * through here inside its own transaction, so document files stand
 * as soon as the push returns instead of waiting for the next
 * transaction to flush the WAL at its start. Idempotent like
 * processWalFile: a crash here leaves rows the next transaction
 * re-processes from the WAL before they were cleared.
 */
export async function processWalRows<RxDocType>(
    oneDriveState: OneDriveState,
    init: DriveStructure,
    primaryPath: keyof RxDocType,
    rows: RxReplicationWriteToMasterRow<RxDocType>[]
) {

    const docIds = rows.map(row => row.newDocumentState[primaryPath]);
    const docFiles = await getDocumentFiles(
        oneDriveState,
        init,
        docIds as string[]
    );
    const fileIdByDocId: Record<string, string> = Object.create(null);

    docFiles.files.forEach(file => {
        const docId = docIdFromFileName(file.name) as any;
        fileIdByDocId[docId] = file.id;
    });

    const toInsert: WithDeletedAndAttachments<RxDocType>[] = [];
    const toUpdate: WithDeletedAndAttachments<RxDocType>[] = [];
    rows.filter(row => {
        const docId = row.newDocumentState[primaryPath];
        const fileExists = fileIdByDocId[docId as any];
        if (!fileExists) {
            toInsert.push(row.newDocumentState);
        } else {
            toUpdate.push(row.newDocumentState);
        }
    });

    await Promise.all([
        insertDocumentFiles(
            oneDriveState,
            init,
            primaryPath,
            toInsert
        ),
        updateDocumentFiles(
            oneDriveState,
            primaryPath,
            toUpdate,
            fileIdByDocId,
        )
    ]);


    // overwrite wal with emptyness
    await writeToWal(
        oneDriveState,
        init,
        undefined
    );

}

export async function handleUpstreamBatch<RxDocType>(
    oneDriveState: OneDriveState,
    init: DriveStructure,
    primaryPath: keyof WithDeletedAndAttachments<RxDocType>,
    writeRows: RxReplicationWriteToMasterRow<RxDocType>[]
): Promise<WithDeletedAndAttachments<RxDocType>[]> {
    const conflictResult = await fetchConflicts(
        oneDriveState,
        init,
        primaryPath,
        writeRows
    );
    await writeToWal(
        oneDriveState,
        init,
        conflictResult.nonConflicts
    );

    /**
     * Flush the rows just written into document files inside this
     * same transaction (still inside runInTransaction's lock), then
     * clear the WAL, so the push does not depend on a next
     * transaction to materialize its documents. Rows are flushed
     * from memory, not re-read from the WAL file. Conflicts already
     * came back above and are untouched.
     */
    if (conflictResult.nonConflicts.length > 0) {
        await processWalRows(
            oneDriveState,
            init,
            primaryPath as keyof RxDocType,
            conflictResult.nonConflicts
        );
    }

    return conflictResult.conflicts;
}
