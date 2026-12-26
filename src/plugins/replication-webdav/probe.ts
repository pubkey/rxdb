import { newRxError } from '../../rx-error.ts';
import { randomToken } from '../utils/index.ts';
import {
    deletePath,
    ensureFolderExists,
    listFolder,
    readJsonFile,
    writeJsonFile
} from './webdav-helper.ts';
import type { WebDAVOptionsWithDefaults } from './webdav-types.ts';

export const PROBE_FOLDER_PREFIX = 'probe-';

/**
 * Checks the behavior of the server that the replication
 * depends on and that would otherwise fail silently.
 */
export async function probeWebDAVServer(
    options: WebDAVOptionsWithDefaults
): Promise<void> {
    const folder = PROBE_FOLDER_PREFIX + randomToken(10);
    await ensureFolderExists(options, [folder]);
    try {
        const fileName = 'probe.json';
        const content = { probe: randomToken(10) };
        await writeJsonFile(options, [folder, fileName], content);

        /**
         * The lock depends on listings that
         * contain a file directly after it was written.
         */
        const listing = await listFolder(options, [folder]);
        const entry = listing.entries.find(e => e.name === fileName);
        if (!entry) {
            throw newRxError('WDV2', {
                url: options.url
            });
        }

        const file = await readJsonFile<any>(options, [folder, fileName]);
        if (
            !entry.lastModified ||
            !listing.serverTime ||
            !file ||
            !file.lastModified ||
            !file.serverTime
        ) {
            throw newRxError('WDV4', {
                url: options.url
            });
        }

        /**
         * On a case-insensitive server, two documents with ids that
         * only differ in the letter case would overwrite each other.
         */
        const upperCaseFile = await readJsonFile<any>(options, [folder, fileName.toUpperCase()]);
        if (upperCaseFile) {
            throw newRxError('WDV3', {
                url: options.url
            });
        }

        /**
         * Encoded document ids contain percent signs.
         */
        const percentFileName = 'a%2Fb.json';
        await writeJsonFile(options, [folder, percentFileName], content);
        const percentFile = await readJsonFile<any>(options, [folder, percentFileName]);
        const percentListing = await listFolder(options, [folder]);
        if (
            !percentFile ||
            !percentFile.content ||
            percentFile.content.probe !== content.probe ||
            !percentListing.entries.find(e => e.name === percentFileName)
        ) {
            throw newRxError('WDV2', {
                url: options.url,
                args: {
                    fileName: percentFileName
                }
            });
        }
    } finally {
        await deletePath(options, [folder]).catch(() => { });
    }
}
