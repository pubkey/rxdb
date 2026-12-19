import {
    FILE_SIGNAL,
    FILE_SIGNALING_DEFAULT_MAX_AGE_MS,
    FileSignalingOptions,
    FileSignalingState,
    parseFileSignalingMessageName
} from '../replication-webrtc/file-signaling.ts';
import {
    deletePath,
    listFolder,
    readJsonFile,
    runWithConcurrency,
    SIGNALING_FOLDER_NAME,
    writeJsonFile
} from './webdav-helper.ts';
import type { WebDAVOptionsWithDefaults } from './webdav-types.ts';

export type SignalingOptions = FileSignalingOptions;

export type SIGNAL = FILE_SIGNAL;

/**
 * WebDAV has no way to observe changes on the server.
 * The clients therefore connect to each other with WebRTC
 * and tell each other when they have pushed something.
 * The WebRTC signaling data is exchanged via files in the signaling folder,
 * so that no signaling server is required.
 */
export class SignalingState extends FileSignalingState {
    constructor(
        webdavOptions: WebDAVOptionsWithDefaults,
        signalingOptions: SignalingOptions
    ) {
        super(
            {
                writeMessage: (fileName, data) => writeJsonFile(
                    webdavOptions,
                    [SIGNALING_FOLDER_NAME, fileName],
                    data
                ),
                readNewMessages: processedMessageIds => readMessages(
                    webdavOptions,
                    processedMessageIds
                ),
                cleanupOldMessages: () => cleanupOldSignalingMessages(webdavOptions)
            },
            signalingOptions
        );
    }
}

export async function readMessages(
    webdavOptions: WebDAVOptionsWithDefaults,
    processedMessageIds: Set<string>
): Promise<{ senderId: string; data: any; }[]> {
    const listing = await listFolder(webdavOptions, [SIGNALING_FOLDER_NAME]);
    const useFiles = listing.entries
        .filter(entry => !entry.isFolder)
        .map(entry => Object.assign({ name: entry.name, lastModified: entry.lastModified }, parseFileSignalingMessageName(entry.name)))
        .filter(file => !processedMessageIds.has(file.messageId))
        /**
         * The modification time on the server only has a precision of one second.
         * Messages of the same second are ordered by the time of the sending client,
         * which is correct for the messages of the same sender.
         */
        .sort((a, b) => {
            if (a.lastModified !== b.lastModified) {
                return a.lastModified - b.lastModified;
            }
            return a.time - b.time;
        });

    const contents = await runWithConcurrency(
        useFiles,
        file => readJsonFile<any>(webdavOptions, [SIGNALING_FOLDER_NAME, file.name])
    );

    const messages: { senderId: string; data: any; }[] = [];
    useFiles.forEach((file, index) => {
        const content = contents[index];
        if (content && content.content) {
            messages.push({
                senderId: file.senderId,
                data: content.content
            });
        }
    });

    /**
     * Do this afterwards so that reading
     * can be retried on errors without losing messages.
     */
    useFiles.forEach(file => processedMessageIds.add(file.messageId));

    return messages;
}

export async function cleanupOldSignalingMessages(
    webdavOptions: WebDAVOptionsWithDefaults,
    maxAgeMs: number = FILE_SIGNALING_DEFAULT_MAX_AGE_MS
): Promise<number> {
    const listing = await listFolder(webdavOptions, [SIGNALING_FOLDER_NAME]);
    const oldFiles = listing.entries.filter(
        entry => !entry.isFolder && listing.serverTime - entry.lastModified > maxAgeMs
    );
    await runWithConcurrency(
        oldFiles,
        file => deletePath(webdavOptions, [SIGNALING_FOLDER_NAME, file.name]).catch(() => false)
    );
    return oldFiles.length;
}
