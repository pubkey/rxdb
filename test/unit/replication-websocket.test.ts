import assert from 'assert';
import {
    wait, waitUntil
} from 'async-test-util';
import config from './config.ts';
import {
    schemaObjects,
    schemas,
    humansCollection,
    isNode,
    isFastMode,
    HumanWithTimestampDocumentType,
    HumanDocumentType
} from '../../plugins/test-utils/index.mjs';
import {
    startWebsocketServer,
    replicateWithWebsocketServer,
    getReplicationHandlerByCollection
} from '../../plugins/replication-websocket/index.mjs';
import {
    RxCollection,
    randomToken,
    addRxPlugin,
    createBlob,
    clone,
    createRxDatabase
} from '../../plugins/core/index.mjs';
import { wrappedAttachmentsCompressionStorage } from '../../plugins/attachments-compression/index.mjs';
import { RxDBAttachmentsPlugin } from '../../plugins/attachments/index.mjs';
import { nextPort } from '../helper/port-manager.ts';
import { WebSocket, WebSocketServer } from 'ws';
import type { IncomingMessage } from 'node:http';

describe('replication-websocket.test.ts', () => {
    if (!config.storage.hasReplication) {
        return;
    }
    if (!isNode) {
        // creating a server only works on node.js
        return;
    }

    type TestDocType = HumanWithTimestampDocumentType;
    async function getTestCollections(docsAmount: { local: number; remote: number; }): Promise<{
        localCollection: RxCollection<TestDocType, {}, {}, {}>;
        remoteCollection: RxCollection<TestDocType, {}, {}, {}>;
    }> {
        const localCollection = await humansCollection.createHumanWithTimestamp(docsAmount.local, undefined, false);
        const remoteCollection = await humansCollection.createHumanWithTimestamp(docsAmount.remote, undefined, false);
        return {
            localCollection,
            remoteCollection
        };
    }

    async function nextPortAndUrl(path?: string) {
        const port = await nextPort();
        let url = 'ws://localhost:' + port;
        if (path) {
            url += '/' + path;
        }
        return {
            port,
            url
        };
    }

    it('should start a server+client and replicate one document from server to the client', async () => {
        const { localCollection, remoteCollection } = await getTestCollections({
            local: 1,
            remote: 1
        });

        const portAndUrl = await nextPortAndUrl();

        await startWebsocketServer({
            database: remoteCollection.database,
            port: portAndUrl.port
        });

        const replicationState = await replicateWithWebsocketServer({
            replicationIdentifier: randomToken(10),
            collection: localCollection,
            url: portAndUrl.url
        });
        replicationState.error$.subscribe(err => {
            console.log('got error :');
            console.log(JSON.stringify(err, null, 4));
            throw err;
        });


        await replicationState.awaitInSync();

        const serverDocs = await remoteCollection.find().exec();
        assert.strictEqual(serverDocs.length, 2);
        const clientDocs = await localCollection.find().exec();
        assert.strictEqual(clientDocs.length, 2);

        localCollection.database.close();
        remoteCollection.database.close();
    });
    it('should replicate ongoing writes', async () => {
        const { localCollection, remoteCollection } = await getTestCollections({
            local: 1,
            remote: 1
        });

        const clientDoc = await localCollection.findOne().exec(true);
        const serverDoc = await remoteCollection.findOne().exec(true);

        const portAndUrl = await nextPortAndUrl();

        await startWebsocketServer({
            database: remoteCollection.database,
            port: portAndUrl.port
        });

        const replicationState = await replicateWithWebsocketServer({
            replicationIdentifier: randomToken(10),
            collection: localCollection,
            url: portAndUrl.url
        });
        replicationState.error$.subscribe(err => {
            console.log('got error :');
            console.log(JSON.stringify(err, null, 4));
            throw err;
        });

        await replicationState.awaitInSync();


        // UPDATE
        await clientDoc.incrementalPatch({
            name: 'client-edited'
        });
        await serverDoc.incrementalPatch({
            name: 'server-edited'
        });

        await replicationState.awaitInSync();

        const clientDocOnServer = await remoteCollection.findOne(clientDoc.primary).exec(true);
        assert.strictEqual(clientDocOnServer.name, 'client-edited');

        const serverDocOnClient = await localCollection.findOne(serverDoc.primary).exec(true);
        assert.strictEqual(serverDocOnClient.name, 'server-edited');


        // DELETE
        await serverDoc.getLatest().remove();
        await clientDoc.getLatest().remove();
        await replicationState.awaitInSync();
        const deletedServer = await remoteCollection.findOne().exec();
        const deletedClient = await localCollection.findOne().exec();
        assert.ok(!deletedServer);
        assert.ok(!deletedClient);

        localCollection.database.close();
        remoteCollection.database.close();
    });
    it('should replicate the attachment data in both directions', async () => {
        if (!config.storage.hasAttachments) {
            return;
        }
        addRxPlugin(RxDBAttachmentsPlugin);
        const localCollection = await humansCollection.createAttachments(0, undefined, false);
        const remoteCollection = await humansCollection.createAttachments(0, undefined, false);

        const serverDoc = await remoteCollection.insert(schemaObjects.humanData());
        await serverDoc.putAttachment({
            id: 'cat.txt',
            data: createBlob('meow', 'text/plain'),
            type: 'text/plain'
        });

        const portAndUrl = await nextPortAndUrl();
        await startWebsocketServer({
            database: remoteCollection.database,
            port: portAndUrl.port
        });
        const replicationState = await replicateWithWebsocketServer({
            replicationIdentifier: randomToken(10),
            collection: localCollection,
            url: portAndUrl.url
        });
        const errors: any[] = [];
        replicationState.error$.subscribe(err => errors.push(err));
        await replicationState.awaitInSync();

        // server -> client via the initial pull
        const serverDocOnClient = await localCollection.findOne(serverDoc.primary).exec(true);
        const attachmentOnClient = serverDocOnClient.getAttachment('cat.txt');
        assert.ok(attachmentOnClient);
        assert.strictEqual(await attachmentOnClient.getStringData(), 'meow');

        // client -> server via push
        const clientDoc = await localCollection.insert(schemaObjects.humanData());
        await clientDoc.putAttachment({
            id: 'dog.txt',
            data: createBlob('woof', 'text/plain'),
            type: 'text/plain'
        });
        await replicationState.awaitInSync();
        const clientDocOnServer = await remoteCollection.findOne(clientDoc.primary).exec(true);
        const attachmentOnServer = clientDocOnServer.getAttachment('dog.txt');
        assert.ok(attachmentOnServer);
        assert.strictEqual(await attachmentOnServer.getStringData(), 'woof');

        // server -> client via the change stream
        await serverDoc.getLatest().putAttachment({
            id: 'bird.txt',
            data: createBlob('tweet', 'text/plain'),
            type: 'text/plain'
        });
        await waitUntil(async () => {
            const doc = await localCollection.findOne(serverDoc.primary).exec(true);
            return !!doc.getAttachment('bird.txt');
        });
        const streamedDoc = await localCollection.findOne(serverDoc.primary).exec(true);
        const streamedAttachment = streamedDoc.getAttachment('bird.txt');
        assert.ok(streamedAttachment);
        assert.strictEqual(await streamedAttachment.getStringData(), 'tweet');

        assert.deepStrictEqual(errors, []);

        await localCollection.database.close();
        await remoteCollection.database.close();
    });
    it('should pass the ws ClientOptions to the WebSocket of the client', async () => {
        const { localCollection, remoteCollection } = await getTestCollections({
            local: 0,
            remote: 1
        });
        const portAndUrl = await nextPortAndUrl();
        const origin = 'https://example.com';
        await startWebsocketServer({
            database: remoteCollection.database,
            port: portAndUrl.port,
            verifyClient: (info: { origin: string; }) => info.origin === origin
        });
        const replicationState = await replicateWithWebsocketServer({
            replicationIdentifier: randomToken(10),
            collection: localCollection,
            url: portAndUrl.url,
            origin
        });
        const inSync = await Promise.race([
            replicationState.awaitInSync().then(() => true),
            wait(3000).then(() => false)
        ]);
        assert.ok(inSync, 'the client must connect with the given origin');
        const docs = await localCollection.find().exec();
        assert.strictEqual(docs.length, 1);

        await localCollection.database.close();
        await remoteCollection.database.close();
    });
    it('should continue the replication when the connection is broken and established again', async () => {
        if (isFastMode()) {
            return;
        }
        const { localCollection, remoteCollection } = await getTestCollections({
            local: 1,
            remote: 1
        });

        const clientDoc = await localCollection.findOne().exec(true);
        const serverDoc = await remoteCollection.findOne().exec(true);

        const portAndUrl = await nextPortAndUrl();

        const serverState = await startWebsocketServer({
            database: remoteCollection.database,
            port: portAndUrl.port
        });

        const replicationState = await replicateWithWebsocketServer({
            replicationIdentifier: randomToken(10),
            collection: localCollection,
            url: portAndUrl.url
        });
        replicationState.error$.subscribe(err => {
            console.log('got error :');
            console.log(JSON.stringify(err, null, 4));
            throw err;
        });

        await replicationState.awaitInSync();
        const serverDocs = await remoteCollection.find().exec();
        assert.strictEqual(serverDocs.length, 2);

        // go 'offline' by closing the server
        await serverState.close();

        // modify on both sides while offline
        await clientDoc.incrementalPatch({
            name: 'client-edited'
        });
        await serverDoc.incrementalPatch({
            name: 'server-edited'
        });
        await wait(100);

        // go 'online' again by starting a new server on the same port
        await startWebsocketServer({
            database: remoteCollection.database,
            port: portAndUrl.port
        });
        await wait(100);
        await replicationState.awaitInSync();
        await wait(100);
        const clientDocOnServer = await remoteCollection.findOne(clientDoc.primary).exec(true);
        assert.strictEqual(clientDocOnServer.name, 'client-edited');
        const serverDocOnClient = await localCollection.findOne(serverDoc.primary).exec(true);
        assert.strictEqual(serverDocOnClient.name, 'server-edited');

        // should still stream the events after the reconnect
        await remoteCollection.insert(schemaObjects.humanWithTimestampData({
            id: 'server-doc-after-reconnect'
        }));
        await waitUntil(async () => {
            const doc = await localCollection.findOne('server-doc-after-reconnect').exec();
            return !!doc;
        });

        await localCollection.database.close();
        await remoteCollection.database.close();
    });
    it('should recover when the connection is lost while a request is pending', async () => {
        const { localCollection, remoteCollection } = await getTestCollections({
            local: 1,
            remote: 1
        });
        const portAndUrl = await nextPortAndUrl();
        const serverState = startWebsocketServer({
            database: remoteCollection.database,
            port: portAndUrl.port
        });

        /**
         * Drop the first connection as soon as the first pull request arrives,
         * so that the client never gets an answer to that request.
         */
        let droppedConnections = 0;
        const connectionSub = serverState.onConnection$.subscribe(ws => {
            ws.on('message', data => {
                if (!Buffer.isBuffer(data)) {
                    return;
                }
                const message = JSON.parse(data.toString('utf-8'));
                if (droppedConnections === 0 && message.method === 'masterChangesSince') {
                    droppedConnections++;
                    ws.terminate();
                }
            });
        });

        const replicationState = await replicateWithWebsocketServer<TestDocType, any>({
            replicationIdentifier: randomToken(10),
            collection: localCollection,
            url: portAndUrl.url
        });
        replicationState.retryTime = 100;
        const errors: any[] = [];
        replicationState.error$.subscribe(err => errors.push(err));

        const inSync = await Promise.race([
            replicationState.awaitInSync().then(() => true),
            wait(7000).then(() => false)
        ]);
        assert.strictEqual(droppedConnections, 1);
        assert.strictEqual(inSync, true, 'replication must get in sync after the reconnect');

        const serverDocs = await remoteCollection.find().exec();
        assert.strictEqual(serverDocs.length, 2);
        const clientDocs = await localCollection.find().exec();
        assert.strictEqual(clientDocs.length, 2);

        // the failed request must be reported
        assert.ok(errors.length > 0);

        connectionSub.unsubscribe();
        await localCollection.database.close();
        await remoteCollection.database.close();
    });
    it('should close the socket when the replication is canceled', async () => {
        const { localCollection, remoteCollection } = await getTestCollections({
            local: 1,
            remote: 1
        });
        const portAndUrl = await nextPortAndUrl();
        const serverState = startWebsocketServer({
            database: remoteCollection.database,
            port: portAndUrl.port
        });
        let openConnections = 0;
        const connectionSub = serverState.onConnection$.subscribe(ws => {
            openConnections++;
            ws.once('close', () => openConnections--);
        });

        const replicationState = await replicateWithWebsocketServer<TestDocType, any>({
            replicationIdentifier: randomToken(10),
            collection: localCollection,
            url: portAndUrl.url
        });
        await replicationState.awaitInSync();
        assert.strictEqual(openConnections, 1);

        await replicationState.cancel();
        await waitUntil(() => openConnections === 0, 4000);

        connectionSub.unsubscribe();
        await localCollection.database.close();
        await remoteCollection.database.close();
    });
    it('should not keep a handler in collection.onClose after the replication is canceled', async () => {
        const { localCollection, remoteCollection } = await getTestCollections({
            local: 1,
            remote: 1
        });
        const portAndUrl = await nextPortAndUrl();
        const serverState = startWebsocketServer({
            database: remoteCollection.database,
            port: portAndUrl.port
        });
        const onCloseLengthBefore = localCollection.onClose.length;
        for (let i = 0; i < 3; i++) {
            const replicationState = await replicateWithWebsocketServer<TestDocType, any>({
                replicationIdentifier: randomToken(10),
                collection: localCollection,
                url: portAndUrl.url
            });
            await replicationState.awaitInSync();
            await replicationState.cancel();
        }
        assert.strictEqual(localCollection.onClose.length, onCloseLengthBefore);

        await serverState.close();
        await localCollection.database.close();
        await remoteCollection.database.close();
    });
    it('should not keep a handler in database.onClose after the server is closed', async () => {
        const collection = await humansCollection.createHumanWithTimestamp(0, undefined, false);
        const database = collection.database;
        const onCloseLengthBefore = database.onClose.length;
        for (let i = 0; i < 3; i++) {
            const portAndUrl = await nextPortAndUrl();
            const serverState = startWebsocketServer({
                database,
                port: portAndUrl.port
            });
            await serverState.close();
        }
        assert.strictEqual(database.onClose.length, onCloseLengthBefore);
        await database.close();
    });
    it('awaitInSync() must resolve when the replication was canceled while a push waited for the connection', async () => {
        const { localCollection, remoteCollection } = await getTestCollections({
            local: 0,
            remote: 0
        });
        const portAndUrl = await nextPortAndUrl();
        const serverState = await startWebsocketServer({
            database: remoteCollection.database,
            port: portAndUrl.port
        });
        const replicationState = await replicateWithWebsocketServer<TestDocType, any>({
            replicationIdentifier: randomToken(10),
            collection: localCollection,
            url: portAndUrl.url
        });
        replicationState.retryTime = 100;
        await replicationState.awaitInSync();

        await serverState.close();
        const errors: any[] = [];
        let isActive = false;
        replicationState.active$.subscribe(active => isActive = active);
        await localCollection.insert(schemaObjects.humanWithTimestampData());
        await waitUntil(() => isActive);
        replicationState.error$.subscribe(err => errors.push(err));
        await replicationState.cancel();

        const inSync = await Promise.race([
            replicationState.awaitInSync().then(() => true),
            wait(3000).then(() => false)
        ]);
        assert.strictEqual(inSync, true);
        assert.deepStrictEqual(errors, []);

        await localCollection.database.close();
        await remoteCollection.database.close();
    });
    describe('server not reachable when the replication is started', () => {
        /**
         * Resolves with the RxReplicationState when replicateWithWebsocketServer()
         * resolves while no server is listening on the url, otherwise with undefined.
         * In the second case the server is started so that the pending call
         * resolves and its socket can be closed.
         */
        async function startReplicationWhileOffline(
            localCollection: RxCollection<TestDocType, {}, {}, {}>,
            remoteCollection: RxCollection<TestDocType, {}, {}, {}>,
            portAndUrl: { port: number; url: string; },
            headers?: { [k: string]: string; },
            freePort?: () => Promise<void>
        ) {
            const statePromise = replicateWithWebsocketServer<TestDocType, any>({
                replicationIdentifier: randomToken(10),
                collection: localCollection,
                url: portAndUrl.url,
                headers
            });
            const resolvedWhileOffline = await Promise.race([
                statePromise.then(() => true),
                wait(1000).then(() => false)
            ]);
            if (!resolvedWhileOffline) {
                if (freePort) {
                    await freePort();
                }
                startWebsocketServer({
                    database: remoteCollection.database,
                    port: portAndUrl.port
                });
                await (await statePromise).cancel();
                return undefined;
            }
            return statePromise;
        }

        it('should resolve with the replication state and replicate when the server is started later', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({
                local: 1,
                remote: 1
            });
            const portAndUrl = await nextPortAndUrl();
            const headers = { authorization: 'token-' + randomToken(10) };

            const replicationState = await startReplicationWhileOffline(
                localCollection,
                remoteCollection,
                portAndUrl,
                headers
            );
            if (!replicationState) {
                await localCollection.database.close();
                await remoteCollection.database.close();
                throw new Error('replicateWithWebsocketServer() did not resolve while the server is not reachable');
            }

            // the failed connection attempts must be emitted
            const errors: any[] = [];
            replicationState.error$.subscribe(err => errors.push(err));
            await waitUntil(() => errors.length > 0, 4000);
            assert.strictEqual(errors[0].code, 'RC_STREAM');

            // go 'online' by starting the server
            const serverState = startWebsocketServer({
                database: remoteCollection.database,
                port: portAndUrl.port
            });
            const messagesOnServer: { method: string; params: any[]; }[] = [];
            const connectionSub = serverState.onConnection$.subscribe(ws => {
                ws.on('message', data => {
                    if (Buffer.isBuffer(data)) {
                        messagesOnServer.push(JSON.parse(data.toString('utf-8')));
                    }
                });
            });

            await replicationState.awaitInSync();
            const serverDocs = await remoteCollection.find().exec();
            assert.strictEqual(serverDocs.length, 2);
            const clientDocs = await localCollection.find().exec();
            assert.strictEqual(clientDocs.length, 2);

            // the auth message must be the first message of the connection
            assert.strictEqual(messagesOnServer[0].method, 'auth');
            assert.deepStrictEqual(messagesOnServer[0].params, [headers]);

            // ongoing writes must be replicated in both directions
            await remoteCollection.insert(schemaObjects.humanWithTimestampData({
                id: 'server-doc-after-connect'
            }));
            await waitUntil(async () => {
                const doc = await localCollection.findOne('server-doc-after-connect').exec();
                return !!doc;
            }, 2000);
            await localCollection.insert(schemaObjects.humanWithTimestampData({
                id: 'client-doc-after-connect'
            }));
            await replicationState.awaitInSync();
            await remoteCollection.findOne('client-doc-after-connect').exec(true);

            connectionSub.unsubscribe();
            await replicationState.cancel();
            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('should be possible to cancel the replication while the first connection attempt is running', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({
                local: 1,
                remote: 1
            });
            const portAndUrl = await nextPortAndUrl();

            /**
             * This server accepts the connection but never answers the handshake,
             * so that the socket of the client stays in the connecting state.
             */
            const pendingSockets: IncomingMessage['socket'][] = [];
            const closedByClient = new Set<IncomingMessage['socket']>();
            const hangingServer = new WebSocketServer({
                port: portAndUrl.port,
                verifyClient: (info: { req: IncomingMessage; }, _callback: (res: boolean) => void) => {
                    pendingSockets.push(info.req.socket);
                    /**
                     * The server keeps its side of the socket open during the handshake,
                     * so 'close' is only emitted on a reset. A normal close
                     * of the client is emitted as 'end'.
                     */
                    const socket = info.req.socket;
                    socket.once('end', () => closedByClient.add(socket));
                    socket.once('close', () => closedByClient.add(socket));
                    socket.on('error', () => { });
                    socket.resume();
                }
            });
            await new Promise<void>(res => hangingServer.once('listening', () => res()));
            const closeHangingServer = async () => {
                pendingSockets.forEach(socket => socket.destroy());
                await new Promise<void>(res => hangingServer.close(() => res()));
            };

            const replicationState = await startReplicationWhileOffline(
                localCollection,
                remoteCollection,
                portAndUrl,
                undefined,
                closeHangingServer
            );
            if (!replicationState) {
                await localCollection.database.close();
                await remoteCollection.database.close();
                throw new Error('replicateWithWebsocketServer() did not resolve while the server is not reachable');
            }
            await waitUntil(() => pendingSockets.length === 1, 2000);

            await replicationState.cancel();
            assert.strictEqual(replicationState.isStopped(), true);

            // the canceled client must close its connection attempt
            await waitUntil(() => closedByClient.size === 1, 2000);

            await closeHangingServer();
            await localCollection.database.close();
            await remoteCollection.database.close();
        });
        it('should be possible to cancel the replication when it was never connected', async () => {
            const { localCollection, remoteCollection } = await getTestCollections({
                local: 1,
                remote: 1
            });
            const portAndUrl = await nextPortAndUrl();

            const replicationState = await startReplicationWhileOffline(
                localCollection,
                remoteCollection,
                portAndUrl
            );
            if (!replicationState) {
                await localCollection.database.close();
                await remoteCollection.database.close();
                throw new Error('replicateWithWebsocketServer() did not resolve while the server is not reachable');
            }

            // wait until the first connection attempt has failed
            const errors: any[] = [];
            replicationState.error$.subscribe(err => errors.push(err));
            await waitUntil(() => errors.length > 0, 4000);

            const canceled = await Promise.race([
                replicationState.cancel().then(() => true),
                wait(2000).then(() => false)
            ]);
            assert.strictEqual(canceled, true, 'cancel() must resolve when the replication was never connected');
            assert.strictEqual(replicationState.isStopped(), true);

            // a new replication on the same collection must work
            let connections = 0;
            const serverState = startWebsocketServer({
                database: remoteCollection.database,
                port: portAndUrl.port
            });
            const connectionSub = serverState.onConnection$.subscribe(() => connections++);
            const secondReplicationState = await replicateWithWebsocketServer<TestDocType, any>({
                replicationIdentifier: randomToken(10),
                collection: localCollection,
                url: portAndUrl.url
            });
            await secondReplicationState.awaitInSync();
            const serverDocs = await remoteCollection.find().exec();
            assert.strictEqual(serverDocs.length, 2);
            assert.strictEqual(connections, 1);

            connectionSub.unsubscribe();
            await secondReplicationState.cancel();
            await localCollection.database.close();
            await remoteCollection.database.close();
        });
    });
    it('should answer invalid requests with an error response and keep serving the connection', async () => {
        const remoteCollection = await humansCollection.createHumanWithTimestamp(1, undefined, false);
        const portAndUrl = await nextPortAndUrl();
        await startWebsocketServer({
            database: remoteCollection.database,
            port: portAndUrl.port
        });

        const socket = new WebSocket(portAndUrl.url);
        const responses: { id: string; collection: string; result?: any; error?: any; }[] = [];
        socket.onmessage = ev => {
            if (typeof ev.data === 'string') {
                responses.push(JSON.parse(ev.data));
            }
        };
        await new Promise<void>((res, rej) => {
            socket.once('open', () => res());
            socket.once('error', rej);
        });
        async function request(message: { id: string; collection: string; method: string; params: any; }) {
            socket.send(JSON.stringify(message));
            await waitUntil(() => responses.some(response => response.id === message.id));
            return responses.find(response => response.id === message.id) as typeof responses[0];
        }

        socket.send('this is not json');

        const unknownCollection = await request({
            id: 'unknown-collection',
            collection: 'doesnotexist',
            method: 'masterChangesSince',
            params: [null, 10]
        });
        assert.ok(unknownCollection.error);
        assert.strictEqual(unknownCollection.result, undefined);

        const unknownMethod = await request({
            id: 'unknown-method',
            collection: remoteCollection.name,
            method: '__defineGetter__',
            params: []
        });
        assert.ok(unknownMethod.error);
        assert.strictEqual(unknownMethod.result, undefined);

        const invalidParams = await request({
            id: 'invalid-params',
            collection: remoteCollection.name,
            method: 'masterChangesSince',
            params: 'foobar'
        });
        assert.ok(invalidParams.error);
        assert.strictEqual(invalidParams.result, undefined);

        const valid = await request({
            id: 'valid-request',
            collection: remoteCollection.name,
            method: 'masterChangesSince',
            params: [null, 10]
        });
        assert.strictEqual(valid.error, undefined);
        assert.strictEqual(valid.result.documents.length, 1);

        socket.close();
        await remoteCollection.database.close();
    });
    it('should be able to replicate multiple collections at once', async () => {
        const { localCollection, remoteCollection } = await getTestCollections({
            local: 0,
            remote: 0
        });
        async function getDocIds(collection: RxCollection): Promise<string[]> {
            const docs = await collection.find().exec();
            return docs.map(d => d.primary);
        }
        const localDatabase = localCollection.database;
        const remoteDatabase = remoteCollection.database;
        const portAndUrl = await nextPortAndUrl();

        await localDatabase.addCollections({
            humans2: {
                schema: schemas.humanWithTimestamp
            }
        });
        await remoteDatabase.addCollections({
            humans2: {
                schema: schemas.humanWithTimestamp
            }
        });

        // add one initial doc to each collection
        await localCollection.insert(schemaObjects.humanWithTimestampData({
            id: 'local1'
        }));
        await localDatabase.humans2.insert(schemaObjects.humanWithTimestampData({
            id: 'local2'
        }));
        await remoteCollection.insert(schemaObjects.humanWithTimestampData({
            id: 'remote1'
        }));
        await remoteDatabase.humans2.insert(schemaObjects.humanWithTimestampData({
            id: 'remote2'
        }));

        await startWebsocketServer({
            database: remoteCollection.database,
            port: portAndUrl.port
        });

        const replicationState1 = await replicateWithWebsocketServer({
            replicationIdentifier: randomToken(10),
            collection: localDatabase.humans,
            url: portAndUrl.url
        });
        replicationState1.error$.subscribe(err => {
            console.log('got error1 :');
            console.log(JSON.stringify(err, null, 4));
        });
        const replicationState2 = await replicateWithWebsocketServer({
            replicationIdentifier: randomToken(10),
            collection: localDatabase.humans2,
            url: portAndUrl.url
        });
        replicationState2.error$.subscribe(err => {
            console.log('got error2 :');
            console.log(JSON.stringify(err, null, 4));
        });

        await replicationState1.awaitInSync();
        await replicationState2.awaitInSync();

        assert.deepStrictEqual(
            await getDocIds(localCollection),
            [
                'local1',
                'remote1'
            ]
        );
        assert.deepStrictEqual(
            await getDocIds(remoteCollection),
            [
                'local1',
                'remote1'
            ]
        );
        assert.deepStrictEqual(
            await getDocIds(localDatabase.humans2),
            [
                'local2',
                'remote2'
            ]
        );
        assert.deepStrictEqual(
            await getDocIds(remoteDatabase.humans2),
            [
                'local2',
                'remote2'
            ]
        );

        // make an ongoing change
        async function updateDoc(
            collection: RxCollection<HumanWithTimestampDocumentType>,
            id: string
        ) {
            const doc = await collection.findOne(id).exec(true);
            await doc.incrementalPatch({ name: 'updated' });
        }
        await updateDoc(localCollection, 'local1');
        await updateDoc(localDatabase.humans2, 'local2');
        await updateDoc(remoteCollection, 'remote1');
        await updateDoc(remoteDatabase.humans2, 'remote2');

        await replicationState1.awaitInSync();
        await replicationState2.awaitInSync();

        async function ensureUpdated(
            collection: RxCollection<HumanWithTimestampDocumentType>
        ) {
            const docs = await collection.find().exec();
            try {
                docs.forEach(doc => assert.strictEqual(doc.name, 'updated'));
            } catch (err) {
                console.error('ERR: not all docs are updated for collection ' + collection.name + ':');
                console.dir(
                    docs.map(doc => ({
                        id: doc.id,
                        name: doc.name
                    }))
                );
                throw new Error('not all docs are equal', { cause: err });
            }
        }
        await ensureUpdated(localCollection);
        await ensureUpdated(localDatabase.humans2);
        await ensureUpdated(remoteCollection);
        await ensureUpdated(remoteDatabase.humans2);

        localDatabase.close();
        remoteDatabase.close();
    });

    it('should release the collection of the server when its database is closed', async function () {
        const gc = global.gc;
        if (
            !gc ||
            config.storage.name.includes('random-delay')
        ) {
            return;
        }
        this.timeout(60 * 1000);

        /**
         * The databases are created and closed in their own function scope
         * so that only the WeakRef points to the server collection afterwards.
         */
        async function replicateAndClose(): Promise<WeakRef<RxCollection<TestDocType>>> {
            const { localCollection, remoteCollection } = await getTestCollections({
                local: 1,
                remote: 1
            });
            const portAndUrl = await nextPortAndUrl();
            const serverState = await startWebsocketServer({
                database: remoteCollection.database,
                port: portAndUrl.port
            });
            const replicationState = await replicateWithWebsocketServer({
                replicationIdentifier: randomToken(10),
                collection: localCollection,
                url: portAndUrl.url
            });
            await replicationState.awaitInSync();
            const serverDocs = await remoteCollection.find().exec();
            assert.strictEqual(serverDocs.length, 2);

            const ref = new WeakRef(remoteCollection);
            await replicationState.cancel();
            await serverState.close();
            await localCollection.database.close();
            await remoteCollection.database.close();
            return ref;
        }
        const weakRef = await replicateAndClose();

        const intervalId = setInterval(() => gc(), 100);
        try {
            await waitUntil(
                () => !weakRef.deref(),
                10 * 1000,
                100
            );
        } finally {
            clearInterval(intervalId);
        }
    });
    it('should be able to replicate multiple clients at once', async () => {
        const portAndUrl = await nextPortAndUrl();
        const [
            serverCollection,
            clientOneCollection,
            clientTwoCollection
        ] = await Promise.all([
            humansCollection.createHumanWithTimestamp(0, undefined, false),
            humansCollection.createHumanWithTimestamp(0, undefined, false),
            humansCollection.createHumanWithTimestamp(0, undefined, false)
        ]);

        await startWebsocketServer({
            database: serverCollection.database,
            port: portAndUrl.port
        });

        const replicationState1 = await replicateWithWebsocketServer({
            replicationIdentifier: randomToken(10),
            collection: clientOneCollection,
            url: portAndUrl.url
        });

        const replicationState2 = await replicateWithWebsocketServer({
            replicationIdentifier: randomToken(10),
            collection: clientTwoCollection,
            url: portAndUrl.url
        });
        const awaitInSync = async () => {
            await replicationState1.awaitInSync();
            await replicationState2.awaitInSync();
        };
        await awaitInSync();


        await serverCollection.insert(schemaObjects.humanWithTimestampData({
            id: 'server-doc'
        }));

        await wait(100);
        await awaitInSync();

        await clientOneCollection.findOne('server-doc').exec(true);
        await clientTwoCollection.findOne('server-doc').exec(true);

        await Promise.all([
            serverCollection.database.close(),
            clientOneCollection.database.close(),
            clientTwoCollection.database.close()
        ]);
    });
    it('should not crash the server and keep serving the clients when the change stream of the server errors', async () => {
        if (!config.storage.hasAttachments) {
            return;
        }
        addRxPlugin(RxDBAttachmentsPlugin);
        const serverDatabase = await createRxDatabase<{ human: RxCollection<HumanDocumentType>; }>({
            name: randomToken(10),
            storage: wrappedAttachmentsCompressionStorage({ storage: config.storage.getStorage() })
        });
        const serverSchema = clone(schemas.human);
        serverSchema.attachments = { compression: 'deflate' };
        await serverDatabase.addCollections({ human: { schema: serverSchema } });
        const serverCollection = serverDatabase.human;
        const portAndUrl = await nextPortAndUrl();
        await startWebsocketServer({
            database: serverCollection.database,
            port: portAndUrl.port
        });
        const clientCollections = await Promise.all([0, 1].map(() => humansCollection.createAttachments(0, undefined, false)));
        const replicationStates = await Promise.all(clientCollections.map(collection => replicateWithWebsocketServer({
            replicationIdentifier: randomToken(10),
            collection,
            url: portAndUrl.url
        })));
        await Promise.all(replicationStates.map(state => state.awaitInSync()));

        /**
         * The attachment data is decompressed asynchronously, so the change stream
         * processes the events of the updates after the document was already purged.
         * Then reading the attachment data fails and the change stream errors.
         */
        const streamErrors: any[] = [];
        getReplicationHandlerByCollection(serverDatabase, serverCollection.name).masterChangeStream$.subscribe({
            error: (err: any) => streamErrors.push(err)
        });
        for (let round = 0; round < 10 && streamErrors.length === 0; round++) {
            const doc = await serverCollection.insert(schemaObjects.humanData());
            await doc.putAttachment({ id: 'a.txt', data: createBlob('a', 'text/plain'), type: 'text/plain' });
            const storageInstance = serverCollection.storageInstance;
            const getPrevious = async () => (await storageInstance.findDocumentsById([doc.primary], true))[0];
            for (let i = 0; i < 6; i++) {
                const previous = await getPrevious();
                await storageInstance.bulkWrite([{
                    previous,
                    document: Object.assign(clone(previous), { age: i, _deleted: i === 5 })
                }], 'test');
            }
            await storageInstance.cleanup(0);
            await wait(50);
        }
        assert.ok(streamErrors.length > 0);

        await serverCollection.insert(schemaObjects.humanData('after-error'));
        await Promise.all(clientCollections.map(collection => waitUntil(async () => !!(await collection.findOne('after-error').exec()))));

        await Promise.all(clientCollections.map(collection => collection.database.close()));
        await serverCollection.database.close();
    });
});
