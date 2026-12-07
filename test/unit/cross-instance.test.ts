/**
 * when the same data-source is used by 2 instance of the same database,
 * than they should emit ChangeEvents to each other
 * This is important if 2 Windows/Tabs of the same website is open and one changes data
 * The tests for this behaviour are done here
 */

import assert from 'assert';
import AsyncTestUtil, { wait, waitUntil } from 'async-test-util';

import { mergeMap, of } from 'rxjs';

import config from './config.ts';
import {
    isRxDatabase,
    createRxDatabase,
    randomToken,
    promiseWait,
    RxDatabase,
    RxCollection,
    RxDocument,
    RxStorage,
    ensureNotFalsy,
} from '../../plugins/core/index.mjs';

import {
    schemaObjects,
    schemas,
    humansCollection,
    getPassword,
    getEncryptedStorage,
    HumanDocumentType
} from '../../plugins/test-utils/index.mjs';

describe('cross-instance.test.js', () => {
    if (!config.storage.hasMultiInstance) {
        return;
    }
    describe('create database', () => {
        it('create a multiInstance database', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                multiInstance: true
            });
            assert.ok(isRxDatabase(db));
            db.close();
        });
        it('create a 2 multiInstance databases', async () => {
            const name = randomToken(10);
            const db = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                multiInstance: true,
                ignoreDuplicate: true
            });
            const db2 = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                multiInstance: true,
                ignoreDuplicate: true
            });
            assert.ok(isRxDatabase(db));
            assert.ok(isRxDatabase(db2));
            db.close();
            db2.close();
        });
    });
    describe('RxDatabase.$', () => {
        describe('positive', () => {
            it('get event on db2 when db1 fires', async () => {
                const name = randomToken(10);
                const c1 = await humansCollection.createMultiInstance(name);
                const c2 = await humansCollection.createMultiInstance(name);
                const db1: RxDatabase = c1.database;
                const db2: RxDatabase = c2.database;

                let received = 0;
                db2.$.subscribe(cEvent => {
                    received++;
                    assert.ok(cEvent.operation);
                });
                await c1.insert(schemaObjects.humanData());
                await AsyncTestUtil.waitUntil(() => {
                    return received > 0;
                });

                db1.close();
                db2.close();
            });
        });
        describe('negative', () => {
            it('should not get the same events twice', async () => {

                const name = randomToken(10);
                const c1 = await humansCollection.createMultiInstance(name);
                const c2 = await humansCollection.createMultiInstance(name);
                const db1: RxDatabase = c1.database;
                const db2: RxDatabase = c2.database;

                const emitted: any[] = [];
                db2.$.subscribe(cEvent => {
                    emitted.push(cEvent);
                    assert.ok(cEvent.operation);
                });
                await c1.insert(schemaObjects.humanData());
                await wait(100);

                await AsyncTestUtil.waitUntil(() => {
                    if (emitted.length > 1) {
                        throw new Error('got too many events ' + emitted.length);
                    }
                    return emitted.length === 1;
                });

                db1.close();
                db2.close();
            });
        });
    });
    describe('Collection.$', () => {
        it('get event on db2 when db1 fires', async () => {
            const name = randomToken(10);
            const c1 = await humansCollection.createMultiInstance(name);
            const c2 = await humansCollection.createMultiInstance(name);
            let received = 0;
            c2.$.subscribe(cEvent => {
                received++;
                assert.ok(cEvent.operation);
            });
            await c1.insert(schemaObjects.humanData());

            await AsyncTestUtil.waitUntil(() => {
                return received > 0;
            });

            c1.database.close();
            c2.database.close();
        });
    });

    describe('RxQuery', () => {
        it('should have the correct query results when the event of another instance arrives after the event of a later own write', async () => {
            const name = randomToken(10);
            async function createInstance(storage: RxStorage<any, any>): Promise<RxCollection<HumanDocumentType>> {
                const db = await createRxDatabase<{ human: RxCollection<HumanDocumentType>; }>({
                    name,
                    storage,
                    multiInstance: true,
                    ignoreDuplicate: true
                });
                const collections = await db.addCollections({
                    human: {
                        schema: schemas.human
                    }
                });
                return collections.human;
            }
            const heldEventsStorage = getStorageWithHeldEvents();
            const c1 = await createInstance(heldEventsStorage.storage);
            const c2 = await createInstance(config.storage.getStorage());
            const query = c1.find({ sort: [{ passportId: 'asc' }] });
            const toState = (docs: RxDocument<HumanDocumentType>[]) => docs.map(d => d.passportId + '|' + d.firstName);

            let lastEmitted: string[] = [];
            let lastCount = -1;
            const eventsByDocId = new Map<string, number>();
            const c2EventsByDocId = new Map<string, number>();
            const subs = [
                query.$.subscribe(docs => lastEmitted = toState(docs)),
                c1.count().$.subscribe(count => lastCount = count),
                c1.$.subscribe(event => eventsByDocId.set(
                    event.documentId,
                    (eventsByDocId.get(event.documentId) ?? 0) + 1
                )),
                c2.$.subscribe(event => c2EventsByDocId.set(
                    event.documentId,
                    (c2EventsByDocId.get(event.documentId) ?? 0) + 1
                ))
            ];

            const iterations = 3;
            for (let i = 0; i < iterations; i++) {
                const id = 'doc' + i;
                /**
                 * The upsert of c1 writes on top of the state of c2
                 * and c1 gets its own event before the insert event of c2 arrives.
                 */
                heldEventsStorage.holdEvents = true;
                await c2.insert(schemaObjects.humanData(id, 20, 'other'));
                await waitUntil(() => heldEventsStorage.heldEvents() > 0);
                heldEventsStorage.holdEvents = false;
                await c1.upsert(schemaObjects.humanData(id, 20, 'own'));
                await waitUntil(() => eventsByDocId.get(id) === 1);
                heldEventsStorage.releaseEvents();
                await waitUntil(() => eventsByDocId.get(id) === 2);
                /**
                 * c2 is used to read the correct state.
                 * The event of the upsert of c1 arrives at c2 asynchronously,
                 * so c2 must have it before its cached query result
                 * contains the upsert.
                 */
                await waitUntil(() => c2EventsByDocId.get(id) === 2);

                const storageState = toState(await c2.find({ sort: [{ passportId: 'asc' }] }).exec());
                assert.strictEqual(storageState.length, i + 1);
                assert.strictEqual(storageState[i], id + '|own');
                assert.deepStrictEqual(toState(await query.exec()), storageState, 'exec() in iteration ' + i);
                await waitUntil(() => lastEmitted.length === storageState.length, 1000).catch(() => { });
                assert.deepStrictEqual(lastEmitted, storageState, 'find().$ in iteration ' + i);
                assert.strictEqual(await c1.count().exec(), i + 1, 'count().exec() in iteration ' + i);
                assert.strictEqual(lastCount, i + 1, 'count().$ in iteration ' + i);
            }

            subs.forEach(sub => sub.unsubscribe());
            await c1.database.close();
            await c2.database.close();
        });
        it('should not apply a write of another instance twice when the query result already contains it', async () => {
            const name = randomToken(10);
            const createCollection = async (storage: RxStorage<any, any>) => {
                const db = await createRxDatabase<{ human: RxCollection<HumanDocumentType>; }>({
                    name,
                    storage,
                    multiInstance: true,
                    ignoreDuplicate: true,
                    allowSlowCount: true
                });
                const collections = await db.addCollections({
                    human: {
                        schema: schemas.human
                    }
                });
                return collections.human;
            };
            const heldEventsStorage = getStorageWithHeldEvents();
            const c1 = await createCollection(config.storage.getStorage());
            const c2 = await createCollection(heldEventsStorage.storage);
            let c2Events = 0;
            const eventSub = c2.$.subscribe(() => c2Events = c2Events + 1);
            const docData = schemaObjects.humanData('doc-1', 1, 'first-1');

            /**
             * c2 runs new queries after the insert of c1 was stored
             * and before the event of that insert arrives at c2.
             */
            heldEventsStorage.holdEvents = true;
            const doc = await c1.insert(docData);
            const countQuery = c2.count({ selector: { firstName: docData.firstName } });
            const findQuery = c2.find({ selector: { firstName: docData.firstName } });
            let lastCount = -1;
            let lastIds: string[] = [];
            const sub1 = countQuery.$.subscribe(count => lastCount = count);
            const sub2 = findQuery.$.subscribe(docs => lastIds = docs.map(d => d.primary));
            assert.strictEqual(await countQuery.exec(), 1);
            assert.deepStrictEqual((await findQuery.exec()).map(d => d.primary), ['doc-1']);
            await waitUntil(() => heldEventsStorage.heldEvents() > 0);
            heldEventsStorage.holdEvents = false;
            heldEventsStorage.releaseEvents();
            await waitUntil(() => c2Events === 1);

            assert.strictEqual(await countQuery.exec(), 1);
            assert.deepStrictEqual((await findQuery.exec()).map(d => d.primary), ['doc-1']);
            await wait(50);
            assert.strictEqual(lastCount, 1);
            assert.deepStrictEqual(lastIds, ['doc-1']);
            sub1.unsubscribe();
            sub2.unsubscribe();

            // c2 runs a new query after the remove of c1 was stored and before its event arrives
            heldEventsStorage.holdEvents = true;
            await doc.remove();
            const countQuery2 = c2.count({ selector: { age: docData.age } });
            let lastCount2 = -1;
            const sub3 = countQuery2.$.subscribe(count => lastCount2 = count);
            assert.strictEqual(await countQuery2.exec(), 0);
            await waitUntil(() => heldEventsStorage.heldEvents() > 0);
            heldEventsStorage.holdEvents = false;
            heldEventsStorage.releaseEvents();
            await waitUntil(() => c2Events === 2);

            assert.strictEqual(await countQuery2.exec(), 0);
            await wait(50);
            assert.strictEqual(lastCount2, 0);
            sub3.unsubscribe();
            eventSub.unsubscribe();

            await c1.database.close();
            await c2.database.close();
        });
        it('should not keep an outdated document state when a query runs while another instance writes', async function () {
            this.timeout(60000);
            const createCollection = async (name: string) => {
                const db = await createRxDatabase<{ human: RxCollection<HumanDocumentType>; }>({
                    name,
                    storage: config.storage.getStorage(),
                    multiInstance: true,
                    ignoreDuplicate: true
                });
                const collections = await db.addCollections({
                    human: {
                        schema: schemas.human
                    }
                });
                return collections.human;
            };
            /**
             * The random-delay storage delays every storage call by 20-100ms,
             * so the full test would run for minutes there.
             */
            const isRandomDelay = config.storage.name.includes('random-delay');
            /**
             * The trial SQLite storage throws SQL3 after 500 operations
             * per storage instance.
             */
            const isSQLiteTrial = config.storage.name === 'sqlite-trial';
            const rounds = isRandomDelay ? 2 : 6;
            const docsPerInstance = isRandomDelay || isSQLiteTrial ? 20 : 100;
            for (let round = 0; round < rounds; round++) {
                const name = randomToken(10);
                const c1 = await createCollection(name);
                const lastEventAgeById = new Map<string, number>();
                const eventSub = c1.$.subscribe(event => lastEventAgeById.set(event.documentId, event.documentData.age));

                const ids = new Array(docsPerInstance * 3).fill(0).map((_, i) => 'doc' + i);
                const otherCollections = [
                    await createCollection(name),
                    await createCollection(name),
                    await createCollection(name)
                ];
                let running = true;
                const otherInstanceWrites = (async () => {
                    for (let i = 0; i < ids.length; i++) {
                        const c2 = otherCollections[Math.floor(i / docsPerInstance)];
                        await c2.insert(schemaObjects.humanData(ids[i], 1, 'first'));
                        await c2.upsert(schemaObjects.humanData(ids[i], 2, 'first'));
                    }
                    running = false;
                })();
                let ownWriteCount = 0;
                const ownWrites = (async () => {
                    while (running && ownWriteCount < 40) {
                        await wait(5);
                        ownWriteCount = ownWriteCount + 1;
                        await c1.upsert(schemaObjects.humanData('own-' + (ownWriteCount % 5), ownWriteCount % 100));
                    }
                })();
                const querySub = c1.find().$.subscribe();
                await otherInstanceWrites;
                querySub.unsubscribe();
                await ownWrites;
                await waitUntil(() => lastEventAgeById.get(ids[ids.length - 1]) === 2);

                const docsById = await c1.findByIds(ids).exec();
                const outdated = ids.filter(id => {
                    const doc = ensureNotFalsy(docsById.get(id));
                    return doc.age !== 2 || doc.getLatest().age !== 2;
                });
                assert.deepStrictEqual(outdated, [], 'round ' + round);

                eventSub.unsubscribe();
                await c1.database.close();
                await Promise.all(otherCollections.map(c => c.database.close()));
            }
        });
    });
    describe('Document.$', () => {
        it('get event on doc2 when doc1 is changed', async () => {
            const name = randomToken(10);
            const c1 = await humansCollection.createMultiInstance(name);
            const c2 = await humansCollection.createMultiInstance(name);
            await c1.insert(schemaObjects.humanData());

            const doc1 = await c1.findOne().exec(true);

            let doc2: RxDocument<HumanDocumentType> | null = null as any;
            await waitUntil(async () => {
                doc2 = await c2.findOne().exec();
                return !!doc2;
            });

            let received = 0;
            ensureNotFalsy(doc2).$.subscribe(() => {
                received = received + 1;
            });

            let firstNameAfter: any;
            ensureNotFalsy(doc2).get$('firstName').subscribe((newValue: any) => {
                firstNameAfter = newValue;
            });

            await doc1.incrementalPatch({ firstName: 'foobar' });

            await promiseWait(10);
            await AsyncTestUtil.waitUntil(() => firstNameAfter === 'foobar');

            assert.strictEqual(firstNameAfter, 'foobar');
            c1.database.close();
            c2.database.close();
        });
        it('should not emit an older document state when the event of another instance arrives after the event of a later own write', async function () {
            this.timeout(120 * 1000);
            const name = randomToken(10);
            const c1 = await humansCollection.createMultiInstance(name);
            const c2 = await humansCollection.createMultiInstance(name);

            const iterations = 10;
            for (let i = 0; i < iterations; i++) {
                const how = i % 2 === 0 ? 'remove' : 'patch';
                const id = 'doc' + i;
                let events = 0;
                const eventSub = c2.$.subscribe(event => {
                    if (event.documentId === id) {
                        events = events + 1;
                    }
                });
                await c1.insert(schemaObjects.humanData(id, 20, 'inserted'));

                /**
                 * c2 reads the document from the storage and writes to it
                 * before the insert event of c1 has arrived at c2.
                 */
                const doc = await c2.findOne(id).exec(true);
                const emitted: string[] = [];
                const emittedDeleted: boolean[] = [];
                const emittedFirstName: string[] = [];
                const subs = [
                    eventSub,
                    doc.$.subscribe(d => emitted.push(d.revision.split('-')[0] + '|' + d.firstName + '|' + d.deleted)),
                    doc.deleted$.subscribe(deleted => emittedDeleted.push(deleted)),
                    doc.get$('firstName').subscribe(firstName => emittedFirstName.push(firstName))
                ];
                if (how === 'remove') {
                    await doc.remove();
                } else {
                    await doc.patch({ firstName: 'patched' });
                }
                await waitUntil(() => events === 2);
                await wait(0);

                const firstNameAfter = how === 'remove' ? 'inserted' : 'patched';
                assert.deepStrictEqual(
                    emitted,
                    [
                        '1|inserted|false',
                        '2|' + firstNameAfter + '|' + (how === 'remove')
                    ],
                    'doc.$ in iteration ' + i
                );
                assert.deepStrictEqual(
                    emittedDeleted,
                    how === 'remove' ? [false, true] : [false],
                    'doc.deleted$ in iteration ' + i
                );
                assert.deepStrictEqual(
                    emittedFirstName,
                    how === 'remove' ? ['inserted'] : ['inserted', 'patched'],
                    'doc.get$() in iteration ' + i
                );
                subs.forEach(sub => sub.unsubscribe());
            }

            await c1.database.close();
            await c2.database.close();
        });
        it('should work with encrypted fields', async () => {
            const name = randomToken(10);
            const password = await getPassword();
            const db1 = await createRxDatabase({
                name,
                storage: getEncryptedStorage(),
                password,
                multiInstance: true,
                ignoreDuplicate: true
            });
            const db2 = await createRxDatabase({
                name,
                storage: getEncryptedStorage(),
                password,
                multiInstance: true,
                ignoreDuplicate: true
            });
            const c1 = await db1.addCollections({
                human: {
                    schema: schemas.encryptedHuman
                }
            });
            const c2 = await db2.addCollections({
                human: {
                    schema: schemas.encryptedHuman
                }
            });
            await c1.human.insert(schemaObjects.encryptedHumanData());

            const doc1 = await c1.human.findOne().exec(true);

            let doc2: typeof doc1 | null = null;
            await waitUntil(async () => {
                doc2 = await c2.human.findOne().exec();
                return !!doc2;
            });

            let receivedCollection = 0;
            c2.human.$.subscribe(() => {
                receivedCollection = receivedCollection + 1;
            });

            let received = 0;
            doc2.$.subscribe(() => {
                received = received + 1;
            });

            let secretAfter: any;
            doc2.get$('secret').subscribe((newValue: any) => {
                secretAfter = newValue;
            });

            await doc1.incrementalPatch({ secret: 'foobar' });

            await AsyncTestUtil.waitUntil(() => secretAfter === 'foobar');
            assert.strictEqual(secretAfter, 'foobar');

            db1.close();
            db2.close();
        });
        it('should work with nested encrypted fields', async () => {
            const name = randomToken(10);
            const password = await getPassword();
            const db1 = await createRxDatabase({
                name,
                storage: getEncryptedStorage(),
                password,
                multiInstance: true,
                ignoreDuplicate: true
            });
            const db2 = await createRxDatabase({
                name,
                storage: getEncryptedStorage(),
                password,
                multiInstance: true,
                ignoreDuplicate: true
            });
            const c1 = await db1.addCollections({
                human: {
                    schema: schemas.encryptedObjectHuman
                }
            });
            const c2 = await db2.addCollections({
                human: {
                    schema: schemas.encryptedObjectHuman
                }
            });
            await c1.human.insert(schemaObjects.encryptedObjectHumanData());

            const doc1 = await c1.human.findOne().exec(true);
            let doc2: typeof doc1 | null = null;
            await waitUntil(async () => {
                doc2 = await c2.human.findOne().exec();
                return !!doc2;
            });

            let receivedCollection = 0;
            c2.human.$.subscribe(() => {
                receivedCollection = receivedCollection + 1;
            });

            let received = 0;
            doc2.$.subscribe(() => {
                received = received + 1;
            });

            let secretAfter: any;
            doc2.get$('secret').subscribe((newValue: any) => {
                secretAfter = newValue;
            });

            await doc1.incrementalPatch({
                secret: {
                    name: 'foo',
                    subname: 'bar'
                }
            });

            await AsyncTestUtil.waitUntil(() => secretAfter.name === 'foo');

            assert.deepStrictEqual(JSON.stringify(secretAfter), JSON.stringify({
                name: 'foo',
                subname: 'bar'
            }));

            db1.close();
            db2.close();
        });
    });
    describe('AutoPull', () => {
        describe('positive', () => {
            it('should receive events on the other side', async () => {
                const name = randomToken(10);
                const c1 = await humansCollection.createMultiInstance(name);
                const c2 = await humansCollection.createMultiInstance(name);

                const emitted = [];
                c2.$.subscribe(ev => emitted.push(ev));

                await c1.insert(schemaObjects.humanData());

                await waitUntil(() => emitted.length >= 1);

                c1.database.close();
                c2.database.close();
            });
            it('should receive 2 events', async () => {
                const name = randomToken(10);
                const c1 = await humansCollection.createMultiInstance(name);
                const c2 = await humansCollection.createMultiInstance(name);

                let received = 0;
                c2.$.subscribe(cEvent => {
                    received++;
                    assert.ok(cEvent.operation);
                });

                await c1.insert(schemaObjects.humanData());
                await c1.insert(schemaObjects.humanData());

                await AsyncTestUtil.waitUntil(() => received === 2);
                assert.strictEqual(received, 2);
                c1.database.close();
                c2.database.close();
            });
        });
    });
});

/**
 * Wraps the storage of the test config so that the change events
 * of its instances can be held back and arrive later,
 * like the events of another browser tab can do.
 */
function getStorageWithHeldEvents() {
    const storage = config.storage.getStorage();
    const waiting: (() => void)[] = [];
    const ret = {
        /**
         * While true, the arriving events are held back
         * until releaseEvents() is called.
         */
        holdEvents: false,
        heldEvents: () => waiting.length,
        releaseEvents() {
            waiting.splice(0).forEach(release => release());
        },
        storage: {
            name: storage.name,
            rxdbVersion: storage.rxdbVersion,
            async createStorageInstance(params) {
                const instance = await storage.createStorageInstance(params);
                return {
                    databaseName: instance.databaseName,
                    internals: instance.internals,
                    options: instance.options,
                    schema: instance.schema,
                    collectionName: instance.collectionName,
                    bulkWrite: (a, b) => instance.bulkWrite(a, b),
                    findDocumentsById: (a, b) => instance.findDocumentsById(a, b),
                    query: (a) => instance.query(a),
                    count: (a) => instance.count(a),
                    getAttachmentData: (a, b, c) => instance.getAttachmentData(a, b, c),
                    getChangedDocumentsSince: !instance.getChangedDocumentsSince ? undefined : (a, b) => ensureNotFalsy(instance.getChangedDocumentsSince).call(instance, a, b),
                    changeStream: () => instance.changeStream().pipe(
                        mergeMap(eventBulk => {
                            if (!ret.holdEvents) {
                                return of(eventBulk);
                            }
                            return new Promise<typeof eventBulk>(res => waiting.push(() => res(eventBulk)));
                        })
                    ),
                    cleanup: (a) => instance.cleanup(a),
                    close: () => instance.close(),
                    remove: () => instance.remove()
                };
            }
        } as RxStorage<any, any>
    };
    return ret;
}
