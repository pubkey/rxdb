import { newRxFetchError } from '../../rx-error.ts';
import { ensureNotFalsy, lastOfArray } from '../utils/index.ts';
import { fetchDocumentContents } from './document-handling.ts';
import type {
    OneDriveItem,
    OneDriveCheckpointType,
    OneDriveState
} from './microsoft-onedrive-types.ts';
import { DriveStructure } from './init.ts';
import { getDriveBaseUrl } from './microsoft-onedrive-helper.ts';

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

    /**
     * Microsoft Graph does not support $filter on lastModifiedDateTime,
     * it returns 400 for it. So the files are listed from the newest
     * to the oldest and the listing stops at the first file that is
     * older than the checkpoint. This only reads the files that changed
     * since the checkpoint, plus the rest of the last page.
     */
    const params = new URLSearchParams();
    params.set('$top', checkpoint ? '200' : batchSize.toString());
    params.set('$select', 'id,name,eTag,lastModifiedDateTime,size,file');
    params.set('$orderby', checkpoint ? 'lastModifiedDateTime desc,name desc' : 'lastModifiedDateTime asc,name asc');
    const url = `${baseUrl}/items/${init.docsFolderId}/children?` + params.toString();

    let files: OneDriveItem[] = [];
    let nextUrl: string | undefined = url;
    while (nextUrl) {
        const res = await fetch(nextUrl, {
            headers: {
                Authorization: `Bearer ${oneDriveState.authToken}`,
            },
        });

        if (!res.ok) {
            throw await newRxFetchError(res);
        }

        const data: { value: OneDriveItem[], '@odata.nextLink'?: string } = await res.json();
        const pageFiles = data.value || [];
        files = files.concat(pageFiles);
        nextUrl = data['@odata.nextLink'];

        if (!checkpoint) {
            break;
        }
        const oldest = lastOfArray(pageFiles);
        if (!oldest || Date.parse(oldest.lastModifiedDateTime) < Date.parse(checkpoint.lastModifiedDateTime)) {
            break;
        }
    }

    if (checkpoint) {
        const processedETags = checkpoint.eTagsWithSameModifiedTime || [];
        const checkpointTime = Date.parse(checkpoint.lastModifiedDateTime);
        files = files
            .filter(file => {
                const fileTime = Date.parse(file.lastModifiedDateTime);
                if (fileTime > checkpointTime) {
                    return true;
                }
                return fileTime === checkpointTime &&
                    !processedETags.includes(file.eTag);
            })
            .sort((a, b) => {
                const timeA = Date.parse(a.lastModifiedDateTime);
                const timeB = Date.parse(b.lastModifiedDateTime);
                if (timeA !== timeB) {
                    return timeA - timeB;
                }
                return a.name < b.name ? -1 : (a.name > b.name ? 1 : 0);
            });
    }

    files = files.slice(0, batchSize);

    let newCheckpoint = checkpoint;
    const last = lastOfArray(files);
    if (last) {
        /**
         * OneDrive stores lastModifiedDateTime with seconds only,
         * so many files can have the same time as the checkpoint.
         * The eTags of the files that were already pulled at that time are stored,
         * not the document ids, because a document that is written again
         * in the same second keeps its time but gets a new eTag.
         */
        const lastTime = Date.parse(ensureNotFalsy(last.lastModifiedDateTime));
        let eTagsWithSameModifiedTime = files
            .filter(file => Date.parse(file.lastModifiedDateTime) === lastTime)
            .map(file => file.eTag);
        if (checkpoint && Date.parse(checkpoint.lastModifiedDateTime) === lastTime) {
            eTagsWithSameModifiedTime = eTagsWithSameModifiedTime.concat(checkpoint.eTagsWithSameModifiedTime || []);
        }
        newCheckpoint = {
            lastModifiedDateTime: last.lastModifiedDateTime,
            eTagsWithSameModifiedTime
        };
    }

    return {
        checkpoint: newCheckpoint,
        files
    };
}
