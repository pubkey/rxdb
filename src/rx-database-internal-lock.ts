import { Observable, filter, firstValueFrom, from, merge, timer } from 'rxjs';
import type {
    InternalStoreDocType,
    RxDatabase,
    RxDocumentData
} from './types/index.d.ts';
import {
    getDefaultRevision,
    getDefaultRxDocumentMeta,
    now,
    randomToken
} from './plugins/utils/index.ts';
import { getPrimaryKeyOfInternalDocument } from './rx-database-internal-store.ts';
import { getSingleDocument, writeSingle } from './rx-storage-helper.ts';
import { isBulkWriteConflictError } from './rx-error.ts';

/**
 * A lock that is shared between all instances (browser tabs)
 * of the same database. It is used for tasks that must never run
 * in parallel on multiple instances, like the cleanup or the schema migration.
 * The instance that holds the lock stores a lock document in the internal store
 * of the database. The other instances see the lock document
 * and wait until it is released.
 */
export type RxInternalLockDocument = InternalStoreDocType<{
    /**
     * Random id of the lock holder.
     * Empty string when the lock is not held.
     */
    holder: string;
    /**
     * Unix time in milliseconds when the holder
     * has written the lock document the last time.
     */
    time: number;
    /**
     * True when the holder also holds a lock of the Web Locks API
     * with the name from getWebLockName() for as long as it holds this lock.
     */
    webLock: boolean;
}>;

/**
 * The holder rewrites the lock document on each heartbeatInterval.
 * When the lock document was not written for longer than the timeout,
 * the holder is likely frozen or crashed and another instance takes over the lock.
 */
export type RxInternalLockTiming = {
    timeout: number;
    heartbeatInterval: number;
};

export type RxInternalLock = {
    /**
     * True when another instance has taken over the lock
     * because this instance did not write the lock document in time,
     * or when the lock document could not be written,
     * for example because the database is closed.
     */
    isLost: () => boolean;
    release: () => Promise<void>;
};

export const INTERNAL_LOCK_CONTEXT = 'OTHER';

export function getInternalLockDocumentId(key: string): string {
    return getPrimaryKeyOfInternalDocument(key, INTERNAL_LOCK_CONTEXT);
}

/**
 * In browsers, the holder of the lock also holds a lock of the Web Locks API.
 * The browser releases that lock when the tab of the holder is closed or reloaded,
 * so the waiting instances do not have to wait for the timeout then.
 * Other runtimes are skipped because their Web Locks are not shared
 * between the processes that can share a database.
 */
function getWebLocks(): LockManager | undefined {
    if (
        typeof self !== 'undefined' &&
        typeof navigator !== 'undefined' &&
        navigator.locks
    ) {
        return navigator.locks;
    }
}
function getWebLockName(holder: string): string {
    return 'rxdb-internal-lock|' + holder;
}

/**
 * Waits until the lock with the given key is free and takes it.
 * Returns undefined when isStopped() returns true before the lock was taken.
 * @param stop$ must emit when isStopped() changes to true, to end the waiting.
 */
export async function acquireInternalLock(
    database: RxDatabase,
    key: string,
    timing: RxInternalLockTiming,
    stop$: Observable<any>,
    isStopped: () => boolean
): Promise<RxInternalLock | undefined> {
    const internalStore = database.internalStore;
    const documentId = getInternalLockDocumentId(key);
    const holder = randomToken(10);
    const webLocks = getWebLocks();

    /**
     * The Web Lock must be held before the lock document is written,
     * otherwise another instance could see the lock document
     * and assume that the holder is gone.
     */
    let releaseWebLock: () => void = () => { };
    if (webLocks) {
        await new Promise<void>(granted => {
            webLocks.request(
                getWebLockName(holder),
                () => {
                    granted();
                    return new Promise<void>(res => releaseWebLock = res);
                }
            );
        });
    }

    const write = (
        previous: RxDocumentData<RxInternalLockDocument> | undefined,
        newHolder: string
    ) => {
        const document: RxDocumentData<RxInternalLockDocument> = Object.assign(
            {},
            previous ? previous : {
                id: documentId,
                context: INTERNAL_LOCK_CONTEXT,
                key,
                _deleted: false,
                _meta: getDefaultRxDocumentMeta(),
                _rev: getDefaultRevision(),
                _attachments: {}
            },
            {
                data: {
                    holder: newHolder,
                    time: now(),
                    webLock: !!webLocks
                }
            }
        );
        return writeSingle<RxInternalLockDocument>(
            internalStore,
            { previous, document },
            'rx-internal-lock'
        );
    };

    let lockDoc: RxDocumentData<RxInternalLockDocument> | undefined;
    /**
     * Holder that is known to be gone
     * because its Web Lock has been released.
     */
    let goneHolder = '';
    try {
        while (!lockDoc) {
            if (isStopped()) {
                return;
            }
            const previous = await getSingleDocument<RxInternalLockDocument>(
                internalStore,
                documentId
            );
            const currentHolder = previous ? previous.data.holder : '';
            const waitTime = previous && currentHolder && currentHolder !== goneHolder ?
                previous.data.time + timing.timeout - now() :
                0;
            if (previous && waitTime > 0) {
                const wakeUps: Observable<any>[] = [
                    internalStore.changeStream().pipe(
                        filter(eventBulk => eventBulk.events.some(
                            ev => ev.documentId === documentId
                        ))
                    ),
                    timer(waitTime),
                    stop$
                ];
                const abortController = new AbortController();
                if (webLocks && previous.data.webLock) {
                    wakeUps.push(from(
                        webLocks.request(
                            getWebLockName(currentHolder),
                            { signal: abortController.signal },
                            () => {
                                goneHolder = currentHolder;
                            }
                        ).catch(() => { })
                    ));
                }
                await firstValueFrom(merge(...wakeUps), { defaultValue: undefined });
                abortController.abort();
                continue;
            }
            try {
                lockDoc = await write(previous, holder);
            } catch (err: any) {
                // another instance has taken the lock at the same time
                if (!isBulkWriteConflictError(err)) {
                    throw err;
                }
            }
        }
    } finally {
        if (!lockDoc) {
            releaseWebLock();
        }
    }

    /**
     * All writes of the holder to the lock document run in this queue.
     * A failed write means that the database is closed
     * or that another instance has taken over the lock.
     */
    let lost = false;
    let writeQueue: Promise<any> = Promise.resolve();
    const writeLockDoc = (newHolder: string) => {
        writeQueue = writeQueue.then(async () => {
            if (lost) {
                return;
            }
            try {
                lockDoc = await write(lockDoc, newHolder);
            } catch (err) {
                lost = true;
            }
        });
        return writeQueue;
    };
    const heartbeat = setInterval(
        () => writeLockDoc(holder),
        timing.heartbeatInterval
    );
    let released = false;
    return {
        isLost: () => lost,
        release: async () => {
            if (released) {
                return;
            }
            released = true;
            clearInterval(heartbeat);
            await writeLockDoc('');
            releaseWebLock();
        }
    };
}
