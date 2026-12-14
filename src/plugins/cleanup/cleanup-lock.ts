import { filter, firstValueFrom, merge, timer } from 'rxjs';
import type {
    InternalStoreDocType,
    RxCollection,
    RxDocumentData
} from '../../types/index.d.ts';
import {
    getDefaultRevision,
    getDefaultRxDocumentMeta,
    now,
    randomToken
} from '../../plugins/utils/index.ts';
import { getPrimaryKeyOfInternalDocument } from '../../rx-database-internal-store.ts';
import { getSingleDocument, writeSingle } from '../../rx-storage-helper.ts';
import { isBulkWriteConflictError } from '../../rx-error.ts';

/**
 * In multiInstance mode, a cleanup must not run in parallel
 * to the cleanup of another instance (browser tab),
 * no matter if it was started manually or by the cleanup policy.
 * To ensure this, an instance stores a lock document in the internal store
 * of the database before it runs a cleanup step.
 * The other instances see the lock document and wait until it is released.
 */
export type RxCleanupLockDocument = InternalStoreDocType<{
    /**
     * Random id of the cleanup step that holds the lock.
     * Empty string when the lock is not held.
     */
    holder: string;
    /**
     * Unix time in milliseconds when the holder
     * has written the lock document the last time.
     */
    time: number;
}>;

const CLEANUP_LOCK_KEY = 'rx-cleanup-lock';
const CLEANUP_LOCK_CONTEXT = 'OTHER';
export const CLEANUP_LOCK_DOCUMENT_ID = getPrimaryKeyOfInternalDocument(
    CLEANUP_LOCK_KEY,
    CLEANUP_LOCK_CONTEXT
);

/**
 * The holder of the lock rewrites the lock document on each heartbeatInterval.
 * When the lock document was not written for longer than the timeout,
 * the holder is likely closed, frozen or crashed
 * and another instance takes over the lock.
 * Timers of browser tabs in the background can be throttled
 * to run only once per minute, so the timeout must be longer than that.
 */
export const CLEANUP_LOCK_TIMING = {
    timeout: 2 * 60 * 1000,
    heartbeatInterval: 5 * 1000
};

/**
 * Runs the given cleanup step while holding the cleanup lock of the database.
 * The lock is released when the collection is closed because
 * a step that runs on a closed collection might never settle
 * and must not block the cleanup of the other instances.
 */
export async function runInCleanupLock(
    collection: RxCollection,
    fn: () => Promise<boolean>
): Promise<boolean> {
    const database = collection.database;
    if (!database.multiInstance) {
        return fn();
    }
    const internalStore = database.internalStore;
    const holder = randomToken(10);
    const write = (previous: RxDocumentData<RxCleanupLockDocument> | undefined, newHolder: string) => {
        const document: RxDocumentData<RxCleanupLockDocument> = Object.assign(
            {},
            previous ? previous : {
                id: CLEANUP_LOCK_DOCUMENT_ID,
                context: CLEANUP_LOCK_CONTEXT,
                key: CLEANUP_LOCK_KEY,
                _deleted: false,
                _meta: getDefaultRxDocumentMeta(),
                _rev: getDefaultRevision(),
                _attachments: {}
            },
            {
                data: {
                    holder: newHolder,
                    time: now()
                }
            }
        );
        return writeSingle<RxCleanupLockDocument>(
            internalStore,
            { previous, document },
            CLEANUP_LOCK_KEY
        );
    };

    // acquire the lock
    let lockDoc: RxDocumentData<RxCleanupLockDocument> | undefined;
    while (!lockDoc) {
        if (collection.closed) {
            return true;
        }
        const previous = await getSingleDocument<RxCleanupLockDocument>(
            internalStore,
            CLEANUP_LOCK_DOCUMENT_ID
        );
        const heldUntil = previous && previous.data.holder ?
            previous.data.time + CLEANUP_LOCK_TIMING.timeout :
            0;
        const waitTime = heldUntil - now();
        if (waitTime > 0) {
            await firstValueFrom(
                merge(
                    internalStore.changeStream().pipe(
                        filter(eventBulk => eventBulk.events.some(
                            ev => ev.documentId === CLEANUP_LOCK_DOCUMENT_ID
                        ))
                    ),
                    timer(waitTime),
                    collection.closed$
                ),
                { defaultValue: undefined }
            );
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

    /**
     * All writes to the lock document run in this queue.
     * A failed write means that the database is closed
     * or that another instance has taken over the lock.
     */
    let lockLost = false;
    let writeQueue: Promise<any> = Promise.resolve();
    const writeLockDoc = (newHolder: string) => {
        writeQueue = writeQueue.then(async () => {
            if (lockLost) {
                return;
            }
            try {
                lockDoc = await write(lockDoc, newHolder);
            } catch (err) {
                lockLost = true;
            }
        });
        return writeQueue;
    };
    const heartbeat = setInterval(
        () => writeLockDoc(holder),
        CLEANUP_LOCK_TIMING.heartbeatInterval
    );

    try {
        return await Promise.race([
            fn(),
            firstValueFrom(collection.closed$, { defaultValue: true }).then(() => true)
        ]);
    } finally {
        clearInterval(heartbeat);
        await writeLockDoc('');
    }
}
