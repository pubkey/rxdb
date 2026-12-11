import assert from 'assert';
import './config.ts';


import {
    schemaObjects,
    schemas,
    getConfig,
    SimpleHumanAgeDocumentType,
    isFastMode,
} from '../../plugins/test-utils/index.mjs';

import { waitUntil } from 'async-test-util';
import { Observable, firstValueFrom } from 'rxjs';
import {
    createRxDatabase,
    randomToken,
    addRxPlugin,
    RxCollection,
    RxReactivityFactory,
    isRxDatabase,
    isRxDocument
} from '../../plugins/core/index.mjs';

import { RxDBQueryBuilderPlugin } from '../../plugins/query-builder/index.mjs';
import { RxDBLocalDocumentsPlugin } from '../../plugins/local-documents/index.mjs';
import { PREACT_SIGNAL_STATE, PreactSignalReactivityLambda, PreactSignalsRxReactivityFactory } from '../../plugins/reactivity-preact-signals/index.mjs';
import { VueRefReactivityLambda, VueRxReactivityFactory } from '../../plugins/reactivity-vue/index.mjs';
import { effectScope, watch } from 'vue';
addRxPlugin(RxDBQueryBuilderPlugin);
addRxPlugin(RxDBLocalDocumentsPlugin);



/**
 * Here we test the custom reactivity that can be accessed with the
 * double dollar sign $.
 * Used for stuff like signals etc.
 */
describe('reactivity.test.ts', () => {
    type ReactivityType = {
        obs: Observable<any>;
        init: any;
    };
    const reactivity: RxReactivityFactory<ReactivityType> = {
        fromObservable(obs, init, rxDatabase) {
            // check input params
            assert.ok(isRxDatabase(rxDatabase));
            assert.strictEqual(typeof obs.subscribe, 'function');

            // return pseudo-signal
            return {
                obs,
                init
            };
        }
    };
    async function getReactivityCollection(): Promise<RxCollection<SimpleHumanAgeDocumentType, {}, {}, {}, ReactivityType>> {
        const db = await createRxDatabase({
            name: randomToken(10),
            storage: getConfig().storage.getStorage(),
            localDocuments: true,
            reactivity
        });
        await db.addCollections({
            docs: {
                schema: schemas.simpleHuman
            }
        });
        await db.docs.insert(schemaObjects.simpleHumanAge());
        return db.docs as any;
    }
    describe('RxDocument', () => {
        it('RxDocument.$$', async () => {
            const collection = await getReactivityCollection();
            // const query: RxQuery<SimpleHumanAgeDocumentType, unknown, unknown, ReactivityType> = collection.findOne();
            const query = collection.findOne();
            const doc = await query.exec(true);

            const signal = doc.$$;
            assert.ok(signal.init === doc);
            collection.database.close();
        });
        it('RxDocument.get$$()', async () => {
            const collection = await getReactivityCollection();
            const doc = await collection.findOne().exec(true);
            const signal = doc.get$$('age');
            assert.deepStrictEqual(signal.init, doc.age);
            collection.database.close();
        });
        it('RxDocument.deleted$$', async () => {
            const collection = await getReactivityCollection();
            const doc = await collection.findOne().exec(true);
            const signal = doc.deleted$$;
            assert.deepStrictEqual(signal.init, false);

            let lastEmit = false;
            signal.obs.subscribe((v: boolean) => lastEmit = v);
            await doc.remove();
            await waitUntil(() => !!lastEmit);
            collection.database.close();
        });
        it('RxDocument[proxy]$$', async () => {
            const collection = await getReactivityCollection();
            const doc = await collection.findOne().exec(true);
            const signal = (doc as any).age$$;
            assert.deepStrictEqual(signal.init, doc.age);
            collection.database.close();
        });
    });
    describe('RxLocalDocument', () => {
        it('RxLocalDocument.$$', async () => {
            const collection = await getReactivityCollection();
            const localDoc = await collection.database.insertLocal('foo', { bar: 1 });
            const signal: ReactivityType = localDoc.$$ as any;
            assert.ok(signal.init === localDoc);
            collection.database.close();
        });
        it('RxLocalDocument.get$$()', async () => {
            const collection = await getReactivityCollection();
            const localDoc = await collection.database.insertLocal('foo', { bar: 1 });
            const signal: ReactivityType = localDoc.get$$('bar') as any;
            assert.deepStrictEqual(signal.init, 1);
            collection.database.close();
        });
        it('RxLocalDocument.deleted$$', async () => {
            const collection = await getReactivityCollection();
            const localDoc = await collection.database.insertLocal('foo', { bar: 1 });
            const signal: ReactivityType = localDoc.deleted$$ as any;
            assert.deepStrictEqual(signal.init, false);

            let lastEmit = false;
            signal.obs.subscribe((v: boolean) => lastEmit = v);
            await localDoc.remove();
            await waitUntil(() => !!lastEmit);
            collection.database.close();
        });
    });
    describe('RxQuery', () => {
        it('RxQuery.find().$$', async () => {
            const collection = await getReactivityCollection();
            const query = collection.find();
            const signal = query.$$;
            assert.deepStrictEqual(signal.init, undefined);

            let lastEmit = false;
            signal.obs.subscribe((v: boolean) => lastEmit = v);
            await waitUntil(() => Array.isArray(lastEmit));
            collection.database.close();
        });
        it('RxQuery.findOne().$$', async () => {
            const collection = await getReactivityCollection();
            const query = collection.findOne();
            const signal = query.$$;
            assert.deepStrictEqual(signal.init, undefined);

            let lastEmit = false;
            signal.obs.subscribe((v: boolean) => lastEmit = v);
            await waitUntil(() => !!lastEmit);
            collection.database.close();
        });
    });
    describe('preact-signals.test.ts', () => {
        it('should get the signal and clean up correctly', async function () {
            /**
             * This test can take very long because we await the garbage collection
             * of the signal.
             */
            this.timeout(60 * 1000);
            if (
                isFastMode() ||
                !(global as any).gc ||
                getConfig().storage.name.includes('random-delay')
            ) {
                return;
            }

            // trigger garbace collector very often to speed up the test
            const intervalId = setInterval(() => {
                (global as any).gc();
            }, 200);

            const db = await createRxDatabase<{ docs: any; }, any, any, PreactSignalReactivityLambda>({
                name: randomToken(10),
                storage: getConfig().storage.getStorage(),
                reactivity: PreactSignalsRxReactivityFactory
            });
            const collections = await db.addCollections({
                docs: {
                    schema: schemas.human
                }
            });
            const collection = collections.docs;

            // create signal and add it to memory
            let querySignal = collection.find().$$;
            assert.strictEqual(PREACT_SIGNAL_STATE.subscribeCount, 1);

            // check correct values
            await waitUntil(() => !!querySignal.value);
            assert.deepStrictEqual(querySignal.value, []);
            await collection.insert(schemaObjects.humanData());
            await waitUntil(() => querySignal.value.length === 1);

            // ensure unsubscribe is called when signal gets garbage collected
            querySignal = {} as any;
            await waitUntil(() => {
                return PREACT_SIGNAL_STATE.subscribeCount === 0;
            }, undefined, 200);

            clearInterval(intervalId);
            await db.close();
        });
    });
    describe('issues', () => {
        it('reactivity-vue must trigger a watcher only once per emitted value', async () => {
            const db = await createRxDatabase<{ docs: RxCollection<SimpleHumanAgeDocumentType, {}, {}, {}, VueRefReactivityLambda>; }, any, any, VueRefReactivityLambda>({
                name: randomToken(10),
                storage: getConfig().storage.getStorage(),
                reactivity: VueRxReactivityFactory
            });
            await db.addCollections({
                docs: {
                    schema: schemas.simpleHuman
                }
            });
            const doc = await db.docs.insert(schemaObjects.simpleHumanAge({ age: '1' }));

            const emitted: [string, string][] = [];
            const scope = effectScope();
            scope.run(() => {
                watch(doc.age$$, (newValue, oldValue) => {
                    emitted.push([oldValue, newValue]);
                }, { flush: 'sync' });
            });

            await doc.incrementalPatch({ age: '2' });
            await waitUntil(() => emitted.length > 0);
            assert.deepStrictEqual(emitted, [['1', '2']]);

            scope.stop();
            await db.close();
        });
        it('RxDocument.$$ and RxLocalDocument.$$ must pass a document instance as initial value', async () => {
            const collection = await getReactivityCollection();
            const doc = await collection.findOne().exec(true);

            const signal = doc.$$;
            assert.ok(isRxDocument(signal.init));
            assert.strictEqual(signal.init.age, doc.age);
            assert.deepStrictEqual(signal.init.toJSON(), doc.toJSON());

            /**
             * The initial value must have the same shape
             * as the values that are emitted afterwards.
             */
            const emitted = await firstValueFrom(signal.obs);
            assert.ok(isRxDocument(emitted));
            assert.ok(signal.init === emitted);

            const localDoc = await collection.database.insertLocal<{ bar: number; }>('foo', { bar: 1 });
            const localSignal: ReactivityType = localDoc.$$ as any;
            assert.strictEqual(typeof localSignal.init.get, 'function');
            assert.strictEqual(localSignal.init.get('bar'), 1);
            assert.deepStrictEqual(localSignal.init.toJSON().data, { bar: 1 });
            const localEmitted = await firstValueFrom(localSignal.obs);
            assert.ok(localSignal.init === localEmitted);

            collection.database.close();
        });
        it('RxLocalDocument.get$() should not emit spurious values on nested object paths', async () => {
            const collection = await getReactivityCollection();
            const db = collection.database;
            const localDoc = await db.insertLocal('nested-test', {
                nested: { foo: 'bar' },
                counter: 0
            });

            // subscribe to the nested object path via get$
            const emitted: any[] = [];
            const sub = localDoc.get$('nested').subscribe((val: any) => {
                emitted.push(val);
            });

            // wait for initial emission
            await waitUntil(() => emitted.length >= 1);
            assert.deepStrictEqual(emitted[0], { foo: 'bar' });

            // update an UNRELATED field - should NOT cause get$('nested') to re-emit
            await localDoc.incrementalPatch({ counter: 1 });
            await localDoc.incrementalPatch({ counter: 2 });

            // give time for potential spurious emissions
            await new Promise(resolve => setTimeout(resolve, 200));

            // BUG: without deepEqual in distinctUntilChanged, we get spurious emissions
            // because each document revision creates new object references for nested objects
            assert.strictEqual(
                emitted.length,
                1,
                'get$ on a nested object path should not emit when an unrelated field changes, but got ' + emitted.length + ' emissions'
            );

            sub.unsubscribe();
            await db.close();
        });
        it('RxLocalDocument.get$$() should not emit spurious values on nested object paths', async () => {
            const collection = await getReactivityCollection();
            const db = collection.database;
            const localDoc = await db.insertLocal('nested-test-signal', {
                nested: { foo: 'bar' },
                counter: 0
            });

            // get the reactive value for nested object path
            const signal: ReactivityType = localDoc.get$$('nested') as any;

            // subscribe to track emissions from the underlying observable
            const emitted: any[] = [];
            const sub = signal.obs.subscribe((val: any) => {
                emitted.push(val);
            });

            await waitUntil(() => emitted.length >= 1);
            assert.deepStrictEqual(emitted[0], { foo: 'bar' });

            // update an UNRELATED field
            await localDoc.incrementalPatch({ counter: 1 });
            await localDoc.incrementalPatch({ counter: 2 });

            await new Promise(resolve => setTimeout(resolve, 200));

            assert.strictEqual(
                emitted.length,
                1,
                'get$$ on a nested object path should not emit when an unrelated field changes, but got ' + emitted.length + ' emissions'
            );

            sub.unsubscribe();
            await db.close();
        });
    });
});
