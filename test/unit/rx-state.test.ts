import assert from 'assert';
import { randomBoolean, randomNumber, wait, waitUntil } from 'async-test-util';
import { Observable } from 'rxjs';

import config from './config.ts';

import {
    createRxDatabase,
    randomToken,
    addRxPlugin,
    deepEqual,
    lastOfArray,
    RxReactivityFactory,
    RxCleanupPolicy,
    RxState,
    runXTimes
} from '../../plugins/core/index.mjs';
import {
    isDeno,
    isFastMode,
    getPullHandler,
    getPullStream,
    getPushHandler,
    ensureReplicationHasNoErrors
} from '../../plugins/test-utils/index.mjs';
import { replicateRxCollection } from '../../plugins/replication/index.mjs';
import {
    nextRxStateId,
    RxDBStatePlugin
} from '../../plugins/state/index.mjs';
addRxPlugin(RxDBStatePlugin);

import { RxDBAttachmentsPlugin } from '../../plugins/attachments/index.mjs';
addRxPlugin(RxDBAttachmentsPlugin);
import { RxDBJsonDumpPlugin } from '../../plugins/json-dump/index.mjs';
import { RxDBCleanupPlugin } from '../../plugins/cleanup/index.mjs';
addRxPlugin(RxDBCleanupPlugin);
import { wrappedValidateAjvStorage } from '../../plugins/validate-ajv/index.mjs';
addRxPlugin(RxDBJsonDumpPlugin);


/**
 * The RxState sometimes did non valid writes to the storage.
 * So we test is once with a schema validator and once without.
 */
[true, false].forEach(useSchemaValidator => {
    describe('rx-state.test.ts (useSchemaValidator: ' + useSchemaValidator + ')', () => {
        type TestState = {
            foo?: string;
            a?: number;
            b?: number;
            nes?: {
                ted?: string;
            };
        };
        type ReactivityType = {
            obs: Observable<any>;
            init: any;
        };
        const reactivity: RxReactivityFactory<ReactivityType> = {
            fromObservable(obs, init) {
                return {
                    obs,
                    init
                };
            }
        };
        async function getDatabase(databaseName: string = randomToken(10)) {
            const storage = useSchemaValidator ? wrappedValidateAjvStorage({
                storage: config.storage.getStorage()
            }) : config.storage.getStorage();
            const database = await createRxDatabase<{}, {}, {}, ReactivityType>({
                name: databaseName,
                storage,
                reactivity,
                ignoreDuplicate: true,
            });
            return database;
        }
        async function getState(
            databaseName: string = randomToken(10),
            prefix?: string,
        ) {
            const database = await getDatabase(databaseName);
            const state: RxState<TestState, ReactivityType> = await database.addState<TestState>(prefix);
            return state;
        }
        function plusOne(v: number): number {
            return v + 1;
        }

        describe('helper', () => {
            describe('.nextRxStateId()', () => {
                it('should increment in sort order', () => {
                    const ids: string[] = [];
                    let t = 1000;
                    let current = nextRxStateId();
                    ids.push(current);
                    while (t > 0) {
                        t--;
                        current = nextRxStateId(current);
                        ids.push(current);
                    }

                    const sorted = ids.slice(0).sort();
                    assert.deepStrictEqual(ids, sorted);
                });
            });
        });
        describe('creation', () => {
            it('calling addState twice should give the same instance', async () => {
                const database = await getDatabase();

                const state1 = await database.addState();
                const state2 = await database.addState();
                const state3 = await database.addState('foobar');

                assert.ok(state1 === state2);
                assert.ok(state1 !== state3);
                assert.ok(state1 === database.states['']);
                assert.ok(state3 === database.states.foobar);

                await database.remove();
            });
        });
        describe('write state data', () => {
            it('should write without error', async () => {
                const state = await getState();
                await state.set('foo', () => 'bar');
                assert.strictEqual(state.foo, 'bar');
                state.collection.database.remove();
            });
            it('write multiple times at once', async () => {
                const state = await getState();
                await state.set('a', () => 0);
                await Promise.all(
                    new Array(10).fill(0).map(() => state.set('a', plusOne))
                );
                assert.strictEqual(state.get('a'), 10);
                state.collection.database.remove();
            });
            it('update nested', async () => {
                const state = await getState();
                await state.set('nes', () => {
                    return {};
                });
                await state.set('nes.ted', () => 'foo');
                await state.set('nes.ted', () => 'foo2');
                state.collection.database.remove();
            });
            it('update complete state at once', async () => {
                const state = await getState();
                await state.set('foo', () => 'bar');
                await state.set('', () => ({ foo: 'bar2' }));
                const value = state.get();
                assert.deepStrictEqual(value, { foo: 'bar2' });
                state.collection.database.remove();
            });
            it('should remove the value when the modifier returns undefined', async () => {
                const databaseName = randomToken(10);
                let state = await getState(databaseName);
                const state2 = config.storage.hasMultiInstance ? await getState(databaseName) : undefined;
                await state.set('foo', () => 'bar');
                await state.set('a', () => 1);
                await state.set('nes', () => ({ ted: 'x' }));

                await state.set('a', () => undefined);
                await state.set('nes.ted', () => undefined);
                assert.strictEqual(state.get('a'), undefined);
                assert.deepStrictEqual(state.get(), { foo: 'bar', nes: {} });

                await Promise.all([
                    state.set('foo', () => undefined),
                    state.set('b', () => 2)
                ]);
                assert.deepStrictEqual(state.get(), { nes: {}, b: 2 });

                if (state2) {
                    await waitUntil(() => state2.get('b') === 2);
                    assert.deepStrictEqual(state2.get(), { nes: {}, b: 2 });
                    await state2.collection.database.close();
                }
                await state.collection.database.close();

                state = await getState(databaseName);
                assert.deepStrictEqual(state.get(), { nes: {}, b: 2 });

                await state.set('', () => undefined);
                assert.deepStrictEqual(state.get(), {});
                await state.set('a', () => 5);
                assert.deepStrictEqual(state.get(), { a: 5 });
                await state.collection.database.remove();
            });
            it('doing many writes should end up in a single persistence write to the storage', async () => {
                const state = await getState();
                await state.set('a', () => 0);

                const promises: Promise<any>[] = [];
                new Array(100).fill(0).forEach((_v, i) => {
                    promises.push(state.set('a', () => i));
                });
                await Promise.all(promises);

                const storageWrites = await state.collection.find().exec();
                assert.strictEqual(storageWrites.length, 2);

                state.collection.database.remove();
            });
            it('a throwing modifier must only reject its own set() call when multiple writes are batched', async () => {
                const databaseName = randomToken(10);
                let state = await getState(databaseName);
                const thrownError = new Error('bad modifier');

                const results = await Promise.allSettled([
                    state.set('a', () => 1),
                    state.set('foo', () => {
                        throw thrownError;
                    }),
                    state.set('b', () => 2)
                ]);
                assert.deepStrictEqual(
                    results.map(result => result.status),
                    ['fulfilled', 'rejected', 'fulfilled']
                );
                const rejected = results[1];
                assert.ok(rejected.status === 'rejected' && rejected.reason === thrownError);

                assert.strictEqual(state.get('a'), 1);
                assert.strictEqual(state.get('b'), 2);
                assert.strictEqual(state.get('foo'), undefined);
                await state.collection.database.close();

                state = await getState(databaseName);
                assert.strictEqual(state.get('a'), 1);
                assert.strictEqual(state.get('b'), 2);
                assert.strictEqual(state.get('foo'), undefined);

                await state.collection.database.remove();
            });
            it('a throwing modifier that changed its input must not change the state when multiple writes are batched', async () => {
                const databaseName = randomToken(10);
                let state = await getState(databaseName);
                await state.set('nes', () => ({ ted: 'before' }));

                const results = await Promise.allSettled([
                    state.set('nes', (nes: { ted?: string; }) => {
                        nes.ted = 'changed';
                        throw new Error('bad modifier');
                    }),
                    state.set('a', () => 1)
                ]);
                assert.deepStrictEqual(
                    results.map(result => result.status),
                    ['rejected', 'fulfilled']
                );
                assert.strictEqual(state.get('nes.ted'), 'before');
                assert.strictEqual(state.get('a'), 1);
                await state.collection.database.close();

                state = await getState(databaseName);
                assert.strictEqual(state.get('nes.ted'), 'before');
                assert.strictEqual(state.get('a'), 1);

                await state.collection.database.remove();
            });
        });
        describe('.get()', () => {
            it('should get root state', async () => {
                const state = await getState();
                await state.set('foo', () => 'bar');
                const root = state.get();
                assert.strictEqual(root.foo, 'bar');
                state.collection.database.remove();
            });
            it('should get the updated value', async () => {
                const state = await getState();
                await state.set('foo', () => 'bar');
                assert.strictEqual(state.foo, 'bar');
                assert.strictEqual(state.get('foo'), 'bar');
                await state.set('foo', () => 'bar2');
                assert.strictEqual(state.foo, 'bar2');
                assert.strictEqual(state.get('foo'), 'bar2');
                state.collection.database.remove();
            });
            it('should get nested values', async () => {
                const state = await getState();
                await state.set('nes', () => {
                    return { ted: 'foo' };
                });
                assert.deepStrictEqual(state.nes, { ted: 'foo' });
                assert.deepStrictEqual(state.get('nes'), { ted: 'foo' });
                assert.deepStrictEqual(state.get('nes.ted'), 'foo');

                await state.set('nes.ted', () => 'foo2');
                assert.deepStrictEqual(state.nes, { ted: 'foo2' });
                assert.deepStrictEqual(state.get('nes'), { ted: 'foo2' });
                assert.deepStrictEqual(state.get('nes.ted'), 'foo2');

                state.collection.database.remove();
            });
            it('should not throw on undefined values', async () => {
                const state = await getState();
                assert.deepStrictEqual(state.get('nes'), undefined);
                assert.deepStrictEqual(state.nes, undefined);
                assert.deepStrictEqual(state.get('nes.ted'), undefined);
                state.collection.database.remove();
            });
        });
        describe('.get$()', () => {
            it('should emit the correct data', async () => {
                const state = await getState();

                const emitted: any[] = [];
                state.get$('a').subscribe(v => {
                    emitted.push(v);
                });

                await state.set('a', () => 0);
                await state.set('a', () => 1);
                await state.set('a', () => 2);

                assert.deepStrictEqual(emitted, [
                    undefined,
                    0,
                    1,
                    2
                ]);

                await Promise.all([
                    state.set('a', () => 3),
                    state.set('a', () => 4),
                    state.set('a', () => 5)
                ]);

                await waitUntil(() => lastOfArray(emitted) === 5);
                assert.deepStrictEqual(emitted, [
                    undefined,
                    0,
                    1,
                    2,
                    5
                ]);

                state.collection.database.remove();
            });
            it('should emit the correct data via proxy-getter a$', async () => {
                const state = await getState();

                const emitted: any[] = [];
                state.a$.subscribe(v => {
                    emitted.push(v);
                });

                await state.set('a', () => 0);
                await state.set('a', () => 1);
                await state.set('a', () => 2);

                assert.deepStrictEqual(emitted, [
                    undefined,
                    0,
                    1,
                    2
                ]);

                await Promise.all([
                    state.set('a', () => 3),
                    state.set('a', () => 4),
                    state.set('a', () => 5)
                ]);

                await waitUntil(() => lastOfArray(emitted) === 5);
                assert.deepStrictEqual(emitted, [
                    undefined,
                    0,
                    1,
                    2,
                    5
                ]);

                state.collection.database.remove();
            });
            it('$, get$() and the proxy-getter a$ must complete when the database is closed', async () => {
                const state = await getState();
                await state.set('a', () => 1);
                const observables = [
                    state.$,
                    state.get$('a'),
                    state.get$(),
                    state.a$
                ];
                const completed = observables.map(() => 0);
                observables.forEach((obs, index) => obs.subscribe({
                    complete: () => completed[index]++
                }));

                await state.collection.database.close();
                await waitUntil(() => completed.every(c => c === 1));

                const lateEmitted = observables.map(() => 0);
                const lateCompleted = observables.map(() => 0);
                observables.forEach((obs, index) => obs.subscribe({
                    next: () => lateEmitted[index]++,
                    complete: () => lateCompleted[index]++
                }));
                await waitUntil(() => lateCompleted.every(c => c === 1));
                assert.deepStrictEqual(lateEmitted, [0, 0, 0, 0]);
            });
        });
        describe('.get$$()', () => {
            it('should get the correct object', async () => {
                const state = await getState();
                await state.set('a', () => 42);
                const reactivityAr = [
                    state.get$$('a'),
                    state.a$$
                ];
                reactivityAr.forEach(rr => assert.strictEqual(rr.init, 42));
                state.collection.database.remove();
            });
        });
        describe('cleanup', () => {
            it('should merge the state documents data on cleanup', async () => {
                if (config.storage.name === 'sqlite-trial') {
                    return;
                }
                const state = await getState();

                let t = 0;
                let amount = isFastMode() ? 20 : 100;
                if (config.storage.name.includes('random-delay')) {
                    amount = 10;
                }
                while (t < amount) {
                    t++;
                    await state.set('a', () => t);
                }

                const stateDocsBefore = await state.collection.find().exec();
                assert.strictEqual(stateDocsBefore.length, amount);

                await state._cleanup();

                const stateDocsAfter = await state.collection.find().exec();
                assert.strictEqual(stateDocsAfter.length, 1, 'stateDocsAfter must be one');

                assert.strictEqual(state.a, amount);

                state.collection.database.remove();
            });
            it('should restore the last state after a reload when writes happen while the automatic cleanup runs', async () => {
                type CounterState = {
                    [key: string]: number;
                };
                const databaseName = randomToken(10);
                const storage = useSchemaValidator ? wrappedValidateAjvStorage({
                    storage: config.storage.getStorage()
                }) : config.storage.getStorage();
                const openState = async (cleanupPolicy?: Partial<RxCleanupPolicy>) => {
                    const database = await createRxDatabase({
                        name: databaseName,
                        storage,
                        cleanupPolicy
                    });
                    return database.addState<CounterState>();
                };

                // fill the state while no cleanup runs
                const initialWrites = 10;
                let state = await openState();
                await state.set('', () => ({ k0: 0 }));
                let t = 1;
                while (t < initialWrites) {
                    const value = t;
                    await state.set('k' + value, () => value);
                    t++;
                }
                await state.collection.database.close();

                // reopen so that the cleanup directly starts
                state = await openState({
                    awaitReplicationsInSync: false,
                    minimumCollectionAge: 0,
                    runEach: 1000 * 60 * 60,
                    waitForLeadership: false
                });
                /**
                 * Write to the state each time it emits,
                 * like an app that stores a derived value.
                 * The first emit comes from the cleanup, so these
                 * writes happen while the cleanup still runs.
                 */
                const writesDuringCleanup = 5;
                const derivedWrites: Promise<void>[] = [];
                const currentState = state;
                const sub = currentState.$.subscribe(() => {
                    if (derivedWrites.length < writesDuringCleanup) {
                        const value = initialWrites + derivedWrites.length;
                        derivedWrites.push(
                            currentState.set('k' + value, () => value)
                        );
                    }
                });
                // wait until the cleanup has removed the old operations
                await waitUntil(async () => {
                    const docs = await currentState.collection.find().exec();
                    return derivedWrites.length === writesDuringCleanup && docs.length <= writesDuringCleanup + 1;
                });
                sub.unsubscribe();
                await Promise.all(derivedWrites);

                const stateBeforeClose = state.get();
                assert.strictEqual(Object.keys(stateBeforeClose).length, initialWrites + writesDuringCleanup);
                await state.collection.database.close();

                state = await openState();
                assert.deepStrictEqual(state.get(), stateBeforeClose);
                await state.collection.database.remove();
            });
            it('should not lose a set() that is called while the automatic cleanup runs', async () => {
                type CounterState = {
                    [key: string]: number;
                };
                const storage = useSchemaValidator ? wrappedValidateAjvStorage({
                    storage: config.storage.getStorage()
                }) : config.storage.getStorage();
                const database = await createRxDatabase({
                    name: randomToken(10),
                    storage,
                    cleanupPolicy: {
                        awaitReplicationsInSync: false,
                        minimumCollectionAge: 0,
                        minimumDeletedTime: 0,
                        runEach: 0,
                        waitForLeadership: false
                    }
                });
                const state = await database.addState<CounterState>();

                const expected: CounterState = {};
                let counter = 0;
                const writeNext = () => {
                    const value = counter++;
                    expected['k' + value] = value;
                    return state.set('k' + value, () => value);
                };

                const rounds = 4;
                for (let round = 0; round < rounds; round++) {
                    // let the cleanup of the previous round finish
                    await wait(50);

                    /**
                     * The cleanup starts when the database is idle after a write,
                     * and it only merges the state when there are more than 5 writes.
                     * The idle calls are resolved in the order of their requests,
                     * so the cleanup starts right after this one.
                     */
                    const idlePromise = database.requestIdlePromise();
                    for (let i = 0; i < 6; i++) {
                        await writeNext();
                    }
                    await idlePromise;
                    // the next idle call is resolved three timeouts after the previous one
                    await wait(0);
                    await wait(0);
                    await wait(0);

                    /**
                     * Now the cleanup reads the state documents from the storage.
                     * While writes arrive, that read is repeated for some time,
                     * so the writes must go on until the cleanup has stored the merged state.
                     * Each set() is called directly after the previous one has resolved.
                     */
                    const startTime = Date.now();
                    let writes = 0;
                    while (Date.now() - startTime < 100 || writes < 10) {
                        await writeNext();
                        writes++;
                    }
                    assert.deepStrictEqual(state.get(), expected);
                }

                /**
                 * The cleanup still runs in the background.
                 * All RxState cleanups run in one shared queue, so a cleanup
                 * that is cut off by removing its database
                 * would block the cleanup of the other tests.
                 * Wait until the database is idle and the amount
                 * of state documents no longer changes.
                 */
                let lastDocsAmount = -1;
                let unchangedChecks = 0;
                await waitUntil(async () => {
                    await database.requestIdlePromise();
                    const docsAmount = (await state.collection.find().exec()).length;
                    unchangedChecks = docsAmount === lastDocsAmount ? unchangedChecks + 1 : 0;
                    lastDocsAmount = docsAmount;
                    return unchangedChecks >= 3;
                }, undefined, 50);

                await database.remove();
            });
            it('should run the automatic cleanup after another database was removed while its cleanup was running', async () => {
                type CounterState = {
                    [key: string]: number;
                };
                const storage = useSchemaValidator ? wrappedValidateAjvStorage({
                    storage: config.storage.getStorage()
                }) : config.storage.getStorage();
                const openState = async () => {
                    const database = await createRxDatabase({
                        name: randomToken(10),
                        storage,
                        cleanupPolicy: {
                            awaitReplicationsInSync: false,
                            minimumCollectionAge: 0,
                            minimumDeletedTime: 0,
                            runEach: 0,
                            waitForLeadership: false
                        }
                    });
                    return database.addState<CounterState>();
                };

                /**
                 * Which step of the cleanup is running when the database
                 * gets removed depends on the timing, so this is done several times.
                 * Slow storages get fewer rounds to stay inside of the test timeout.
                 */
                const maxRounds = 10;
                const roundsStartTime = Date.now();
                for (let round = 0; round < maxRounds && Date.now() - roundsStartTime < 3000; round++) {
                    const state = await openState();
                    const database = state.collection.database;
                    let counter = 0;
                    const writeNext = () => {
                        const value = counter++;
                        return state.set('k' + value, () => value);
                    };

                    /**
                     * The cleanup starts when the database is idle after a write,
                     * and it only merges the state when there are more than 5 writes.
                     * The idle calls are resolved in the order of their requests,
                     * so the cleanup starts right after this one.
                     */
                    const idlePromise = database.requestIdlePromise();
                    for (let i = 0; i < 6; i++) {
                        await writeNext();
                    }
                    await idlePromise;
                    // the next idle call is resolved three timeouts after the previous one
                    await wait(0);
                    await wait(0);
                    await wait(0);

                    /**
                     * Now the cleanup reads the state documents from the storage.
                     * While writes arrive, that read is repeated for some time,
                     * so the cleanup is still running when the database gets removed.
                     * All writes of the app are awaited before.
                     */
                    const startTime = Date.now();
                    while (Date.now() - startTime < 30) {
                        await writeNext();
                    }
                    await database.remove();
                }

                // the cleanup of a database that is created afterwards must still run
                const lastState = await openState();
                const writes = 10;
                for (let i = 0; i < writes; i++) {
                    await lastState.set('k' + i, () => i);
                }
                await waitUntil(async () => {
                    const docs = await lastState.collection.find().exec();
                    return docs.length <= 5;
                });
                assert.strictEqual(Object.keys(lastState.get()).length, writes);

                await lastState.collection.database.remove();
            });
        });
        describe('multiInstance', () => {
            if (
                !config.storage.hasMultiInstance ||
                config.storage.name === 'remote' // TODO
            ) {
                return;
            }
            it('write with two states at once', async () => {
                const databaseName = randomToken(10);
                const state1 = await getState(databaseName);
                const state2 = await getState(databaseName);
                await state1.set('a', () => 0);
                await Promise.all([
                    state1.set('a', plusOne),
                    state2.set('a', plusOne),
                ]);
                await waitUntil(() => state1.a === 2);
                await waitUntil(() => state2.a === 2);
                state1.collection.database.close();
                state2.collection.database.close();
            });
            it('write with two states to nested at once', async () => {
                const databaseName = randomToken(10);
                const state1 = await getState(databaseName);
                const state2 = await getState(databaseName);
                await state1.set('nes', () => {
                    return { ted: 'foo' };
                });
                await Promise.all([
                    state1.set('nes.ted', () => 'foo2'),
                    state2.set('nes.ted', () => 'foo2')
                ]);

                await waitUntil(() => state1.nes?.ted === 'foo2');
                await waitUntil(() => state2.nes?.ted === 'foo2');

                state1.collection.database.close();
                state2.collection.database.close();
            });
            it('get changes from other state', async () => {
                const databaseName = randomToken(10);
                const state1 = await getState(databaseName);
                const state2 = await getState(databaseName);
                await state1.set('nes', () => {
                    return { ted: 'foo' };
                });

                await waitUntil(() => state1.nes?.ted === 'foo');
                await waitUntil(() => state2.nes?.ted === 'foo');

                await state2.set('nes.ted', () => 'foo2');

                await waitUntil(() => state1.nes?.ted === 'foo2');
                await waitUntil(() => state2.nes?.ted === 'foo2');

                state1.collection.database.close();
                state2.collection.database.close();
            });
            it('close() and a pending set() must settle when the other instance wrote at the same time', async () => {
                const databaseName = randomToken(10);
                const state1 = await getState(databaseName);
                const state2 = await getState(databaseName);
                await state1.set('a', () => 0);
                await waitUntil(() => state2.a === 0);

                const set2 = state2.set('b', () => 1);
                const set1 = state1.set('a', () => 2);
                const closePromise = state1.collection.database.close();

                const settled = await Promise.race([
                    Promise.all([set1, closePromise, set2]),
                    wait(isFastMode() ? 2000 : 5000).then(() => 'timeout' as const)
                ]);
                if (settled === 'timeout') {
                    // do not await the close of the hanging instance
                    state2.collection.database.close();
                    assert.fail('set() or close() did not settle');
                }
                assert.strictEqual(settled[1], true);

                // the write of the closed instance is stored
                await waitUntil(() => state2.a === 2 && state2.b === 1);

                // the remaining instance still works and a new one recovers the same state
                await state2.set('b', plusOne);
                const state3 = await getState(databaseName);
                assert.deepStrictEqual(state3.get(), { a: 2, b: 2 });
                assert.deepStrictEqual(state3.get(), state2.get());

                await state3.collection.database.close();
                await state2.collection.database.close();
            });
            it('should not throw when two instances run the cleanup at the same time', async () => {
                const databaseName = randomToken(10);
                const state1 = await getState(databaseName);
                const state2 = await getState(databaseName);
                for (let i = 1; i <= 10; i++) {
                    await state1.set('a', () => i);
                }
                await waitUntil(() => state2.a === 10);

                /**
                 * The automatic cleanup of instances in different browser tabs
                 * can run at the same time when the cleanupPolicy
                 * has waitForLeadership: false.
                 * The hooks let both cleanups read the old operation documents
                 * before one of them removes these documents.
                 */
                const statesInRemove = new Set<RxState<TestState, ReactivityType>>();
                let bothInRemove: () => void = () => { };
                const bothInRemovePromise = new Promise<void>(res => bothInRemove = res);
                [state1, state2].forEach(state => {
                    state.collection.preRemove(async () => {
                        statesInRemove.add(state);
                        if (statesInRemove.size === 2) {
                            bothInRemove();
                        }
                        await bothInRemovePromise;
                    }, false);
                });
                await Promise.all([
                    state1._cleanup(),
                    state2._cleanup()
                ]);

                const stateDocsAfter = await state1.collection.find().exec();
                assert.ok(stateDocsAfter.length <= 2, 'the old operations must be removed');
                await state2.set('b', () => 1);
                const state3 = await getState(databaseName);
                assert.deepStrictEqual(state3.get(), { a: 10, b: 1 });

                await state1.collection.database.close();
                await state2.collection.database.close();
                await state3.collection.database.close();
            });
            it('should not miss a write of another instance that happens while the state is created', async () => {
                type CounterState = {
                    [key: string]: number;
                };
                const databaseName = randomToken(10);
                const database1 = await getDatabase(databaseName);
                const state1 = await database1.addState<CounterState>();
                await state1.set('before', () => 1);

                /**
                 * In each round the first instance writes at a different
                 * point in time while the state of the second instance is created.
                 */
                const rounds = config.storage.name.includes('random-delay') ? 5 : 50;
                for (let round = 0; round < rounds; round++) {
                    const database2 = await getDatabase(databaseName);
                    const writeDuringCreation = (async () => {
                        for (let i = 0; i < round; i++) {
                            await Promise.resolve();
                        }
                        await state1.set('during' + round, () => round);
                    })();
                    const state2 = await database2.addState<CounterState>();
                    await writeDuringCreation;

                    /**
                     * No further write happens here, so the write
                     * must be part of the state without a later event.
                     */
                    await waitUntil(() => state2.get('during' + round) === round, 2000);

                    assert.deepStrictEqual(state2.get(), state1.get());
                    await database2.close();
                }
                await database1.close();
            });
            runXTimes(1, () => {
                it('should have a deterministic output when 2 instances write at the same time', async () => {
                    // TODO shouldn't we fix this test for these storages?
                    if (
                        config.storage.name.includes('random-delay') ||
                        config.storage.name === 'remote' ||
                        config.storage.name === 'sqlite-trial' ||
                        isDeno
                    ) {
                        return;
                    }

                    const databaseName = randomToken(10);
                    const state1 = await getState(databaseName);
                    const state2 = await getState(databaseName);

                    await state1.set('a', () => 0);

                    /**
                     * This test randomly failed,
                     * so make sure to run on a big amount.
                    */
                    const amount = isFastMode() ? 100 : 1000;
                    const promises: Promise<any>[] = [];
                    let t = 0;
                    while (t < amount) {
                        t++;
                        promises.push(state1.set('a', plusOne));
                        promises.push(state2.set('a', plusOne));
                        if (randomBoolean() && randomBoolean()) {
                            await wait(randomNumber(0, 10));
                        }
                    }
                    await Promise.all(promises);
                    await waitUntil(() => {
                        return state2.a === amount * 2;
                    }, undefined, 50);
                    await waitUntil(() => state1.a === amount * 2, undefined, 50);

                    state1.collection.database.close();
                    state2.collection.database.close();
                });
            });
            it('should have a deterministic output when 2 instances write to different fields', async () => {
                if (
                    config.storage.name.includes('random-delay') ||
                    config.storage.name === 'remote' ||
                    config.storage.name === 'sqlite-trial' ||
                    isDeno
                ) {
                    return;
                }
                const databaseName = randomToken(10);
                const state1 = await getState(databaseName);
                const state2 = await getState(databaseName);

                await state1.set('a', () => 0);
                await state2.set('b', () => 0);

                let t = 0;
                const amount = isFastMode() ? 100 : 1000;
                const promises: Promise<any>[] = [];
                while (t < amount) {
                    t++;
                    promises.push(state1.set('a', plusOne));
                    promises.push(state2.set('b', plusOne));
                    if (randomBoolean() && randomBoolean()) {
                        await wait(randomNumber(0, 10));
                    }
                }
                await Promise.all(promises);
                await waitUntil(() => {
                    return state1.get('a') === amount &&
                        state2.get('a') === amount &&
                        state1.get('b') === amount &&
                        state2.get('b') === amount;
                }, 10000, 10);

                assert.strictEqual(state1.get('a'), amount);
                assert.strictEqual(state2.get('a'), amount);
                assert.strictEqual(state1.get('b'), amount);
                assert.strictEqual(state2.get('b'), amount);

                state1.collection.database.close();
                state2.collection.database.close();
            });
            it('should recover the same state from disc on the other side', async () => {
                const databaseName = randomToken(10);
                let state = await getState(databaseName);
                await state.set('a', () => 0);
                await state.set('a', () => 1);
                await state.set('a', () => 2);
                await state.collection.database.close();

                state = await getState(databaseName);
                assert.strictEqual(state.a, 2);
                await state.set('a', () => 3);
                await state._cleanup();
                await state.collection.database.close();

                state = await getState(databaseName);
                assert.strictEqual(state.a, 3);
                await state.collection.database.close();
            });
            /**
             * @link https://github.com/pubkey/rxdb/pull/6084
             */
            it('should emit the correct data for all states', async () => {
                const databaseName = randomToken(10);
                const state1 = await getState(databaseName);
                const state2 = await getState(databaseName);

                const emitted1: any[] = [];
                state1.get$('a').subscribe(v => {
                    emitted1.push(v);
                });
                const emitted2: any[] = [];
                state2.get$('a').subscribe(v => {
                    emitted2.push(v);
                });

                await state1.set('a', () => 0);
                await state2.set('a', () => 1);
                await state1.set('a', () => 2);

                await waitUntil(() => emitted1.length === 4);
                await waitUntil(() => emitted2.length === 4);

                assert.deepStrictEqual(emitted1, [
                    undefined,
                    0,
                    1,
                    2
                ]);
                assert.deepStrictEqual(emitted2, [
                    undefined,
                    0,
                    1,
                    2
                ]);

                assert.strictEqual(state1.get('a'), 2);
                assert.strictEqual(state2.get('a'), 2);

                state1.collection.database.close();
                state2.collection.database.close();
            });
            it('should not lose a write when eventReduce is disabled and the events of the other instance arrive delayed', async () => {
                type CounterState = {
                    a?: number;
                    cnt?: number;
                };
                const storage = useSchemaValidator ? wrappedValidateAjvStorage({
                    storage: config.storage.getStorage()
                }) : config.storage.getStorage();
                const databaseName = randomToken(10);
                const openState = async () => {
                    const database = await createRxDatabase({
                        name: databaseName,
                        storage,
                        multiInstance: true,
                        ignoreDuplicate: true,
                        eventReduce: false
                    });
                    const state: RxState<CounterState> = await database.addState<CounterState>();
                    return state;
                };
                const increment = (v?: number) => (v ? v : 0) + 1;
                const state1 = await openState();
                const state2 = await openState();

                const rounds = 20;
                for (let round = 1; round <= rounds; round++) {
                    await state1.set('a', () => round);
                    await Promise.all([
                        state1.set('a', () => round + 0.5),
                        state1.set('cnt', increment),
                        state2.set('cnt', increment)
                    ]);
                    const expected = { a: round + 0.5, cnt: round * 2 };
                    try {
                        await waitUntil(() => deepEqual(state1.get(), expected) && deepEqual(state2.get(), expected), 2000);
                    } catch (err) {
                        assert.deepStrictEqual(
                            [state1.get(), state2.get()],
                            [expected, expected],
                            'wrong state in round ' + round
                        );
                    }
                }

                const freshState = await openState();
                assert.deepStrictEqual(freshState.get(), { a: rounds + 0.5, cnt: rounds * 2 });
                assert.deepStrictEqual(state1.get(), freshState.get());
                assert.deepStrictEqual(state2.get(), freshState.get());

                await state1.collection.database.close();
                await state2.collection.database.close();
                await freshState.collection.database.remove();
            });
            it('should not lose a set() whose operation id was deleted by the cleanup of another instance during the write', async () => {
                type CounterState = {
                    [key: string]: number;
                };
                const storage = useSchemaValidator ? wrappedValidateAjvStorage({
                    storage: config.storage.getStorage()
                }) : config.storage.getStorage();
                const databaseName = randomToken(10);
                const openState = async (cleanupPolicy: Partial<RxCleanupPolicy>) => {
                    const database = await createRxDatabase({
                        name: databaseName,
                        storage,
                        multiInstance: true,
                        ignoreDuplicate: true,
                        cleanupPolicy
                    });
                    return database.addState<CounterState>();
                };
                const stateA = await openState({
                    awaitReplicationsInSync: false,
                    minimumCollectionAge: 0,
                    runEach: 0,
                    waitForLeadership: false
                });
                const stateB = await openState({
                    minimumCollectionAge: 1000 * 60 * 60,
                    waitForLeadership: false
                });

                /**
                 * The write of B has picked its operation id
                 * and waits in a hook, like a slow tab,
                 * while A writes operations with the same ids
                 * and the cleanup of A merges and deletes them.
                 */
                let releaseB = () => { };
                const bReleased = new Promise<void>(res => releaseB = res);
                let bWaits = false;
                stateB.collection.preInsert(async () => {
                    bWaits = true;
                    await bReleased;
                }, false);
                const setB = stateB.set('b', () => 1);
                await waitUntil(() => bWaits);

                const expected: CounterState = {};
                for (let i = 0; i < 7; i++) {
                    await stateA.set('a' + i, () => i);
                    expected['a' + i] = i;
                }
                await waitUntil(async () => {
                    const docs = await stateA.collection.find().exec();
                    return docs.length === 1;
                });
                releaseB();
                await setB;
                expected.b = 1;

                await stateA.collection.database.close();
                await stateB.collection.database.close();
                const freshState = await openState({});
                assert.deepStrictEqual(freshState.get(), expected);
                await freshState.collection.database.remove();
            });
        });
        describe('replication', () => {
            if (!config.storage.hasReplication) {
                return;
            }
            type CounterState = {
                [key: string]: number;
            };
            function syncWith<StateType>(
                state: RxState<StateType, any>,
                remoteState: RxState<StateType, any>,
                pushBatchSize?: number
            ) {
                const replicationState = replicateRxCollection({
                    collection: state.collection,
                    replicationIdentifier: 'rx-state-replication-test',
                    live: true,
                    pull: {
                        handler: getPullHandler(remoteState.collection),
                        stream$: getPullStream(remoteState.collection)
                    },
                    push: {
                        handler: getPushHandler(remoteState.collection),
                        batchSize: pushBatchSize
                    }
                });
                ensureReplicationHasNoErrors(replicationState);
                return replicationState;
            }
            /**
             * Waits until the value is as expected. On a timeout
             * the assertion shows the difference.
             */
            async function awaitEqual(getValue: () => any, expected: any) {
                await waitUntil(() => deepEqual(getValue(), expected), 5000).catch(() => { });
                assert.deepStrictEqual(getValue(), expected);
            }
            async function openCounterState(name: string, cleanupPolicy?: Partial<RxCleanupPolicy>) {
                const database = await createRxDatabase({
                    name,
                    storage: useSchemaValidator ? wrappedValidateAjvStorage({
                        storage: config.storage.getStorage()
                    }) : config.storage.getStorage(),
                    cleanupPolicy
                });
                return database.addState<CounterState>();
            }
            const CLEANUP_POLICY: Partial<RxCleanupPolicy> = {
                awaitReplicationsInSync: false,
                minimumCollectionAge: 0,
                runEach: 1000 * 60 * 60,
                waitForLeadership: false
            };
            it('should sync a write that was done after the last sync', async () => {
                const stateA = await getState();
                const stateB = await getState();
                await stateA.set('a', () => 1);

                const replicationState = syncWith(stateA, stateB);
                await replicationState.awaitInSync();
                await waitUntil(() => stateB.get('a') === 1);

                await stateB.set('b', () => 2);
                await waitUntil(() => stateA.get('b') === 2);
                await replicationState.awaitInSync();

                assert.deepStrictEqual(stateA.get(), { a: 1, b: 2 });
                assert.deepStrictEqual(stateB.get(), { a: 1, b: 2 });

                await stateA.collection.database.close();
                await stateB.collection.database.close();
            });
            /**
             * Waits until the operations document of stateB
             * has replaced the one of stateA in the storage.
             */
            async function awaitConflictResolved(state: RxState<TestState, ReactivityType>) {
                await waitUntil(async () => {
                    const docs = await state.collection.find().exec();
                    return docs.length === 1 && docs[0].ops[0].k === 'b';
                });
            }
            it('should have the same state in memory as after a reload when both sides have written before the sync', async () => {
                if (!config.storage.hasPersistence) {
                    return;
                }
                const databaseName = randomToken(10);
                const stateA = await getState(databaseName);
                const stateB = await getState();
                await stateA.set('a', () => 1);
                await stateB.set('b', () => 2);

                const replicationState = syncWith(stateA, stateB);
                await awaitConflictResolved(stateA);
                await replicationState.awaitInSync();
                await awaitEqual(() => stateA.get(), { b: 2 });

                // a write after the sync must run on the stored state
                await stateA.set('b', plusOne);
                const inMemory = stateA.get();
                assert.deepStrictEqual(inMemory, { b: 3 });
                await replicationState.awaitInSync();
                await waitUntil(() => stateB.get('b') === 3);

                await stateA.collection.database.close();
                const reloadedStateA = await getState(databaseName);
                assert.deepStrictEqual(reloadedStateA.get(), inMemory);

                await reloadedStateA.collection.database.close();
                await stateB.collection.database.close();
            });
            it('should emit the stored state when both sides have written before the sync', async () => {
                const stateA = await getState();
                const stateB = await getState();
                await stateA.set('a', () => 1);
                await stateB.set('b', () => 2);

                const emitted: TestState[] = [];
                const emittedA: (number | undefined)[] = [];
                const emittedB: (number | undefined)[] = [];
                const subs = [
                    stateA.$.subscribe(state => emitted.push(state)),
                    stateA.get$('a').subscribe(value => emittedA.push(value)),
                    stateA.get$('b').subscribe(value => emittedB.push(value))
                ];

                const replicationState = syncWith(stateA, stateB);
                await awaitConflictResolved(stateA);
                await replicationState.awaitInSync();
                await awaitEqual(() => lastOfArray(emitted), { b: 2 });
                await awaitEqual(() => emittedA, [1, undefined]);
                await awaitEqual(() => emittedB, [undefined, 2]);

                subs.forEach(sub => sub.unsubscribe());
                await stateA.collection.database.close();
                await stateB.collection.database.close();
            });
            it('should rebuild the state of another instance of the same database when both sides have written before the sync', async () => {
                if (!config.storage.hasMultiInstance) {
                    return;
                }
                const databaseName = randomToken(10);
                const stateA = await getState(databaseName);
                const otherStateA = await getState(databaseName);
                const stateB = await getState();
                await stateA.set('a', () => 1);
                await waitUntil(() => otherStateA.get('a') === 1);
                await stateB.set('b', () => 2);

                const replicationState = syncWith(stateA, stateB);
                await awaitConflictResolved(stateA);
                await replicationState.awaitInSync();
                await awaitEqual(() => stateA.get(), { b: 2 });
                await awaitEqual(() => otherStateA.get(), { b: 2 });

                await otherStateA.set('b', plusOne);
                assert.deepStrictEqual(otherStateA.get(), { b: 3 });
                await awaitEqual(() => stateA.get(), { b: 3 });

                await stateA.collection.database.close();
                await otherStateA.collection.database.close();
                await stateB.collection.database.close();
            });
            it('should have the same state in memory as after a reload when the cleanup of the other side deleted operations', async () => {
                if (!config.storage.hasPersistence) {
                    return;
                }
                const nameA = randomToken(10);
                const nameB = randomToken(10);
                const writes = 7;

                // both sides are in sync
                let stateA = await openCounterState(nameA);
                let stateB = await openCounterState(nameB);
                for (let i = 0; i < writes; i++) {
                    await stateA.set('k' + i, () => i);
                }
                let replicationState = syncWith(stateA, stateB);
                await replicationState.awaitInSync();
                await waitUntil(() => stateB.get('k' + (writes - 1)) === writes - 1);
                await replicationState.cancel();
                await stateA.collection.database.close();

                // B writes while A runs the cleanup without a connection
                await stateB.set('b', () => 2);
                stateA = await openCounterState(nameA, CLEANUP_POLICY);
                const cleanedStateA = stateA;
                await waitUntil(async () => {
                    const docs = await cleanedStateA.collection.find().exec();
                    return docs.length === 1;
                });

                /**
                 * The merged operations document of A loses the conflict
                 * and the deletions of A are replicated to B.
                 */
                replicationState = syncWith(stateA, stateB);
                const syncedStateB = stateB;
                await waitUntil(async () => {
                    const docs = await syncedStateB.collection.find().exec();
                    return docs.length === 1;
                });
                await replicationState.awaitInSync();
                await awaitEqual(() => syncedStateB.get(), { b: 2 });
                await awaitEqual(() => cleanedStateA.get(), { b: 2 });

                await replicationState.cancel();
                await stateB.collection.database.close();
                stateB = await openCounterState(nameB);
                assert.deepStrictEqual(stateB.get(), { b: 2 });

                await stateA.collection.database.close();
                await stateB.collection.database.close();
            });
            it('should have the same state in memory as after a reload when the other side has written the ids of operations that the cleanup deleted', async () => {
                if (!config.storage.hasPersistence) {
                    return;
                }
                const nameA = randomToken(10);
                let stateA = await openCounterState(nameA);
                const stateB = await openCounterState(randomToken(10));
                const expected: CounterState = {};
                for (let i = 0; i < 7; i++) {
                    await stateA.set('a' + i, () => i);
                }
                for (let i = 0; i < 8; i++) {
                    await stateB.set('b' + i, () => i);
                    expected['b' + i] = i;
                }

                // the cleanup of A deletes the operations 0 to 6 and stores the state as operation 7
                await stateA.collection.database.close();
                stateA = await openCounterState(nameA, CLEANUP_POLICY);
                const cleanedStateA = stateA;
                await waitUntil(async () => {
                    const docs = await cleanedStateA.collection.find().exec();
                    return docs.length === 1;
                });

                /**
                 * All 8 operations of A conflict with the ones of B.
                 * With the small batch size, operation 7 of A is overwritten
                 * before the deleted operations get the state of B.
                 */
                const replicationState = syncWith(stateA, stateB, 2);
                await waitUntil(async () => {
                    const docs = await cleanedStateA.collection.find().exec();
                    return docs.length === 8 && docs.every(doc => doc.ops[0].k.startsWith('b'));
                });
                await replicationState.awaitInSync();
                await awaitEqual(() => cleanedStateA.get(), expected);

                await replicationState.cancel();
                await stateA.collection.database.close();
                stateA = await openCounterState(nameA);
                assert.deepStrictEqual(stateA.get(), expected);

                await stateA.collection.database.close();
                await stateB.collection.database.close();
            });
        });
        describe('issues', () => {
            /**
             * @link https://github.com/pubkey/rxdb/issues/6459
             */
            it('RxState.property$ should be stable for initial synchronous get and subsequent subscription', async () => {
                const databaseName = randomToken(10);
                const state = await getState(databaseName);
                await state.set('a', () => [{ foo: 'bar' }]);

                let initialState;
                state.a$.subscribe({
                    next: (value) => {
                        initialState = value;
                    },
                }).unsubscribe();

                const emitted: any[] = [];
                state.a$.subscribe({
                    next: (value) => {
                        emitted.push(value);
                    },
                });

                assert.strictEqual(emitted.length, 1);
                assert.deepStrictEqual(initialState, emitted[0]);

                // must be exactly the same reference
                assert.ok(initialState === emitted[0]);

                state.collection.database.close();
            });
            it('set() with empty path should pass the current state to the modifier', async () => {
                const state = await getState();

                await state.set('foo', () => 'bar');
                await state.set('a', () => 42);

                // When using empty path '', the modifier should receive the current full state
                let receivedValue: any;
                await state.set('', (prevState: any) => {
                    receivedValue = prevState;
                    return { ...prevState, b: 100 };
                });

                // The modifier should have received the current state
                assert.deepStrictEqual(receivedValue, { foo: 'bar', a: 42 });

                // The new state should include the original properties plus the new one
                assert.deepStrictEqual(state.get(), { foo: 'bar', a: 42, b: 100 });

                state.collection.database.remove();
            });
            it('should recover correct state from disk after full-state replacement with set(\'\')', async () => {
                const databaseName = randomToken(10);

                // Create state and do a full-state replacement via set('')
                let state = await getState(databaseName);
                await state.set('foo', () => 'bar');
                await state.set('a', () => 1);
                // Replace the entire state using empty path
                await state.set('', () => ({ foo: 'replaced', b: 99 }));

                // Verify in-memory state is correct before closing
                assert.deepStrictEqual(state.get(), { foo: 'replaced', b: 99 });
                await state.collection.database.close();

                // Reopen the database and recover state from disk
                state = await getState(databaseName);
                // State should match what was set before closing
                assert.deepStrictEqual(state.get(), { foo: 'replaced', b: 99 });

                await state.collection.database.remove();
            });
            /**
             * @link https://github.com/pubkey/rxdb/pull/6503
             */
            it('bad rx-state after cleanup', async () => {
                const databaseName = randomToken(10);
                const state = await getState(databaseName);

                await state.set('foo', () => 'bar1');
                await state.set('foo', () => 'bar2');
                await state.set('foo', () => 'bar3');
                await state.set('foo', () => 'bar4');
                await state.set('foo', () => 'bar5');
                await state.set('foo', () => 'bar6');

                await state._cleanup();
                assert.deepStrictEqual(state.get(), { foo: 'bar6' });
                state.collection.database.remove();
            });
            /**
             * The $ observable should not emit duplicate values
             * when a single write is performed.
             * Previously, both _ownEmits$ and collection.eventBulks$
             * would cause $ to emit for each write, resulting in
             * duplicate emissions.
             */
            it('$ observable should not emit duplicate values on a single write', async () => {
                if (isFastMode()) {
                    return;
                }
                const state = await getState();

                const emitted: any[] = [];
                state.$.subscribe(v => {
                    emitted.push(JSON.parse(JSON.stringify(v)));
                });

                // Perform a single write
                await state.set('a', () => 1);

                // Wait for any async events (like eventBulks$) to settle
                await wait(200);

                // Should have exactly 1 emission for 1 state change, not 2
                assert.strictEqual(
                    emitted.length,
                    1,
                    '$ should emit exactly once per state change but emitted ' + emitted.length + ' times: ' + JSON.stringify(emitted)
                );
                assert.deepStrictEqual(emitted[0], { a: 1 });

                // Perform a second write
                await state.set('b', () => 2);
                await wait(200);

                // Should have exactly 2 emissions total
                assert.strictEqual(
                    emitted.length,
                    2,
                    '$ should emit exactly twice for two state changes but emitted ' + emitted.length + ' times: ' + JSON.stringify(emitted)
                );
                assert.deepStrictEqual(emitted[1], { a: 1, b: 2 });

                state.collection.database.remove();
            });
            /**
             * The observable returned by get$()/property$ should emit the
             * CURRENT value when subscribed, not the value that was present
             * at the time the observable was created.
             * Previously, startWith() was eagerly evaluated at get$() call
             * time. If the state changed between getting the observable
             * reference and subscribing to it, the subscriber received a
             * stale value first and only then the current one.
             */
            it('get$() should emit the current value when subscribed, not a stale value from creation time', async () => {
                if (isFastMode()) {
                    return;
                }
                const state = await getState();
                await state.set('foo', () => 'first');

                // Capture the observable reference BEFORE the state change.
                const obs = state.foo$;

                // Change state AFTER getting the observable reference,
                // but BEFORE subscribing.
                await state.set('foo', () => 'second');

                // Let any async events settle.
                await wait(100);

                // Now subscribe. Subscriber should only see the current
                // value ('second'), not the stale one ('first').
                const emitted: any[] = [];
                const sub = obs.subscribe(v => emitted.push(v));

                await wait(100);

                assert.deepStrictEqual(
                    emitted,
                    ['second'],
                    'subscriber should receive only the current value but got: ' + JSON.stringify(emitted)
                );

                sub.unsubscribe();
                state.collection.database.remove();
            });
            /**
             * _cleanup() must return true when it is done
             * so that the cleanup plugin loop can terminate.
             * @link https://github.com/pubkey/rxdb/issues/XXXX
             */
            it('_cleanup() should return true to signal completion', async () => {
                const state = await getState();

                // Write more than 5 documents so cleanup actually runs
                await state.set('a', () => 0);
                await state.set('a', () => 1);
                await state.set('a', () => 2);
                await state.set('a', () => 3);
                await state.set('a', () => 4);
                await state.set('a', () => 5);
                await state.set('a', () => 6);

                const docsBefore = await state.collection.find().exec();
                assert.ok(docsBefore.length > 5, 'should have more than 5 docs before cleanup');

                // First cleanup call should merge documents and return true
                const firstResult = await state._cleanup();
                assert.strictEqual(firstResult, true, '_cleanup() must return true after performing cleanup');

                // Verify state is still correct
                assert.strictEqual(state.a, 6);

                const docsAfter = await state.collection.find().exec();
                assert.strictEqual(docsAfter.length, 1, 'should have merged into 1 doc');

                // Second cleanup call (no-op, < 5 docs) should also return true
                const secondResult = await state._cleanup();
                assert.strictEqual(secondResult, true, '_cleanup() must return true when no cleanup is needed');

                // State must still be correct
                assert.strictEqual(state.a, 6);

                state.collection.database.remove();
            });
            /**
             * When a modifier passed to set() throws, the write queue
             * must not be permanently broken. Subsequent writes with
             * valid modifiers should still succeed.
             */
            it('write queue should recover after a modifier throws', async () => {
                const state = await getState();

                await state.set('a', () => 1);
                assert.strictEqual(state.get('a'), 1);

                const thrownError = new Error('bad modifier');
                let caughtError: any;
                try {
                    await state.set('a', () => {
                        throw thrownError;
                    });
                } catch (err) {
                    caughtError = err;
                }
                assert.ok(caughtError, 'the first set() should reject');

                // a subsequent valid write must still succeed
                await state.set('a', () => 2);
                assert.strictEqual(state.get('a'), 2);

                // and a later write should still work
                await state.set('a', (prev: any) => prev + 1);
                assert.strictEqual(state.get('a'), 3);

                state.collection.database.remove();
            });
        });
    });
});
