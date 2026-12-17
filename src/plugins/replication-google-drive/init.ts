import type { DriveFileMetadata, GoogleDriveOptionsWithDefaults } from './google-drive-types.ts';
import {
    ensureFolderExists,
    ensureChildFolderExists,
    readFolderById,
    createEmptyFile,
    getFileMetadataV2,
    fillFileIfEtagMatches,
    readJsonFileContent,
    FOLDER_MIME_TYPE
} from './google-drive-helper.ts';
import { newRxError } from '../../rx-error.ts';
import { randomToken } from '../utils/utils-string.ts';
import { TRANSACTION_FILE_NAME } from './transaction.ts';
import { ensureNotFalsy } from '../utils/index.ts';
import { WAL_FILE_NAME } from './upstream.ts';

const NON_ALLOWED_ROOT_FOLDERS = [
    '/',
    '',
    null,
    false,
    undefined,
    'root'
];

/**
 * The file createEmptyFile would return for an entry the root
 * listing already showed: one v2 metadata read for etag, size and
 * createdTime, in the same field shape. Without a listing entry
 * the file is created as before.
 */
async function existingOrCreateFile(
    googleDriveOptions: GoogleDriveOptionsWithDefaults,
    rootFolderId: string,
    listedEntry: DriveFileMetadata | undefined,
    fileName: string
) {
    if (!listedEntry) {
        return createEmptyFile(googleDriveOptions, rootFolderId, fileName);
    }
    const meta = await getFileMetadataV2(googleDriveOptions, listedEntry.id);
    return {
        status: 200,
        etag: meta.etag,
        createdTime: meta.createdTime,
        fileId: listedEntry.id,
        size: meta.size
    };
}

export async function initDriveStructure(
    googleDriveOptions: GoogleDriveOptionsWithDefaults
) {

    /**
     * The appDataFolder is a dedicated, hidden per-app space.
     * Storing data directly in its root is allowed, so an empty
     * folderPath is valid there. For the regular 'drive' space we
     * must not use the root folder.
     */
    if (googleDriveOptions.space !== 'appDataFolder') {
        NON_ALLOWED_ROOT_FOLDERS.forEach(nonAllowed => {
            if (googleDriveOptions.folderPath === nonAllowed) {
                throw newRxError('GDR1', {
                    folderPath: googleDriveOptions.folderPath
                });
            }
        });
    }


    // root folder
    const rootFolderId = await ensureFolderExists(googleDriveOptions, googleDriveOptions.folderPath);

    // By-id listing; see readFolderById for why the path is not re-walked by name search.
    const rootFolderContent = await readFolderById(googleDriveOptions, rootFolderId, googleDriveOptions.folderPath);

    /**
     * Folder but either be empty
     * or already used as a RxDB google-drive sync target.
     */
    const hasRxDBJson = rootFolderContent.find((file: any) => file.name === 'rxdb.json');
    const hasOther = rootFolderContent.find((file: any) => file.name !== 'rxdb.json');
    if (hasOther && !hasRxDBJson) {
        throw newRxError('GDR9', {
            folderPath: googleDriveOptions.folderPath
        });
    }

    /**
     * The root listing above is authoritative for the root folder's
     * children: it lists by the known root id with trashed entries
     * filtered out, so after a folder or file was deleted and
     * recreated it shows the recreated entry. Re-resolving a child
     * by a name search instead can still return the deleted entry's
     * id, and re-walking the whole parent path for every child
     * costs a sequential search per segment per ensure. Entries the
     * listing shows are used directly (one metadata read each for
     * etag and size); only missing entries are created below.
     */
    const listedOldestFirst = [...rootFolderContent].sort(
        (a, b) => (a.createdTime ?? '').localeCompare(b.createdTime ?? '')
    );
    const listedFile = (name: string) => listedOldestFirst.find(
        (file: DriveFileMetadata) => file.name === name && file.mimeType !== FOLDER_MIME_TYPE
    );
    const listedFolderId = (name: string) => listedOldestFirst.find(
        (file: DriveFileMetadata) => file.name === name && file.mimeType === FOLDER_MIME_TYPE
    )?.id;

    /**
     * Create rxdb.json file.
     * This must always be the first step.
     */
    const rxdbJson = await existingOrCreateFile(
        googleDriveOptions,
        rootFolderId,
        listedFile('rxdb.json'),
        'rxdb.json'
    );
    let replicationIdentifier: string;
    if (rxdbJson.size === 0) {
        const rxdbJsonData = await fillFileIfEtagMatches<{ replicationIdentifier: string }>(
            googleDriveOptions,
            rxdbJson.fileId,
            rxdbJson.etag,
            { replicationIdentifier: randomToken(10) }
        );
        replicationIdentifier = ensureNotFalsy(rxdbJsonData.content).replicationIdentifier;
    } else {
        const rxdbJsonData = await readJsonFileContent<{ replicationIdentifier: string }>(
            googleDriveOptions,
            rxdbJson.fileId
        );
        replicationIdentifier = ensureNotFalsy(rxdbJsonData.content).replicationIdentifier;
    }


    // docs folder: from the root listing, or ensured as a child of
    // the known root folder id (no parent-path re-walk).
    const docsFolderId = listedFolderId('docs')
        ?? await ensureChildFolderExists(googleDriveOptions, rootFolderId, 'docs');

    // signaling folder
    const signalingFolderId = listedFolderId('signaling')
        ?? await ensureChildFolderExists(googleDriveOptions, rootFolderId, 'signaling');

    // transaction file
    const transactionFile = await existingOrCreateFile(
        googleDriveOptions,
        rootFolderId,
        listedFile(TRANSACTION_FILE_NAME),
        TRANSACTION_FILE_NAME
    );

    // WAL file
    const walFile = await existingOrCreateFile(
        googleDriveOptions,
        rootFolderId,
        listedFile(WAL_FILE_NAME),
        WAL_FILE_NAME
    );

    return {
        rootFolderId,
        docsFolderId,
        signalingFolderId,
        replicationIdentifier,
        rxdbJson,
        transactionFile,
        walFile
    };
}

export type DriveStructure = Awaited<ReturnType<typeof initDriveStructure>>;
