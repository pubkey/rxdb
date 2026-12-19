import type { WithDeletedAndAttachments } from '../../types/index.d.ts';
import { lastOfArray } from '../utils/index.ts';
import { STATE_FILE_NAME } from './init.ts';
import { readChangeLog } from './upstream.ts';
import type { WebDAVStateFileContent } from './upstream.ts';
import {
    docFileName,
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
    /**
     * Token of the state file at the last pull.
     */
    token?: string;
    entries?: WebDAVFolderEntry[];
    /**
     * Sequence number of the change log when the listing was made.
     */
    seq?: number;
    /**
     * Sequence number of the change log up to
     * which this instance has pulled all changes.
     */
    pulledSeq?: number;
};

type WebDAVChanges<RxDocType> = {
    checkpoint: WebDAVCheckpointType | undefined;
    documents: WithDeletedAndAttachments<RxDocType>[];
};

export async function readStateFile(
    options: WebDAVOptionsWithDefaults
): Promise<Partial<WebDAVStateFileContent>> {
    const stateFile = await readJsonFile<WebDAVStateFileContent>(options, [STATE_FILE_NAME]);
    return stateFile && stateFile.content ? stateFile.content : {};
}

async function readDocuments<RxDocType>(
    options: WebDAVOptionsWithDefaults,
    fileNames: string[]
): Promise<WithDeletedAndAttachments<RxDocType>[]> {
    const contents = await runWithConcurrency(
        fileNames,
        fileName => readJsonFile<WithDeletedAndAttachments<RxDocType>>(
            options,
            [DOCS_FOLDER_NAME, fileName]
        )
    );
    const documents: WithDeletedAndAttachments<RxDocType>[] = [];
    contents.forEach(file => {
        if (file && file.content) {
            documents.push(file.content);
        }
    });
    return documents;
}

export async function listDocumentFiles(
    options: WebDAVOptionsWithDefaults,
    cache: WebDAVListingCache,
    state: Partial<WebDAVStateFileContent>
): Promise<WebDAVFolderEntry[]> {
    if (cache.entries && cache.token === state.token) {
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
    cache.token = state.token;
    cache.entries = entries;
    cache.seq = state.seq ? state.seq : 0;
    return entries;
}

/**
 * Pulls by reading the change log.
 * @returns undefined when the change log does not reach
 * back to the sequence number of the checkpoint
 */
async function fetchChangesFromChangeLog<RxDocType>(
    options: WebDAVOptionsWithDefaults,
    cache: WebDAVListingCache,
    checkpoint: WebDAVCheckpointType & { seq: number; },
    batchSize: number
): Promise<WebDAVChanges<RxDocType> | undefined> {
    const changeLog = await readChangeLog(options);
    if (checkpoint.seq < changeLog.oldestSeq) {
        return undefined;
    }
    const newChanges = changeLog.changes.filter(change => change[1] > checkpoint.seq);
    const changes = newChanges.slice(0, batchSize);
    if (changes.length === newChanges.length) {
        cache.pulledSeq = changeLog.seq;
    }
    const last = lastOfArray(changes);
    if (!last) {
        return {
            checkpoint,
            documents: []
        };
    }
    const documents = await readDocuments<RxDocType>(
        options,
        changes.map(change => docFileName(change[0]))
    );
    return {
        checkpoint: {
            lastModified: checkpoint.lastModified,
            namesAtLastModified: checkpoint.namesAtLastModified,
            seq: last[1]
        },
        documents
    };
}

/**
 * Pulls by listing the documents folder and
 * comparing the modification times of the files.
 */
async function fetchChangesFromListing<RxDocType>(
    options: WebDAVOptionsWithDefaults,
    cache: WebDAVListingCache,
    state: Partial<WebDAVStateFileContent>,
    checkpoint: WebDAVCheckpointType | undefined,
    batchSize: number
): Promise<WebDAVChanges<RxDocType>> {
    const allFiles = await listDocumentFiles(options, cache, state);
    const newFiles = allFiles.filter(file => {
        if (!checkpoint) {
            return true;
        }
        if (file.lastModified !== checkpoint.lastModified) {
            return file.lastModified > checkpoint.lastModified;
        }
        return !checkpoint.namesAtLastModified.includes(file.name);
    });
    const files = newFiles.slice(0, batchSize);
    const documents = await readDocuments<RxDocType>(options, files.map(file => file.name));

    const last = lastOfArray(files);
    if (!last) {
        cache.pulledSeq = cache.seq;
        return {
            checkpoint,
            documents
        };
    }
    let namesAtLastModified = files
        .filter(file => file.lastModified === last.lastModified)
        .map(file => file.name);
    if (checkpoint && checkpoint.lastModified === last.lastModified) {
        namesAtLastModified = checkpoint.namesAtLastModified.concat(namesAtLastModified);
    }
    const newCheckpoint: WebDAVCheckpointType = {
        lastModified: last.lastModified,
        namesAtLastModified
    };
    if (files.length === newFiles.length) {
        /**
         * The listing is iterated completely,
         * so the next pull can continue from the change log.
         */
        newCheckpoint.seq = cache.seq;
        cache.pulledSeq = cache.seq;
    }
    return {
        checkpoint: newCheckpoint,
        documents
    };
}

/**
 * Must run inside of a transaction.
 */
export async function fetchChanges<RxDocType>(
    options: WebDAVOptionsWithDefaults,
    cache: WebDAVListingCache,
    checkpoint: WebDAVCheckpointType | undefined,
    batchSize: number
): Promise<WebDAVChanges<RxDocType>> {
    if (checkpoint && typeof checkpoint.seq === 'number') {
        const result = await fetchChangesFromChangeLog<RxDocType>(
            options,
            cache,
            checkpoint as WebDAVCheckpointType & { seq: number; },
            batchSize
        );
        if (result) {
            return result;
        }
    }
    const state = await readStateFile(options);
    return fetchChangesFromListing(
        options,
        cache,
        state,
        checkpoint
            ? { lastModified: checkpoint.lastModified, namesAtLastModified: checkpoint.namesAtLastModified }
            : undefined,
        batchSize
    );
}
