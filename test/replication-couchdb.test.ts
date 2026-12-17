import assert from 'assert';
import config from './unit/config.ts';

import {
    schemaObjects,
    humansCollection,
    ENV_VARIABLES,
    ensureCollectionsHaveEqualState,
    isNode,
    ensureReplicationHasNoErrors,
    runReplicationBaseTestSuite
} from '../plugins/test-utils/index.mjs';

import { RxDBDevModePlugin } from '../plugins/dev-mode/index.mjs';
addRxPlugin(RxDBDevModePlugin);

import {
    addRxPlugin,
    randomToken,
    RxCollection
} from './../plugins/core/index.mjs';

import {
    mergeUrlQueryParams,
    RxCouchDBReplicationState,
    replicateCouchDB,
    getFetchWithCouchDBAuthorization
} from './../plugins/replication-couchdb/index.mjs';

import { RxDBUpdatePlugin } from './../plugins/update/index.mjs';
addRxPlugin(RxDBUpdatePlugin);

import { CouchAllDocsResponse } from './../plugins/core/index.mjs';
import { filter, firstValueFrom } from 'rxjs';
import { waitUntil } from 'async-test-util';
const fetchWithCouchDBAuth = ENV_VARIABLES.NATIVE_COUCHDB ? getFetchWithCouchDBAuthorization('root', 'root') : fetch;
import * as SpawnServer from './helper/spawn-server.ts';
import { RxDBcrdtPlugin } from '../plugins/crdt/index.mjs';

addRxPlugin(RxDBcrdtPlugin);


describe('replication-couchdb.test.ts', () => {
    if (
        !isNode ||
        !config.storage.hasPersistence
    ) {
        return;
    }
    console.log('SPAWN COUCH SERVER');

    async function getAllServerDocs(serverUrl: string): Promise<any[]> {
        const url = serverUrl + '_all_docs?' + mergeUrlQueryParams({ include_docs: true });
        const response = await fetchWithCouchDBAuth(url);
        const result: CouchAllDocsResponse = await response.json();
        return result.rows.map(row => row.doc);
    }

    async function syncOnce(collection: RxCollection, server: {
        dbName: string;
        url: string;
        close: () => Promise<void>;
    }) {
        const replicationState = replicateCouchDB({
            replicationIdentifier: 'sync-once' + server.url,
            collection,
            url: server.url,
            fetch: fetchWithCouchDBAuth,
            live: false,
            pull: {},
            push: {}
        });
        ensureReplicationHasNoErrors(replicationState);
        await replicationState.awaitInitialReplication();
    }
    async function syncAll<RxDocType>(
        c1: RxCollection<RxDocType>,
        c2: RxCollection<RxDocType>,
        server: any
    ) {
        await syncOnce(c1, server);
        await syncOnce(c2, server);
        await syncOnce(c1, server);
    }

    describe('init', () => {
        it('import server module', async () => {
        });
        it('wait until CouchDB server is reachable', async function () {
            this.timeout(500 * 1000);
            if (!ENV_VARIABLES.NATIVE_COUCHDB) {
                return;
            }
            await waitUntil(async () => {
                try {
                    await SpawnServer.spawn();
                    console.log('# could reach CouchDB server!');
                    return true;
                } catch (err) {
                    console.log('# could NOT reach CouchDB server, will retry.');
                    return false;
                }
            }, undefined, 500);
        });
    });

    /**
     * Run the base test suite that is shared
     * across all replication plugins.
     */
    let baseServer: { dbName: string; url: string; close: () => Promise<void>; };
    /**
     * Adds a validate_doc_update function that rejects documents
     * with fields that are not in the human schema of the base test suite,
     * with fields of the wrong type or with a primary key that is too long,
     * like a client with a wrong or outdated schema would send them.
     */
    async function addSchemaValidation(serverUrl: string) {
        const validateDocUpdate = [
            'function (newDoc) {',
            '    if (newDoc._deleted) {',
            '        return;',
            '    }',
            '    var types = { firstName: "string", lastName: "string", age: "number" };',
            '    if (newDoc._id.length > 100) {',
            '        throw { forbidden: "_id is longer than 100 characters" };',
            '    }',
            '    Object.keys(newDoc).forEach(function (key) {',
            '        if (key.charAt(0) === "_") {',
            '            return;',
            '        }',
            '        if (!types.hasOwnProperty(key)) {',
            '            throw { forbidden: "field " + key + " is not in the schema" };',
            '        }',
            '        if (typeof newDoc[key] !== types[key]) {',
            '            throw { forbidden: "field " + key + " must be a " + types[key] };',
            '        }',
            '    });',
            '}'
        ].join('\n');
        const response = await fetchWithCouchDBAuth(serverUrl + '_design/schema', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                validate_doc_update: validateDocUpdate
            })
        });
        assert.ok(response.ok, 'could not add validate_doc_update ' + response.status);
    }
    runReplicationBaseTestSuite({
        startReplication(collection) {
            const replicationState = replicateCouchDB({
                replicationIdentifier: randomToken(10),
                collection,
                url: baseServer.url,
                fetch: fetchWithCouchDBAuth,
                live: true,
                pull: {},
                push: {}
            });
            ensureReplicationHasNoErrors(replicationState);
            return replicationState;
        },
        async syncOnce(collection) {
            const replicationState = replicateCouchDB({
                replicationIdentifier: 'sync-once' + baseServer.url,
                collection,
                url: baseServer.url,
                fetch: fetchWithCouchDBAuth,
                live: false,
                pull: {},
                push: {}
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();
        },
        async getAllServerDocs() {
            const docs = await getAllServerDocs(baseServer.url);
            return docs.filter(doc => !doc._id.startsWith('_design/'));
        },
        async cleanUpServer() {
            if (baseServer) {
                await baseServer.close();
            }
            baseServer = await SpawnServer.spawn();
            await addSchemaValidation(baseServer.url);
        },
        softDeletes: false,
        getPrimaryOfServerDoc: (doc) => doc._id,
    });

    describe('live:false', () => {
        it('finish sync once without data', async () => {
            const server = await SpawnServer.spawn();
            const c = await humansCollection.create(0);
            await syncOnce(c, server);
            c.database.close();
            server.close();
        });
        it('push one insert to server', async () => {
            const server = await SpawnServer.spawn();
            const c = await humansCollection.create(0);
            await c.insert(schemaObjects.humanData('foobar'));
            await syncOnce(c, server);

            const serverDocs = await getAllServerDocs(server.url);
            assert.strictEqual(serverDocs.length, 1);
            assert.strictEqual(serverDocs[0]._id, 'foobar');

            c.database.close();
            server.close();
        });
        it('push and pull inserted document', async () => {
            const server = await SpawnServer.spawn();
            const c = await humansCollection.create(0);
            const c2 = await humansCollection.create(0);

            // insert on both sides
            await c.insert(schemaObjects.humanData());
            await c2.insert(schemaObjects.humanData());

            await syncOnce(c, server);
            await syncOnce(c2, server);
            await syncOnce(c, server);

            const serverDocs = await getAllServerDocs(server.url);
            assert.strictEqual(serverDocs.length, 2);

            assert.strictEqual((await c.find().exec()).length, 2);
            await ensureCollectionsHaveEqualState(c, c2);

            // pulling again should not crash
            await syncOnce(c2, server);
            await ensureCollectionsHaveEqualState(c, c2);

            c.database.close();
            c2.database.close();
            server.close();
        });
        it('update existing document', async () => {
            const server = await SpawnServer.spawn();
            const c = await humansCollection.create(0);

            const c2 = await humansCollection.create(0);
            await c2.insert(schemaObjects.humanData());
            await syncOnce(c2, server);

            let serverDocs = await getAllServerDocs(server.url);
            assert.strictEqual(serverDocs.length, 1);

            await syncOnce(c, server);

            const doc = await c.findOne().exec(true);
            await doc.incrementalPatch({ firstName: 'foobar' });
            await syncOnce(c, server);

            serverDocs = await getAllServerDocs(server.url);
            assert.strictEqual(serverDocs[0].firstName, 'foobar');

            // pulling again should not crash
            await syncOnce(c2, server);
            await ensureCollectionsHaveEqualState(c, c2);

            c.database.close();
            c2.database.close();
            server.close();
        });
        it('delete documents', async () => {
            const server = await SpawnServer.spawn();
            const c = await humansCollection.create(0, 'col1', false);
            const c2 = await humansCollection.create(0, 'col2', false);

            const doc1 = await c.insert(schemaObjects.humanData('doc1'));
            const doc2 = await c2.insert(schemaObjects.humanData('doc2'));

            await syncAll(c, c2, server);
            await ensureCollectionsHaveEqualState(c, c2);
            let serverDocs = await getAllServerDocs(server.url);
            assert.strictEqual(serverDocs.length, 2);

            await doc1.getLatest().remove();
            await syncAll(c, c2, server);
            serverDocs = await getAllServerDocs(server.url);
            assert.strictEqual(serverDocs.length, 1);

            await ensureCollectionsHaveEqualState(c, c2);

            await doc2.getLatest().remove();
            await syncAll(c, c2, server);
            serverDocs = await getAllServerDocs(server.url);
            assert.strictEqual(serverDocs.length, 0);
            await ensureCollectionsHaveEqualState(c, c2);

            c.database.close();
            c2.database.close();
            server.close();
        });
        describe('conflict handling', () => {
            it('should correctly handle a conflict where the same doc is inserted on two sides', async () => {


                const server = await SpawnServer.spawn();
                const c1 = await humansCollection.create(0);
                const c2 = await humansCollection.create(0);

                await syncAll(c1, c2, server);

                await c1.insert({
                    passportId: 'foobar',
                    firstName: 'c1',
                    lastName: 'Kelso',
                    age: 1
                });
                await c2.insert({
                    passportId: 'foobar',
                    firstName: 'c2',
                    lastName: 'Kelso',
                    age: 2
                });

                await syncOnce(c1, server);

                // cause conflict
                await syncOnce(c2, server);

                /**
                 * Must have kept the master state c1
                 * because it was synced first
                 */
                const doc1 = await c1.findOne().exec(true);
                assert.strictEqual(doc1.getLatest().firstName, 'c1');

                c1.database.close();
                c2.database.close();
                server.close();
            });
        });
    });
    describe('live:true', () => {
        async function syncLive<RxDocType>(
            collection: RxCollection<RxDocType>,
            server: any
        ): Promise<RxCouchDBReplicationState<RxDocType>> {
            const replicationState = replicateCouchDB<RxDocType>({
                replicationIdentifier: randomToken(10),
                collection,
                url: server.url,
                fetch: fetchWithCouchDBAuth,
                live: true,
                pull: {},
                push: {}
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();
            return replicationState;
        }

        it('should stream changes over the replication to a query', async () => {
            const server = await SpawnServer.spawn();
            const c1 = await humansCollection.create(0);
            const c2 = await humansCollection.create(0);

            const replicationState1 = await syncLive(c1, server);
            ensureReplicationHasNoErrors(replicationState1);
            const replicationState2 = await syncLive(c2, server);
            ensureReplicationHasNoErrors(replicationState2);

            const awaitInSync = () => Promise.all([
                replicationState1.awaitInSync(),
                replicationState2.awaitInSync()
            ]).then(() => Promise.all([
                replicationState1.awaitInSync(),
                replicationState2.awaitInSync()
            ]));

            const foundPromise = firstValueFrom(
                c2.find().$.pipe(
                    filter(results => results.length === 1)
                )
            );

            await c1.insert(schemaObjects.humanData('foobar'));
            await awaitInSync();

            // wait until it is on the server
            await waitUntil(async () => {
                const serverDocsInner = await getAllServerDocs(server.url);
                return serverDocsInner.length === 1;
            });

            const endResult = await foundPromise;
            assert.strictEqual(endResult[0].passportId, 'foobar');

            const doc1 = await c1.findOne().exec(true);
            const doc2 = await c2.findOne().exec(true);

            // edit on one side
            await doc1.incrementalPatch({ age: 20 });
            await awaitInSync();
            await waitUntil(() => doc2.getLatest().age === 20);

            // edit on one side again
            await doc1.incrementalPatch({ age: 21 });
            await awaitInSync();
            await waitUntil(() => doc2.getLatest().age === 21);

            // edit on other side
            await doc2.incrementalPatch({ age: 22 });
            await awaitInSync();
            await waitUntil(() => doc1.getLatest().age === 22);

            c1.database.close();
            c2.database.close();
            server.close();
        });
    });
    describe('ISSUES', () => {
        it('should pull all documents when a pull batch contains tombstones of documents that the client does not know', async () => {
            const server = await SpawnServer.spawn();
            for (const id of ['a', 'b', 'c']) {
                const putResponse = await fetchWithCouchDBAuth(server.url + id, {
                    method: 'PUT',
                    headers: { 'content-type': 'application/json' },
                    body: JSON.stringify({ firstName: 'Alice', lastName: 'Kelso', age: 30 })
                });
                const putJson = await putResponse.json();
                const deleteResponse = await fetchWithCouchDBAuth(server.url + id + '?rev=' + putJson.rev, {
                    method: 'DELETE'
                });
                assert.strictEqual(deleteResponse.status, 200);
            }
            const writeResponse = await fetchWithCouchDBAuth(server.url + 'd', {
                method: 'PUT',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ firstName: 'Bob', lastName: 'Kelso', age: 31 })
            });
            assert.strictEqual(writeResponse.status, 201);

            const collection = await humansCollection.create(0);
            const replicationState = replicateCouchDB({
                replicationIdentifier: randomToken(10),
                url: server.url,
                collection,
                fetch: fetchWithCouchDBAuth,
                live: false,
                pull: {
                    batchSize: 3
                }
            });
            const errors: any[] = [];
            replicationState.error$.subscribe(err => errors.push(err));
            await replicationState.awaitInitialReplication();
            assert.deepStrictEqual(errors, []);

            const doc = await collection.findOne('d').exec();
            assert.ok(doc, 'document d must be pulled');
            assert.strictEqual(doc.firstName, 'Bob');

            await collection.database.close();
            await server.close();
        });
        it('#4299 CouchDB push is throwing error because of missing revision', async () => {
            const server = await SpawnServer.spawn();

            // create a collection
            const collection = await humansCollection.create(0);

            // insert a document
            let doc = await collection.insert({
                passportId: 'foobar',
                firstName: 'Bob',
                lastName: 'Kelso',
                age: 56,
            });

            const replicationState = replicateCouchDB({
                replicationIdentifier: randomToken(10),
                url: server.url,
                collection,
                fetch: fetchWithCouchDBAuth,
                live: true,
                pull: {
                    batchSize: 60,
                    heartbeat: 60000,
                },
                push: {
                    batchSize: 60,
                },
            });
            ensureReplicationHasNoErrors(replicationState);

            await replicationState.awaitInitialReplication();

            // Edit the item multiple times
            // In this test the replication usually fails on the first edit
            // But in production it is pretty random, I've added 3 edits just in case
            doc = await doc.update({
                $set: {
                    firstName: '1' + randomToken(10),
                },
            });

            doc = await doc.update({
                $set: {
                    firstName: '2' + randomToken(10),
                },
            });

            doc = await doc.update({
                $set: {
                    firstName: '3' + randomToken(10),
                },
            });
            assert.ok(doc);

            await replicationState.awaitInSync();
            await collection.database.close();
        });
        it('#4319 CouchDB Replication fails on deleted documents', async () => {
            const server = await SpawnServer.spawn();
            const collection = await humansCollection.create(0);
            const replicationState = replicateCouchDB({
                replicationIdentifier: randomToken(10),
                url: server.url,
                collection,
                fetch: fetchWithCouchDBAuth,
                live: true,
                pull: {},
                push: {},
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();


            // insert 3
            await collection.bulkInsert([
                schemaObjects.humanData('1'),
                schemaObjects.humanData('2'),
                schemaObjects.humanData('3')
            ]);

            // delete 2
            await collection.findOne('1').remove();
            await collection.findOne('2').remove();
            await replicationState.awaitInSync();

            // check server
            const serverDocs = await getAllServerDocs(server.url);
            assert.strictEqual(serverDocs.length, 1);
            assert.strictEqual(serverDocs[0]._id, '3');

            await collection.database.close();
        });
        it('should not pull the design documents of the CouchDB database', async () => {
            const server = await SpawnServer.spawn();
            const response = await fetchWithCouchDBAuth(server.url + '_design/schema', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    validate_doc_update: 'function (newDoc) { if (newDoc.forbidden) { throw { forbidden: "not allowed" }; } }'
                })
            });
            assert.ok(response.ok);

            const collection = await humansCollection.create(0);
            await collection.insert(schemaObjects.humanData('local-doc'));
            const replicationState = replicateCouchDB({
                replicationIdentifier: randomToken(10),
                url: server.url,
                collection,
                fetch: fetchWithCouchDBAuth,
                live: true,
                pull: {},
                push: {}
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();

            const serverDocs = await getAllServerDocs(server.url);
            assert.deepStrictEqual(serverDocs.map(d => d._id).sort(), ['_design/schema', 'local-doc']);

            /**
             * A design document that is written while the replication runs
             * must not be emitted by the live stream either.
             */
            await fetchWithCouchDBAuth(server.url + '_design/views', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ views: {} })
            });
            await fetchWithCouchDBAuth(server.url + 'remote-doc', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ firstName: 'remote', lastName: 'doc', age: 1 })
            });
            await waitUntil(async () => !!(await collection.findOne('remote-doc').exec()));
            await replicationState.awaitInSync();

            const localIds = (await collection.find().exec()).map(doc => doc.primary).sort();
            assert.deepStrictEqual(localIds, ['local-doc', 'remote-doc']);

            await replicationState.cancel();
            await collection.database.close();
        });
        it('should pull all documents when a pull batch only contains design documents', async () => {
            const server = await SpawnServer.spawn();
            const putJson = async (id: string, body: any) => {
                const response = await fetchWithCouchDBAuth(server.url + id, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(body)
                });
                assert.ok(response.ok);
            };
            /**
             * With a batchSize of 2, the first page of the _changes feed
             * only contains the two design documents.
             */
            await putJson('_design/a', { views: {} });
            await putJson('_design/b', { views: {} });
            for (const id of ['doc-1', 'doc-2', 'doc-3']) {
                await putJson(id, { firstName: id, lastName: 'doc', age: 1 });
            }

            const collection = await humansCollection.create(0);
            const replicationState = replicateCouchDB({
                replicationIdentifier: randomToken(10),
                url: server.url,
                collection,
                fetch: fetchWithCouchDBAuth,
                live: false,
                pull: {
                    batchSize: 2
                }
            });
            ensureReplicationHasNoErrors(replicationState);
            await replicationState.awaitInitialReplication();

            const localIds = (await collection.find().exec()).map(doc => doc.primary).sort();
            assert.deepStrictEqual(localIds, ['doc-1', 'doc-2', 'doc-3']);

            await replicationState.cancel();
            await collection.database.close();
        });
        it('should emit a readable error when CouchDB rejects the pushed documents', async () => {
            const server = await SpawnServer.spawn();
            const collection = await humansCollection.create(0);

            /**
             * CouchDB reserves document ids that start with an underscore
             * and rejects the whole _bulk_docs request with HTTP 400.
             */
            await collection.insert(schemaObjects.humanData('_reserved-id'));

            const replicationState = replicateCouchDB({
                replicationIdentifier: randomToken(10),
                url: server.url,
                collection,
                fetch: fetchWithCouchDBAuth,
                live: true,
                retryTime: 100,
                push: {}
            });
            const error: any = await firstValueFrom(replicationState.error$);

            assert.strictEqual(error.code, 'RC_COUCHDB_3');
            assert.strictEqual(error.parameters.status, 400);
            assert.strictEqual(error.parameters.body.error, 'illegal_docid');
            assert.ok(error.parameters.url.includes('_bulk_docs'));

            const serverDocs = await getAllServerDocs(server.url);
            assert.strictEqual(serverDocs.length, 0);

            await replicationState.cancel();
            await collection.database.close();
        });
        it('should keep the live pull stream running after CouchDB returned an error response', async () => {
            const server = await SpawnServer.spawn();
            const collection = await humansCollection.create(0);

            let failedLongpollRequests = 0;
            const fetchFailingFirstLongpoll: typeof fetch = (url, init) => {
                if (
                    failedLongpollRequests === 0 &&
                    (typeof url === 'string' ? url : url instanceof URL ? url.href : url.url).includes('feed=longpoll')
                ) {
                    failedLongpollRequests++;
                    return Promise.resolve(new Response(
                        JSON.stringify({ error: 'unauthorized', reason: 'Name or password is incorrect.' }),
                        { status: 401, headers: { 'content-type': 'application/json' } }
                    ));
                }
                return fetchWithCouchDBAuth(url, init);
            };

            const replicationState = replicateCouchDB({
                replicationIdentifier: randomToken(10),
                url: server.url,
                collection,
                fetch: fetchFailingFirstLongpoll,
                live: true,
                retryTime: 100,
                pull: {}
            });
            const streamError: any = await firstValueFrom(replicationState.error$);
            assert.strictEqual(streamError.code, 'RC_STREAM');
            assert.strictEqual(streamError.parameters.error.code, 'RC_COUCHDB_3');
            assert.strictEqual(streamError.parameters.error.parameters.status, 401);
            assert.strictEqual(streamError.parameters.error.parameters.body.error, 'unauthorized');

            await replicationState.awaitInitialReplication();
            const writeResponse = await fetchWithCouchDBAuth(server.url + 'after-error', {
                method: 'PUT',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ firstName: 'Alice', lastName: 'Kelso', age: 30 })
            });
            assert.strictEqual(writeResponse.status, 201);

            await waitUntil(async () => {
                const doc = await collection.findOne('after-error').exec();
                return !!doc;
            }, 5000);

            await replicationState.cancel();
            await collection.database.close();
        });
    });
});
