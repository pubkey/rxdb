import { Subscription } from 'rxjs';
import type { RxCleanupPolicy, RxCollection, RxDatabase } from '../../types/index.d.ts';
import { randomToken } from '../../plugins/utils/index.ts';
import {
    getBroadcastChannelReference,
    removeBroadcastChannelReference
} from '../../rx-storage-multiinstance.ts';
import { getWaitingForLeadership } from '../replication/index.ts';
import { getCleanupPolicy } from './cleanup-helper.ts';

/**
 * In multiInstance mode, a cleanup must not run in parallel
 * to the cleanup of another instance (browser tab),
 * no matter if it was started manually or by the cleanup policy.
 * This is ensured in two ways:
 * - Only the leading instance runs the cleanup. The other instances send
 *   a request to the leader over the BroadcastChannel of the database
 *   and wait for its response.
 * - Each cleanup run holds a lock of the Web Locks API,
 *   in the JavaScript runtimes that have it. This also covers the runs
 *   that an instance has to do by itself because the leader cannot do them.
 */
export type RxCleanupMultiInstanceMessage = {
    rxdbCleanup: {
        type: 'request';
        id: string;
        collectionName: string;
        minimumDeletedTime: number;
        /**
         * True when the RxState of the collection must be cleaned up
         * instead of the collection itself.
         */
        state: boolean;
    } | {
        type: 'response';
        id: string;
        /**
         * False when the leader could not run the cleanup,
         * for example because it does not have the collection.
         */
        ok: boolean;
        result: boolean;
    };
};

/**
 * Time in milliseconds after which a request without
 * a response is sent again. Required because the leader
 * can be closed before it has answered and the next leader
 * does not know about the request.
 */
export const CLEANUP_REQUEST_RESEND_INTERVAL = 1000;

const REQUEST_HANDLER_BY_DATABASE: WeakMap<RxDatabase, (msg: any) => void> = new WeakMap();

/**
 * Answers the cleanup requests of other instances
 * when the given database is the leader.
 * Uses its own reference to the BroadcastChannel of the database
 * instead of RxDatabase.leaderElector(), so that no leader elector
 * is created for databases that never take part in the election.
 */
export function handleCleanupRequests(
    database: RxDatabase,
    /**
     * Runs the cleanup on the own instance.
     * Returns undefined when the own instance cannot run it.
     */
    runCleanup: (
        collection: RxCollection,
        cleanupPolicy: RxCleanupPolicy,
        state: boolean
    ) => Promise<boolean> | undefined
) {
    if (!database.multiInstance) {
        return;
    }
    const runningRequestIds = new Set<string>();
    const handler = async (msg: any) => {
        const request = (msg as RxCleanupMultiInstanceMessage).rxdbCleanup;
        if (
            !request ||
            request.type !== 'request' ||
            runningRequestIds.has(request.id) ||
            !database.isLeader()
        ) {
            return;
        }
        runningRequestIds.add(request.id);
        let ok = false;
        let result = false;
        const collection: RxCollection | undefined = database.collections[request.collectionName];
        if (collection && !collection.closed) {
            try {
                const run = runCleanup(
                    collection,
                    getCleanupPolicy(database, request.minimumDeletedTime),
                    request.state
                );
                if (run) {
                    result = await run;
                    ok = true;
                }
            } catch (err) { }
        }
        runningRequestIds.delete(request.id);
        const response: RxCleanupMultiInstanceMessage = {
            rxdbCleanup: {
                type: 'response',
                id: request.id,
                ok,
                result
            }
        };
        // the channel is closed when the database has been closed in the meantime
        channel.postMessage(response as any).catch(() => { });
    };
    const channel = getBroadcastChannelReference(
        database.storage.name,
        database.token,
        database.name,
        handler
    );
    channel.addEventListener('message', handler);
    REQUEST_HANDLER_BY_DATABASE.set(database, handler);
}

export async function stopHandlingCleanupRequests(database: RxDatabase) {
    const handler = REQUEST_HANDLER_BY_DATABASE.get(database);
    if (!handler) {
        return;
    }
    REQUEST_HANDLER_BY_DATABASE.delete(database);
    const channel = getBroadcastChannelReference(
        database.storage.name,
        database.token,
        database.name,
        handler
    );
    channel.removeEventListener('message', handler);
    await removeBroadcastChannelReference(database.token, handler);
}

/**
 * Lets the leading instance run the cleanup of the collection
 * or of the RxState of the collection.
 * Runs the cleanup on the own instance when the own instance is the leader,
 * when it becomes the leader or when the leader cannot run the cleanup.
 */
export function runCleanupOnLeader(
    collection: RxCollection,
    cleanupPolicy: RxCleanupPolicy,
    state: boolean,
    runOnOwnInstance: () => Promise<boolean>
): Promise<boolean> {
    const database = collection.database;
    if (
        !database.multiInstance ||
        collection.closed ||
        database.isLeader()
    ) {
        return runOnOwnInstance();
    }
    const channel = database.leaderElector().broadcastChannel;
    const request: RxCleanupMultiInstanceMessage = {
        rxdbCleanup: {
            type: 'request',
            id: randomToken(10),
            collectionName: collection.name,
            minimumDeletedTime: cleanupPolicy.minimumDeletedTime,
            state
        }
    };

    return new Promise<boolean>((res, rej) => {
        let done = false;
        const closedSub = new Subscription();
        const waitingForLeadership = getWaitingForLeadership(database);
        const send = () => channel.postMessage(request as any).catch(() => { });
        const interval = setInterval(send, CLEANUP_REQUEST_RESEND_INTERVAL);
        const finish = () => {
            done = true;
            clearInterval(interval);
            channel.removeEventListener('message', onMessage);
            waitingForLeadership.delete(fallback);
            closedSub.unsubscribe();
        };
        const fallback = () => {
            if (done) {
                return;
            }
            finish();
            runOnOwnInstance().then(res, rej);
        };
        const onMessage = (msg: any) => {
            const response = (msg as RxCleanupMultiInstanceMessage).rxdbCleanup;
            if (
                done ||
                !response ||
                response.type !== 'response' ||
                response.id !== request.rxdbCleanup.id
            ) {
                return;
            }
            if (response.ok) {
                finish();
                res(response.result);
            } else {
                fallback();
            }
        };
        channel.addEventListener('message', onMessage);
        waitingForLeadership.add(fallback);
        closedSub.add(collection.closed$.subscribe(() => fallback()));
        send();
    });
}

/**
 * Runs the given cleanup step while holding the cleanup lock of the database,
 * so that the step never runs in parallel in another browser tab.
 * The lock is released when the collection is closed because
 * a step that runs on a closed collection might never settle
 * and must not block the cleanup of the other tabs.
 */
export function runInCleanupLock(
    collection: RxCollection,
    fn: () => Promise<boolean>
): Promise<boolean> {
    const database = collection.database;
    if (
        !database.multiInstance ||
        typeof navigator === 'undefined' ||
        !navigator.locks
    ) {
        return fn();
    }
    return navigator.locks.request(
        ['rxdb-cleanup', database.storage.name, database.name].join('|'),
        async () => {
            if (collection.closed) {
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
            }
        }
    );
}
