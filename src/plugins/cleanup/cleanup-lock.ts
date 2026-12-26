import { Subscription } from 'rxjs';
import type { RxCollection } from '../../types/index.d.ts';
import {
    acquireInternalLock,
    getInternalLockDocumentId
} from '../../rx-database-internal-lock.ts';

/**
 * In multiInstance mode, a cleanup must not run in parallel
 * to the cleanup of another instance (browser tab),
 * no matter if it was started manually or by the cleanup policy.
 * So each cleanup step holds this lock of the database.
 */
export const CLEANUP_LOCK_KEY = 'rx-cleanup-lock';
export const CLEANUP_LOCK_DOCUMENT_ID = getInternalLockDocumentId(CLEANUP_LOCK_KEY);

/**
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
    const lock = await acquireInternalLock(
        database,
        CLEANUP_LOCK_KEY,
        CLEANUP_LOCK_TIMING,
        collection.closed$,
        () => collection.closed
    );
    if (!lock) {
        return true;
    }
    const closedSub = new Subscription();
    try {
        return await Promise.race([
            fn(),
            new Promise<boolean>(res => {
                closedSub.add(collection.closed$.subscribe(() => res(true)));
            })
        ]);
    } finally {
        closedSub.unsubscribe();
        await lock.release();
    }
}
