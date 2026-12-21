import { newRxFetchError } from '../../rx-error.ts';
import { ensureNotFalsy, lastOfArray } from '../utils/index.ts';
import { fetchDocumentContents } from './document-handling.ts';
import type {
    OneDriveItem,
    OneDriveCheckpointType,
    OneDriveState
} from './microsoft-onedrive-types.ts';
import { DriveStructure } from './init.ts';
import { docIdFromFileName, getDriveBaseUrl } from './microsoft-onedrive-helper.ts';

export async function fetchChanges<DocType>(
    oneDriveState: OneDriveState,
    init: DriveStructure,
    checkpoint?: OneDriveCheckpointType,
    batchSize: number = 10
): Promise<{
    checkpoint: OneDriveCheckpointType | undefined,
    documents: DocType[]
}> {
    const filesResult = await fetchChangesFiles(
        oneDriveState,
        init,
        checkpoint,
        batchSize
    );

    const contents = await fetchDocumentContents<DocType>(
        oneDriveState,
        filesResult.files.map(file => file.id)
    );

    return {
        checkpoint: filesResult.checkpoint,
        documents: contents.ordered
    };
}


/**
 * A OneDrive docs-folder listing can return a just-created document
 * file without lastModifiedDateTime, and the checkpoint below is
 * built from the last listed entry, so the pull then fails on a
 * falsy assert. The by-id read is not served from the listing view,
 * so fetch the timestamps there when the listing lacks
 * lastModifiedDateTime, and fall back to createdDateTime, which
 * every item carries, when even that read has none.
 */
function fileTimestamp(file: OneDriveItem): string | undefined {
    return file.lastModifiedDateTime ?? file.createdDateTime;
}
async function fetchItemTimestamps(
    oneDriveState: OneDriveState,
    fileId: string
): Promise<OneDriveItem> {
    const baseUrl = getDriveBaseUrl(oneDriveState);
    const url = `${baseUrl}/items/${encodeURIComponent(fileId)}?$select=id,lastModifiedDateTime,createdDateTime`;
    const res = await fetch(url, {
        headers: {
            Authorization: 'Bearer ' + oneDriveState.authToken
        }
    });
    if (!res.ok) {
        throw await newRxFetchError(res);
    }
    return await res.json();
}

export async function fetchChangesFiles(
    oneDriveState: OneDriveState,
    init: DriveStructure,
    checkpoint?: OneDriveCheckpointType,
    batchSize: number = 10
): Promise<{
    checkpoint?: OneDriveCheckpointType,
    files: OneDriveItem[]
}> {

    const baseUrl = getDriveBaseUrl(oneDriveState);

    // Intentionally overfetch in case multiple docs have the same lastModifiedDateTime.
    const OVERFETCH_AMOUNT = 6;
    let url = `${baseUrl}/items/${init.docsFolderId}/children?`;

    const params = new URLSearchParams();
    params.set('$top', (batchSize + OVERFETCH_AMOUNT).toString());
    params.set('$select', 'id,name,eTag,lastModifiedDateTime,createdDateTime,size,file');
    params.set('$orderby', 'lastModifiedDateTime asc,name asc');

    if (checkpoint) {
        // Warning: MS Graph $filter with string timestamps 
        params.set('$filter', `lastModifiedDateTime ge '${checkpoint.lastModifiedDateTime}'`);
    }

    url += params.toString();

    let files: OneDriveItem[] = [];
    let nextUrl: string | undefined = url;
    while (nextUrl && files.length < batchSize) {
        const res = await fetch(nextUrl, {
            headers: {
                Authorization: `Bearer ${oneDriveState.authToken}`,
            },
        });

        if (!res.ok) {
            throw await newRxFetchError(res);
        }

        const data: { value: OneDriveItem[], '@odata.nextLink'?: string } = await res.json();

        let pageFiles = data.value || [];
        if (checkpoint) {
            pageFiles = pageFiles.filter(file => {
                if (fileTimestamp(file) === checkpoint.lastModifiedDateTime) {
                    // If it's the exact same time, check if we already processed it
                    const docId = docIdFromFileName(file.name);
                    return !(checkpoint as any).docIdsWithSameModifiedTime?.includes(docId);
                }
                return true;
            });
        }
        files = files.concat(pageFiles);
        nextUrl = data['@odata.nextLink'];
    }

    files = files.slice(0, batchSize);
    const first = files[0];

    let newCheckpoint = checkpoint;
    const last = lastOfArray(files);

    if (last) {
        let lastModified: string | undefined = last.lastModifiedDateTime;
        if (!lastModified) {
            const fetched = await fetchItemTimestamps(oneDriveState, last.id);
            if (fetched.lastModifiedDateTime) {
                last.lastModifiedDateTime = fetched.lastModifiedDateTime;
            }
            lastModified = fileTimestamp(last) ?? fetched.createdDateTime;
        }
        lastModified = ensureNotFalsy(lastModified, 'lastModifiedDateTime missing on pulled OneDrive file ' + last.name);
        let docIdsWithSameModifiedTime = files
            .filter(file => fileTimestamp(file) === lastModified)
            .map(file => docIdFromFileName(file.name));

        if (checkpoint && first && fileTimestamp(first) === checkpoint.lastModifiedDateTime) {
            const oldIds = (checkpoint as any).docIdsWithSameModifiedTime || [];
            docIdsWithSameModifiedTime = docIdsWithSameModifiedTime.concat(oldIds);
        }

        newCheckpoint = {
            docIdsWithSameModifiedTime,
            lastModifiedDateTime: lastModified
        } as any;
        // using 'any' to dynamically assign docIdsWithSameModifiedTime, 
        // as doing it on the type strictly might conflict with standard Checkpoint usage in RxDB.
    }

    return {
        checkpoint: newCheckpoint,
        files
    };
}
