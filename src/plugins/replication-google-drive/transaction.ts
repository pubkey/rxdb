import type { GoogleDriveOptionsWithDefaults } from './google-drive-types.ts';
import {
    createEmptyFile,
    deleteIfEtagMatches,
    ensureFolderExists,
    fillFileIfEtagMatches,
    readJsonFileContent
} from './google-drive-helper.ts';
import { newRxError } from '../../rx-error.ts';
import { DriveStructure } from './init.ts';
import { ensureNotFalsy, now, promiseWait } from '../utils/index.ts';
import { processWalFile } from './upstream.ts';

export type DriveTransaction = {
    etag: string;
    /**
     * The createdAtClientTime of the marker this transaction wrote.
     * Carried so a refused commit clear can tell "the file still holds
     * my marker" (a stale stored etag; safe to retry with the current
     * etag) from "another writer replaced it" (a timeout steal or a
     * second tab/device; the commit must fail instead of clearing a
     * transaction this holder no longer owns).
     */
    createdAtClientTime: number;
};
export type TransactionFileContent = {
    createdAtClientTime: number;
};

export const TRANSACTION_FILE_NAME = 'transaction.json';
/**
 * Bounded commit-clear retries in commitTransaction when the file
 * still holds this transaction's own marker. Three covers successive
 * lagging reads without turning a genuinely refused clear into a long
 * stall; a marker replaced by another writer breaks out immediately.
 */
const COMMIT_CLEAR_ATTEMPTS = 3;
export const TRANSACTION_BLOCKED_FLAG = {
    retry: true
} as const;

/**
 * First local observation of each pending transaction file version,
 * keyed by file id plus its server modifiedDate. Only the hidden-Date
 * branch of isTransactionTimedOut() reads this (see below).
 */
const TRANSACTION_FILE_OBSERVED_AT = new Map<string, {
    modifiedDate: string;
    firstSeenLocalMs: number;
}>();

export async function startTransactionTryOnce(
    googleDriveOptions: GoogleDriveOptionsWithDefaults,
    init: DriveStructure,
): Promise<typeof TRANSACTION_BLOCKED_FLAG | DriveTransaction> {
    const txFileContent = await readJsonFileContent(
        googleDriveOptions,
        init.transactionFile.fileId
    );


    if (!isEmpty(txFileContent.content)) {
        // tx already existed -> retry
        return TRANSACTION_BLOCKED_FLAG;
    }


    const newTxContent: TransactionFileContent = {
        createdAtClientTime: now()
    };


    const writeResult = await fillFileIfEtagMatches<TransactionFileContent>(
        googleDriveOptions,
        init.transactionFile.fileId,
        txFileContent.etag,
        newTxContent
    );

    if (writeResult.status !== 200) {
        return TRANSACTION_BLOCKED_FLAG;
    }

    return {
        etag: writeResult.etag,
        createdAtClientTime: newTxContent.createdAtClientTime
    };
}

export async function startTransaction(
    googleDriveOptions: GoogleDriveOptionsWithDefaults,
    init: DriveStructure,
): Promise<DriveTransaction> {
    let current = await startTransactionTryOnce(
        googleDriveOptions,
        init
    );

    let attempts = 0;
    while ((current as any).retry) {
        /**
         * Wait a bit.
         * Exponential backoff: 100, 200, 400, 800, ...
         */

        const waitTime = Math.min(
            100 * 1000,
            100 * Math.pow(1.5, attempts)
        );
        await promiseWait(waitTime);

        /**
         * Check for timeout
         */
        const timeoutState = await isTransactionTimedOut(
            googleDriveOptions,
            init
        );
        if (timeoutState.expired) {
            await fillFileIfEtagMatches<TransactionFileContent>(
                googleDriveOptions,
                init.transactionFile.fileId,
                timeoutState.etag,
                undefined
            );
        }


        /**
         * Try to get the transaction again
         */
        current = await startTransactionTryOnce(
            googleDriveOptions,
            init
        );

        attempts = attempts + 1;
    }

    return current as DriveTransaction;
}

export async function isTransactionTimedOut(
    googleDriveOptions: GoogleDriveOptionsWithDefaults,
    init: DriveStructure,
) {
    /**
     * Use the v2 API so we can get both the modifiedDate and the ETag
     * in a single request. The v3 API no longer returns etag in the response
     * body, but the v2 API does return it via the ETag response header.
     */
    const request = await fetch(
        googleDriveOptions.apiEndpoint + '/drive/v2/files/' + init.transactionFile.fileId,
        {
            headers: {
                Authorization: 'Bearer ' + googleDriveOptions.authToken
            }
        }
    );
    const data = await request.json();

    // A browser hides the Date header unless the server exposes it. The
    // local clock must not be compared against the server-stamped
    // modifiedDate below: the two are different clocks, so any skew
    // between them reads directly as transaction age and a contending
    // client steals a just-acquired transaction as "timed out", which
    // the holder then fails at commit. Without a server Date, expiry
    // instead requires this same modifiedDate to have been observed
    // unchanged for a full timeout of local elapsed time - a duration
    // both clocks agree on - so a live holder is never stolen on the
    // first check, while a crashed holder stamp still expires, just
    // one timeout later than the server-clock path would.
    const dateHeader = request.headers.get('date');
    const parsedHeaderTime = dateHeader ? Date.parse(dateHeader) : NaN;
    const hasServerTime = Number.isFinite(parsedHeaderTime);
    let serverTime = hasServerTime ? parsedHeaderTime : Date.now();

    // v2 uses modifiedDate instead of modifiedTime
    const transactionCreation = Date.parse(ensureNotFalsy(data.modifiedDate, 'tx time'));

    /**
     * By definition the HTTP Date header
     * only has seconds precision so if
     * the serverTime is "impossible", set it
     * to the transaction creation time.
     */
    if (serverTime < transactionCreation) {
        serverTime = transactionCreation;
    }

    let transactionAge = serverTime - transactionCreation;
    let timeLeft = googleDriveOptions.transactionTimeout - transactionAge;
    let expired = timeLeft <= 0;
    if (hasServerTime) {
        TRANSACTION_FILE_OBSERVED_AT.delete(init.transactionFile.fileId);
    } else {
        const observed = TRANSACTION_FILE_OBSERVED_AT.get(init.transactionFile.fileId);
        const localNow = Date.now();
        if (!observed || observed.modifiedDate !== data.modifiedDate) {
            TRANSACTION_FILE_OBSERVED_AT.set(init.transactionFile.fileId, {
                modifiedDate: data.modifiedDate,
                firstSeenLocalMs: localNow
            });
            expired = false;
            timeLeft = googleDriveOptions.transactionTimeout;
        } else {
            const locallyObservedMs = localNow - observed.firstSeenLocalMs;
            expired = locallyObservedMs >= googleDriveOptions.transactionTimeout;
            timeLeft = googleDriveOptions.transactionTimeout - locallyObservedMs;
        }
        transactionAge = googleDriveOptions.transactionTimeout - timeLeft;
    }

    return {
        timeLeft,
        transactionAge,
        expired,
        // The ETag header can likewise be hidden from a browser; the
        // v2 File body parsed above carries the same value.
        etag: ensureNotFalsy(request.headers.get('ETag') ?? data.etag, 'etag')
    }
}

export async function commitTransaction(
    googleDriveOptions: GoogleDriveOptionsWithDefaults,
    init: DriveStructure,
    transactionInput: DriveTransaction | typeof TRANSACTION_BLOCKED_FLAG
) {
    if ((transactionInput as typeof TRANSACTION_BLOCKED_FLAG).retry) {
        throw newRxError('GDR11', {
            args: {
                transaction: transactionInput
            }
        });
    }

    const transaction: DriveTransaction = transactionInput as any;
    let etag = transaction.etag;
    let writeResult = await fillFileIfEtagMatches<TransactionFileContent>(
        googleDriveOptions,
        init.transactionFile.fileId,
        etag,
        undefined
    );
    /**
     * A refused clear (non-200, e.g. 412) has two shapes. If the file
     * still holds this transaction's own marker, the stored etag was
     * stale (a lagging post-write read at acquire) and nobody else owns
     * the transaction, so retry the clear with the file's current etag.
     * If the marker is gone or another writer's, a timeout steal or a
     * second writer owns the file now: fail as before instead of
     * clearing their transaction. Bounded retries cover successive
     * lagging reads; each retry re-checks the marker before clearing.
     */
    for (let attempt = 0; attempt < COMMIT_CLEAR_ATTEMPTS && writeResult.status !== 200; attempt++) {
        const current = await readJsonFileContent<TransactionFileContent>(
            googleDriveOptions,
            init.transactionFile.fileId
        );
        if (current.content?.createdAtClientTime !== transaction.createdAtClientTime) {
            break;
        }
        etag = current.etag;
        writeResult = await fillFileIfEtagMatches<TransactionFileContent>(
            googleDriveOptions,
            init.transactionFile.fileId,
            etag,
            undefined
        );
    }
    if (writeResult.status !== 200) {
        throw newRxError('GDR11', {
            args: {
                status: writeResult.status,
                etag: writeResult.etag
            }
        });
    }
}



function isEmpty(value: any) {
    if (value === undefined || value === null) return true;

    if (typeof value === "string") {
        return value.length === 0;
    }

    if (typeof value === "object" && !Array.isArray(value)) {
        return Object.keys(value).length === 0;
    }
    return false;
}


export async function runInTransaction<T>(
    googleDriveOptions: GoogleDriveOptionsWithDefaults,
    init: DriveStructure,
    primaryPath: string,
    fn: () => Promise<T>,
    runAfter?: () => any
): Promise<T> {
    const transaction = await startTransaction(googleDriveOptions, init);
    let result: T;
    try {
        await processWalFile(
            googleDriveOptions,
            init,
            primaryPath
        );
        result = await fn();
    } finally {
        await commitTransaction(googleDriveOptions, init, transaction);
    }
    if (runAfter) {
        await runAfter();
    }
    return result;
}
