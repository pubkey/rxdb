import type {
    RxReplicationWriteToMasterRow,
    WithDeletedAndAttachments
} from '../../types/index.d.ts';
import { stripAllAttachmentDataForComparison } from '../../replication-protocol/helper.ts';
import { stripAttachmentsDataFromDocument } from '../../rx-storage-helper.ts';
import { deepEqual, promiseWait, randomToken } from '../utils/index.ts';
import { STATE_FILE_NAME, WAL_FILE_NAME } from './init.ts';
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
};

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
     * Only set when documents have been written.
     */
    stateToken?: string;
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
 * @returns the new token of the state file when documents have been written
 */
export async function processWalFile<RxDocType>(
    options: WebDAVOptionsWithDefaults
): Promise<string | undefined> {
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
    await writeJsonFile(options, [WAL_FILE_NAME], undefined);

    const stateContent: WebDAVStateFileContent = {
        token: randomToken(12)
    };
    await writeJsonFile(options, [STATE_FILE_NAME], stateContent);
    return stateContent.token;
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

    let stateToken: string | undefined;
    if (written.length > 0) {
        const walContent: WebDAVWalContent<RxDocType> = {
            writeAfter: conflictResult.writeAfter,
            docs: written.map(entry => ({
                id: entry.id,
                doc: entry.next
            }))
        };
        await writeJsonFile(options, [WAL_FILE_NAME], walContent);
        stateToken = await processWalFile(options);
    }

    return {
        conflicts: conflictResult.conflictRows.map(entry => entry.master),
        conflictRows: conflictResult.conflictRows,
        written,
        stateToken
    };
}
