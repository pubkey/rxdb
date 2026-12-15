import { newRxError } from '../../rx-error.ts';
import { promiseWait, randomToken } from '../utils/index.ts';
import { processWalFile } from './upstream.ts';
import {
    deletePath,
    listFolder,
    LOCKS_FOLDER_NAME,
    writeJsonFile
} from './webdav-helper.ts';
import type { WebDAVOptionsWithDefaults } from './webdav-types.ts';

export type WebDAVLock = {
    /**
     * Name of the lock file of this client.
     */
    fileName: string;
};

const MAX_LOCK_WAIT_TIME = 2000;

/**
 * Lists the lock files of other clients.
 * Lock files that are older than the transactionTimeout
 * belong to crashed clients and are deleted.
 * Both times come from the server so the clock of the client does not matter.
 */
async function readForeignLocks(
    options: WebDAVOptionsWithDefaults,
    ownFileName?: string
): Promise<{
    ownFileListed: boolean;
    foreignLocks: number;
}> {
    const listing = await listFolder(options, [LOCKS_FOLDER_NAME]);
    const files = listing.entries.filter(entry => !entry.isFolder);
    const others = files.filter(entry => entry.name !== ownFileName);
    const timedOut = others.filter(
        entry => (listing.serverTime - entry.lastModified) > options.transactionTimeout
    );
    await Promise.all(
        timedOut.map(entry => deletePath(options, [LOCKS_FOLDER_NAME, entry.name]))
    );
    return {
        ownFileListed: files.length !== others.length,
        foreignLocks: others.length - timedOut.length
    };
}

/**
 * The lock does not need any atomic operation of the server.
 * A client writes its own, uniquely named lock file and then lists the folder.
 * It only holds the lock when it sees no lock file of another client.
 * From two clients that try at the same time, at least one
 * sees the file of the other one, because each client lists
 * the folder after its own file was written.
 * @returns undefined when another client holds or requests the lock
 */
export async function startTransactionTryOnce(
    options: WebDAVOptionsWithDefaults
): Promise<WebDAVLock | undefined> {
    const fileName = randomToken(16) + '.json';
    const path = [LOCKS_FOLDER_NAME, fileName];
    await writeJsonFile(options, path, {});
    let state: Awaited<ReturnType<typeof readForeignLocks>>;
    try {
        state = await readForeignLocks(options, fileName);
    } catch (err) {
        await deletePath(options, path).catch(() => { });
        throw err;
    }
    if (state.ownFileListed && state.foreignLocks === 0) {
        return { fileName };
    }
    await deletePath(options, path);
    return undefined;
}

/**
 * Some servers answer a folder listing with an error when
 * another client deletes a file of that folder at the same time.
 * Such an attempt counts as blocked and is retried.
 */
const MAX_FAILED_LOCK_ATTEMPTS = 5;

export async function startTransaction(
    options: WebDAVOptionsWithDefaults
): Promise<WebDAVLock> {
    let attempts = 0;
    let failedAttempts = 0;
    while (true) {
        if (attempts > 0) {
            /**
             * The random factor ensures that clients which
             * blocked each other do not retry at the same time again.
             */
            const waitTime = Math.min(
                MAX_LOCK_WAIT_TIME,
                100 * Math.pow(1.5, attempts)
            ) * (0.5 + Math.random());
            await promiseWait(waitTime);
        }
        attempts = attempts + 1;
        try {
            /**
             * A waiting client first checks with a single request
             * if the lock is free before it writes its own lock file.
             */
            if (attempts > 1) {
                const state = await readForeignLocks(options);
                if (state.foreignLocks > 0) {
                    continue;
                }
            }
            const lock = await startTransactionTryOnce(options);
            if (lock) {
                return lock;
            }
        } catch (err) {
            failedAttempts = failedAttempts + 1;
            if (failedAttempts >= MAX_FAILED_LOCK_ATTEMPTS) {
                throw err;
            }
        }
    }
}

export async function commitTransaction(
    options: WebDAVOptionsWithDefaults,
    lock: WebDAVLock
) {
    const deleted = await deletePath(options, [LOCKS_FOLDER_NAME, lock.fileName]);
    if (!deleted) {
        /**
         * Another client has removed the lock file because
         * this transaction took longer than the transactionTimeout.
         */
        throw newRxError('WDV6', {
            args: {
                fileName: lock.fileName
            }
        });
    }
}

export async function runInTransaction<T>(
    options: WebDAVOptionsWithDefaults,
    fn: () => Promise<T>
): Promise<T> {
    const lock = await startTransaction(options);
    let result: T;
    try {
        await processWalFile(options);
        result = await fn();
    } finally {
        await commitTransaction(options, lock);
    }
    return result;
}
