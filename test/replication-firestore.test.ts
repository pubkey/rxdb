/**
 * this test checks the integration with firestore
 * You need a running firebase backend
 */
import assert from 'assert';

import {
    randomToken,
    RxCollection,
    ensureNotFalsy,
    WithDeleted,
    createRxDatabase,
    addRxPlugin
} from '../plugins/core/index.mjs';

import * as firebase from 'firebase/app';

import {
    schemaObjects,
    humansCollection,
    ensureReplicationHasNoErrors,
    HumanDocumentType,
    HumanWithTimestampDocumentType,
    humanSchemaLiteral,
    HumanWithOwnershipDocumentType,
    runReplicationBaseTestSuite
} from '../plugins/test-utils/index.mjs';

import { RxDBDevModePlugin } from '../plugins/dev-mode/index.mjs';
import { wait, waitUntil } from 'async-test-util';

import {
    CollectionReference,
    getFirestore,
    collection as getFirestoreCollection,
    connectFirestoreEmulator,
    getDocs,
    query,
    doc as DocRef,
    setDoc,
    updateDoc,
    serverTimestamp,
    where,
    orderBy,
    limit,
    getDoc,
    QueryConstraint,
    Timestamp
} from 'firebase/firestore';
import {
    FirestoreOptions,
    replicateFirestore,
    SyncOptionsFirestore
} from '../plugins/replication-firestore/index.mjs';
import config from './unit/config.ts';
import { wrappedValidateZSchemaStorage } from '../plugins/validate-z-schema/index.mjs';


/**
 * The tests for the firestore replication plugin
 * do not run in the normal test suite
 * because it is too slow to setup the firestore backend emulators.
 */
describe('replication-firestore.test.ts', function () {
    addRxPlugin(RxDBDevModePlugin);

    this.timeout(1000 * 20);
    /**
     * Use a low batchSize in all tests
     * to make it easier to test boundaries.
     */
    const batchSize = 5;
    type TestDocType = HumanWithTimestampDocumentType;
    async function getAllDocsOfFirestore<DT = TestDocType>(firestore: FirestoreOptions<DT>, ...criteria: QueryConstraint[]): Promise<DT[]> {
        const result = await getDocs(query(firestore.collection, ...criteria));
        return result.docs.map(d => {
            const docData = d.data();
            (docData as any).id = d.id;
            return docData;
        }) as any;
    }
    const projectId = randomToken(10);
    const ownerUid = 'owner1';

    config.storage.init?.();
    const app = firebase.initializeApp({
        projectId,
        databaseURL: 'http://localhost:8080?ns=' + projectId
    });
    const database = getFirestore(app);
    connectFirestoreEmulator(database, 'localhost', 8080, { mockUserToken: { user_id: ownerUid } });

    function getFirestoreState(rootCollection = 'public'): FirestoreOptions<TestDocType> {
        const useCollection: CollectionReference<TestDocType> = getFirestoreCollection(database, rootCollection, randomToken(10), randomToken(10)) as any;
        return {
            projectId,
            collection: useCollection,
            database
        };
    }
    async function syncOnce(collection: RxCollection, firestoreState: FirestoreOptions<any>, options?: Pick<SyncOptionsFirestore<any>, 'pull' | 'push'>) {
        const replicationState = replicateFirestore({
            replicationIdentifier: firestoreState.projectId,
            collection,
            firestore: firestoreState,
            live: false,
            pull: options?.pull ?? {},
            push: options?.push ?? {},
        });
        ensureReplicationHasNoErrors(replicationState);
        await replicationState.awaitInitialReplication();
    }

    function makeFirestoreHumanDocument(human: HumanDocumentType) {
        const firestoreHuman: any = { ...human };
        firestoreHuman.id = firestoreHuman.passportId;
        delete firestoreHuman.passportId;

        firestoreHuman.serverTimestamp = serverTimestamp();

        return firestoreHuman as any;
    }

    describe('preconditions', () => {
        it('query sorted by server timestamp', async () => {
            const firestoreState = await getFirestoreState();

            // it should be able to query sorted by serverTimestamp
            await setDoc(DocRef(firestoreState.collection, 'older'), {
                id: 'older',
                serverTimestamp: serverTimestamp()
            } as any);
            await setDoc(DocRef(firestoreState.collection, 'younger'), {
                id: 'younger',
                serverTimestamp: serverTimestamp()
            } as any);
            const docsOnServer = await getAllDocsOfFirestore(firestoreState);
            const olderDoc = ensureNotFalsy(docsOnServer.find(d => d.id === 'older'));
            const queryTimestamp = (olderDoc as any).serverTimestamp.toDate();
            const newerQuery = query(firestoreState.collection,
                where('serverTimestamp', '>', queryTimestamp),
                orderBy('serverTimestamp', 'asc'),
                limit(10)
            );
            const queryResult = await getDocs<TestDocType, any>(newerQuery as any);
            assert.strictEqual(queryResult.docs.length, 1);
            assert.strictEqual(
                ensureNotFalsy(queryResult.docs[0]).data().id,
                'younger'
            );
        });
    });

    /**
     * Run the base test suite that is shared
     * across all replication plugins.
     */
    /**
     * The security rules of the schema-validated collection
     * reject documents with fields that are not in the human schema.
     */
    const baseFirestoreState = getFirestoreState('schema-validated');
    runReplicationBaseTestSuite({
        /**
         * The security rules only check the field names,
         * so documents with fields of the wrong type
         * or a primary key that is too long are accepted.
         */
        skipEndpointChecks: [
            'push-reject-wrong-type',
            'push-reject-long-primary-key'
        ],
        startReplication(collection) {
            const replicationState = replicateFirestore({
                replicationIdentifier: randomToken(10),
                collection,
                firestore: baseFirestoreState,
                pull: {
                    batchSize
                },
                push: {
                    batchSize
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            return replicationState;
        },
        async syncOnce(collection) {
            const replicationState = replicateFirestore({
                replicationIdentifier: baseFirestoreState.projectId,
                collection,
                firestore: baseFirestoreState,
                live: false,
                pull: {},
                push: {},
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();
        },
        getAllServerDocs() {
            return getAllDocsOfFirestore(baseFirestoreState);
        },
        async cleanUpServer() {
            // Firestore uses a fresh collection per base suite run,
            // and the collection is empty by default.
        },
        softDeletes: true,
        isDeleted: (doc) => !!(doc as any)._deleted,
        getPrimaryOfServerDoc: (doc) => doc.id,
    });

    describe('filtered replication', () => {
        it('should only sync filtered documents from firestore', async () => {
            const firestoreState = getFirestoreState();

            const h1 = makeFirestoreHumanDocument(schemaObjects.humanData('replicated', 35, 'replicated'));
            const h2 = makeFirestoreHumanDocument(schemaObjects.humanData('not replicated', 27, 'not replicated'));

            await setDoc(DocRef(firestoreState.collection, 'replicated'), h1);
            await setDoc(DocRef(firestoreState.collection, 'not replicated'), h2);

            const collection = await humansCollection.create(0);

            await syncOnce(collection, firestoreState, {
                pull: {
                    filter: where('firstName', '==', 'replicated')
                },
                push: {},
            });

            const allLocalDocs = await collection.find().exec();

            assert.strictEqual(allLocalDocs.length, 1);
            assert.strictEqual(allLocalDocs[0].passportId, 'replicated');

            collection.database.close();
        });

        it('should only sync filtered documents to firestore', async () => {
            const firestoreState = getFirestoreState();

            const collection = await humansCollection.create(0);


            await collection.insert(schemaObjects.humanData('replicated', 35, 'filtered-replication-c2s-1'));
            await collection.insert(schemaObjects.humanData('not replicated', 27, 'filtered-replication-c2s-2'));

            await syncOnce(collection, firestoreState, {
                pull: {},
                push: {
                    filter(human: WithDeleted<HumanDocumentType>) {
                        return (human as any).age > 30;
                    },
                },
            });

            const docsOnServer = await getAllDocsOfFirestore(firestoreState);

            assert.strictEqual(docsOnServer.length, 1);
            assert.strictEqual(docsOnServer[0].id, 'replicated');

            collection.database.close();
        });
    });
    describe('pause', () => {
        it('should get the server changes that were made during and after a pause', async () => {
            const firestoreState = getFirestoreState();
            const collectionA = await humansCollection.createHumanWithTimestamp(0, undefined, false);
            const collectionB = await humansCollection.createHumanWithTimestamp(0, undefined, false);
            const collectionC = await humansCollection.createHumanWithTimestamp(0, undefined, false);
            const replicationState = replicateFirestore({
                replicationIdentifier: firestoreState.projectId,
                firestore: firestoreState,
                collection: collectionA,
                pull: {},
                push: {},
                live: true
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();

            await replicationState.pause();
            await collectionB.insert(schemaObjects.humanWithTimestampData({ id: 'during-pause' }));
            await syncOnce(collectionB, firestoreState);

            await replicationState.start();
            await waitUntil(async () => !!(await collectionA.findOne('during-pause').exec()), 10000);

            await collectionC.insert(schemaObjects.humanWithTimestampData({ id: 'after-resume' }));
            await syncOnce(collectionC, firestoreState);
            await waitUntil(async () => !!(await collectionA.findOne('after-resume').exec()), 10000);

            await replicationState.cancel();
            await collectionA.database.close();
            await collectionB.database.close();
            await collectionC.database.close();
        });
    });
    describe('issues', () => {
        it('#4698 adding items quickly does not send them to the server', async () => {
            const name = randomToken(10);
            const db = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                eventReduce: true,
                ignoreDuplicate: true
            });

            // create a collection
            const collections = await db.addCollections({
                mycollection: {
                    schema: humanSchemaLiteral
                }
            });

            const firestoreState = getFirestoreState();
            const replicationState = replicateFirestore({
                replicationIdentifier: firestoreState.projectId,
                firestore: firestoreState,
                collection: db.collections.mycollection,
                pull: {},
                push: {},
                live: true,
            });
            ensureReplicationHasNoErrors(replicationState);

            // insert a document
            const doc = await collections.mycollection.insert({
                passportId: 'foobar',
                firstName: 'Bob',
                lastName: 'Kelso',
                age: 56
            });
            await replicationState.awaitInitialReplication();

            await doc.incrementalPatch({ age: 60 });
            await doc.incrementalPatch({ age: 30 });
            await replicationState.awaitInSync();

            // ensure correct local value
            const myDocument = await collections.mycollection.findOne({ selector: { passportId: 'foobar' } }).exec();
            assert.strictEqual(myDocument.age, 30);

            // ensure correct remote value
            const docRef = DocRef(firestoreState.collection, 'foobar');
            const docSnap = ensureNotFalsy(await getDoc(docRef));

            assert.strictEqual(ensureNotFalsy(docSnap.data()).age, 30);
            db.close();
        });
        it('#5572 firestore replication not working with schema validation', async () => {
            const collection = await humansCollection.create(0, undefined, undefined, undefined, wrappedValidateZSchemaStorage({
                storage: config.storage.getStorage()
            }));
            const firestoreState = getFirestoreState();
            const replicationState = replicateFirestore<TestDocType>({
                replicationIdentifier: firestoreState.projectId,
                firestore: firestoreState,
                collection: collection as any,
                pull: {},
                push: {},
                live: true,
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();

            const doc = await collection.insert(schemaObjects.humanData('foobar'));
            await replicationState.awaitInSync();
            await doc.incrementalPatch({ age: 30 });
            await replicationState.awaitInSync();

            const myDocument = await collection.findOne({ selector: { passportId: 'foobar' } }).exec(true);
            assert.strictEqual(myDocument.age, 30);

            const docRef = DocRef(firestoreState.collection, 'foobar');
            const docSnap = ensureNotFalsy(await getDoc(docRef));
            assert.strictEqual(ensureNotFalsy(docSnap.data()).age, 30);

            collection.database.close();
        });
        it('should replicate the removal of an optional field', async () => {
            const firestoreState = getFirestoreState();
            const collection = await humansCollection.createHumanWithTimestamp(0, undefined, false);
            await collection.insert(schemaObjects.humanWithTimestampData({
                id: 'removed-field',
                deletedAt: 1000
            }));
            await syncOnce(collection, firestoreState);

            const doc = await collection.findOne('removed-field').exec(true);
            await doc.incrementalModify(docData => {
                delete docData.deletedAt;
                return docData;
            });
            await syncOnce(collection, firestoreState);

            const docsOnServer = await getAllDocsOfFirestore(firestoreState);
            const serverDoc = ensureNotFalsy(docsOnServer.find(d => d.id === 'removed-field'));
            assert.strictEqual(serverDoc.deletedAt, undefined);

            const collection2 = await humansCollection.createHumanWithTimestamp(0, undefined, false);
            await syncOnce(collection2, firestoreState);
            const doc2 = await collection2.findOne('removed-field').exec(true);
            assert.strictEqual(doc2.deletedAt, undefined);

            await collection.database.close();
            await collection2.database.close();
        });
        it('should keep fields on the server that are not part of the local document', async () => {
            const firestoreState = getFirestoreState();
            const collection = await humansCollection.createHumanWithTimestamp(0, undefined, false, undefined, {
                isEqual(a, b) {
                    return a.updatedAt === b.updatedAt;
                },
                resolve(i) {
                    return i.realMasterState;
                }
            });
            const syncOptions = {
                pull: {
                    modifier: (docData: any) => {
                        const ret = { ...docData };
                        delete ret.serverOnly;
                        return ret;
                    }
                },
                push: {}
            };
            await collection.insert(schemaObjects.humanWithTimestampData({
                id: 'server-only-field',
                age: 1,
                updatedAt: 1000
            }));
            await syncOnce(collection, firestoreState, syncOptions);

            await updateDoc(DocRef(firestoreState.collection, 'server-only-field'), {
                serverOnly: 'keep-me',
                serverTimestamp: serverTimestamp()
            } as any);
            await syncOnce(collection, firestoreState, syncOptions);

            const doc = await collection.findOne('server-only-field').exec(true);
            await doc.incrementalPatch({ age: 2, updatedAt: 2000 });
            await syncOnce(collection, firestoreState, syncOptions);

            const docsOnServer = await getAllDocsOfFirestore(firestoreState);
            const serverDoc: any = ensureNotFalsy(docsOnServer.find(d => d.id === 'server-only-field'));
            assert.strictEqual(serverDoc.age, 2);
            assert.strictEqual(serverDoc.serverOnly, 'keep-me');

            await collection.database.close();
        });
        it('should push a local change of a document that has an id field on the server which is not in the schema', async () => {
            const firestoreState = getFirestoreState();
            await setDoc(
                DocRef(firestoreState.collection, 'stray-id'),
                { ...makeFirestoreHumanDocument(schemaObjects.humanData('stray-id', 35)), _deleted: false }
            );
            const collection = await humansCollection.create(0);
            await syncOnce(collection, firestoreState);

            const doc = await collection.findOne('stray-id').exec(true);
            await doc.incrementalPatch({ age: 50 });

            const replicationState = replicateFirestore({
                replicationIdentifier: firestoreState.projectId,
                collection,
                firestore: firestoreState,
                live: false,
                pull: {},
                push: {}
            });
            const errors: any[] = [];
            replicationState.error$.subscribe(err => errors.push(err));
            await Promise.race([
                replicationState.awaitInitialReplication(),
                wait(5000)
            ]);
            await replicationState.cancel();
            assert.deepStrictEqual(errors.map(err => err.code), []);

            const docsOnServer = await getAllDocsOfFirestore(firestoreState);
            const serverDoc: any = ensureNotFalsy(docsOnServer.find(d => d.id === 'stray-id'));
            assert.strictEqual(serverDoc.age, 50);

            await collection.database.close();
        });
        it('should not remove a field named id that is not the primary key', async () => {
            const firestoreState: FirestoreOptions<any> = getFirestoreState();
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });
            await db.addCollections({
                items: {
                    schema: {
                        version: 0,
                        primaryKey: 'key',
                        type: 'object',
                        properties: {
                            key: { type: 'string', maxLength: 100 },
                            id: { type: 'string' },
                            name: { type: 'string' }
                        },
                        required: ['key', 'name']
                    }
                }
            });
            await db.items.insert({ key: 'k1', id: 'external-id-1', name: 'foo' });
            await syncOnce(db.items, firestoreState);
            await syncOnce(db.items, firestoreState);

            const docOnServer = ensureNotFalsy(
                (await getDocs(query(firestoreState.collection))).docs.find(d => d.id === 'k1')
            ).data();
            assert.strictEqual(docOnServer.id, 'external-id-1');

            const localDoc = await db.items.findOne('k1').exec(true);
            assert.strictEqual(localDoc.id, 'external-id-1');

            await localDoc.incrementalPatch({ name: 'bar' });
            await syncOnce(db.items, firestoreState);
            const docOnServerAfterUpdate = ensureNotFalsy(
                (await getDocs(query(firestoreState.collection))).docs.find(d => d.id === 'k1')
            ).data();
            assert.strictEqual(docOnServerAfterUpdate.name, 'bar');
            assert.strictEqual(docOnServerAfterUpdate.id, 'external-id-1');
            const localDocAfterUpdate = await db.items.findOne('k1').exec(true);
            assert.strictEqual(localDocAfterUpdate.id, 'external-id-1');
            assert.strictEqual(localDocAfterUpdate.name, 'bar');

            await db.close();
        });
        it('replicates all docs with identical serverTimestamp from the server', async () => {
            const firestoreState = getFirestoreState();
            const collection = await humansCollection.create(0);

            const now = new Date();
            const h1 = {
                ...makeFirestoreHumanDocument(
                    schemaObjects.humanData('replicated-1', 35, 'replicated')
                ),
                serverTimestamp: now,
            };
            const h2 = {
                ...makeFirestoreHumanDocument(
                    schemaObjects.humanData('replicated-2', 27, 'replicated')
                ),
                serverTimestamp: now,
            };

            await setDoc(DocRef(firestoreState.collection, 'replicated-1'), h1);
            await setDoc(DocRef(firestoreState.collection, 'replicated-2'), h2);

            await syncOnce(collection, firestoreState, {
                pull: {
                    batchSize: 1,
                },
                push: {},
            });

            const allLocalDocs = await collection.find().exec();

            assert.strictEqual(allLocalDocs.length, 2);

            collection.database.close();
        });
        it('replicates all docs with an identical serverTimestamp that has microseconds', async () => {
            const firestoreState = getFirestoreState();
            const collection = await humansCollection.create(0);

            /**
             * Firestore stores timestamps with microsecond precision,
             * so all documents of one batched write get the same
             * commit time with microseconds.
             */
            const commitTime = new Timestamp(Math.floor(Date.now() / 1000), 123456000);
            const docIds = ['micro-1', 'micro-2', 'micro-3'];
            for (const docId of docIds) {
                await setDoc(DocRef(firestoreState.collection, docId), {
                    ...makeFirestoreHumanDocument(
                        schemaObjects.humanData(docId, 30, 'micro')
                    ),
                    serverTimestamp: commitTime
                });
            }

            const replicationState = replicateFirestore({
                replicationIdentifier: firestoreState.projectId,
                collection,
                firestore: firestoreState,
                live: false,
                pull: {
                    batchSize: 2
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();

            const allLocalDocs = await collection.find().exec();
            assert.deepStrictEqual(
                allLocalDocs.map(d => d.passportId).sort(),
                docIds
            );

            await collection.database.close();
        });
        it('#6707 firestore replication this owner rules', async () => {
            const collection1 = await humansCollection.createHumanWithOwnership(2, undefined, false, ownerUid);
            const firestoreState = getFirestoreState('ownership');
            const replicationState = replicateFirestore<HumanWithOwnershipDocumentType>({
                replicationIdentifier: firestoreState.projectId,
                firestore: firestoreState as any,
                collection: collection1,
                pull: {
                    filter: [
                        where('owner', '==', ownerUid),
                    ],
                },
                push: {},
                live: true,
                autoStart: true
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();

            const docsOnServer = await getAllDocsOfFirestore(firestoreState, where('owner', '==', ownerUid));
            assert.strictEqual(docsOnServer.length, 2);
        });

    });
});
