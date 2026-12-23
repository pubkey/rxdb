/**
 * this plugin adds the leader-election-capabilities to rxdb
 */

import {
    createLeaderElection,
    LeaderElector,
    BroadcastChannel
} from 'broadcast-channel';
import {
    getBroadcastChannelReference,
    removeBroadcastChannelReference
} from '../../rx-storage-multiinstance.ts';

import type {
    RxDatabase,
    RxPlugin
} from '../../types/index.d.ts';
import { PROMISE_RESOLVE_TRUE, getFromMapOrCreate } from '../utils/index.ts';
import { newRxError } from '../../rx-error.ts';

const LEADER_ELECTORS_OF_DB: WeakMap<RxDatabase, LeaderElector> = new WeakMap();
const LEADER_ELECTOR_BY_BROADCAST_CHANNEL: WeakMap<BroadcastChannel, LeaderElector> = new WeakMap();

export const OPEN_LEADER_ELECTORS: Set<LeaderElector> = new Set();

/**
 * Databases on which close() was called.
 * The closed flag of the database is only set at the end of close(),
 * but an elector that is created after the preCloseRxDatabase hook
 * would never be cleaned up.
 */
const CLOSING_DATABASES: WeakSet<RxDatabase> = new WeakSet();


/**
 * Returns the leader elector of a broadcast channel.
 * Used to ensure we reuse the same elector for the channel each time.
 */
export function getLeaderElectorByBroadcastChannel(broadcastChannel: BroadcastChannel): LeaderElector {
    return getFromMapOrCreate(
        LEADER_ELECTOR_BY_BROADCAST_CHANNEL,
        broadcastChannel,
        () => createLeaderElection(broadcastChannel)
    );
}

/**
 * @overwrites RxDatabase().leaderElector for caching
 */
export function getForDatabase(this: RxDatabase): LeaderElector {
    /**
     * A closed database must not create a broadcast channel reference
     * or an elector because nothing would clean them up again.
     */
    if (this.closed || CLOSING_DATABASES.has(this)) {
        throw newRxError('LE1', {
            database: this.name
        });
    }

    const broadcastChannel = getBroadcastChannelReference(
        this.storage.name,
        this.token,
        this.name,
        this
    );

    /**
     * Clean up the reference on RxDatabase.close()
     */
    const oldClose = this.close.bind(this);
    this.close = async function () {
        /**
         * It is very important that we remove the
         * potential leader elected broadcast channel
         * AFTER the database is closed. Otherwise an
         * instance running in another browser tab can
         * already start working on stuff and interfering
         * with a half-closed database and its collections.
         */
        const ret = await oldClose();
        await removeBroadcastChannelReference(this.token, this);
        return ret;
    };


    const elector = getLeaderElectorByBroadcastChannel(broadcastChannel);
    LEADER_ELECTORS_OF_DB.set(
        this,
        elector
    );
    OPEN_LEADER_ELECTORS.add(elector);

    /**
     * Overwrite for caching
     */
    this.leaderElector = () => elector;

    return elector;
}

export function isLeader(this: RxDatabase): boolean {
    if (!this.multiInstance) {
        return true;
    }
    if (this.closed || CLOSING_DATABASES.has(this)) {
        return false;
    }
    return this.leaderElector().isLeader;
}

export function waitForLeadership(this: RxDatabase): Promise<boolean> {
    if (!this.multiInstance) {
        return PROMISE_RESOLVE_TRUE;
    } else if (this.closed || CLOSING_DATABASES.has(this)) {
        /**
         * A closed database never becomes leader,
         * so the promise stays pending like the one of
         * a database that is closed while it waits for leadership.
         */
        return new Promise<boolean>(() => { });
    } else {
        return this.leaderElector()
            .awaitLeadership()
            .then(() => true);
    }
}

/**
 * runs when the database gets closed
 * Awaits die() so that the election is finished before
 * the broadcast channel is closed further down in close().
 */
export async function onClose(db: RxDatabase) {
    const has = LEADER_ELECTORS_OF_DB.get(db);
    if (has) {
        await has.die();
        OPEN_LEADER_ELECTORS.delete(has);
    }
}

export const rxdb = true;
export const prototypes = {
    RxDatabase: (proto: any) => {
        proto.leaderElector = getForDatabase;
        proto.isLeader = isLeader;
        proto.waitForLeadership = waitForLeadership;
    }
};

/**
 * Documentation: https://rxdb.info/leader-election.html
 */
export const RxDBLeaderElectionPlugin: RxPlugin = {
    name: 'leader-election',
    rxdb,
    prototypes,
    hooks: {
        preCloseRxDatabase: {
            before: (db: RxDatabase) => {
                CLOSING_DATABASES.add(db);
            },
            after: onClose
        }
    }
};
