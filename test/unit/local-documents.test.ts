import assert from 'assert';
import AsyncTestUtil, { wait, waitUntil, randomString } from 'async-test-util';

import {
    schemaObjects,
    schemas,
    humansCollection,
    isNode,
    isFastMode
} from '../../plugins/test-utils/index.mjs';
import {
    createRxDatabase,
    randomToken,
    addRxPlugin,
    RxJsonSchema,
    ensureNotFalsy,
    RxLocalDocument,
    RxCollection
} from '../../plugins/core/index.mjs';


import { LOCAL_DOC_STATE_BY_PARENT_RESOLVED, RxDBLocalDocumentsPlugin } from '../../plugins/local-documents/index.mjs';
addRxPlugin(RxDBLocalDocumentsPlugin);
import config from './config.ts';
import {
    filter,
    first,
    map
} from 'rxjs/operators';
import { firstValueFrom } from 'rxjs';
import type { Subscription } from 'rxjs';

declare type TestDocType = {
    foo: string;
};

describe('local-documents.test.ts', () => {
    describe('.insertLocal()', () => {
        describe('positive', () => {
            it('should create a local document', async () => {
                const c = await humansCollection.create(0);
                const doc = await c.insertLocal('foobar', {
                    foo: 'bar'
                });
                assert.ok(doc);
                c.database.close();
            });
            it('should not find the doc because its local', async () => {
                const c = await humansCollection.create(0);
                await c.insertLocal('foobar', {
                    foo: 'bar'
                });
                const doc2 = await c.findOne().exec();
                assert.strictEqual(doc2, null);
                await c.database.close();
            });
        });
        describe('negative', () => {
            it('should throw if already exists', async () => {
                const c = await humansCollection.create(0);
                const doc = await c.insertLocal('foobar', {
                    foo: 'bar'
                });
                assert.ok(doc);
                let thrown = false;
                try {
                    await c.insertLocal('foobar', {
                        foo: 'bar2'
                    });
                } catch (err) {
                    thrown = true;
                }
                assert.ok(thrown);
                c.database.close();
            });
            it('should throw an RxError with the code CONFLICT if already exists', async () => {
                const c = await humansCollection.create(0);
                await c.insertLocal('foobar', {
                    foo: 'bar'
                });
                await AsyncTestUtil.assertThrows(
                    () => c.insertLocal('foobar', {
                        foo: 'bar2'
                    }),
                    'RxError',
                    'CONFLICT'
                );
                await c.database.insertLocal('foobar', {
                    foo: 'bar'
                });
                await AsyncTestUtil.assertThrows(
                    () => c.database.insertLocal('foobar', {
                        foo: 'bar2'
                    }),
                    'RxError',
                    'CONFLICT'
                );
                const doc = await c.upsertLocal('foobar', {
                    foo: 'bar3'
                });
                assert.strictEqual(doc.get('foo'), 'bar3');
                c.database.close();
            });
        });
    });
    describe('.getLocal()', () => {
        describe('positive', () => {
            it('should find the document', async () => {
                const c = await humansCollection.create(0);
                await c.insertLocal('foobar', {
                    foo: 'bar'
                });
                const doc = await c.getLocal('foobar');
                assert.ok(doc);
                assert.strictEqual(doc.get('foo'), 'bar');
                c.database.close();
            });
            it('should find the document twice (doc-cache)', async () => {
                const c = await humansCollection.create(0);
                await c.insertLocal('foobar', {
                    foo: 'bar'
                });
                const doc = await c.getLocal('foobar');
                const doc2 = await c.getLocal('foobar');
                assert.ok(doc);
                assert.ok(doc === doc2);
                await c.database.close();
            });
        });
        describe('negative', () => {
            it('should not find non-existing', async () => {
                const c = await humansCollection.create(0);
                const doc = await c.getLocal('foobar');
                assert.strictEqual(doc, null);
                c.database.close();
            });
            it('should return null for a deleted local document', async () => {
                const c = await humansCollection.create(0);
                const doc = await c.insertLocal('foobar', {
                    foo: 'bar'
                });

                // remove the document
                await doc.remove();

                // getLocal() should return null for deleted documents,
                // consistent with how the storage layer excludes deleted docs
                const afterRemove = await c.getLocal('foobar');
                assert.strictEqual(afterRemove, null);

                // also test on database level
                const dbDoc = await c.database.insertLocal('dblocal', {
                    foo: 'bar'
                });
                await dbDoc.remove();
                const dbAfterRemove = await c.database.getLocal('dblocal');
                assert.strictEqual(dbAfterRemove, null);

                c.database.close();
            });
        });
    });
    describe('.$', () => {
        it('should return the full RxLocaDocument, not just the data', async () => {
            const c = await humansCollection.create(0);
            const doc = await c.insertLocal('foobar', {
                foo: 'bar'
            });
            const emitted: RxLocalDocument<any, any>[] = [];
            doc.$.subscribe(fullDoc => {
                emitted.push(fullDoc);
            });
            await waitUntil(() => emitted.length === 1);
            await doc.incrementalPatch({ foo: 'bar2' });
            await waitUntil(() => emitted.length === 2);

            emitted.forEach(fullDoc => {
                // ensure it is a full RxLocalDocument instance
                assert.ok(fullDoc.primary);
            });

            // 2nd must have updated data
            assert.strictEqual(emitted[1].get('foo'), 'bar2');

            c.database.close();
        });
        it('should emit the latest state when subscribed after a write that happened after accessing .$', async () => {
            const c = await humansCollection.create(0);
            const doc = await c.insertLocal<TestDocType>('foobar', {
                foo: 'bar'
            });
            const obs = doc.$;
            await doc.incrementalPatch({ foo: 'bar2' });

            const emitted: string[] = [];
            const sub = obs.subscribe(d => emitted.push(d.get('foo')));
            await wait(50);

            assert.deepStrictEqual(emitted, ['bar2']);

            sub.unsubscribe();
            await c.database.close();
        });
    });
    describe('.get$()', () => {
        it('should observe a field inside of an object field named item', async () => {
            const c = await humansCollection.create(0);
            const doc = await c.insertLocal('cart', {
                item: {
                    name: 'apple'
                }
            });
            assert.strictEqual(await firstValueFrom(doc.get$('item.name')), 'apple');
            await doc.incrementalPatch({
                item: {
                    name: 'pear'
                }
            });
            assert.strictEqual(await firstValueFrom(doc.get$('item.name')), 'pear');
            await c.database.close();
        });
    });
    describe('incremental mutation functions', () => {
        type LocalDocType = {
            foo: string;
            added?: string;
        };
        describe('.incrementalPatch()', () => {
            it('should modify the data', async () => {
                const c = await humansCollection.create(0);
                let doc = await c.upsertLocal<LocalDocType>(
                    'foobar',
                    {
                        foo: 'bar'
                    }
                );

                doc = await doc.incrementalPatch({
                    added: 'foo'
                });

                assert.strictEqual(doc.get('foo'), 'bar');
                assert.strictEqual(doc.get('added'), 'foo');

                c.database.close();
            });
        });
        describe('.incrementalModify()', () => {
            it('should modify the data', async () => {
                const c = await humansCollection.create(0);
                let doc: RxLocalDocument<RxCollection<any>, LocalDocType> = await c.upsertLocal<LocalDocType>('foobar', {
                    foo: 'bar'
                });

                doc = await doc.incrementalModify(data => {
                    data.added = 'foo';
                    return data;
                });

                assert.strictEqual(doc.get('foo'), 'bar');
                assert.strictEqual(doc.get('added'), 'foo');

                c.database.close();
            });
        });
    });
    describe('non-incremental mutation functions', () => {
        type LocalDocType = {
            foo: string;
            added?: string;
        };
        describe('.patch()', () => {
            it('should patch the data and return the updated document', async () => {
                const c = await humansCollection.create(0);
                const doc = await c.insertLocal<LocalDocType>('foobar', {
                    foo: 'bar'
                });

                const updated = await doc.patch({
                    added: 'foo'
                });
                assert.deepStrictEqual(updated.toJSON().data, { foo: 'bar', added: 'foo' });

                const fromStorage = ensureNotFalsy(await c.getLocal<LocalDocType>('foobar'));
                assert.deepStrictEqual(fromStorage.toJSON(), {
                    id: 'foobar',
                    data: { foo: 'bar', added: 'foo' }
                });

                c.database.close();
            });
            it('should remove a field when it is patched to undefined', async () => {
                const c = await humansCollection.create(0);
                const doc = await c.insertLocal<LocalDocType>('foobar', {
                    foo: 'bar',
                    added: 'foo'
                });

                const patched = await doc.patch({ added: undefined });
                assert.deepStrictEqual(Object.keys(patched.toJSON().data), ['foo']);

                const withAdded = await patched.incrementalPatch({ added: 'foo' });
                const incrementalPatched = await withAdded.incrementalPatch({ added: undefined });
                assert.deepStrictEqual(Object.keys(incrementalPatched.toJSON().data), ['foo']);

                c.database.close();
            });
            it('should throw a conflict when called on an outdated document', async () => {
                const c = await humansCollection.create(0);
                const doc = await c.insertLocal<LocalDocType>('foobar', {
                    foo: 'bar'
                });
                await doc.patch({ added: 'first' });
                await AsyncTestUtil.assertThrows(
                    () => doc.patch({ added: 'second' }),
                    'RxError',
                    'CONFLICT'
                );
                const fromStorage = ensureNotFalsy(await c.getLocal<LocalDocType>('foobar'));
                assert.strictEqual(fromStorage.get('added'), 'first');
                c.database.close();
            });
        });
        describe('.modify()', () => {
            it('should modify the data and return the updated document', async () => {
                const c = await humansCollection.create(0);
                const doc = await c.insertLocal<LocalDocType>('foobar', {
                    foo: 'bar'
                });

                const updated = await doc.modify(data => {
                    data.added = 'foo';
                    return data;
                });
                assert.deepStrictEqual(updated.toJSON().data, { foo: 'bar', added: 'foo' });

                const fromStorage = ensureNotFalsy(await c.getLocal<LocalDocType>('foobar'));
                assert.deepStrictEqual(fromStorage.toJSON(), {
                    id: 'foobar',
                    data: { foo: 'bar', added: 'foo' }
                });

                c.database.close();
            });
        });
    });
    describe('.getLocal$()', () => {
        const id = 'foo';
        it('should emit null when not exists', async () => {
            const c = await humansCollection.create(0);
            const cData = await c.getLocal$(id).pipe(first()).toPromise();
            const dbData = await c.database.getLocal$(id).pipe(first()).toPromise();

            assert.strictEqual(cData, null);
            assert.strictEqual(dbData, null);

            c.database.close();
        });
        it('should emit the document when exists', async () => {
            const c = await humansCollection.create(0);

            await c.insertLocal(id, {
                foo: 'bar'
            });
            await c.database.insertLocal(id, {
                foo: 'bar'
            });

            const cDoc = await c.getLocal$(id).pipe(first()).toPromise();
            const dbDoc = await c.database.getLocal$(id).pipe(first()).toPromise();

            assert.strictEqual(ensureNotFalsy(cDoc).get('foo'), 'bar');
            assert.strictEqual(ensureNotFalsy(dbDoc).get('foo'), 'bar');

            c.database.close();
        });
        it('collection: should emit again when state changed', async () => {
            const c = await humansCollection.create(0);
            const cEmits: any[] = [];
            const sub = c.getLocal$(id).subscribe((x: any) => {
                cEmits.push(x ? x.toJSON() : null);
            });

            await waitUntil(() => cEmits.length === 1);
            assert.strictEqual(cEmits[0], null);

            // insert
            await c.insertLocal(id, { foo: 'bar' });
            await waitUntil(() => cEmits.length === 2);

            assert.strictEqual(cEmits[1].data.foo, 'bar');

            // update
            await c.upsertLocal(id, { foo: 'bar2' });
            await waitUntil(() => cEmits.length === 3);
            assert.strictEqual(cEmits[2].data.foo, 'bar2');

            sub.unsubscribe();
            c.database.close();
        });
        it('database: should emit again when state changed', async () => {
            const c = await humansCollection.create(0);
            const db = c.database;

            const cEmits: any[] = [];
            const sub = db.getLocal$(id).subscribe((x) => {
                cEmits.push(x ? x.toJSON() : null);
            });

            await waitUntil(() => cEmits.length === 1);
            assert.strictEqual(cEmits[0], null);

            // insert
            await db.insertLocal(id, { foo: 'bar' });
            await waitUntil(() => cEmits.length === 2);
            assert.strictEqual(cEmits[1].data.foo, 'bar');

            // update
            await db.upsertLocal(id, { foo: 'bar2' });
            await waitUntil(() => cEmits.length === 3);
            assert.strictEqual(cEmits[2].data.foo, 'bar2');

            sub.unsubscribe();
            c.database.close();
        });
        it('database: should not emit when a local document of a collection with the same id is written', async () => {
            const c = await humansCollection.create(0);
            const db = c.database;
            await db.insertLocal(id, { foo: 'db' });

            const dbEmits: any[] = [];
            const sub = db.getLocal$(id).subscribe((x) => {
                dbEmits.push(x ? x.toJSON() : null);
            });
            await waitUntil(() => dbEmits.length === 1);

            await c.insertLocal(id, { foo: 'col' });
            await c.upsertLocal(id, { foo: 'col2' });

            // a write to the local document of the database is used as marker that all previous events have been processed
            await db.upsertLocal(id, { foo: 'db2' });
            await waitUntil(() => dbEmits.length > 1 && dbEmits[dbEmits.length - 1].data.foo === 'db2');
            await wait(isFastMode() ? 50 : 150);

            assert.deepStrictEqual(
                dbEmits.map(e => e.data.foo),
                ['db', 'db2']
            );

            sub.unsubscribe();
            c.database.close();
        });
        it('should not emit the same state twice when the document is written right after the subscription', async () => {
            const c = await humansCollection.create(0);
            const parents = [c, c.database];
            for (const parent of parents) {
                const emitted: number[] = [];
                const sub = parent.getLocal$<{ nr: number; }>(id).subscribe(doc => {
                    emitted.push(doc ? doc.toJSON().data.nr : 0);
                });
                await parent.insertLocal(id, { nr: 1 });
                await parent.upsertLocal(id, { nr: 2 });

                await waitUntil(() => emitted[emitted.length - 1] === 2);
                await wait(isFastMode() ? 50 : 150);

                emitted.forEach((nr, idx) => {
                    assert.ok(
                        idx === 0 || nr > emitted[idx - 1],
                        'must emit each state only once and in order: ' + JSON.stringify(emitted)
                    );
                });

                sub.unsubscribe();
            }
            c.database.close();
        });
        it('should emit null as last value when the document is removed right after the subscription', async () => {
            const c = await humansCollection.create(0);
            const parents = [c, c.database];
            for (const parent of parents) {
                const localDoc = await parent.insertLocal<{ nr: number; }>(id, { nr: 1 });
                const emitted: (number | null)[] = [];
                const sub = parent.getLocal$<{ nr: number; }>(id).subscribe(doc => {
                    emitted.push(doc ? doc.toJSON().data.nr : null);
                });
                await localDoc.remove();

                await waitUntil(() => emitted.includes(null));
                await wait(isFastMode() ? 50 : 150);
                assert.strictEqual(emitted[emitted.length - 1], null, JSON.stringify(emitted));

                sub.unsubscribe();
            }
            c.database.close();
        });
    });
    describe('.upsertLocal()', () => {
        describe('positive', () => {
            it('should insert when not exists', async () => {
                const c = await humansCollection.create(0);
                const doc: RxLocalDocument<any, { foo: string; }> = await c.upsertLocal<{ foo: string; }>('foobar', {
                    foo: 'bar'
                });
                assert.ok(doc);
                assert.strictEqual(doc.get('foo'), 'bar');
                c.database.close();
            });
            it('should update if the document already exists', async () => {
                const c = await humansCollection.create(0);
                const doc = await c.upsertLocal('foobar', {
                    foo: 'bar'
                });
                const doc2 = await c.upsertLocal('foobar', {
                    foo: 'bar2'
                });

                assert.strictEqual(doc2.get('foo'), 'bar2');
                assert.ok(doc !== doc2);
                c.database.close();
            });
            /**
             * @link https://github.com/pubkey/rxdb/issues/2471
             */
            it('should invoke subscription once', async () => {
                const c = await humansCollection.create(0);
                const emitted: RxLocalDocument<any, { foo: string; }>[] = [];
                const doc = await c.upsertLocal<{ foo: string; }>('foobar', {
                    foo: 'barOne',
                });
                await wait(50);
                const docSub = doc.$.subscribe(x => {
                    emitted.push(x as any);
                });
                await waitUntil(() => emitted.length === 1);
                await c.upsertLocal('foobar', {
                    foo: 'barTwo',
                });

                assert.strictEqual(emitted.length, 2);
                // first 'barOne' is emitted because.$ is a BehaviorSubject
                assert.strictEqual(emitted[0].get('foo'), 'barOne');
                // second after the change, barTwo is emitted
                assert.strictEqual(emitted[1].get('foo'), 'barTwo');

                docSub.unsubscribe();
                c.database.close();
            });
            /**
             * Regression from 17.2.0 (#8278): upsertLocal only checked docCache,
             * so a document still in storage but evicted from cache caused insertLocal + 409.
             */
            it('#8609 should update when doc exists in storage but was evicted from docCache', async () => {
                const c = await humansCollection.create(0);
                const id = 'doc-cache-eviction-test';

                await c.insertLocal(id, { time: 0 });
                assert.strictEqual((await c.getLocal(id))?.get('time'), 0);

                const state = LOCAL_DOC_STATE_BY_PARENT_RESOLVED.get(c);
                if (!state) {
                    throw new Error('Local document state not initialized on collection');
                }
                state.docCache.cacheItemByDocId.delete(id);

                const doc = await c.upsertLocal(id, { time: 42 });
                assert.strictEqual(doc.get('time'), 42);
                assert.strictEqual((await c.getLocal(id))?.get('time'), 42);

                c.database.close();
            });
            if (config.storage.hasMultiInstance) {
                it('should properly handle 409 conflicts and rerun the write when concurrently upserted from another instance', async () => {
                    if (config.storage.init) {
                        await config.storage.init();
                    }
                    const name = randomToken(10);
                    const db = await createRxDatabase({
                        name,
                        storage: config.storage.getStorage(),
                        localDocuments: true
                    });
                    const db2 = await createRxDatabase({
                        name,
                        storage: config.storage.getStorage(),
                        ignoreDuplicate: true,
                        localDocuments: true
                    });

                    const id = 'concurrency-test';

                    const [doc1, doc2] = await Promise.all([
                        db.upsertLocal(id, { val: 'from-db1' }),
                        db2.upsertLocal(id, { val: 'from-db2' })
                    ]);

                    assert.ok(doc1);
                    assert.ok(doc2);

                    await waitUntil(async () => {
                        const val1 = (await db.getLocal(id))?.get('val');
                        const val2 = (await db2.getLocal(id))?.get('val');
                        return val1 === val2;
                    });

                    const finalVal = (await db.getLocal(id))?.get('val');
                    assert.ok(finalVal === 'from-db1' || finalVal === 'from-db2');

                    await db.close();
                    await db2.close();
                });
            }
            it('should un-delete the document when a remove of the same id was queued before', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                    localDocuments: true
                });
                const doc = await db.insertLocal('a', { foo: 1 });
                const removePromise = doc.incrementalRemove();
                const upserted = await db.upsertLocal('a', { foo: 2 });
                await removePromise;
                assert.strictEqual(upserted.deleted, false);
                const found = await db.getLocal<{ foo: number; }>('a');
                assert.ok(found);
                assert.strictEqual(found.get('foo'), 2);
                await db.close();
            });
            it('should upsert after remove and create a non-deleted document', async () => {
                const c = await humansCollection.create(0);

                // insert a local document
                const doc = await c.upsertLocal<{ foo: string; }>('foobar', {
                    foo: 'bar'
                });
                assert.strictEqual(doc.get('foo'), 'bar');

                // remove it
                await doc.remove();
                const afterRemove = await c.getLocal('foobar');
                assert.strictEqual(afterRemove, null);

                // upsert again with new data
                const doc2 = await c.upsertLocal<{ foo: string; }>('foobar', {
                    foo: 'bar2'
                });

                // the upserted document must NOT be deleted
                assert.strictEqual(doc2.deleted, false);
                assert.strictEqual(doc2.get('foo'), 'bar2');

                // getLocal should also return the non-deleted document
                const doc3 = await c.getLocal<{ foo: string; }>('foobar');
                assert.ok(doc3);
                assert.strictEqual(ensureNotFalsy(doc3).deleted, false);
                assert.strictEqual(ensureNotFalsy(doc3).get('foo'), 'bar2');

                c.database.close();
            });
        });
        describe('negative', () => { });
    });
    describe('.remove()', () => {
        it('should remove the document', async () => {
            const c = await humansCollection.create(0);
            const doc = await c.upsertLocal('foobar', {
                foo: 'bar'
            });
            await doc.remove();
            const doc2 = await c.getLocal('foobar');
            assert.strictEqual(doc2, null);
            c.database.close();
        });
        it('should throw an RxError with the code CONFLICT when called on an outdated document instance', async () => {
            const c = await humansCollection.create(0);
            const doc = await c.insertLocal('foobar', {
                foo: 'bar'
            });
            await doc.incrementalPatch({
                foo: 'bar2'
            });
            await AsyncTestUtil.assertThrows(
                () => doc.remove(),
                'RxError',
                'CONFLICT'
            );
            const latest = ensureNotFalsy(await c.getLocal('foobar'));
            assert.strictEqual(latest.get('foo'), 'bar2');
            await latest.remove();
            assert.strictEqual(await c.getLocal('foobar'), null);
            c.database.close();
        });
    });
    describe('.incrementalRemove()', () => {
        it('should remove the document', async () => {
            const c = await humansCollection.create(0);
            const doc = await c.insertLocal('foobar', {
                foo: 'bar'
            });
            // outdated document instance
            await doc.incrementalPatch({ foo: 'bar2' });

            const removed = await doc.incrementalRemove();
            assert.strictEqual(removed.deleted, true);
            const doc2 = await c.getLocal('foobar');
            assert.strictEqual(doc2, null);
            c.database.close();
        });
    });
    describe('.isLocal', () => {
        it('should be true on local documents of a collection and of a database', async () => {
            const c = await humansCollection.create(0);
            const collectionDoc = await c.insertLocal('foobar', {
                foo: 'bar'
            });
            const databaseDoc = await c.database.insertLocal('foobar', {
                foo: 'bar'
            });
            const collectionDocIsLocal: true = collectionDoc.isLocal;
            const databaseDocIsLocal: true = databaseDoc.isLocal;
            assert.strictEqual(collectionDocIsLocal, true);
            assert.strictEqual(databaseDocIsLocal, true);
            c.database.close();
        });
    });
    describe('with database', () => {
        it('should be able to use local documents directly on the database', async () => {
            const c = await humansCollection.create(0);
            const db = c.database;

            const doc1 = await db.insertLocal('foobar', {
                foo: 'bar'
            });
            const doc2 = await db.getLocal('foobar');
            assert.strictEqual(doc1, doc2);
            db.close();
        });
    });
    describe('garbage collection', () => {
        it('should release a closed collection with local documents while the database stays open', async function () {
            const gc = global.gc;
            if (
                !gc ||
                config.storage.name.includes('random-delay')
            ) {
                return;
            }
            this.timeout(60 * 1000);
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });

            async function addAndCloseCollection(): Promise<WeakRef<RxCollection>> {
                const collections = await db.addCollections({
                    human: {
                        schema: schemas.human,
                        localDocuments: true
                    }
                });
                await collections.human.upsertLocal('foobar', { foo: 'bar' });
                const ref = new WeakRef(collections.human);
                await collections.human.close();
                return ref;
            }
            const weakRefs: WeakRef<RxCollection>[] = [];
            for (let i = 0; i < 3; i++) {
                weakRefs.push(await addAndCloseCollection());
            }

            const intervalId = setInterval(() => gc(), 100);
            try {
                await waitUntil(
                    () => weakRefs.every(ref => !ref.deref()),
                    10 * 1000,
                    100
                );
            } finally {
                clearInterval(intervalId);
            }

            await db.close();
        });
    });
    describe('multi-instance', () => {
        if (!config.storage.hasMultiInstance) {
            return;
        }
        it('should stream events over multi-instance', async () => {
            const name = randomToken(10);
            const db = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                localDocuments: true
            });
            const db2 = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                ignoreDuplicate: true,
                localDocuments: true
            });

            const doc1 = await db.insertLocal('foobar', {
                foo: 'bar'
            });
            let doc2: RxLocalDocument<any, any> | null;
            await waitUntil(async () => {
                doc2 = await db2.getLocal('foobar');
                return !!doc2;
            });

            await doc1.incrementalPatch({ foo: 'bar2' });
            await waitUntil(() => {
                return ensureNotFalsy(doc2).getLatest().get('foo') === 'bar2';
            }, 1000, 50);

            db.close();
            db2.close();
        });
        it('should emit deleted', async () => {
            const name = randomToken(10);
            const db = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                localDocuments: true
            });
            const db2 = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                ignoreDuplicate: true,
                localDocuments: true
            });

            const doc1 = await db.insertLocal('foobar', {
                foo: 'bar'
            });

            let doc2: RxLocalDocument<any, any> | null = undefined as any;
            await waitUntil(async () => {
                doc2 = await db2.getLocal('foobar');
                return !!doc2;
            });

            const hasEmitted = firstValueFrom(
                ensureNotFalsy(doc2).deleted$
                    .pipe(
                        map(x => {
                            return x;
                        }),
                        filter(d => d === true),
                        first()
                    )
            );
            await doc1.remove();
            await hasEmitted;

            db.close();
            db2.close();
        });
        it('should emit changes (database)', async () => {
            const name = randomToken(10);
            const db = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                localDocuments: true
            });
            const db2 = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                ignoreDuplicate: true,
                localDocuments: true
            });

            const doc1 = await db.insertLocal('foobar', {
                foo: 'bar'
            });

            await doc1.incrementalPatch({ foo: 'bar2' });

            await waitUntil(async () => {
                const doc2 = await db2.getLocal<TestDocType>('foobar');
                return doc2 && doc2.toJSON().data.foo === 'bar2';
            });

            db.close();
            db2.close();
        });
        it('should emit changes (collection)', async () => {
            const name = randomToken(10);
            const db = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
            });
            const db2 = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                ignoreDuplicate: true
            });
            const c1 = await db.addCollections({
                humans: {
                    schema: schemas.primaryHuman,
                    localDocuments: true
                }
            });

            const c2 = await db2.addCollections({
                humans: {
                    schema: schemas.primaryHuman,
                    localDocuments: true
                }
            });

            // insert on instance #1
            const doc1 = await c1.humans.insertLocal('foobar', {
                foo: 'bar'
            });

            const emitted: any[] = [];
            const sub = c1.humans.getLocal$('foobar').subscribe((x: any) => {
                emitted.push(x ? x.toJSON(true) : null);
            });
            await waitUntil(() => emitted.length === 1);


            // update on instance #2
            const doc2 = await c2.humans.getLocal<TestDocType>('foobar');
            await doc1.incrementalPatch({ foo: 'bar2' });

            await waitUntil(() => doc2 && doc2.getLatest().toJSON().data.foo === 'bar2');
            await waitUntil(() => {
                return emitted.length >= 2;
            });

            sub.unsubscribe();
            db.close();
            db2.close();
        });
        describe('reads that race with a write of another instance', () => {
            /**
             * The race depends on the timing of the storage,
             * so each test runs it several times with different documents.
             */
            const runs = 20;
            it('getLocal() must not keep an older state when the document is written during the read', async () => {
                const name = randomToken(10);
                const db = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    localDocuments: true
                });
                const db2 = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    ignoreDuplicate: true,
                    localDocuments: true
                });

                /**
                 * The local documents state of a database is created in the background.
                 * Events of writes that are done by another instance before that state exists,
                 * are not emitted on db2.$, so the state must exist before the first write.
                 */
                await db2.getLocal('foobar');

                for (let i = 0; i < runs; i++) {
                    const id = 'foobar' + i;
                    await db.insertLocal<TestDocType>(id, { foo: 'bar' });

                    const eventArrived = firstValueFrom(
                        db2.$.pipe(
                            filter(event => event.isLocal && event.documentId === id && event.documentData.data.foo === 'bar2')
                        )
                    );
                    await Promise.all([
                        db2.getLocal<TestDocType>(id),
                        db.upsertLocal<TestDocType>(id, { foo: 'bar2' })
                    ]);
                    await eventArrived;

                    const docAfterWrite = ensureNotFalsy(await db2.getLocal<TestDocType>(id));
                    assert.strictEqual(docAfterWrite.toJSON().data.foo, 'bar2');
                }

                await db.close();
                await db2.close();
            });
            it('getLocal$() must not emit an older state after a newer one', async () => {
                const name = randomToken(10);
                const db = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    localDocuments: true
                });
                const db2 = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    ignoreDuplicate: true,
                    localDocuments: true
                });

                const emittedPerRun: number[][] = [];
                const subs: Subscription[] = [];
                for (let i = 0; i < runs; i++) {
                    const id = 'foobar' + i;
                    const emitted: number[] = [];
                    emittedPerRun.push(emitted);
                    subs.push(db2.getLocal$<{ nr: number; }>(id).subscribe(doc => {
                        emitted.push(doc ? doc.toJSON().data.nr : 0);
                    }));
                    await waitUntil(() => emitted.length === 1);

                    await db.insertLocal(id, { nr: 1 });
                    await db.upsertLocal(id, { nr: 2 });
                    await db.upsertLocal(id, { nr: 3 });

                    await waitUntil(() => emitted[emitted.length - 1] === 3);
                }

                await wait(isFastMode() ? 50 : 150);
                emittedPerRun.forEach(emitted => {
                    emitted.forEach((nr, idx) => {
                        assert.ok(
                            idx === 0 || nr > emitted[idx - 1],
                            'must emit each state only once and not an older state after a newer one: ' + JSON.stringify(emitted)
                        );
                    });
                });
                subs.forEach(sub => sub.unsubscribe());

                await db.close();
                await db2.close();
            });
            it('RxLocalDocument.$ must not emit an older state when the event of another instance arrives after a later own write', async () => {
                const name = randomToken(10);
                const db = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    localDocuments: true
                });
                const db2 = await createRxDatabase({
                    name,
                    storage: config.storage.getStorage(),
                    ignoreDuplicate: true,
                    localDocuments: true
                });
                await db2.getLocal('init');

                for (let i = 0; i < runs; i++) {
                    const how = i % 2 === 0 ? 'remove' : 'patch';
                    const id = 'foobar' + i;
                    let events = 0;
                    const eventSub = db2.$.subscribe(event => {
                        if (event.isLocal && event.documentId === id) {
                            events = events + 1;
                        }
                    });
                    await db.insertLocal<TestDocType>(id, { foo: 'inserted' });

                    /**
                     * db2 reads the document from the storage and writes to it
                     * before the insert event of db has arrived at db2.
                     */
                    const doc = ensureNotFalsy(await db2.getLocal<TestDocType>(id));
                    const emitted: string[] = [];
                    const emittedDeleted: boolean[] = [];
                    const emittedFoo: string[] = [];
                    const subs = [
                        eventSub,
                        doc.$.subscribe(d => emitted.push(d.revision.split('-')[0] + '|' + d.get('foo') + '|' + d.deleted)),
                        doc.deleted$.subscribe((deleted: boolean) => emittedDeleted.push(deleted)),
                        doc.get$('foo').subscribe((foo: string) => emittedFoo.push(foo))
                    ];
                    if (how === 'remove') {
                        await doc.remove();
                    } else {
                        await doc.patch({ foo: 'patched' });
                    }
                    await waitUntil(() => events === 2);
                    await wait(0);

                    const fooAfter = how === 'remove' ? 'inserted' : 'patched';
                    assert.deepStrictEqual(
                        emitted,
                        [
                            '1|inserted|false',
                            '2|' + fooAfter + '|' + (how === 'remove')
                        ],
                        'doc.$ in run ' + i
                    );
                    assert.deepStrictEqual(
                        emittedDeleted,
                        how === 'remove' ? [false, true] : [false],
                        'doc.deleted$ in run ' + i
                    );
                    assert.deepStrictEqual(
                        emittedFoo,
                        how === 'remove' ? ['inserted'] : ['inserted', 'patched'],
                        'doc.get$() in run ' + i
                    );
                    subs.forEach(sub => sub.unsubscribe());
                }

                await db.close();
                await db2.close();
            });
        });
        it('BUG insertLocal not send to other instance', async () => {
            const name = randomToken(10);
            const db = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                localDocuments: true
            });
            const db2 = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                ignoreDuplicate: true,
                localDocuments: true
            });

            const emitted: any[] = [];
            const sub = db2.getLocal$<TestDocType>('foobar').subscribe(x => {
                emitted.push(x);
            });

            /**
             * Before inserting, we must await that the empty result set
             * was emitted. Otherwise we might miss the initial emit
             * because creating the db2 can take a long time
             * on some storages. So not awaiting here would make the test
             * timing dependent.
             */
            await waitUntil(() => emitted.length === 1);

            await db.insertLocal<TestDocType>('foobar', {
                foo: 'bar'
            });

            await waitUntil(() => {
                return emitted.length === 2;
            }, 2000, 50);
            assert.ok(emitted.pop());

            const doc = await db2.getLocal<TestDocType>('foobar');
            assert.strictEqual(doc && doc.toJSON().data.foo, 'bar');

            sub.unsubscribe();
            db.close();
            db2.close();
        });
        it('should not conflict with non-local-doc that has same id', async () => {
            const name = randomToken(10);
            const db = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                localDocuments: true
            });
            const c1 = await db.addCollections({
                humans: {
                    schema: schemas.primaryHuman,
                    localDocuments: true
                }
            });
            const db2 = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                ignoreDuplicate: true,
                localDocuments: true
            });
            const c2 = await db2.addCollections({
                humans: {
                    schema: schemas.primaryHuman,
                    localDocuments: true
                }
            });
            const docData = schemaObjects.humanData();
            docData.passportId = 'foobar';
            docData.age = 40;
            const doc = await c1.humans.insert(docData);
            const localDoc = await c1.humans.insertLocal('foobar', {
                foo: 'bar',
                age: 10
            });

            let doc2: RxLocalDocument<any, any> | null = undefined as any;
            await waitUntil(async () => {
                doc2 = await c2.humans.findOne().exec();
                return !!doc2;
            });



            let localDoc2: RxLocalDocument<any, any> | null = undefined as any;
            await waitUntil(async () => {
                localDoc2 = await c2.humans.getLocal('foobar');
                return !!localDoc2;
            });
            await doc.incrementalPatch({ age: 50 });

            await AsyncTestUtil.waitUntil(() => (doc2 as any).getLatest().age === 50);
            await AsyncTestUtil.wait(20);
            assert.strictEqual(ensureNotFalsy(localDoc2).get('age'), 10);
            await localDoc.incrementalPatch({ age: 66, foo: 'bar' });

            await AsyncTestUtil.waitUntil(() => ensureNotFalsy(localDoc2).getLatest().get('age') === 66);
            await AsyncTestUtil.wait(20);
            assert.strictEqual(ensureNotFalsy(doc2).getLatest().get('age'), 50);

            db.close();
            db2.close();
        });
    });
    describe('issues', () => {
        it('#661 LocalDocument Observer field error', async () => {
            const myCollection = await humansCollection.create(0);
            await myCollection.upsertLocal(
                'foobar', {
                foo: 'bar'
            }
            );

            const emitted: any[] = [];
            const localDoc = await myCollection.getLocal('foobar');
            ensureNotFalsy(localDoc).get$('foo').subscribe((val: any) => {
                emitted.push(val);
            });

            await AsyncTestUtil.waitUntil(() => emitted.length === 1);
            assert.strictEqual(emitted[0], 'bar');

            myCollection.database.close();
        });
        it('#663 Document conflicts with LocalDocument in the same Collection', async () => {
            const name = randomToken(10);
            const db = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
            });

            type DocData = { id: string; boundariesGrp: { bndrPlnId: string; bndrPlnNm: string; }[]; };
            const boundaryMgmtSchema: RxJsonSchema<DocData> = {
                version: 0,
                type: 'object',
                primaryKey: 'id',
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    },
                    boundariesGrp: {
                        type: 'array',
                        uniqueItems: false,
                        items: {
                            type: 'object',
                            properties: {
                                bndrPlnId: {
                                    type: 'string',
                                },
                                bndrPlnNm: {
                                    type: 'string',
                                }
                            }
                        },
                        default: [],
                    },
                }
            };
            const boundaryMgmtCols = await db.addCollections({
                human: {
                    schema: boundaryMgmtSchema,
                    localDocuments: true
                }
            });
            const boundaryMgmtCol = boundaryMgmtCols.human;

            const groups = {
                bndrPlnId: 'mygroup',
                bndrPlnNm: 'other'
            };

            // insert non-local
            await boundaryMgmtCol.insert({
                id: randomToken(12),
                boundariesGrp: [groups]
            });

            await boundaryMgmtCol.insertLocal('metadata', {
                userData: {},
                selectedBndrPlnId: 'foobar1',
                actionRev: 0,
                bndrId: 'foobar2',
                direction: 'foobar3',
            });

            // save localgrpId
            const grpId = 'foobar';
            const metadata = await boundaryMgmtCol.getLocal('metadata');

            await ensureNotFalsy(metadata).incrementalModify(docData => {
                docData.selectedBndrPlnId = grpId;
                return docData;
            });

            const data = await boundaryMgmtCol.findOne().exec(true);
            const json = data.toJSON();

            assert.deepStrictEqual(json.boundariesGrp[0], groups);

            db.close();
        });
        it('local documents not persistent on db restart', async () => {
            if (!config.storage.hasPersistence) {
                return;
            }
            if (!isNode) {
                return;
            }
            const dbName: string = randomToken(10);

            const localDocId = 'foobar';
            const localDocData = {
                foo: 'bar'
            };

            const db = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
                multiInstance: false,
                localDocuments: true
            });
            const cols = await db.addCollections({
                humans: {
                    schema: schemas.human,
                    localDocuments: true
                }
            });

            await db.insertLocal(localDocId, localDocData);
            await cols.humans.insertLocal(localDocId, localDocData);

            await db.close();

            const db2 = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
                multiInstance: false,
                localDocuments: true
            });
            const col2 = await db2.addCollections({
                humans: {
                    schema: schemas.human,
                    localDocuments: true
                }
            });

            const docDb = await db2.getLocal(localDocId);
            const docCol = await col2.humans.getLocal(localDocId);

            assert.ok(docDb);
            assert.ok(docCol);

            assert.strictEqual(docDb.get('foo'), 'bar');
            assert.strictEqual(docCol.get('foo'), 'bar');

            await db2.close();
        });
        it('doing many upsertLocal() can cause a 404 document not found', async () => {
            if (!isNode) {
                return;
            }
            const dbName: string = randomToken(10);
            const db = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
                multiInstance: false,
                localDocuments: true
            });

            const key = 'foobar';
            await db.getLocal(key);
            const doc = await db.insertLocal(key, {
                foo: 'bar'
            });
            assert.ok(doc);

            let t = 0;
            while (t < (isFastMode() ? 10 : 50)) {
                await db.upsertLocal(key, {
                    foo: randomString(10)
                });
                t++;
            }

            db.close();
        });
        it('database-level local doc $ must not be affected by collection-level local doc with same id', async () => {
            type LDType = { level: string; };
            const name = randomToken(10);
            const db = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                localDocuments: true
            });
            const cols = await db.addCollections({
                humans: {
                    schema: schemas.primaryHuman,
                    localDocuments: true
                }
            });

            const sharedId = 'shared-id';
            const dbDoc = await db.insertLocal<LDType>(sharedId, {
                level: 'db'
            });
            const colDoc = await cols.humans.insertLocal<LDType>(sharedId, {
                level: 'collection'
            });

            const dbEmitted: LDType[] = [];
            const sub = dbDoc.$.subscribe(d => {
                dbEmitted.push(d.toJSON().data as LDType);
            });
            await waitUntil(() => dbEmitted.length === 1);
            assert.strictEqual(dbEmitted[0].level, 'db');

            // update the collection-level doc: the db-level $ must NOT pick this up
            await colDoc.incrementalPatch({ level: 'collection-updated' });
            await wait(100);
            assert.strictEqual(
                dbEmitted.length,
                1,
                'database local doc observable leaked events from collection local doc. Got: ' +
                JSON.stringify(dbEmitted)
            );

            // now update the db-level doc: must emit the db-level data
            await dbDoc.incrementalPatch({ level: 'db-updated' });
            await waitUntil(() => dbEmitted.length === 2);
            assert.strictEqual(dbEmitted[1].level, 'db-updated');

            // the getLatest() of the db-level doc must still return the db-level data
            const latest = dbDoc.getLatest();
            assert.strictEqual(latest.get('level'), 'db-updated');

            sub.unsubscribe();
            await db.close();
        });
    });
});
