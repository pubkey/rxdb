import assert from 'assert';
import AsyncTestUtil from 'async-test-util';
import config from './config.ts';

import {
    schemas,
    humansCollection,
    isNode,
    isFastMode
} from '../../plugins/test-utils/index.mjs';

import {
    createRxDatabase,
    randomToken,
    addRxPlugin,
    ensureNotFalsy,
    BROADCAST_CHANNEL_BY_TOKEN
} from '../../plugins/core/index.mjs';

import {
    replicateRxCollection
} from '../../plugins/replication/index.mjs';

import {
    RxDBLeaderElectionPlugin
} from '../../plugins/leader-election/index.mjs';

describe('leader-election.test.js', () => {
    if (!config.storage.hasMultiInstance) {
        return;
    }
    addRxPlugin(RxDBLeaderElectionPlugin);
    describe('.die()', () => {
        it('other instance applies on death of leader', async () => {
            const name = randomToken(10);
            const c = await humansCollection.createMultiInstance(name);
            const leaderElector = c.database.leaderElector();

            await c.database.waitForLeadership();
            await leaderElector.die();

            const c2 = await humansCollection.createMultiInstance(name);
            await c2.database.waitForLeadership();

            c.database.close();
            c2.database.close();
        });
    });

    describe('election', () => {
        it('a single instance should always elect itself as leader', async () => {
            const c1 = await humansCollection.createMultiInstance(randomToken(10));
            const db1 = c1.database;
            await db1.waitForLeadership();
            c1.database.close();
        });
        it('should not elect as leader if other instance is leader', async () => {
            const name = randomToken(10);
            const c1 = await humansCollection.createMultiInstance(name);
            const c2 = await humansCollection.createMultiInstance(name);
            const db1 = c1.database;
            const db2 = c2.database;

            await db1.waitForLeadership();
            await AsyncTestUtil.wait(150);
            assert.strictEqual(db2.isLeader(), false);

            c1.database.close();
            c2.database.close();
        });
        it('when 2 instances apply at the same time, one should win', async () => {
            if (!isNode) return;

            // run often
            let tries = 0;
            while (tries < (isFastMode() ? 1 : 3)) {
                tries++;
                const name = randomToken(10);
                const c1 = await humansCollection.createMultiInstance(name);
                const c2 = await humansCollection.createMultiInstance(name);
                const le1 = c1.database.leaderElector();
                const le2 = c2.database.leaderElector();

                c1.database.waitForLeadership();
                c2.database.waitForLeadership();

                await AsyncTestUtil.waitUntil(() => {
                    const leaders = [
                        le1.isLeader,
                        le2.isLeader
                    ].filter(x => x);
                    return leaders.length === 1;
                });
                await AsyncTestUtil.wait(50);

                assert.notStrictEqual(le1.isLeader, le2.isLeader);

                await c1.database.close();
                await c2.database.close();
            }
        });
        it('when many instances apply, one should win', async () => {
            const name = randomToken(10);
            const dbs: any[] = [];
            while (dbs.length < (isFastMode() ? 4 : 10)) {
                const c = await humansCollection.createMultiInstance(name);
                dbs.push(c.database);
            }
            dbs.forEach(db => db.waitForLeadership());

            await AsyncTestUtil.waitUntil(() => {
                const count = dbs
                    .map(db => db.leaderElector().isLeader)
                    .filter(is => is === true)
                    .length;
                return count === 1;
            });
            await AsyncTestUtil.wait(100);

            const leaderCount = dbs
                .map(db => db.leaderElector().isLeader)
                .filter(is => is === true)
                .length;
            assert.strictEqual(leaderCount, 1);
            await Promise.all(dbs.map(db => db.close()));
        });
        it('when the leader dies, a new one should be elected', async function () {
            this.timeout(5 * 1000);
            const name = randomToken(10);
            const dbs: any[] = [];
            while (dbs.length < (isFastMode() ? 3 : 6)) {
                const c = await humansCollection.createMultiInstance(name);
                dbs.push(c.database);
            }
            dbs.forEach(db => db.waitForLeadership());

            await AsyncTestUtil.waitUntil(() => {
                const count = dbs
                    .filter(db => db.leaderElector().isLeader === true)
                    .length;
                return count === 1;
            });
            await AsyncTestUtil.wait(100);
            const leaderCount = dbs
                .filter(db => db.leaderElector().isLeader === true)
                .length;
            assert.strictEqual(leaderCount, 1);

            // let leader die
            const leader = dbs
                .filter(db => db.leaderElector().isLeader === true)[0];
            const leaderToken = leader.token;
            await leader.close();
            const nonDeadDbs = dbs.filter(db => db !== leader);

            await AsyncTestUtil.waitUntil(() => {
                const count = nonDeadDbs
                    .filter(db => db.leaderElector().isLeader === true)
                    .length;
                return count === 1;
            });
            const leaderCount2 = nonDeadDbs
                .filter(db => db.leaderElector().isLeader === true)
                .length;
            assert.strictEqual(leaderCount2, 1);

            const leader2 = nonDeadDbs
                .filter(db => db.token !== leaderToken)
                .filter(db => db.leaderElector().isLeader === true)[0];
            const leaderToken2 = leader2.token;

            assert.notStrictEqual(leaderToken, leaderToken2);
            await Promise.all(nonDeadDbs.map(db => db.close()));
        });
    });
    describe('cleanup', () => {
        it('should properly call die() on the elector when the database is closed', async () => {
            const name = randomToken(10);
            const c1 = await humansCollection.createMultiInstance(name);
            const c2 = await humansCollection.createMultiInstance(name);
            const db1 = c1.database;
            const db2 = c2.database;

            await db1.waitForLeadership();
            assert.strictEqual(db1.isLeader(), true);

            const elector = db1.leaderElector();

            // Close the leader database.
            // The elector should have die() called, which sets isLeader to false.
            await db1.close();

            // With two instances sharing the same broadcast channel,
            // the channel stays open (db2 still holds a reference).
            // So the only way elector.isLeader can become false is
            // if die() was explicitly called during close.
            assert.strictEqual(elector.isLeader, false);

            await db2.close();
        });
        it('a database that is closing must not take part in the election', async () => {
            const name = randomToken(10);
            const db1 = await createRxDatabase({
                name,
                storage: config.storage.getStorage()
            });

            const closePromise = db1.close();
            let closingBecameLeader = false;
            db1.waitForLeadership().then(() => closingBecameLeader = true);
            assert.strictEqual(db1.isLeader(), false);
            await closePromise;

            const db2 = await createRxDatabase({
                name,
                storage: config.storage.getStorage()
            });
            await Promise.race([
                db2.waitForLeadership(),
                AsyncTestUtil.wait(3000)
            ]);
            assert.strictEqual(closingBecameLeader, false);
            assert.strictEqual(db2.isLeader(), true);

            await db2.close();
        });
        it('a closed database must not take part in the election', async () => {
            const name = randomToken(10);
            const c1 = await humansCollection.createMultiInstance(name);
            const c2 = await humansCollection.createMultiInstance(name);
            const db1 = c1.database;
            const db2 = c2.database;

            await db1.close();

            let closedBecameLeader = false;
            db1.waitForLeadership().then(() => closedBecameLeader = true);
            assert.strictEqual(db1.isLeader(), false);
            await Promise.race([
                db2.waitForLeadership(),
                AsyncTestUtil.wait(3000)
            ]);
            assert.strictEqual(db2.isLeader(), true);
            assert.strictEqual(closedBecameLeader, false);
            assert.strictEqual(db1.isLeader(), false);
            await AsyncTestUtil.assertThrows(
                () => Promise.resolve().then(() => db1.leaderElector()),
                'RxError',
                'LE1'
            );

            await db2.close();
        });
        /**
         * close() must not resolve before the broadcast channel is closed.
         * Two promises are dropped on the way there: onClose() does not return
         * has.die(), and the close() wrapper does not await the bc.close() that
         * removeBroadcastChannelReference() returns. So the channel outlives the
         * close() call that was supposed to have closed it.
         * @link https://github.com/pubkey/rxdb/issues/8893
         */
        it('#8893 close() must not resolve before the broadcast channel is closed', async () => {
            const collection = await humansCollection.createMultiInstance(randomToken(10));
            const db = collection.database;

            /**
             * A live replication internally runs database.waitForLeadership().
             * This starts a leader election that is still running
             * when close() is called.
             */
            replicateRxCollection({
                collection,
                replicationIdentifier: randomToken(10),
                live: true,
                autoStart: true,
                pull: {
                    handler() {
                        return Promise.resolve({
                            documents: [],
                            checkpoint: undefined
                        });
                    }
                }
            });

            const broadcastChannel = ensureNotFalsy(BROADCAST_CHANNEL_BY_TOKEN.get(db.token)).bc as any;

            let channelIsClosed = false;
            const closeBefore = broadcastChannel.method.close.bind(broadcastChannel.method);
            broadcastChannel.method.close = (channelState: any) => {
                channelIsClosed = true;
                return closeBefore(channelState);
            };

            await db.close();

            assert.strictEqual(
                channelIsClosed,
                true,
                'close() resolved while the broadcast channel was still open'
            );
        });
    });
    describe('integration', () => {
        it('non-multiInstance should always be leader', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                multiInstance: false
            });
            // setTimeout(() => db.close(), dbLifetime);
            await db.addCollections({
                human: {
                    schema: schemas.human
                }
            });
            assert.strictEqual(db.isLeader(), true);
            await db.close();
        });
        it('non-multiInstance: waitForLeadership should instant', async () => {
            const c = await humansCollection.create(0);
            const db = c.database;
            await db.waitForLeadership();
            await db.close();
        });

        it('waitForLeadership: run once when instance becomes leader', async () => {
            const name = randomToken(10);
            const cols = await Promise.all(
                new Array(5)
                    .fill(0)
                    .map(() => humansCollection.createMultiInstance(name))
            );
            const dbs = cols.map(col => col.database);

            let count = 0;
            dbs.forEach(db => db.waitForLeadership().then(() => count++));
            await AsyncTestUtil.waitUntil(() => count === 1);

            // let leader die
            await dbs
                .filter(db => db.isLeader())[0]
                .leaderElector().die();

            await AsyncTestUtil.waitUntil(() => count === 2);
            await Promise.all(dbs.map(db => db.close()));
        });
    });
});
