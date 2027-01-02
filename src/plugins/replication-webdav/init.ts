import { newRxError } from '../../rx-error.ts';
import { randomToken } from '../utils/index.ts';
import { PROBE_FOLDER_PREFIX, probeWebDAVServer } from './probe.ts';
import { runInTransaction } from './transaction.ts';
import {
    ATTACHMENTS_FOLDER_NAME,
    DOCS_FOLDER_NAME,
    ensureFolderExists,
    listFolder,
    LOCKS_FOLDER_NAME,
    readJsonFile,
    SIGNALING_FOLDER_NAME,
    writeJsonFile
} from './webdav-helper.ts';
import type { WebDAVOptionsWithDefaults } from './webdav-types.ts';

export const RXDB_JSON_FILE_NAME = 'rxdb.json';
export const WAL_FILE_NAME = 'rxdb-wal.json';
export const STATE_FILE_NAME = 'state.json';
export const CHANGES_FILE_NAME = 'changes.json';

export type WebDAVStructure = {
    replicationIdentifier: string;
};

type RxDBJsonContent = {
    replicationIdentifier: string;
};

export async function initWebDAVStructure(
    options: WebDAVOptionsWithDefaults
): Promise<WebDAVStructure> {
    await ensureFolderExists(options, []);

    /**
     * The folder must either be empty
     * or already be used as a RxDB WebDAV sync target.
     */
    const rootContent = await listFolder(options, []);
    const hasRxDBJson = rootContent.entries.some(entry => entry.name === RXDB_JSON_FILE_NAME);
    const knownNames = [
        RXDB_JSON_FILE_NAME,
        WAL_FILE_NAME,
        STATE_FILE_NAME,
        CHANGES_FILE_NAME,
        LOCKS_FOLDER_NAME,
        DOCS_FOLDER_NAME,
        ATTACHMENTS_FOLDER_NAME,
        SIGNALING_FOLDER_NAME
    ];
    const hasOther = rootContent.entries.some(
        entry => !knownNames.includes(entry.name) && !entry.name.startsWith(PROBE_FOLDER_PREFIX)
    );
    if (hasOther && !hasRxDBJson) {
        throw newRxError('WDV1', {
            folderPath: options.folderPath
        });
    }

    if (hasRxDBJson) {
        const rxdbJson = await readJsonFile<RxDBJsonContent>(options, [RXDB_JSON_FILE_NAME]);
        if (rxdbJson && rxdbJson.content) {
            return {
                replicationIdentifier: rxdbJson.content.replicationIdentifier
            };
        }
    }

    /**
     * The server only has to be probed by the first client that
     * uses the folder. All later clients talk to the same server.
     */
    await probeWebDAVServer(options);

    await Promise.all([
        ensureFolderExists(options, [LOCKS_FOLDER_NAME]),
        ensureFolderExists(options, [DOCS_FOLDER_NAME]),
        ensureFolderExists(options, [ATTACHMENTS_FOLDER_NAME]),
        ensureFolderExists(options, [SIGNALING_FOLDER_NAME])
    ]);

    return runInTransaction(options, async () => {
        const existing = await readJsonFile<RxDBJsonContent>(options, [RXDB_JSON_FILE_NAME]);
        if (existing && existing.content) {
            return {
                replicationIdentifier: existing.content.replicationIdentifier
            };
        }
        const content: RxDBJsonContent = {
            replicationIdentifier: randomToken(10)
        };
        await writeJsonFile(options, [RXDB_JSON_FILE_NAME], content);
        return content;
    });
}
