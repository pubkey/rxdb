import { RxReplicationWriteToMasterRow, WithDeletedAndAttachments } from '../../index.ts';
import { newRxError, newRxFetchError } from '../../rx-error.ts';
import { addUnchangedAttachmentsData, stripAllAttachmentDataForComparison } from '../../replication-protocol/helper.ts';
import { deepEqual, ensureNotFalsy } from '../utils/index.ts';
import { fetchDocumentContents, getDocumentFiles, insertDocumentFiles, updateDocumentFiles } from './document-handling.ts';
import { docIdFromFileName, DRIVE_MAX_BULK_SIZE, fillFileIfEtagMatches, getFileEtag } from './google-drive-helper.ts';
import type {
    DriveFileMetadata,
    GoogleDriveOptionsWithDefaults
} from './google-drive-types';
import { DriveStructure } from './init.ts';
import { commitTransaction, startTransaction } from './transaction.ts';

export const WAL_FILE_NAME = 'rxdb-wal.json';

export async function fetchConflicts<RxDocType>(
    googleDriveOptions: GoogleDriveOptionsWithDefaults,
    init: DriveStructure,
    primaryPath: keyof WithDeletedAndAttachments<RxDocType>,
    writeRows: RxReplicationWriteToMasterRow<RxDocType>[]
) {
    if (writeRows.length > DRIVE_MAX_BULK_SIZE) {
        throw newRxError('GDR18', {
            args: {
                DRIVE_MAX_BULK_SIZE
            }
        });
    }

    const ids = writeRows.map(row => (row.newDocumentState as any)[primaryPath]);
    const filesMeta = await getDocumentFiles(
        googleDriveOptions,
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
        googleDriveOptions,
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
    googleDriveOptions: GoogleDriveOptionsWithDefaults,
    init: DriveStructure,
    writeRows?: RxReplicationWriteToMasterRow<RxDocType>[]
) {
    const walFileId = init.walFile.fileId;

    const metaUrl =
        googleDriveOptions.apiEndpoint +
        `/drive/v2/files/${encodeURIComponent(walFileId)}?` +
        new URLSearchParams({
            fields: "id,fileSize,mimeType,title,etag",
            supportsAllDrives: "true"
        }).toString();

    /**
     * Bounded retries on a refused (412) fill, re-reading the
     * metadata each attempt, mirroring the COMMIT_CLEAR_ATTEMPTS
     * retries in transaction.ts: a metadata read lagging behind
     * the last WAL write serves the pre-write etag, so the first
     * fill fails through no other writer. The push writes the WAL
     * twice per transaction (rows, then clear), so a single lagged
     * read must not stall it with GDR19. Any other refusal throws.
     */
    const WAL_WRITE_ATTEMPTS = 3;
    let meta!: DriveFileMetadata;
    for (let attempt = 0; attempt < WAL_WRITE_ATTEMPTS; attempt++) {
        const metaRes = await fetch(metaUrl, {
            method: "GET",
            headers: {
                Authorization: `Bearer ${googleDriveOptions.authToken}`,
            },
        });
        if (!metaRes.ok) {
            throw await newRxFetchError(metaRes);
        }
        meta = await metaRes.json();
        const sizeStr = meta.fileSize ?? "0";
        const sizeNum = Number(sizeStr);
        if (writeRows && (!meta.fileSize || sizeNum > 0)) {
            throw newRxError("GDR19", {
                args: {
                    sizeNum,
                    walFileId,
                    size: meta.size,
                    meta,
                    writeRows: writeRows?.length
                }
            });
        }

        // The etag header is hidden from a browser unless exposed, but
        // this metadata read already requests the body's etag field.
        const etag = ensureNotFalsy(metaRes.headers.get("etag") ?? meta.etag, 'etag missing');
        const writeResult = await fillFileIfEtagMatches(
            googleDriveOptions,
            walFileId,
            etag,
            writeRows
        );
        if (writeResult.status === 200) {
            return;
        }
        if (writeResult.status !== 412) {
            throw newRxError("GDR19", {
                args: {
                    walFileId,
                    meta,
                    writeRows: writeRows?.length
                }
            });
        }
    }
    throw newRxError("GDR19", {
        args: {
            walFileId,
            meta,
            writeRows: writeRows?.length
        }
    });
}


export async function readWalContent<RxDocType>(
    googleDriveOptions: GoogleDriveOptionsWithDefaults,
    init: DriveStructure,
): Promise<{
    etag: string;
    rows: RxReplicationWriteToMasterRow<RxDocType>[] | undefined;
}> {
    const walFileId = init.walFile.fileId;
    const contentUrl =
        googleDriveOptions.apiEndpoint +
        `/drive/v2/files/${encodeURIComponent(walFileId)}?alt=media`;

    const res = await fetch(contentUrl, {
        method: "GET",
        headers: {
            Authorization: `Bearer ${googleDriveOptions.authToken}`,
        },
    });

    if (!res.ok) {
        throw await newRxFetchError(res);
    }
    let etag = res.headers.get("etag");
    let text = await res.text();
    if (!etag) {
        // Hidden from a browser: take the etag from a metadata read,
        // then refetch the content so the etag is never newer than the
        // rows it arrived with.
        etag = await getFileEtag(googleDriveOptions, walFileId);
        const refetchRes = await fetch(contentUrl, {
            method: "GET",
            headers: {
                Authorization: `Bearer ${googleDriveOptions.authToken}`,
            },
        });
        if (!refetchRes.ok) {
            throw await newRxFetchError(refetchRes);
        }
        text = await refetchRes.text();
    }
    etag = ensureNotFalsy(etag, "etag missing on WAL read");

    // If empty or whitespace → no WAL entries
    if (!text || !text.trim()) {
        return {
            etag,
            rows: undefined
        };
    }

    return {
        etag,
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
    googleDriveOptions: GoogleDriveOptionsWithDefaults,
    init: DriveStructure,
    primaryPath: keyof RxDocType
) {
    const content = await readWalContent<RxDocType>(
        googleDriveOptions,
        init
    );
    if (!content.rows) {
        return;
    }
    await processWalRows(
        googleDriveOptions,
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
    googleDriveOptions: GoogleDriveOptionsWithDefaults,
    init: DriveStructure,
    primaryPath: keyof RxDocType,
    rows: RxReplicationWriteToMasterRow<RxDocType>[]
) {

    const docIds = rows.map(row => row.newDocumentState[primaryPath]);
    const docFiles = await getDocumentFiles(
        googleDriveOptions,
        init,
        docIds as string[]
    );
    const fileMetaByDocId: Record<string, { fileId: string; etag: string }> = Object.create(null);

    /**
     * The Google Drive v3 list API no longer supports "etag" as a field selector,
     * so we fetch the etag for each file individually via the v2 API.
     * Each file requires one additional request to retrieve its current etag.
     * All requests are made in parallel to minimize total latency.
     */
    await Promise.all(docFiles.files.map(async (file) => {
        const fileId = ensureNotFalsy(file.id);
        const docId = docIdFromFileName(file.name) as any;
        const etag = await getFileEtag(googleDriveOptions, fileId);
        fileMetaByDocId[docId] = { fileId, etag };
    }));

    const toInsert: WithDeletedAndAttachments<RxDocType>[] = [];
    const toUpdate: WithDeletedAndAttachments<RxDocType>[] = [];
    rows.filter(row => {
        const docId = row.newDocumentState[primaryPath];
        const fileExists = fileMetaByDocId[docId as any];
        if (!fileExists) {
            toInsert.push(row.newDocumentState);
        } else {
            toUpdate.push(row.newDocumentState);
        }
    });

    await Promise.all([
        insertDocumentFiles(
            googleDriveOptions,
            init,
            primaryPath,
            toInsert
        ),
        updateDocumentFiles(
            googleDriveOptions,
            primaryPath,
            toUpdate,
            fileMetaByDocId,
        )
    ]);


    // overwrite wal with emptyness
    await writeToWal(
        googleDriveOptions,
        init,
        undefined
    );

}

export async function handleUpstreamBatch<RxDocType>(
    googleDriveOptions: GoogleDriveOptionsWithDefaults,
    init: DriveStructure,
    primaryPath: keyof WithDeletedAndAttachments<RxDocType>,
    writeRows: RxReplicationWriteToMasterRow<RxDocType>[]
): Promise<WithDeletedAndAttachments<RxDocType>[]> {
    const conflictResult = await fetchConflicts(
        googleDriveOptions,
        init,
        primaryPath,
        writeRows
    );
    await writeToWal(
        googleDriveOptions,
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
            googleDriveOptions,
            init,
            primaryPath as keyof RxDocType,
            conflictResult.nonConflicts
        );
    }

    return conflictResult.conflicts;
}
