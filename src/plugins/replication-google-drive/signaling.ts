import {
    FILE_SIGNAL,
    FILE_SIGNALING_DEFAULT_MAX_AGE_MS,
    FileSignalingOptions,
    FileSignalingState,
    parseFileSignalingMessageName
} from '../replication-webrtc/file-signaling.ts';
import { DriveStructure } from './init.ts';
import {
    DriveFileMetadata,
    GoogleDriveOptionsWithDefaults
} from './google-drive-types.ts';
import {
    applyDriveSpace,
    deleteFile,
    insertMultipartFile,
    downloadJsonFileContent
} from './google-drive-helper.ts';
import { newRxFetchError } from '../../rx-error.ts';


export type SignalingOptions = FileSignalingOptions;

export type SIGNAL = FILE_SIGNAL;

export class SignalingState extends FileSignalingState {
    constructor(
        googleDriveOptions: GoogleDriveOptionsWithDefaults,
        init: DriveStructure,
        signalingOptions: SignalingOptions
    ) {
        super(
            {
                writeMessage: (fileName, data) => insertMultipartFile(
                    googleDriveOptions,
                    init.signalingFolderId,
                    fileName,
                    data
                ).then(() => { }),
                readNewMessages: processedMessageIds => readMessages(
                    googleDriveOptions,
                    init,
                    processedMessageIds
                ),
                cleanupOldMessages: () => cleanupOldSignalingMessages(
                    googleDriveOptions,
                    init.signalingFolderId
                )
            },
            signalingOptions
        );
    }
}


export async function readMessages(
    googleDriveOptions: GoogleDriveOptionsWithDefaults,
    init: DriveStructure,
    processedMessageIds: Set<string>
): Promise<{ senderId: string; data: any }[]> {
    // ----------------------------
    // INLINE: readFolderById logic
    // ----------------------------
    const query = [
        `'${init.signalingFolderId}' in parents`,
        `trashed = false`
        // If you want to restrict to json only:
        // `mimeType = 'application/json'`
        // If you prefix signaling files:
        // `name contains 'sig__'`
    ].join(' and ');

    const fields = 'files(id,name,mimeType,createdTime,parents),nextPageToken';

    const params = new URLSearchParams();
    params.set('q', query);
    params.set('fields', fields);
    /**
     * Only fetch the "newest" page.
     * Later invert the order.
     */
    params.set('orderBy', 'createdTime desc');
    params.set('pageSize', '1000');
    applyDriveSpace(googleDriveOptions, params);

    const listUrl =
        googleDriveOptions.apiEndpoint +
        '/drive/v3/files?' +
        params.toString();

    const listResponse = await fetch(listUrl, {
        method: 'GET',
        headers: {
            Authorization: 'Bearer ' + googleDriveOptions.authToken
        }
    });

    if (!listResponse.ok) {
        throw await newRxFetchError(listResponse);
    }

    const listData = await listResponse.json();
    let folderData: DriveFileMetadata[] = listData.files || [];
    folderData = folderData.reverse();

    const useFiles = folderData.filter(file => {
        const messageId = parseFileSignalingMessageName(file.name).messageId;
        return !processedMessageIds.has(messageId);
    });

    const filesContent = await Promise.all(
        useFiles.map(async (file) => {
            const fileContent = await downloadJsonFileContent(
                googleDriveOptions,
                file.id
            );
            const senderId = parseFileSignalingMessageName(file.name).senderId;
            return {
                senderId,
                data: fileContent.content
            };
        })
    );

    /**
     * Do this afterwards so we can retry on errors without losing messages.
     * (No need for async map here.)
     */
    useFiles.forEach((file) => {
        const messageId = parseFileSignalingMessageName(file.name).messageId;
        processedMessageIds.add(messageId);
    });



    return filesContent;
}




export async function cleanupOldSignalingMessages(
    googleDriveOptions: GoogleDriveOptionsWithDefaults,
    signalingFolderId: string,
    maxAgeMs: number = FILE_SIGNALING_DEFAULT_MAX_AGE_MS
): Promise<number> {
    const cutoffDate = new Date(Date.now() - maxAgeMs).toISOString();

    // Hardcoded folderId + query parts (Drive will do the filtering server-side)
    const query = [
        `'${signalingFolderId}' in parents`,
        `trashed = false`,
        `mimeType = 'application/json'`,
        `modifiedTime < '${cutoffDate}'`
    ].join(' and ');

    // Hardcoded fields for cleanup
    const fields = 'files(id,name,modifiedTime),nextPageToken';

    const params = new URLSearchParams();
    params.set('q', query);
    params.set('fields', fields);
    params.set('orderBy', 'modifiedTime asc');
    params.set('pageSize', '1000');
    applyDriveSpace(googleDriveOptions, params);

    const url =
        googleDriveOptions.apiEndpoint +
        '/drive/v3/files?' +
        params.toString();

    const listResponse = await fetch(url, {
        method: 'GET',
        headers: {
            Authorization: 'Bearer ' + googleDriveOptions.authToken
        }
    });

    if (!listResponse.ok) {
        throw await newRxFetchError(listResponse);
    }

    const listData = await listResponse.json();
    const oldFiles: DriveFileMetadata[] = listData.files || [];

    if (!oldFiles.length) {
        return 0;
    }

    await Promise.all(
        oldFiles.map(file =>
            deleteFile(googleDriveOptions, file.id).catch(() => { })
        )
    );

    return oldFiles.length;
}
