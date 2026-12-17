import type { OneDriveState } from './microsoft-onedrive-types.ts';
import {
    fillFileIfEtagMatches,
    readJsonFileContent,
    getDriveBaseUrl
} from './microsoft-onedrive-helper.ts';
import { newRxError } from '../../rx-error.ts';
import { DriveStructure } from './init.ts';
import { ensureNotFalsy, now, promiseWait } from '../utils/index.ts';
import { processWalFile } from './upstream.ts';

export type DriveTransaction = {
    etag: string;
};
export type TransactionFileContent = {
    createdAtClientTime: number;
};

export const TRANSACTION_FILE_NAME = 'transaction.json';
export const TRANSACTION_BLOCKED_FLAG = {
    retry: true
} as const;

/**
 * First local observation of each pending transaction file version,
 * keyed by file id plus its server lastModifiedDateTime. Only the
 * hidden-Date branch of isTransactionTimedOut() reads this (see below).
 */
const TRANSACTION_FILE_OBSERVED_AT = new Map<string, {
    modifiedDate: string;
    firstSeenLocalMs: number;
}>();

export async function startTransactionTryOnce(
    oneDriveState: OneDriveState,
    init: DriveStructure,
): Promise<typeof TRANSACTION_BLOCKED_FLAG | DriveTransaction> {
    const txFileContent = await readJsonFileContent(
        oneDriveState,
        init.transactionFile.fileId
    );

    const content = txFileContent.content;

    if (!isEmpty(content)) {
        // tx already existed -> retry
        return TRANSACTION_BLOCKED_FLAG;
    }


    const newTxContent: TransactionFileContent = {
        createdAtClientTime: now()
    };

    const writeResult = await fillFileIfEtagMatches<TransactionFileContent>(
        oneDriveState,
        init.transactionFile.fileId,
        txFileContent.etag,
        newTxContent
    );

    if (writeResult.status !== 200 && writeResult.status !== 201) {
        return TRANSACTION_BLOCKED_FLAG;
    }

    return {
        etag: writeResult.etag
    };
}

export async function startTransaction(
    oneDriveState: OneDriveState,
    init: DriveStructure,
): Promise<DriveTransaction> {
    let current = await startTransactionTryOnce(
        oneDriveState,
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
            oneDriveState,
            init
        );
        if (timeoutState.expired) {
            await fillFileIfEtagMatches<TransactionFileContent>(
                oneDriveState,
                init.transactionFile.fileId,
                timeoutState.etag,
                undefined
            );
        }

        /**
         * Try to get the transaction again
         */
        current = await startTransactionTryOnce(
            oneDriveState,
            init
        );

        attempts = attempts + 1;
    }

    return current as DriveTransaction;
}

export async function isTransactionTimedOut(
    oneDriveState: OneDriveState,
    init: DriveStructure,
) {
    const baseUrl = getDriveBaseUrl(oneDriveState);
    const request = await fetch(
        `${baseUrl}/items/${init.transactionFile.fileId}?$select=lastModifiedDateTime,eTag`,
        {
            headers: {
                Authorization: 'Bearer ' + oneDriveState.authToken
            }
        }
    );
    const data = await request.json();

    // A browser hides the Date header unless the server exposes it. The
    // local clock must not be compared against the server-stamped
    // lastModifiedDateTime below (different clocks; any skew reads as
    // transaction age and steals a live lock). Without a server Date,
    // expiry instead requires this same stamp to have been observed
    // unchanged for a full timeout of local elapsed time, so a live
    // holder is never stolen on the first check, while a crashed
    // holder stamp still expires, one timeout later than the
    // server-clock path would.
    const dateHeader = request.headers.get('date');
    const parsedHeaderTime = dateHeader ? Date.parse(dateHeader) : NaN;
    const hasServerTime = Number.isFinite(parsedHeaderTime);
    let serverTime = hasServerTime ? parsedHeaderTime : Date.now();

    const transactionCreation = Date.parse(ensureNotFalsy(data.lastModifiedDateTime, 'tx time'));

    /**
     * By definition the HTTP Date header
     * only has seconds precision so if
     * the serverTime is "impossible", set it
     * to the transaction creation time.
     */
    if (serverTime < transactionCreation) {
        serverTime = transactionCreation;
    }

    const transactionTimeout = oneDriveState.transactionTimeout || 10000;
    let transactionAge = serverTime - transactionCreation;
    let timeLeft = transactionTimeout - transactionAge;
    let expired = timeLeft <= 0;
    if (hasServerTime) {
        TRANSACTION_FILE_OBSERVED_AT.delete(init.transactionFile.fileId);
    } else {
        const observed = TRANSACTION_FILE_OBSERVED_AT.get(init.transactionFile.fileId);
        const localNow = Date.now();
        if (!observed || observed.modifiedDate !== data.lastModifiedDateTime) {
            TRANSACTION_FILE_OBSERVED_AT.set(init.transactionFile.fileId, {
                modifiedDate: data.lastModifiedDateTime,
                firstSeenLocalMs: localNow
            });
            expired = false;
            timeLeft = transactionTimeout;
        } else {
            const locallyObservedMs = localNow - observed.firstSeenLocalMs;
            expired = locallyObservedMs >= transactionTimeout;
            timeLeft = transactionTimeout - locallyObservedMs;
        }
        transactionAge = transactionTimeout - timeLeft;
    }

    return {
        timeLeft,
        transactionAge,
        expired,
        etag: ensureNotFalsy(data.eTag, 'etag')
    }
}

export async function commitTransaction(
    oneDriveState: OneDriveState,
    init: DriveStructure,
    transactionInput: DriveTransaction | typeof TRANSACTION_BLOCKED_FLAG
) {
    if ((transactionInput as typeof TRANSACTION_BLOCKED_FLAG).retry) {
        throw newRxError('ODR11', {
            args: {
                transaction: transactionInput
            }
        });
    }

    const transaction: DriveTransaction = transactionInput as any;
    const writeResult = await fillFileIfEtagMatches<TransactionFileContent>(
        oneDriveState,
        init.transactionFile.fileId,
        transaction.etag,
        undefined
    );
    if (writeResult.status !== 200 && writeResult.status !== 201) {
        throw newRxError('ODR11', {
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
        if (value.type === 'Buffer' && Array.isArray(value.data) && value.data.length === 0) {
            return true;
        }
        return Object.keys(value).length === 0;
    }
    return false;
}


export async function runInTransaction<T>(
    oneDriveState: OneDriveState,
    init: DriveStructure,
    primaryPath: string,
    fn: () => Promise<T>,
    runAfter?: () => any
): Promise<T> {
    const transaction = await startTransaction(oneDriveState, init);
    let result: T;
    try {
        await processWalFile(
            oneDriveState,
            init,
            primaryPath
        );
        result = await fn();
    } finally {
        await commitTransaction(oneDriveState, init, transaction);
    }
    if (runAfter) {
        await runAfter();
    }
    return result;
}
