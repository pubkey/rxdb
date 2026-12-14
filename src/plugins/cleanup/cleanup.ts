import type { RxCleanupPolicy, RxCollection } from '../../types/index.d.ts';
import { PROMISE_RESOLVE_TRUE, getFromMapOrCreate } from '../../plugins/utils/index.ts';
import { REPLICATION_STATE_BY_COLLECTION, getWaitingForLeadership } from '../replication/index.ts';
import { DEFAULT_CLEANUP_POLICY, awaitReplicationInSyncOrCanceled } from './cleanup-helper.ts';
import { runAsyncPluginHooks } from '../../hooks.ts';
import { firstValueFrom, race } from 'rxjs';
import { runCleanupOnLeader, runInCleanupLock } from './cleanup-multi-instance.ts';

/**
 * Even on multiple databases,
 * the calls to RxStorage().cleanup()
 * must never run in parallel.
 * The cleanup is a background task which should
 * not affect the performance of other, more important tasks.
 */
let RXSTORAGE_CLEANUP_QUEUE: Promise<boolean> = PROMISE_RESOLVE_TRUE;

export async function startCleanupForRxCollection(
    rxCollection: RxCollection
) {
    const rxDatabase = rxCollection.database;
    const cleanupPolicy = Object.assign(
        {},
        DEFAULT_CLEANUP_POLICY,
        rxDatabase.cleanupPolicy ? rxDatabase.cleanupPolicy : {}
    );


    await initialCleanupWait(rxCollection, cleanupPolicy);
    if (rxCollection.closed) {
        return;
    }

    // initially cleanup the collection
    await cleanupRxCollectionOnLeader(rxCollection, cleanupPolicy);

    /**
     * Afterwards we listen to deletes
     * and only re-run the cleanup after
     * minimumDeletedTime is reached.
     */
    await runCleanupAfterDelete(rxCollection, cleanupPolicy);
}


export async function initialCleanupWait(collection: RxCollection, cleanupPolicy: RxCleanupPolicy) {
    /**
     * Wait until minimumDatabaseInstanceAge is reached
     * or collection is closed.
     */
    await collection.promiseWait(cleanupPolicy.minimumCollectionAge);
    if (collection.closed) {
        return;
    }

    if (collection.database.multiInstance && cleanupPolicy.waitForLeadership) {
        /**
         * The leadership promise of a non-leader can stay pending forever,
         * so the callback must be removable when the collection is closed.
         */
        await new Promise<void>(res => {
            const waiting = getWaitingForLeadership(collection.database);
            waiting.add(res);
            collection.onClose.push(() => {
                waiting.delete(res);
            });
        });
    }
}

/**
 * Runs the cleanup of the collection on the leading instance
 * when the database is used in multiInstance mode.
 */
export function cleanupRxCollectionOnLeader(
    rxCollection: RxCollection,
    cleanupPolicy: RxCleanupPolicy
): Promise<boolean> {
    return runCleanupOnLeader(
        rxCollection,
        cleanupPolicy,
        false,
        () => cleanupRxCollection(rxCollection, cleanupPolicy)
    );
}

/**
 * The last cleanup run of each collection, used to ensure
 * that the runs of one collection never overlap.
 */
const LAST_CLEANUP_RUN: WeakMap<RxCollection, Promise<any>> = new WeakMap();

/**
 * Cleanup runs that have been requested but have not started yet,
 * by their minimumDeletedTime.
 */
const WAITING_CLEANUP_RUNS: WeakMap<RxCollection, Map<number, Promise<boolean>>> = new WeakMap();

/**
 * Runs the cleanup for a single RxCollection.
 * When another cleanup of the collection is running,
 * the new run starts after the running one is done.
 * Calls that arrive while a run with the same minimumDeletedTime
 * is waiting to start, share that run.
 * A run that has already started is not shared because
 * it might not purge documents that have been deleted after its start.
 */
export function cleanupRxCollection(
    rxCollection: RxCollection,
    cleanupPolicy: RxCleanupPolicy
): Promise<boolean> {
    const waitingRuns = getFromMapOrCreate(
        WAITING_CLEANUP_RUNS,
        rxCollection,
        () => new Map<number, Promise<boolean>>()
    );
    const minimumDeletedTime = cleanupPolicy.minimumDeletedTime;
    let run = waitingRuns.get(minimumDeletedTime);
    if (!run) {
        const previousRun = LAST_CLEANUP_RUN.get(rxCollection);
        const start = () => {
            waitingRuns.delete(minimumDeletedTime);
            return runCleanupRxCollection(rxCollection, cleanupPolicy);
        };
        run = previousRun ? previousRun.then(start) : start();
        if (previousRun) {
            waitingRuns.set(minimumDeletedTime, run);
        }
        LAST_CLEANUP_RUN.set(rxCollection, run.catch(() => { }));
    }
    return run;
}

async function runCleanupRxCollection(
    rxCollection: RxCollection,
    cleanupPolicy: RxCleanupPolicy
): Promise<boolean> {
    const rxDatabase = rxCollection.database;
    const storageInstance = rxCollection.storageInstance;

    // run cleanup() until it returns true
    let isDone = false;
    while (!isDone && !rxCollection.closed) {
        if (cleanupPolicy.awaitReplicationsInSync) {
            const replicationStates = getFromMapOrCreate(
                REPLICATION_STATE_BY_COLLECTION,
                rxCollection,
                () => []
            );
            await Promise.all(
                replicationStates.map(replicationState => {
                    if (!replicationState.isStopped()) {
                        return awaitReplicationInSyncOrCanceled(replicationState);
                    }
                })
            );
        }
        if (rxCollection.closed) {
            return false;
        }
        RXSTORAGE_CLEANUP_QUEUE = RXSTORAGE_CLEANUP_QUEUE
            .then(async () => {
                if (rxCollection.closed) {
                    return true;
                }
                await rxDatabase.requestIdlePromise();
                if (rxCollection.closed) {
                    return true;
                }
                return runInCleanupLock(rxCollection, async () => {
                    const allDone: Promise<boolean>[] = [];
                    allDone.push(storageInstance.cleanup(cleanupPolicy.minimumDeletedTime));
                    const replicationStates = getFromMapOrCreate(
                        REPLICATION_STATE_BY_COLLECTION,
                        rxCollection,
                        () => []
                    );
                    for (const replicationState of replicationStates) {
                        const meta = replicationState.metaInstance;
                        if (meta && !replicationState.isStopped()) {
                            allDone.push(meta.cleanup(cleanupPolicy.minimumDeletedTime));
                        }
                    }

                    return (await Promise.all(allDone)).every(v => v);
                });
            });
        isDone = await RXSTORAGE_CLEANUP_QUEUE;
    }
    await runAsyncPluginHooks('postCleanup', {
        collectionName: rxCollection.name,
        databaseName: rxDatabase.name
    });
    return isDone;
}

export async function runCleanupAfterDelete(
    rxCollection: RxCollection,
    cleanupPolicy: RxCleanupPolicy
) {
    while (!rxCollection.closed) {
        /**
         * In theory we should wait here until a document is deleted.
         * But this would mean we have to search through all events ever processed.
         * So instead we just wait for any write event and then we anyway throttle
         * the calls with the promiseWait() below.
         */
        await firstValueFrom(
            race(rxCollection.eventBulks$, rxCollection.closed$)
        ).catch(() => { });
        if (rxCollection.closed) {
            return;
        }

        await rxCollection.promiseWait(cleanupPolicy.runEach);
        if (rxCollection.closed) {
            return;
        }
        await cleanupRxCollectionOnLeader(rxCollection, cleanupPolicy);
    }
}
