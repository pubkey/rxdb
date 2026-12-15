import {
    FILE_SIGNAL,
    FILE_SIGNALING_DEFAULT_MAX_AGE_MS,
    FileSignalingOptions,
    FileSignalingState,
    parseFileSignalingMessageName
} from '../replication-webrtc/file-signaling.ts';
import { DriveStructure } from './init.ts';
import type {
    OneDriveItem,
    OneDriveState
} from './microsoft-onedrive-types.ts';
import {
    deleteFile,
    listFilesInFolder,
    getDriveBaseUrl,
    readJsonFileContent
} from './microsoft-onedrive-helper.ts';
import { newRxFetchError } from '../../rx-error.ts';
import { ensureNotFalsy } from '../utils/index.ts';


export type SignalingOptions = FileSignalingOptions;

export type SIGNAL = FILE_SIGNAL;

export class SignalingState extends FileSignalingState {
    constructor(
        oneDriveState: OneDriveState,
        init: DriveStructure,
        signalingOptions: SignalingOptions
    ) {
        super(
            {
                writeMessage: async (fileName, data) => {
                    const baseUrl = getDriveBaseUrl(oneDriveState);
                    const url = `${baseUrl}/items/${init.signalingFolderId}:/${encodeURIComponent(fileName)}:/content`;
                    const res = await fetch(url, {
                        method: 'PUT',
                        headers: {
                            Authorization: `Bearer ${oneDriveState.authToken}`,
                            'Content-Type': 'application/json'
                        },
                        body: JSON.stringify(data)
                    });
                    if (!res.ok) {
                        throw await newRxFetchError(res, { args: { fileName } });
                    }
                },
                readNewMessages: processedMessageIds => readMessages(
                    oneDriveState,
                    init,
                    processedMessageIds
                ),
                cleanupOldMessages: () => cleanupOldSignalingMessages(
                    oneDriveState,
                    init.signalingFolderId
                )
            },
            signalingOptions
        );
    }
}


export async function readMessages(
    oneDriveState: OneDriveState,
    init: DriveStructure,
    processedMessageIds: Set<string>
): Promise<{ senderId: string; data: any }[]> {

    const baseUrl = getDriveBaseUrl(oneDriveState);
    const params = new URLSearchParams();
    params.set('$select', 'id,name,lastModifiedDateTime');
    params.set('$orderby', 'lastModifiedDateTime desc');
    params.set('$top', '1000');

    const listUrl = `${baseUrl}/items/${init.signalingFolderId}/children?${params.toString()}`;

    const listResponse = await fetch(listUrl, {
        method: 'GET',
        headers: {
            Authorization: 'Bearer ' + oneDriveState.authToken
        }
    });

    if (!listResponse.ok) {
        throw await newRxFetchError(listResponse);
    }

    const listData = await listResponse.json();
    let folderData: OneDriveItem[] = listData.value || [];
    folderData = folderData.reverse();

    const useFiles = folderData.filter(file => {
        const messageId = parseFileSignalingMessageName(file.name).messageId;
        return !processedMessageIds.has(messageId);
    });

    const filesContent = await Promise.all(
        useFiles.map(async (file) => {
            const fileContent = await readJsonFileContent<{ i?: string }>(
                oneDriveState,
                ensureNotFalsy(file.id) // Ensure TS is happy about string type for file id and string type return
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
    oneDriveState: OneDriveState,
    signalingFolderId: string,
    maxAgeMs: number = FILE_SIGNALING_DEFAULT_MAX_AGE_MS
): Promise<number> {
    const cutoffTime = Date.now() - maxAgeMs;
    const files = await listFilesInFolder(oneDriveState, signalingFolderId);
    const oldFiles = files.filter(file => Date.parse(file.lastModifiedDateTime) < cutoffTime);
    await Promise.all(
        oldFiles.map(file =>
            deleteFile(oneDriveState, ensureNotFalsy(file.id)).catch(() => { })
        )
    );
    return oldFiles.length;
}
