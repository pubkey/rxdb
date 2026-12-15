import type { WithDeletedAndAttachments } from '../../types/index.d.ts';
import { lastOfArray } from '../utils/index.ts';
import { STATE_FILE_NAME } from './init.ts';
import type { WebDAVStateFileContent } from './upstream.ts';
import {
    DOCS_FOLDER_NAME,
    listFolder,
    readJsonFile,
    runWithConcurrency
} from './webdav-helper.ts';
import type {
    WebDAVCheckpointType,
    WebDAVFolderEntry,
    WebDAVOptionsWithDefaults
} from './webdav-types.ts';

/**
 * Listing the documents folder returns all files of the collection.
 * To not list the folder again for each pulled batch, the listing is
 * reused as long as the token of the state file has not changed.
 */
export type WebDAVListingCache = {
    token?: string;
    entries?: WebDAVFolderEntry[];
};

export async function listDocumentFiles(
    options: WebDAVOptionsWithDefaults,
    cache: WebDAVListingCache
): Promise<WebDAVFolderEntry[]> {
    const stateFile = await readJsonFile<WebDAVStateFileContent>(options, [STATE_FILE_NAME]);
    const token = stateFile && stateFile.content ? stateFile.content.token : undefined;
    if (cache.entries && cache.token === token) {
        return cache.entries;
    }
    const listing = await listFolder(options, [DOCS_FOLDER_NAME]);
    const entries = listing.entries
        .filter(entry => !entry.isFolder)
        .sort((a, b) => {
            if (a.lastModified !== b.lastModified) {
                return a.lastModified - b.lastModified;
            }
            return a.name < b.name ? -1 : 1;
        });
    cache.token = token;
    cache.entries = entries;
    return entries;
}

/**
 * Must run inside of a transaction.
 */
export async function fetchChanges<RxDocType>(
    options: WebDAVOptionsWithDefaults,
    cache: WebDAVListingCache,
    checkpoint: WebDAVCheckpointType | undefined,
    batchSize: number
): Promise<{
    checkpoint: WebDAVCheckpointType | undefined;
    documents: WithDeletedAndAttachments<RxDocType>[];
}> {
    const allFiles = await listDocumentFiles(options, cache);
    const files = allFiles
        .filter(file => {
            if (!checkpoint) {
                return true;
            }
            if (file.lastModified !== checkpoint.lastModified) {
                return file.lastModified > checkpoint.lastModified;
            }
            return !checkpoint.namesAtLastModified.includes(file.name);
        })
        .slice(0, batchSize);

    const contents = await runWithConcurrency(
        files,
        file => readJsonFile<WithDeletedAndAttachments<RxDocType>>(
            options,
            [DOCS_FOLDER_NAME, file.name]
        )
    );
    const documents: WithDeletedAndAttachments<RxDocType>[] = [];
    contents.forEach(file => {
        if (file && file.content) {
            documents.push(file.content);
        }
    });

    let newCheckpoint = checkpoint;
    const last = lastOfArray(files);
    if (last) {
        let namesAtLastModified = files
            .filter(file => file.lastModified === last.lastModified)
            .map(file => file.name);
        if (checkpoint && checkpoint.lastModified === last.lastModified) {
            namesAtLastModified = checkpoint.namesAtLastModified.concat(namesAtLastModified);
        }
        newCheckpoint = {
            lastModified: last.lastModified,
            namesAtLastModified
        };
    }

    return {
        checkpoint: newCheckpoint,
        documents
    };
}
