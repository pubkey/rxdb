import assert from 'assert';

import {
    randomToken,
    ensureNotFalsy,
    addRxPlugin,
    RxCollection,
    WithDeleted
} from '../plugins/core/index.mjs';
import {
    lastOfArray,
    promiseWait
} from '../plugins/utils/index.mjs';

import {
    schemaObjects,
    humansCollection,
    ensureReplicationHasNoErrors,
    SimpleHumanDocumentType,
    PrimaryHumanDocType,
    runReplicationBaseTestSuite,
    randomStringWithSpecialChars
} from '../plugins/test-utils/index.mjs';
import { RxDBDevModePlugin } from '../plugins/dev-mode/index.mjs';
import config from './unit/config.ts';
import { waitUntil } from 'async-test-util';
import {
    RxSupabaseReplicationState,
    replicateSupabase
} from '../plugins/replication-supabase/index.mjs';
import { SupabaseClient, createClient } from '@supabase/supabase-js';


const SUPABASE_TOKEN =
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
const SUPABASE_URL = 'http://127.0.0.1:54321';

/**
 * Use a low batchSize in all tests
 * to make it easier to test boundaries.
 */
const batchSize = 5;

type TestDocType = SimpleHumanDocumentType;
const primaryPath = 'passportId';
const tableName = 'humans';

describe('replication-supabase.test.ts', function () {
    this.timeout(1000 * 60);
    addRxPlugin(RxDBDevModePlugin);
    config.storage.init?.();

    async function getServerState(): Promise<WithDeleted<TestDocType>[]> {
        const { data, error } = await supabase
            .from(tableName)
            .select('*');
        if (error) {
            throw error;
        }
        return data;
    }
    async function cleanUpServer() {
        const { error } = await supabase
            .from(tableName)
            .delete()
            .neq(primaryPath, 0);
        if (error) {
            throw error;
        }
    }
    function getRandomDoc() {
        const ret = {
            passportId: randomStringWithSpecialChars(8, 12),
            firstName: randomStringWithSpecialChars(8, 12),
            lastName: randomStringWithSpecialChars(8, 12)
        };
        return ret;
    }
    function syncCollection<RxDocType = TestDocType>(
        collection: RxCollection<RxDocType>,
    ): RxSupabaseReplicationState<RxDocType> {
        const replicationState = replicateSupabase<RxDocType>({
            tableName,
            client: supabase,
            replicationIdentifier: randomToken(10),
            collection,
            pull: {
                batchSize,
                modifier: d => {
                    if (!d.age) {
                        delete d.age;
                    }
                    return d;
                }
            },
            push: {
                batchSize
            }
        });
        ensureReplicationHasNoErrors(replicationState);
        return replicationState;
    }

    async function syncCollectionOnce<RxDocType = TestDocType>(
        collection: RxCollection<RxDocType>,
        push: boolean = true,
        pull: boolean = true
    ) {
        const replicationState = replicateSupabase<RxDocType>({
            tableName,
            client: supabase,
            replicationIdentifier: 'sync-once',
            collection,
            live: false,
            pull: pull ? {
                batchSize,
                modifier: d => {
                    if (!d.age) {
                        delete d.age;
                    }
                    return d;
                }
            } : undefined,
            push: push ? {
                batchSize
            } : undefined
        });
        ensureReplicationHasNoErrors(replicationState);
        await replicationState.awaitInitialReplication();
        await replicationState.awaitInSync();
        await replicationState.cancel();
    }
    async function insertDocument(doc = getRandomDoc()) {
        const { error } = await supabase
            .from(tableName)
            .insert([
                doc
            ])
            .select();
        if (error) {
            throw error;
        }
    }
    async function insertDocuments(amount = 1) {
        await Promise.all(
            new Array(amount).fill(0).map(() => insertDocument())
        );
    }

    let supabase: SupabaseClient;
    describe('basics', () => {
        it('init', () => {
            supabase = createClient(SUPABASE_URL, SUPABASE_TOKEN, {});
        });
        it('should be empty', async () => {
            await cleanUpServer();
            const state = await getServerState();
            assert.strictEqual(state.length, 0, 'server should be empty');
        });
        it('insert documents', async () => {
            await insertDocument();
            await insertDocument();
            await insertDocument();

            const state = await getServerState();
            assert.strictEqual(state.length, 3);
            await cleanUpServer();
        });
    });

    describe('helpers', () => {

    });

    describe('live:false push', () => {
        it('should push the inserted documents', async () => {
            await cleanUpServer();
            const collection = await humansCollection.createPrimary(10, undefined, false);

            // initial push
            await syncCollectionOnce(collection, true, false);
            let state = await getServerState();
            assert.strictEqual(state.length, 10, 'must have pushed all docs to the server');

            // ongoing push
            await collection.bulkInsert(
                new Array(15).fill(0).map(() => schemaObjects.humanData())
            );
            await syncCollectionOnce(collection, true, false);
            state = await getServerState();
            assert.strictEqual(state.length, 25, 'must have pushed ongoing docs to the server');

            await collection.database.remove();
        });
        it('should have pushed the updated documents', async () => {
            await cleanUpServer();
            const collection = await humansCollection.createPrimary(4, undefined, false);

            await syncCollectionOnce(collection);
            let state = await getServerState();
            assert.strictEqual(state.length, 4, 'must have pushed all docs to the server');

            const doc = await collection.findOne().exec(true);
            await doc.incrementalPatch({ firstName: 'foobar' });
            await syncCollectionOnce(collection);

            state = await getServerState();
            const serverDoc = state.find(d => d.passportId === doc.passportId);
            assert.strictEqual(
                ensureNotFalsy(serverDoc).firstName,
                'foobar'
            );

            await collection.database.remove();
        });
    });
    describe('live:false pull', () => {
        it('should pull the documents', async () => {
            await cleanUpServer();
            await insertDocuments(12);
            const collection = await humansCollection.createPrimary(0, undefined, false);

            // initial pull
            await syncCollectionOnce(collection);
            let docs = await collection.find().exec();
            assert.strictEqual(docs.length, 12);

            // ongoing pull
            await insertDocuments(8);
            await syncCollectionOnce(collection);
            docs = await collection.find().exec();
            assert.strictEqual(docs.length, 20, 'should have pulled the ongoing inserted docs');

            // pull updated doc
            const firstDoc = ensureNotFalsy(lastOfArray(docs));
            const { error } = await supabase
                .from(tableName)
                .update({ lastName: 'foobar' })
                .eq(primaryPath, firstDoc.primary)   // replace with the actual row identifier
                .select();
            if (error) {
                throw error;
            }

            await syncCollectionOnce(collection);
            const docAfter = await collection.findOne(firstDoc.primary).exec(true);
            assert.strictEqual(docAfter.lastName, 'foobar');

            await collection.database.remove();
        });
    });
    describe('pull query builder', () => {
        it('should allow restricting the pull query', async () => {
            await cleanUpServer();
            await insertDocument(
                schemaObjects.humanData('builder-allowed', undefined, 'allowed')
            );
            await insertDocument(
                schemaObjects.humanData('builder-blocked', undefined, 'blocked')
            );

            const collection = await humansCollection.createPrimary(
                0,
                undefined,
                false
            );
            const replicationState = replicateSupabase<TestDocType>({
                tableName,
                client: supabase,
                replicationIdentifier: randomToken(10),
                collection,
                live: false,
                pull: {
                    batchSize,
                    queryBuilder: ({ query }) =>
                        query.eq('firstName', 'allowed'),
                },
            });
            ensureReplicationHasNoErrors(replicationState);

            await replicationState.awaitInitialReplication();
            await replicationState.awaitInSync();

            const docs = await collection.find().exec();
            assert.strictEqual(docs.length, 1);
            assert.strictEqual(ensureNotFalsy(docs[0]).firstName, 'allowed');

            await replicationState.cancel();
            await collection.database.remove();
        });
    });
    describe('deletes', () => {
        it('should push the deletion', async () => {
            await cleanUpServer();
            const collection = await humansCollection.create(1);
            await syncCollectionOnce(collection, true, false);
            let state = await getServerState();
            assert.strictEqual(state.length, 1, 'must have pushed the doc to the server');

            const doc = await collection.findOne().exec(true);
            await doc.remove();

            await syncCollectionOnce(collection, true, false);

            state = await getServerState();
            assert.strictEqual(state[0]._deleted, true, 'must have deleted the doc on the server');

            await collection.database.remove();
        });
        it('should push inserts, updates and deletes with a custom deletedField', async () => {
            const customTableName = 'humans_custom_deleted';
            const { error: cleanError } = await supabase
                .from(customTableName)
                .delete()
                .neq(primaryPath, 0);
            if (cleanError) {
                throw cleanError;
            }
            const collection = await humansCollection.createPrimary(0, undefined, false);
            const replicationState = replicateSupabase<PrimaryHumanDocType>({
                tableName: customTableName,
                client: supabase,
                replicationIdentifier: randomToken(10),
                collection,
                deletedField: 'deleted',
                pull: {
                    batchSize
                },
                push: {
                    batchSize
                }
            });
            ensureReplicationHasNoErrors(replicationState);

            async function getServerRow() {
                const { data, error } = await supabase
                    .from(customTableName)
                    .select('*')
                    .eq(primaryPath, 'custom-deleted');
                if (error) {
                    throw error;
                }
                return ensureNotFalsy(data[0]);
            }

            const doc = await collection.insert(schemaObjects.humanData('custom-deleted', 1));
            await replicationState.awaitInSync();
            await doc.incrementalPatch({ firstName: 'updated' });
            await replicationState.awaitInSync();
            let serverRow = await getServerRow();
            assert.strictEqual(serverRow.firstName, 'updated');
            assert.strictEqual(serverRow.deleted, false);

            await doc.getLatest().remove();
            await replicationState.awaitInSync();
            serverRow = await getServerRow();
            assert.strictEqual(serverRow.deleted, true);

            await collection.database.remove();
        });
        it('should not lose a deletion when the realtime event of an older write arrives late', async () => {
            await cleanUpServer();
            const docId = 'late-event';
            let observerSubscribed = false;
            const insertEventReceived = new Promise<void>(res => {
                supabase
                    .channel('late-event-observer')
                    .on(
                        'postgres_changes',
                        { event: 'INSERT', schema: 'public', table: tableName, filter: primaryPath + '=eq.' + docId },
                        () => res()
                    )
                    .subscribe((status: string) => observerSubscribed = status === 'SUBSCRIBED');
            });
            await waitUntil(() => observerSubscribed);

            /**
             * On a slow connection, the response of the insert
             * arrives after its realtime event.
             */
            let insertSent = false;
            const slowClient = createClient(SUPABASE_URL, SUPABASE_TOKEN, {
                global: {
                    fetch: async (input, init) => {
                        const response = await fetch(input, init);
                        if (init?.method === 'POST') {
                            insertSent = true;
                            await insertEventReceived;
                            await promiseWait(200);
                        }
                        return response;
                    }
                }
            });

            const collection = await humansCollection.createPrimary(0, undefined, false);
            const replicationState = replicateSupabase<TestDocType>({
                tableName,
                client: slowClient,
                replicationIdentifier: randomToken(10),
                collection: collection as any,
                pull: { batchSize },
                push: { batchSize }
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();
            const firstNames: string[] = [];
            collection.findOne(docId).$.subscribe(d => d && firstNames.push(d.firstName));

            const doc = await collection.insert(schemaObjects.humanData(docId, 1, 'first'));
            await waitUntil(() => insertSent);
            await doc.incrementalPatch({ firstName: 'updated' });
            await replicationState.awaitInSync();
            await promiseWait(20);
            await doc.getLatest().remove();
            await replicationState.awaitInSync();

            const serverState = await getServerState();
            assert.strictEqual(serverState.length, 1);
            assert.strictEqual(serverState[0]._deleted, true, 'must have deleted the doc on the server');
            assert.strictEqual(await collection.findOne(docId).exec(), null);
            assert.deepStrictEqual(
                firstNames.slice(firstNames.indexOf('updated')).filter(name => name !== 'updated'),
                [],
                'must not go back to the older state'
            );

            await collection.database.remove();
            await slowClient.removeAllChannels();
            await supabase.removeAllChannels();
        });
    });
    describe('conflict handling', () => {
        it('INSERT: should keep the master state as default conflict handler', async () => {
            await cleanUpServer();

            // insert and sync
            const c1 = await humansCollection.create(0);
            const conflictDocId = '1-insert-conflict';
            await c1.insert(schemaObjects.humanData(conflictDocId, undefined, 'insert-first'));
            await syncCollectionOnce(c1);


            // insert same doc-id on other side
            const c2 = await humansCollection.create(0);
            await c2.insert(schemaObjects.humanData(conflictDocId, undefined, 'insert-conflict'));
            await syncCollectionOnce(c2);

            /**
             * Must have kept the first-insert state
             */
            const serverState = await getServerState();
            const doc1 = await c1.findOne().exec(true);
            const doc2 = await c2.findOne().exec(true);
            assert.strictEqual(serverState[0].firstName, 'insert-first');
            assert.strictEqual(doc2.getLatest().firstName, 'insert-first');
            assert.strictEqual(doc1.getLatest().firstName, 'insert-first');

            await c1.database.close();
            await c2.database.close();
        });
        it('conflict on delete', async () => {
            await cleanUpServer();
            const c1 = await humansCollection.create(0);
            await c1.insert(schemaObjects.humanData('1-conflict', undefined, 'before-conflict'));

            const c2 = await humansCollection.create(0);
            await syncCollectionOnce(c1);
            await syncCollectionOnce(c2);

            const doc1 = await c1.findOne().exec(true);
            let doc2 = await c2.findOne().exec(true);

            await doc1.remove();
            await syncCollectionOnce(c1);
            const state = await getServerState();
            assert.strictEqual(state[0]._deleted, true);

            await doc2.patch({
                firstName: 'foobar'
            });

            await syncCollectionOnce(c2);
            doc2 = doc2.getLatest();
            assert.strictEqual(doc2.firstName, doc1.firstName, 'should have kept the firstName because of conflict');
            assert.strictEqual(doc2.deleted, true);

            await c1.database.close();
            await c2.database.close();
        });
    });
    describe('live replication', () => {
        it('should get the event from server-side changes and sync the new data', async () => {
            await cleanUpServer();
            const collection = await humansCollection.createPrimary(0, undefined, false);
            const replicationState = syncCollection(collection);
            await replicationState.awaitInitialReplication();
            await replicationState.awaitInSync();

            await insertDocument();
            await waitUntil(async () => {
                const doc = await collection.findOne().exec();
                return !!doc;
            });

            await collection.database.close();
        });
        it('should pull remote changes while the client keeps writing to another document', async () => {
            await cleanUpServer();
            const slowClient = createClient(SUPABASE_URL, SUPABASE_TOKEN, {
                global: {
                    fetch: async (input, init) => {
                        const response = await fetch(input, init);
                        await promiseWait(100);
                        return response;
                    }
                }
            });
            const collection = await humansCollection.createPrimary(0, undefined, false);
            const replicationState = replicateSupabase<TestDocType>({
                tableName,
                client: slowClient,
                replicationIdentifier: randomToken(10),
                collection: collection as any,
                pull: { batchSize },
                push: { batchSize }
            });
            ensureReplicationHasNoErrors(replicationState);
            const doc = await collection.insert(schemaObjects.humanData('local', 1));
            await replicationState.awaitInSync();

            await insertDocument(schemaObjects.humanData('remote', 1));
            let remoteDoc = null;
            for (let i = 0; i < 30 && !remoteDoc; i++) {
                await doc.incrementalPatch({ firstName: 'write-' + i });
                await promiseWait(170);
                remoteDoc = await collection.findOne('remote').exec();
            }
            assert.ok(remoteDoc, 'must have pulled the remote document');

            await collection.database.remove();
            await slowClient.removeAllChannels();
        });
        it('should respect the pull query builder on live realtime events', async () => {
            await cleanUpServer();
            await insertDocument(
                schemaObjects.humanData('live-builder-allowed', undefined, 'allowed')
            );

            const collection = await humansCollection.createPrimary(
                0,
                undefined,
                false
            );
            const replicationIdentifier = randomToken(10);
            const replicationState = replicateSupabase<TestDocType>({
                tableName,
                client: supabase,
                replicationIdentifier,
                collection,
                live: true,
                pull: {
                    batchSize,
                    queryBuilder: ({ query }) =>
                        query.eq('firstName', 'allowed'),
                },
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();
            await waitUntil(() => supabase.getChannels().some(
                channel => channel.topic === 'realtime:' + replicationIdentifier &&
                    channel.state === 'joined'
            ));
            await replicationState.awaitInSync();

            await insertDocument(
                schemaObjects.humanData('live-builder-blocked', undefined, 'blocked')
            );
            await insertDocument(
                schemaObjects.humanData('live-builder-allowed-2', undefined, 'allowed')
            );
            await waitUntil(async () => {
                const doc = await collection.findOne('live-builder-allowed-2').exec();
                return !!doc;
            });
            await replicationState.awaitInSync();

            const docs = await collection.find().exec();
            assert.deepStrictEqual(
                docs.map(d => d.passportId).sort(),
                ['live-builder-allowed', 'live-builder-allowed-2']
            );

            await replicationState.cancel();
            await collection.database.remove();
        });

    });

    /**
     * Run the base test suite that is shared
     * across all replication plugins.
     */
    runReplicationBaseTestSuite({
        /**
         * PostgREST converts a JSON number into the text columns,
         * so a field of the wrong type is accepted.
         */
        skipEndpointChecks: ['push-reject-wrong-type'],
        startReplication(collection) {
            const replicationState = replicateSupabase({
                tableName,
                client: supabase,
                replicationIdentifier: randomToken(10),
                collection,
                pull: {
                    batchSize,
                    modifier: d => {
                        if (!d.age) {
                            delete d.age;
                        }
                        return d;
                    }
                },
                push: {
                    batchSize
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            return replicationState;
        },
        async syncOnce(collection) {
            const replicationState = replicateSupabase({
                tableName,
                client: supabase,
                replicationIdentifier: 'sync-once',
                collection,
                live: false,
                pull: {
                    batchSize,
                    modifier: d => {
                        if (!d.age) {
                            delete d.age;
                        }
                        return d;
                    }
                },
                push: {
                    batchSize
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();
            await replicationState.awaitInSync();
            await replicationState.cancel();
        },
        getAllServerDocs() {
            return getServerState();
        },
        async cleanUpServer() {
            await cleanUpServer();
        },
        softDeletes: true,
        isDeleted: (doc) => !!(doc as any)._deleted,
        getPrimaryOfServerDoc: (doc) => doc.passportId,
        waitTime: 1500,
        endpointWaitAfterPush: 0,
    });

    describe('issues', () => {
        it('should pull documents whose primary key contains PostgREST reserved characters', async () => {
            await cleanUpServer();
            /**
             * Inserted one after another, so they are pulled in this order.
             * With batchSize = 5 the pull checkpoints land on index 4 and index 9,
             * so the following pulls must send those ids inside the or() filter.
             * No id contains a double quote, because RxDB does not allow it in a primary key (DOC23).
             */
            const ids = [
                '0-a(b)c',
                '1-dot.colon:star*',
                '2-back\\slash',
                '3-plain',
                '4-(a b) #1234,with comma',
                '5-plain',
                '6-plain',
                '7-plain',
                '8-plain',
                '9-mixed(,).\\:end'
            ];
            for (const passportId of ids) {
                await insertDocument({
                    passportId,
                    firstName: randomStringWithSpecialChars(8, 12),
                    lastName: randomStringWithSpecialChars(8, 12)
                });
            }

            const collection = await humansCollection.createPrimary(0, undefined, false);
            await syncCollectionOnce(collection, false, true);
            const docs = await collection.find().exec();
            assert.deepStrictEqual(
                docs.map(d => d.passportId).sort(),
                ids.slice().sort()
            );

            await collection.database.remove();
        });
        it('removing an optional field locally must clear the column on the server', async () => {
            await cleanUpServer();
            const collection = await humansCollection.createPrimary(0, undefined, false);
            const replicationState = syncCollection<PrimaryHumanDocType>(collection);

            const doc = await collection.insert({
                passportId: 'remove-age',
                firstName: 'Alice',
                lastName: 'Smith',
                age: 42
            });
            await replicationState.awaitInSync();
            assert.strictEqual((ensureNotFalsy((await getServerState())[0]) as any).age, 42);

            await doc.incrementalModify(d => {
                delete d.age;
                return d;
            });
            await replicationState.awaitInSync();
            assert.strictEqual((ensureNotFalsy((await getServerState())[0]) as any).age, null);

            await doc.getLatest().incrementalPatch({ firstName: 'Bob' });
            await replicationState.awaitInSync();
            const serverDoc = ensureNotFalsy((await getServerState())[0]) as any;
            assert.strictEqual(serverDoc.firstName, 'Bob');
            assert.strictEqual(serverDoc.age, null);
            const localDoc = await collection.findOne('remove-age').exec(true);
            assert.strictEqual(localDoc.firstName, 'Bob');
            assert.strictEqual(localDoc.age, undefined);

            await collection.database.close();
        });
        it('#7513 push.modifier is never applied', async () => {
            await cleanUpServer();

            const collection = await humansCollection.createPrimary(0, undefined, false);


            const replicationState = replicateSupabase<PrimaryHumanDocType>({
                tableName,
                client: supabase,
                replicationIdentifier: randomToken(10),
                collection,
                pull: {
                    batchSize
                },
                push: {
                    batchSize,
                    modifier: d => {
                        d.lastName = 'push-modified';
                        return d;
                    }
                }
            });
            ensureReplicationHasNoErrors(replicationState);

            await collection.insert(schemaObjects.humanData('aaaa'));
            await replicationState.awaitInSync();
            const serverState = await getServerState();
            const firstDoc = ensureNotFalsy(serverState[0]);
            assert.strictEqual(firstDoc.lastName, 'push-modified');

            await collection.database.close();
        });
    });

    describe('last', () => {
        it('clean server', async () => {
            await cleanUpServer();
        });
    });
});
