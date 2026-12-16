import { newRxFetchError } from '../../rx-error.ts';
import { ensureNotFalsy, lastOfArray } from '../utils/index.ts';
import { fetchDocumentContents } from './document-handling.ts';
import { applyDriveSpace } from './google-drive-helper.ts';
import type {
    DriveFileMetadata,
    GoogleDriveCheckpointType,
    GoogleDriveOptionsWithDefaults
} from './google-drive-types';
import { DriveStructure } from './init.ts';

export async function fetchChanges<DocType>(
    googleDriveOptions: GoogleDriveOptionsWithDefaults,
    init: DriveStructure,
    checkpoint?: GoogleDriveCheckpointType,
    batchSize: number = 10
): Promise<{
    checkpoint: GoogleDriveCheckpointType | undefined,
    documents: DocType[]
}> {
    const filesResult = await fetchChangesFiles(
        googleDriveOptions,
        init,
        checkpoint,
        batchSize
    );

    const contents = await fetchDocumentContents<DocType>(
        googleDriveOptions,
        filesResult.files.map(file => file.id)
    );

    return {
        checkpoint: filesResult.checkpoint,
        documents: contents.ordered
    };
}
/**
 * A Drive docs-folder listing can return a just-created document
 * file without modifiedTime (the field is optional in the API
 * contract), and the checkpoint below is built from the
 * last listed entry, so the pull then fails on a falsy assert.
 * The by-id read is not served from the listing view, so fetch the
 * timestamps there when the listing lacks modifiedTime, and fall
 * back to createdTime, which every Drive file carries, when even
 * that read has no modifiedTime.
 */
function fileTimestamp(file: DriveFileMetadata): string | undefined {
    return file.modifiedTime ?? file.createdTime;
}
async function fetchFileTimestamps(
    googleDriveOptions: GoogleDriveOptionsWithDefaults,
    fileId: string
): Promise<DriveFileMetadata> {
    const params = new URLSearchParams({
        fields: 'id,name,modifiedTime,createdTime',
        supportsAllDrives: 'true'
    });
    const url =
        googleDriveOptions.apiEndpoint +
        '/drive/v3/files/' + encodeURIComponent(fileId) +
        '?' + params.toString();
    const res = await fetch(url, {
        headers: {
            Authorization: 'Bearer ' + googleDriveOptions.authToken
        }
    });
    if (!res.ok) {
        throw await newRxFetchError(res);
    }
    return await res.json();
}

export async function fetchChangesFiles(
    googleDriveOptions: GoogleDriveOptionsWithDefaults,
    init: DriveStructure,
    checkpoint?: GoogleDriveCheckpointType,
    batchSize: number = 10
): Promise<{
    checkpoint?: GoogleDriveCheckpointType,
    files: DriveFileMetadata[]
}> {

    const queryParts = [
        `'${init.docsFolderId}' in parents`,
        `and trashed = false`
    ];

    if (checkpoint) {
        queryParts.push(`and modifiedTime >= '${checkpoint.modifiedTime}'`);
    }

    /**
     * Intentionally overfetch in case
     * multiple docs have the same modifiedTime.
     * We later have to strip the additional ones.
     */
    const OVERFETCH_AMOUNT = 6;
    const params = new URLSearchParams({
        q: queryParts.join(' '),
        pageSize: (batchSize + OVERFETCH_AMOUNT) + '',
        orderBy: "modifiedTime asc,name asc",
        fields: "nextPageToken,files(id,name,mimeType,parents,modifiedTime,createdTime,size)",
        supportsAllDrives: "true",
        includeItemsFromAllDrives: "true",
    });
    applyDriveSpace(googleDriveOptions, params);

    let files: DriveFileMetadata[] = [];
    let pageToken: string | undefined;
    do {
        if (pageToken) {
            params.set('pageToken', pageToken);
        }
        const url =
            googleDriveOptions.apiEndpoint +
            "/drive/v3/files?" +
            params.toString();

        const res = await fetch(url, {
            headers: {
                Authorization: `Bearer ${googleDriveOptions.authToken}`,
            },
        });
        if (!res.ok) {
            throw await newRxFetchError(res);
        }

        const data: { files: DriveFileMetadata[], nextPageToken?: string } = await res.json();
        let pageFiles = data.files;
        if (checkpoint) {
            pageFiles = pageFiles
                .filter(file => !(fileTimestamp(file) === checkpoint.modifiedTime && checkpoint.docIdsWithSameModifiedTime.includes(file.name)));
        }
        files = files.concat(pageFiles);
        pageToken = data.nextPageToken;
    } while (pageToken && files.length < batchSize);
    files = files.slice(0, batchSize);
    const first = files[0];


    let newCheckpoint = checkpoint;
    const last = lastOfArray(files);
    if (last) {
        let lastModified = last.modifiedTime;
        if (!lastModified) {
            const fetched = await fetchFileTimestamps(googleDriveOptions, last.id);
            if (fetched.modifiedTime) {
                last.modifiedTime = fetched.modifiedTime;
            }
            lastModified = fileTimestamp(last) ?? fetched.createdTime;
        }
        lastModified = ensureNotFalsy(lastModified, 'modifiedTime missing on pulled Drive file ' + last.name);
        let docIdsWithSameModifiedTime = files
            .filter(file => fileTimestamp(file) === lastModified)
            .map(file => file.name);

        if (checkpoint && fileTimestamp(first) === checkpoint.modifiedTime) {
            docIdsWithSameModifiedTime = docIdsWithSameModifiedTime.concat(checkpoint.docIdsWithSameModifiedTime);
        }

        newCheckpoint = {
            docIdsWithSameModifiedTime,
            modifiedTime: lastModified
        }
    }

    return {
        checkpoint: newCheckpoint,
        files
    };
}
