import type {
    RxReplicationWriteToMasterRow,
    WithDeletedAndAttachments
} from '../../types/index.d.ts';
import { stripAllAttachmentDataForComparison } from '../../replication-protocol/helper.ts';
import { stripAttachmentsDataFromDocument } from '../../rx-storage-helper.ts';
import { deepEqual, promiseWait, randomToken } from '../utils/index.ts';
import { CHANGES_FILE_NAME, STATE_FILE_NAME, WAL_FILE_NAME } from './init.ts';
import {
    docFileName,
    DOCS_FOLDER_NAME,
    readJsonFile,
    runWithConcurrency,
    writeJsonFile
} from './webdav-helper.ts';
import type { WebDAVOptionsWithDefaults } from './webdav-types.ts';

export type WebDAVWalContent<RxDocType> = {
    /**
     * Highest lastModified (unix time in milliseconds)
     * of the document files that will be overwritten.
     */
    writeAfter: number;
    docs: {
        id: string;
        doc: WithDeletedAndAttachments<RxDocType>;
    }[];
};

export type WebDAVStateFileContent = {
    /**
     * Changes with each push so that
     * polling clients can detect the push.
     */
    token: string;
    /**
     * Sequence number of the last change in the change log.
     */
    seq: number;
};

/**
 * Number of documents whose last change is kept in the change log.
 */
export const CHANGE_LOG_MAX_DOCUMENTS = 1000;

/**
 * WebDAV servers like Apache and Nextcloud cannot tell which files
 * have changed since a given point in time without listing the whole folder.
 * Therefore each push adds the ids of the written documents to this log.
 * A pulling client that knows the sequence number of its last pull
 * only has to read this single file to know which documents to fetch.
 */
export type WebDAVChangeLog = {
    /**
     * Sequence number of the newest change.
     */
    seq: number;
    /**
     * The log contains all changes with a higher sequence number than this.
     * Older changes have been removed to limit the size of the file.
     */
    oldestSeq: number;
    /**
     * Document id and sequence number of its last change,
     * ordered by the sequence number.
     */
    changes: [string, number][];
};

export const EMPTY_CHANGE_LOG: WebDAVChangeLog = {
    seq: 0,
    oldestSeq: 0,
    changes: []
};

export async function readChangeLog(
    options: WebDAVOptionsWithDefaults
): Promise<WebDAVChangeLog> {
    const file = await readJsonFile<WebDAVChangeLog>(options, [CHANGES_FILE_NAME]);
    return file && file.content ? file.content : EMPTY_CHANGE_LOG;
}

export function addToChangeLog(
    changeLog: WebDAVChangeLog,
    docIds: string[],
    maxDocuments: number = CHANGE_LOG_MAX_DOCUMENTS
): WebDAVChangeLog {
    const writtenIds = new Set(docIds);
    let seq = changeLog.seq;
    let oldestSeq = changeLog.oldestSeq;
    let changes = changeLog.changes.filter(change => !writtenIds.has(change[0]));
    writtenIds.forEach(docId => {
        seq = seq + 1;
        changes.push([docId, seq]);
    });
    if (changes.length > maxDocuments) {
        const removeAmount = changes.length - maxDocuments;
        oldestSeq = changes[removeAmount - 1][1];
        changes = changes.slice(removeAmount);
    }
    return {
        seq,
        oldestSeq,
        changes
    };
}

export type WebDAVWrittenDocument<RxDocType> = {
    id: string;
    previous?: WithDeletedAndAttachments<RxDocType>;
    next: WithDeletedAndAttachments<RxDocType>;
};

export type WebDAVUpstreamResult<RxDocType> = {
    conflicts: WithDeletedAndAttachments<RxDocType>[];
    written: WebDAVWrittenDocument<RxDocType>[];
    /**
     * Rows that had a conflict together with the master state.
     */
    conflictRows: {
        row: RxReplicationWriteToMasterRow<RxDocType>;
        master: WithDeletedAndAttachments<RxDocType>;
    }[];
    /**
     * Content of the state file.
     * Only set when documents have been written.
     */
    state?: WebDAVStateFileContent;
};

export async function fetchConflicts<RxDocType>(
    options: WebDAVOptionsWithDefaults,
    primaryPath: keyof WithDeletedAndAttachments<RxDocType>,
    writeRows: RxReplicationWriteToMasterRow<RxDocType>[]
) {
    const files = await runWithConcurrency(
        writeRows,
        row => readJsonFile<WithDeletedAndAttachments<RxDocType>>(
            options,
            [DOCS_FOLDER_NAME, docFileName((row.newDocumentState as any)[primaryPath])]
        )
    );

    const conflictRows: WebDAVUpstreamResult<RxDocType>['conflictRows'] = [];
    const nonConflicts: {
        row: RxReplicationWriteToMasterRow<RxDocType>;
        master?: WithDeletedAndAttachments<RxDocType>;
    }[] = [];
    let writeAfter = 0;
    writeRows.forEach((row, index) => {
        const file = files[index];
        const master = file ? file.content : undefined;
        if (!master) {
            nonConflicts.push({ row });
        } else if (
            row.assumedMasterState &&
            deepEqual(
                stripAllAttachmentDataForComparison(row.assumedMasterState),
                stripAllAttachmentDataForComparison(master)
            )
        ) {
            nonConflicts.push({ row, master });
        } else {
            conflictRows.push({ row, master });
            return;
        }
        if (file && file.lastModified > writeAfter) {
            writeAfter = file.lastModified;
        }
    });

    return {
        conflictRows,
        nonConflicts,
        writeAfter
    };
}

/**
 * Reads the WAL file and writes its content into the document files.
 * When the JavaScript process exits at any point here, the next client
 * that owns the transaction runs this again, so it must be idempotent.
 * @returns the new content of the state file when documents have been written
 */
export async function processWalFile<RxDocType>(
    options: WebDAVOptionsWithDefaults
): Promise<WebDAVStateFileContent | undefined> {
    const wal = await readJsonFile<WebDAVWalContent<RxDocType>>(options, [WAL_FILE_NAME]);
    if (!wal || !wal.content) {
        return;
    }
    const content = wal.content;

    /**
     * The modification time of a file only has a precision of one second
     * and the pull checkpoint is built from it. A document file is therefore
     * never written twice within the same second of the server clock, so that
     * each write of a document gets a higher modification time.
     */
    const writeNotBefore = (Math.floor(content.writeAfter / 1000) + 1) * 1000;
    if (wal.serverTime < writeNotBefore) {
        await promiseWait(writeNotBefore - wal.serverTime);
    }

    await runWithConcurrency(
        content.docs,
        entry => writeJsonFile(
            options,
            [DOCS_FOLDER_NAME, docFileName(entry.id)],
            entry.doc
        )
    );

    /**
     * The WAL is emptied last. When the client crashes before,
     * the next client writes the documents and the change log again.
     */
    const changeLog = addToChangeLog(
        await readChangeLog(options),
        content.docs.map(entry => entry.id)
    );
    await writeJsonFile(options, [CHANGES_FILE_NAME], changeLog);
    const stateContent: WebDAVStateFileContent = {
        token: randomToken(12),
        seq: changeLog.seq
    };
    await writeJsonFile(options, [STATE_FILE_NAME], stateContent);
    await writeJsonFile(options, [WAL_FILE_NAME], undefined);
    return stateContent;
}

/**
 * Must run inside of a transaction.
 */
export async function handleUpstreamBatch<RxDocType>(
    options: WebDAVOptionsWithDefaults,
    primaryPath: keyof WithDeletedAndAttachments<RxDocType>,
    writeRows: RxReplicationWriteToMasterRow<RxDocType>[]
): Promise<WebDAVUpstreamResult<RxDocType>> {
    const conflictResult = await fetchConflicts(options, primaryPath, writeRows);
    const written: WebDAVWrittenDocument<RxDocType>[] = conflictResult.nonConflicts.map(entry => ({
        id: (entry.row.newDocumentState as any)[primaryPath],
        previous: entry.master,
        next: stripAttachmentsDataFromDocument(entry.row.newDocumentState as any) as any
    }));

    let state: WebDAVStateFileContent | undefined;
    if (written.length > 0) {
        const walContent: WebDAVWalContent<RxDocType> = {
            writeAfter: conflictResult.writeAfter,
            docs: written.map(entry => ({
                id: entry.id,
                doc: entry.next
            }))
        };
        await writeJsonFile(options, [WAL_FILE_NAME], walContent);
        state = await processWalFile(options);
    }

    return {
        conflicts: conflictResult.conflictRows.map(entry => entry.master),
        conflictRows: conflictResult.conflictRows,
        written,
        state
    };
}
