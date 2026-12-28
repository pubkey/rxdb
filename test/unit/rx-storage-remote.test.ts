
import assert from 'assert';

import config from './config.ts';
import {
    addRxPlugin,
    createBlob,
    createRxDatabase,
    ensureNotFalsy,
    fillWithDefaultSettings,
    newRxError,
    randomToken
} from '../../plugins/core/index.mjs';
import {
    schemaObjects,
    schemas,
    humansCollection,
    isNode
} from '../../plugins/test-utils/index.mjs';
import type { HumanDocumentType } from '../../plugins/test-utils/index.mjs';
import {
    getRxStorageRemoteWebsocket,
    startRxStorageRemoteWebsocketServer
} from '../../plugins/storage-remote-websocket/index.mjs';
import { getRxStorageMemory, OPEN_MEMORY_INSTANCES } from '../../plugins/storage-memory/index.mjs';
import { RxDBAttachmentsPlugin } from '../../plugins/attachments/index.mjs';
import { wrappedAttachmentsCompressionStorage } from '../../plugins/attachments-compression/index.mjs';
import { wrappedValidateAjvStorage } from '../../plugins/validate-ajv/index.mjs';
import { assertThrows, wait, waitUntil } from 'async-test-util';
import { nextPort } from '../helper/port-manager.ts';
import { Subject } from 'rxjs';
import {
    closeMessageChannel,
    exposeRxStorageRemote,
    getRxStorageRemote
} from '../../plugins/storage-remote/index.mjs';
import type {
    MessageFromRemote,
    MessageToRemote,
    RemoteMessageChannel
} from '../../plugins/storage-remote/index.mjs';
import type {
    RxStorage,
    RxStorageInstanceCreationParams
} from '../../plugins/core/index.mjs';
import {
    exposeIpcMainRxStorage,
    getRxStorageIpcRenderer
} from '../../plugins/electron/index.mjs';
import { getRxStorageDexie } from '../../plugins/storage-dexie/index.mjs';
import {
    indexedDB as fakeIndexedDB,
    IDBKeyRange as fakeIDBKeyRange
} from 'fake-indexeddb';

addRxPlugin(RxDBAttachmentsPlugin);

describe('rx-storage-remote.test.ts', () => {
    /**
     * These tests use an in-process message channel
     * and their own base storage, so they run with each config.storage.
     */
    describe('failed creations', () => {
        function withTimeout<T>(promise: Promise<T>, name: string): Promise<T> {
            return Promise.race([
                promise,
                new Promise<T>((_res, rej) => setTimeout(() => rej(new Error('timeout: ' + name)), 2000))
            ]);
        }
        function getInProcessRemote(
            serverStorage: RxStorage<any, any>,
            failFirstMessageChannel = false
        ) {
            const toRemote$ = new Subject<MessageToRemote>();
            const fromRemote$ = new Subject<MessageFromRemote>();
            exposeRxStorageRemote({
                storage: serverStorage,
                messages$: toRemote$,
                send(msg) {
                    fromRemote$.next(msg);
                }
            });
            let channelCalls = 0;
            const remoteStorage = getRxStorageRemote({
                identifier: 'in-process-' + randomToken(10),
                mode: 'storage',
                messageChannelCreator: () => {
                    channelCalls = channelCalls + 1;
                    if (failFirstMessageChannel && channelCalls === 1) {
                        return Promise.reject(new Error('message-channel-failed-once'));
                    }
                    const messageChannel: RemoteMessageChannel = {
                        messages$: fromRemote$,
                        send(msg) {
                            toRemote$.next(msg);
                        },
                        close() {
                            return Promise.resolve();
                        }
                    };
                    return Promise.resolve(messageChannel);
                }
            });
            return wrappedValidateAjvStorage({ storage: remoteStorage });
        }
        it('should be able to create the instance after the first creation failed on the remote', async () => {
            const baseStorage = getRxStorageMemory();
            let createCalls = 0;
            const failingOnceStorage: RxStorage<any, any> = {
                name: baseStorage.name,
                rxdbVersion: baseStorage.rxdbVersion,
                createStorageInstance(params) {
                    createCalls = createCalls + 1;
                    if (createCalls === 1) {
                        return Promise.reject(new Error('create-failed-once'));
                    }
                    return baseStorage.createStorageInstance(params);
                }
            };
            const storage = getInProcessRemote(failingOnceStorage);
            const name = randomToken(10);

            await assertThrows(
                () => withTimeout(createRxDatabase({ name, storage }), 'first creation'),
                Error,
                'create-failed-once'
            );

            const database = await withTimeout(createRxDatabase({ name, storage }), 'second creation');
            await database.addCollections({
                humans: {
                    schema: schemas.human
                }
            });
            await database.humans.insert(schemaObjects.humanData());
            const docs = await database.humans.find().exec();
            assert.strictEqual(docs.length, 1);
            await database.close();
        });
        it('should be able to create the instance after the first messageChannelCreator() call failed', async () => {
            const storage = getInProcessRemote(getRxStorageMemory(), true);
            const name = randomToken(10);

            await assertThrows(
                () => withTimeout(createRxDatabase({ name, storage }), 'first creation'),
                Error,
                'message-channel-failed-once'
            );

            const database = await withTimeout(createRxDatabase({ name, storage }), 'second creation');
            await database.addCollections({
                humans: {
                    schema: schemas.human
                }
            });
            await database.humans.insert(schemaObjects.humanData());
            const docs = await database.humans.find().exec();
            assert.strictEqual(docs.length, 1);
            await database.close();
        });
    });
    describe('exposed RxDatabase gets closed', () => {
        it('should answer the requests of the client after the exposed RxDatabase was closed', async () => {
            const serverDb = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                multiInstance: false
            });
            await serverDb.addCollections({ humans: { schema: schemas.human } });
            await serverDb.humans.insert(schemaObjects.humanData());

            const toRemote$ = new Subject<MessageToRemote>();
            const fromRemote$ = new Subject<MessageFromRemote>();
            exposeRxStorageRemote({
                database: serverDb,
                messages$: toRemote$.asObservable(),
                send(msg) {
                    setTimeout(() => fromRemote$.next(msg), 0);
                }
            });
            const clientDb = await createRxDatabase({
                name: randomToken(10),
                storage: wrappedValidateAjvStorage({
                    storage: getRxStorageRemote({
                        identifier: randomToken(10),
                        mode: 'storage',
                        messageChannelCreator: () => Promise.resolve({
                            messages$: fromRemote$.asObservable(),
                            send(msg) {
                                setTimeout(() => toRemote$.next(msg), 0);
                            },
                            close: () => Promise.resolve()
                        })
                    })
                }),
                multiInstance: false
            });
            await clientDb.addCollections({ humans: { schema: schemas.human } });
            const docsBefore = await clientDb.humans.find().exec();
            assert.strictEqual(docsBefore.length, 1);

            await serverDb.close();

            function mustSettle<T>(promise: Promise<T>): Promise<T> {
                let timeout: ReturnType<typeof setTimeout>;
                return Promise.race([
                    promise,
                    new Promise<T>((_res, rej) => {
                        timeout = setTimeout(() => rej(new Error('call did not settle')), 1000);
                    })
                ]).finally(() => clearTimeout(timeout));
            }
            await assertThrows(
                () => mustSettle(clientDb.humans.find({ selector: { age: { $gt: 0 } } }).exec()),
                Error,
                'RM2'
            );
            await assertThrows(
                () => mustSettle(clientDb.humans.insert(schemaObjects.humanData())),
                Error,
                'RM2'
            );
            await mustSettle(clientDb.close());
        });
        it('should not keep an onClose handler of the exposed RxDatabase for each closed client', async () => {
            const serverDb = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                multiInstance: false
            });
            await serverDb.addCollections({ humans: { schema: schemas.human } });
            const onCloseCountBefore = [serverDb.onClose.length, serverDb.humans.onClose.length];

            const toRemote$ = new Subject<MessageToRemote>();
            const fromRemote$ = new Subject<MessageFromRemote>();
            exposeRxStorageRemote({
                database: serverDb,
                messages$: toRemote$.asObservable(),
                send(msg) {
                    fromRemote$.next(msg);
                }
            });
            for (let i = 0; i < 3; i++) {
                const clientDb = await createRxDatabase({
                    name: randomToken(10),
                    storage: wrappedValidateAjvStorage({
                        storage: getRxStorageRemote({
                            identifier: randomToken(10),
                            mode: 'storage',
                            messageChannelCreator: () => Promise.resolve({
                                messages$: fromRemote$.asObservable(),
                                send(msg) {
                                    toRemote$.next(msg);
                                },
                                close: () => Promise.resolve()
                            })
                        })
                    }),
                    multiInstance: false
                });
                await clientDb.addCollections({ humans: { schema: schemas.human } });
                await clientDb.humans.insert(schemaObjects.humanData());
                await clientDb.close();
            }

            assert.deepStrictEqual(
                [serverDb.onClose.length, serverDb.humans.onClose.length],
                onCloseCountBefore
            );
            assert.strictEqual(await serverDb.humans.count().exec(), 3);
            await serverDb.close();
        });
    });
    describe('close() in parallel to a create of another connection', () => {
        it('should give a usable instance to a client that opens the collection while another client closes it', async () => {
            const toRemote$ = new Subject<MessageToRemote>();
            const fromRemote$ = new Subject<MessageFromRemote>();
            exposeRxStorageRemote({
                storage: config.storage.getStorage(),
                messages$: toRemote$,
                send(msg) {
                    fromRemote$.next(msg);
                }
            });
            const clientStorage = getRxStorageRemote({
                identifier: 'in-process-' + randomToken(10),
                mode: 'storage',
                messageChannelCreator: () => Promise.resolve({
                    messages$: fromRemote$,
                    send(msg) {
                        toRemote$.next(msg);
                    },
                    close() {
                        return Promise.resolve();
                    }
                })
            });
            const params: RxStorageInstanceCreationParams<HumanDocumentType, any> = {
                databaseInstanceToken: randomToken(10),
                databaseName: randomToken(12),
                collectionName: randomToken(12),
                schema: fillWithDefaultSettings(schemas.human),
                options: {},
                multiInstance: false,
                devMode: true
            };
            const instanceA = await clientStorage.createStorageInstance(params);

            /**
             * The create message reaches the remote
             * while the close() of the first connection is still running there.
             */
            const closePromise = instanceA.close();
            const instanceB = await clientStorage.createStorageInstance(params);
            await closePromise;

            const docs = await instanceB.findDocumentsById(['foobar'], false);
            assert.strictEqual(docs.length, 0);

            await instanceB.close();
        });
    });
    /**
     * Uses an in-process message channel to the config.storage.
     */
    describe('mode: one with a failed messageChannelCreator() call', () => {
        function getOneModeRemote() {
            const toRemote$ = new Subject<MessageToRemote>();
            const fromRemote$ = new Subject<MessageFromRemote>();
            exposeRxStorageRemote({
                storage: config.storage.getStorage(),
                messages$: toRemote$,
                send(msg) {
                    fromRemote$.next(msg);
                }
            });
            const state = {
                creatorCalls: 0
            };
            const storage = getRxStorageRemote({
                identifier: 'one-mode-' + randomToken(10),
                mode: 'one',
                messageChannelCreator: () => {
                    state.creatorCalls = state.creatorCalls + 1;
                    if (state.creatorCalls === 1) {
                        return Promise.reject(new Error('message-channel-failed-once'));
                    }
                    return Promise.resolve({
                        messages$: fromRemote$,
                        send(msg: MessageToRemote) {
                            toRemote$.next(msg);
                        },
                        close() {
                            return Promise.resolve();
                        }
                    });
                }
            });
            return { storage, state };
        }
        function getCreationParams() {
            return {
                databaseInstanceToken: randomToken(10),
                databaseName: randomToken(10),
                collectionName: 'human',
                devMode: true,
                multiInstance: false,
                options: {},
                schema: fillWithDefaultSettings(schemas.human)
            };
        }
        it('should call messageChannelCreator() again after the first createStorageInstance() failed', async () => {
            const { storage, state } = getOneModeRemote();
            await assertThrows(
                () => storage.createStorageInstance(getCreationParams()),
                Error,
                'message-channel-failed-once'
            );
            const storageInstance = await storage.createStorageInstance(getCreationParams());
            assert.strictEqual(state.creatorCalls, 2);
            await storageInstance.close();
        });
        it('should not have an unhandled rejection when messageChannelCreator() fails before the first createStorageInstance()', async () => {
            const { storage, state } = getOneModeRemote();
            await new Promise(res => setTimeout(res, 50));
            assert.strictEqual(state.creatorCalls, 1);
            const storageInstance = await storage.createStorageInstance(getCreationParams());
            assert.strictEqual(state.creatorCalls, 2);
            await storageInstance.close();
        });
    });
    /**
     * Notice: Most use cases for the remote storage
     * are tests by having a full unit-test run where all
     * tests are run with the remote websocket storage.
     * This is defined in the unit/config.ts
     *
     * In this while we only add additional tests
     * that are specific to the remote storage plugin.
     */
    if (!isNode) {
        return;
    }
    /**
     * These tests start their own websocket server
     * on top of the config.storage, so they run with each config.storage.
     */
    describe('dropped connections', () => {
        it('should close the storage instance on the server when the last client connection drops without sending close()', async () => {
            const port = await nextPort();
            const server = startRxStorageRemoteWebsocketServer({
                port,
                storage: config.storage.getStorage()
            });
            const openInstances = server.exposeState.instanceByFullName;
            const instanceParams = {
                databaseInstanceToken: randomToken(10),
                databaseName: randomToken(10),
                collectionName: randomToken(10),
                devMode: true,
                multiInstance: false,
                options: {},
                schema: fillWithDefaultSettings(schemas.human)
            };

            const droppedClientStorage = getRxStorageRemoteWebsocket({
                url: 'ws://localhost:' + port,
                mode: 'one'
            });
            const droppedInstance = await droppedClientStorage.createStorageInstance(instanceParams);
            assert.strictEqual(openInstances.size, 1);

            // drop the connection without a close() call from the client
            server.serverState.server.clients.forEach(socket => socket.terminate());
            await waitUntil(() => openInstances.size === 0, 2000);

            // a new client can open and close the same storage instance
            const otherClientStorage = getRxStorageRemoteWebsocket({
                url: 'ws://localhost:' + port,
                mode: 'one'
            });
            const otherInstance = await otherClientStorage.createStorageInstance(instanceParams);
            assert.strictEqual(openInstances.size, 1);
            await otherInstance.close();
            assert.strictEqual(openInstances.size, 0);

            await droppedInstance.close().catch(() => { });
            await server.serverState.close();
        });
    });
    describe('websocket client options', () => {
        it('should not crash when the websocket client options contain headers', async () => {
            const port = await nextPort();
            const server = startRxStorageRemoteWebsocketServer({
                port,
                storage: config.storage.getStorage()
            });
            const database = await createRxDatabase({
                name: randomToken(10),
                storage: wrappedValidateAjvStorage({
                    storage: getRxStorageRemoteWebsocket({
                        url: 'ws://localhost:' + port,
                        headers: {
                            authorization: 'Bearer foobar'
                        }
                    })
                })
            });
            await database.addCollections({
                humans: {
                    schema: schemas.human
                }
            });
            await database.humans.insert(schemaObjects.humanData());
            const docs = await database.humans.find().exec();
            assert.strictEqual(docs.length, 1);
            await database.close();
            await server.serverState.close();
        });
        it('should connect with the headers of each storage when two storages use the same url', async () => {
            const port = await nextPort();
            const seenAuthHeaders: string[] = [];
            const server = startRxStorageRemoteWebsocketServer({
                port,
                storage: config.storage.getStorage(),
                verifyClient: (info: { req: { headers: { [k: string]: string | string[] | undefined; }; }; }) => {
                    seenAuthHeaders.push(info.req.headers.authorization as string);
                    return true;
                }
            });
            function getParams() {
                return {
                    databaseInstanceToken: randomToken(10),
                    databaseName: randomToken(10),
                    collectionName: randomToken(10),
                    devMode: true,
                    multiInstance: false,
                    options: {},
                    schema: fillWithDefaultSettings(schemas.human)
                };
            }
            const storageAlice = getRxStorageRemoteWebsocket({
                url: 'ws://localhost:' + port,
                mode: 'one',
                headers: { authorization: 'Bearer alice' }
            });
            const storageBob = getRxStorageRemoteWebsocket({
                url: 'ws://localhost:' + port,
                mode: 'one',
                headers: { authorization: 'Bearer bob' }
            });
            const instanceAlice = await storageAlice.createStorageInstance(getParams());
            const instanceBob = await storageBob.createStorageInstance(getParams());
            assert.ok(
                seenAuthHeaders.includes('Bearer bob'),
                'storage of bob must connect with its own headers, seen: ' + JSON.stringify(seenAuthHeaders)
            );
            await instanceAlice.close();
            await instanceBob.close();
            await server.serverState.close();
        });
        it('should pass the websocket client options to the WebSocket', async () => {
            const port = await nextPort();
            const server = startRxStorageRemoteWebsocketServer({
                port,
                storage: config.storage.getStorage(),
                verifyClient: (info: { req: { headers: { [k: string]: string | string[] | undefined; }; }; }) => {
                    return info.req.headers.authorization === 'Bearer foobar';
                }
            });
            const databasePromise = createRxDatabase({
                name: randomToken(10),
                storage: wrappedValidateAjvStorage({
                    storage: getRxStorageRemoteWebsocket({
                        url: 'ws://localhost:' + port,
                        headers: {
                            authorization: 'Bearer foobar'
                        }
                    })
                })
            });
            const created = await Promise.race([
                databasePromise.then(() => true),
                wait(3000).then(() => false)
            ]);
            assert.ok(created, 'the client must connect with the given headers');
            const database = await databasePromise;
            await database.addCollections({
                humans: {
                    schema: schemas.human
                }
            });
            await database.humans.insert(schemaObjects.humanData());
            const docs = await database.humans.find().exec();
            assert.strictEqual(docs.length, 1);
            await database.close();
            await server.serverState.close();
        });
    });
    describe('storage wrappers on the remote side', () => {
        it('should read the attachment data that was compressed on the remote side', async () => {
            if (!config.storage.hasAttachments) {
                return;
            }
            const port = await nextPort();
            const server = startRxStorageRemoteWebsocketServer({
                port,
                storage: wrappedAttachmentsCompressionStorage({
                    storage: config.storage.getStorage()
                })
            });
            const storage = wrappedValidateAjvStorage({
                storage: getRxStorageRemoteWebsocket({
                    url: 'ws://localhost:' + port,
                    mode: 'storage'
                })
            });
            const schema = {
                version: 0,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    },
                    name: {
                        type: 'string'
                    }
                },
                required: ['id'],
                attachments: {
                    compression: 'gzip'
                }
            } as const;
            const dbName = randomToken(10);
            const text = 'hello world hello world hello world';

            const database = await createRxDatabase({
                name: dbName,
                storage
            });
            await database.addCollections({ docs: { schema } });
            const attachmentIds = ['file.txt', '__proto__'];
            const doc = await database.docs.insert({ id: 'foobar', name: 'a' });
            for (const attachmentId of attachmentIds) {
                await doc.getLatest().putAttachment({
                    id: attachmentId,
                    data: createBlob(text, 'text/plain'),
                    type: 'text/plain'
                });
                const attachment = ensureNotFalsy(doc.getLatest().getAttachment(attachmentId));
                assert.strictEqual(await attachment.getStringData(), text);
            }

            await doc.getLatest().incrementalPatch({ name: 'b' });
            await database.close();

            const database2 = await createRxDatabase({
                name: dbName,
                storage
            });
            await database2.addCollections({ docs: { schema } });
            const doc2 = await database2.docs.findOne('foobar').exec(true);
            for (const attachmentId of attachmentIds) {
                assert.strictEqual(
                    await ensureNotFalsy(doc2.getAttachment(attachmentId)).getStringData(),
                    text
                );
            }

            await database2.close();
            await server.serverState.close();
        });
        it('should not compress the attachment twice when a deleted document is inserted again', async () => {
            if (!config.storage.hasAttachments) {
                return;
            }
            const port = await nextPort();
            const server = startRxStorageRemoteWebsocketServer({
                port,
                storage: wrappedAttachmentsCompressionStorage({
                    storage: config.storage.getStorage()
                })
            });
            const storage = wrappedValidateAjvStorage({
                storage: getRxStorageRemoteWebsocket({
                    url: 'ws://localhost:' + port,
                    mode: 'storage'
                })
            });
            const schema = {
                version: 0,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    }
                },
                required: ['id'],
                attachments: {
                    compression: 'deflate'
                }
            } as const;
            const dbName = randomToken(10);
            const database = await createRxDatabase({
                name: dbName,
                storage,
                multiInstance: false
            });
            await database.addCollections({ docs: { schema } });
            const firstDoc = await database.docs.insert({ id: 'foobar' });
            await firstDoc.remove();

            const text = 'hello world hello world hello world';
            await database.docs.insert({
                id: 'foobar',
                _attachments: [{
                    id: 'file.txt',
                    type: 'text/plain',
                    data: createBlob(text, 'text/plain')
                }]
            });
            await database.close();

            const database2 = await createRxDatabase({
                name: dbName,
                storage,
                multiInstance: false
            });
            await database2.addCollections({ docs: { schema } });
            const doc = await database2.docs.findOne('foobar').exec(true);
            const attachment = doc.getAttachment('file.txt');
            assert.ok(attachment);
            assert.strictEqual(await attachment.getStringData(), text);

            await database2.close();
            await server.serverState.close();
        });
    });
    describe('electron storages with different keys', () => {
        type IpcListener = (event: any, message: any) => void;
        function getInProcessIpc() {
            const mainListeners = new Map<string, IpcListener>();
            const rendererListeners = new Map<string, Set<IpcListener>>();
            const destroyedListeners: (() => void)[] = [];
            const sender = {
                on(eventName: string, listener: () => void) {
                    if (eventName === 'destroyed') {
                        destroyedListeners.push(listener);
                    }
                },
                send(channelId: string, message: any) {
                    (rendererListeners.get(channelId) || []).forEach(listener => listener({}, message));
                }
            };
            return {
                /**
                 * Like a renderer window that is closed
                 * without closing its storage instances first.
                 */
                destroyRenderer() {
                    rendererListeners.clear();
                    destroyedListeners.forEach(listener => listener());
                },
                ipcMain: {
                    on(channelId: string, listener: IpcListener) {
                        mainListeners.set(channelId, listener);
                    }
                },
                ipcRenderer: {
                    on(channelId: string, listener: IpcListener) {
                        const listeners = rendererListeners.get(channelId) || new Set<IpcListener>();
                        rendererListeners.set(channelId, listeners);
                        listeners.add(listener);
                    },
                    removeListener(channelId: string, listener: IpcListener) {
                        (rendererListeners.get(channelId) || new Set<IpcListener>()).delete(listener);
                    },
                    postMessage(channelId: string, message: any) {
                        (mainListeners.get(channelId) as IpcListener)({ sender }, message);
                    }
                }
            };
        }
        /**
         * Two getRxStorageMemory() calls share their state,
         * so the second key exposes another storage.
         */
        async function countDocumentOfSecondKeyInMainStorages(mode?: 'one'): Promise<number[]> {
            const { ipcMain, ipcRenderer } = getInProcessIpc();
            const mainStorages: RxStorage<any, any>[] = [
                getRxStorageMemory(),
                getRxStorageDexie({
                    indexedDB: fakeIndexedDB,
                    IDBKeyRange: fakeIDBKeyRange
                })
            ];
            const collections = await Promise.all(
                mainStorages.map(storage => {
                    const key = randomToken(10);
                    exposeIpcMainRxStorage({ key, storage, ipcMain });
                    const rendererStorage = getRxStorageIpcRenderer(
                        mode ? { key, ipcRenderer, mode } : { key, ipcRenderer }
                    );
                    return humansCollection.create(
                        1, undefined, false, false,
                        wrappedValidateAjvStorage({ storage: rendererStorage })
                    );
                })
            );
            const collection = collections[1];
            const doc = await collection.findOne().exec(true);
            const counts = await Promise.all(
                mainStorages.map(async (storage) => {
                    const storageInstance = await storage.createStorageInstance<HumanDocumentType>({
                        databaseInstanceToken: collection.database.token,
                        databaseName: collection.database.name,
                        collectionName: collection.name,
                        schema: collection.schema.jsonSchema,
                        options: {},
                        multiInstance: false,
                        devMode: true
                    });
                    const docs = await storageInstance.findDocumentsById([doc.primary], false);
                    await storageInstance.close();
                    return docs.length;
                })
            );
            await Promise.all(collections.map(col => col.database.close()));
            return counts;
        }
        it('should store the document in the main storage of the same key', async () => {
            assert.deepStrictEqual(
                await countDocumentOfSecondKeyInMainStorages(),
                [0, 1]
            );
        });
        it('should store the document in the main storage of the same key with mode: one', async () => {
            assert.deepStrictEqual(
                await countDocumentOfSecondKeyInMainStorages('one'),
                [0, 1]
            );
        });
        it('should close the storage instances of a destroyed renderer in the main process', async () => {
            const { ipcMain, ipcRenderer, destroyRenderer } = getInProcessIpc();
            const key = randomToken(10);
            exposeIpcMainRxStorage({ key, storage: getRxStorageMemory(), ipcMain });
            const openInstancesBefore = OPEN_MEMORY_INSTANCES.size;
            const rendererStorage = getRxStorageIpcRenderer({ key, ipcRenderer });
            const rendererInstance = await rendererStorage.createStorageInstance<HumanDocumentType>({
                databaseInstanceToken: randomToken(10),
                databaseName: randomToken(10),
                collectionName: randomToken(10),
                schema: fillWithDefaultSettings(schemas.human),
                options: {},
                multiInstance: false,
                devMode: true
            });
            assert.strictEqual(OPEN_MEMORY_INSTANCES.size, openInstancesBefore + 1);

            destroyRenderer();
            await waitUntil(() => OPEN_MEMORY_INSTANCES.size === openInstancesBefore, 2000);

            /**
             * The message channel of the renderer side would be gone
             * together with the destroyed renderer process.
             */
            await closeMessageChannel(rendererInstance.internals.messageChannel);
        });
    });
    describe('errors of the remote', () => {
        it('should not put the written documents into the error message when the remote fails', async () => {
            const memoryStorage = getRxStorageMemory();
            const failingStorage: RxStorage<any, any> = {
                name: memoryStorage.name,
                rxdbVersion: memoryStorage.rxdbVersion,
                async createStorageInstance(params) {
                    const memoryInstance = await memoryStorage.createStorageInstance(params);
                    memoryInstance.bulkWrite = (rows) => Promise.reject(newRxError('SNH', {
                        document: rows[0].document
                    }));
                    return memoryInstance;
                }
            };
            const toRemote$ = new Subject<MessageToRemote>();
            const fromRemote$ = new Subject<MessageFromRemote>();
            exposeRxStorageRemote({
                storage: failingStorage,
                messages$: toRemote$,
                send(msg) {
                    fromRemote$.next(msg);
                }
            });
            const remoteStorage = getRxStorageRemote({
                identifier: 'in-process-' + randomToken(10),
                mode: 'storage',
                messageChannelCreator: () => Promise.resolve({
                    messages$: fromRemote$,
                    send(msg) {
                        toRemote$.next(msg);
                    },
                    close() {
                        return Promise.resolve();
                    }
                })
            });
            const instance = await remoteStorage.createStorageInstance<HumanDocumentType>({
                databaseInstanceToken: randomToken(10),
                databaseName: randomToken(10),
                collectionName: 'humans',
                devMode: true,
                multiInstance: false,
                options: {},
                schema: fillWithDefaultSettings(schemas.human)
            });

            const secret = 'secret-' + randomToken(10);
            const document = Object.assign(schemaObjects.humanData(), {
                firstName: secret,
                _deleted: false,
                _attachments: {},
                _rev: '1-' + randomToken(10),
                _meta: { lwt: Date.now() }
            });
            const error = await assertThrows(
                () => instance.bulkWrite([{ document }], 'remote-error-test'),
                Error,
                ['could not requestRemote', 'bulkWrite', 'SNH']
            );
            assert.ok(!error.message.includes(secret), error.message);
            assert.ok(!error.message.includes('Parameters:'), error.message);

            await instance.close();
        });
    });
    if (config.storage.name !== 'remote') {
        return;
    }
    const memoryStorageWithValidation = wrappedValidateAjvStorage({ storage: getRxStorageMemory() });
    describe('remote RxDatabase', () => {
        it('should have the same data on both sides', async () => {
            const port = await nextPort();
            const colServer = await humansCollection.create(0, undefined, false, false, memoryStorageWithValidation);
            const server = await startRxStorageRemoteWebsocketServer({
                port,
                database: colServer.database
            });
            assert.ok(server);

            const colClient = await humansCollection.create(
                0, undefined, false, false,
                wrappedValidateAjvStorage({
                    storage: getRxStorageRemoteWebsocket({
                        url: 'ws://localhost:' + port,
                        mode: 'storage'
                    })
                })
            );
            const cols = [colServer, colClient];

            await colServer.insert(schemaObjects.humanData());
            await colClient.insert(schemaObjects.humanData());

            await Promise.all(
                cols.map(async (col) => {
                    const docs = await col.find().exec();
                    assert.strictEqual(docs.length, 2);
                })
            );

            await colClient.database.close();
            await colServer.database.close();
        });
        /**
         * Often it makes sense to have the same database twice.
         * Once in the webworker via remote and once locally.
         * So this should not throw an error.
         */
        it('should not throw when the same database is created on remote and local', async () => {
            const port = await nextPort();
            const colServer = await humansCollection.create(0, undefined, false, false, memoryStorageWithValidation);
            const server = await startRxStorageRemoteWebsocketServer({
                port,
                database: colServer.database
            });
            assert.ok(server);
            const name = randomToken(10);

            const dbRemote = await createRxDatabase({
                name,
                storage: wrappedValidateAjvStorage({
                    storage: getRxStorageRemoteWebsocket({
                        url: 'ws://localhost:' + port,
                        mode: 'storage'
                    })
                })
            });
            const dbLocal = await createRxDatabase({
                name,
                storage: memoryStorageWithValidation
            });

            await dbRemote.close();
            await dbLocal.close();
            await colServer.database.close();
        });
        it('should store the revision of the client so that a document can be patched after the insert', async () => {
            const port = await nextPort();
            const colServer = await humansCollection.create(0, undefined, false, false, memoryStorageWithValidation);
            await startRxStorageRemoteWebsocketServer({
                port,
                database: colServer.database
            });
            const colClient = await humansCollection.create(
                0, undefined, false, false,
                wrappedValidateAjvStorage({
                    storage: getRxStorageRemoteWebsocket({
                        url: 'ws://localhost:' + port,
                        mode: 'storage'
                    })
                })
            );

            const doc = await colClient.insert(schemaObjects.humanData('foobar'));
            const docOnServer = await colServer.findOne('foobar').exec(true);
            assert.strictEqual(docOnServer.revision, doc.revision);

            const patched = await doc.patch({ firstName: 'Alice' });
            assert.strictEqual(patched.firstName, 'Alice');
            const patchedOnServer = await colServer.findOne('foobar').exec(true);
            assert.strictEqual(patchedOnServer.firstName, 'Alice');
            assert.strictEqual(patchedOnServer.revision, patched.revision);

            await colClient.database.close();
            await colServer.database.close();
        });
        it('should not let requestIdlePromise() of the exposed RxDatabase resolve while a write of the client is running', async () => {
            const colServer = await humansCollection.create(
                0, undefined, false, false,
                wrappedValidateAjvStorage({
                    storage: getRxStorageDexie({
                        indexedDB: fakeIndexedDB,
                        IDBKeyRange: fakeIDBKeyRange
                    })
                })
            );
            const toRemote$ = new Subject<MessageToRemote>();
            const fromRemote$ = new Subject<MessageFromRemote>();
            const answeredRequestIds = new Set<string>();
            const checks: Promise<boolean>[] = [];
            exposeRxStorageRemote({
                database: colServer.database,
                messages$: toRemote$,
                send(msg) {
                    answeredRequestIds.add(msg.answerTo);
                    fromRemote$.next(msg);
                }
            });
            const colClient = await humansCollection.create(
                0, undefined, false, false,
                wrappedValidateAjvStorage({ storage: getRxStorageRemote({
                    identifier: 'in-process-' + randomToken(10),
                    mode: 'storage',
                    messageChannelCreator: () => Promise.resolve({
                        messages$: fromRemote$,
                        send(msg) {
                            toRemote$.next(msg);
                            if (msg.method === 'bulkWrite') {
                                checks.push(
                                    colServer.database.requestIdlePromise()
                                        .then(() => answeredRequestIds.has(msg.requestId))
                                );
                            }
                        },
                        close() {
                            return Promise.resolve();
                        }
                    })
                }) })
            );

            await colClient.bulkInsert(
                new Array(500).fill(0).map(() => schemaObjects.humanData())
            );
            const writeDoneBeforeIdle = await Promise.all(checks);
            assert.ok(writeDoneBeforeIdle.length > 0);
            assert.ok(writeDoneBeforeIdle.every(done => done));

            await colClient.database.close();
            await colServer.database.close();
        });
    });
    describe('mode setting with RemoteMessageChannel reuse', () => {
        const getStorage = (port: number) => wrappedValidateAjvStorage({
            storage: getRxStorageRemoteWebsocket({
                url: 'ws://localhost:' + port,
                mode: 'one'
            })
        });
        it('mode: one', async () => {
            const port = await nextPort();
            const colServer = await humansCollection.create(0, undefined, false, false, memoryStorageWithValidation);
            const server = await startRxStorageRemoteWebsocketServer({
                port,
                database: colServer.database
            });
            assert.ok(server);

            const storageInstanceA = await getStorage(port).createStorageInstance({
                databaseInstanceToken: randomToken(10),
                databaseName: randomToken(10),
                collectionName: 'human',
                devMode: true,
                multiInstance: false,
                options: {},
                schema: fillWithDefaultSettings(schemas.human)
            });
            const storageInstanceB = await getStorage(port).createStorageInstance({
                databaseInstanceToken: randomToken(10),
                databaseName: randomToken(10),
                collectionName: 'human',
                devMode: true,
                multiInstance: false,
                options: {},
                schema: fillWithDefaultSettings(schemas.human)
            });

            assert.strictEqual(
                storageInstanceA.internals.messageChannel,
                storageInstanceB.internals.messageChannel
            );


            await storageInstanceA.close();
            await storageInstanceB.close();

            // even after closing all and reopnening a new one, it must be the same instance.
            const storageInstanceC = await getStorage(port).createStorageInstance({
                databaseInstanceToken: randomToken(10),
                databaseName: randomToken(10),
                collectionName: 'human',
                devMode: true,
                multiInstance: false,
                options: {},
                schema: fillWithDefaultSettings(schemas.human)
            });
            assert.strictEqual(
                storageInstanceA.internals.messageChannel,
                storageInstanceC.internals.messageChannel
            );

            await storageInstanceC.close();
            await colServer.database.close();
        });
        it('mode: storage', async () => {
            const port = await nextPort();
            const colServer = await humansCollection.create(0, undefined, false, false, memoryStorageWithValidation);
            const server = await startRxStorageRemoteWebsocketServer({
                port,
                database: colServer.database
            });
            assert.ok(server);

            const storage = wrappedValidateAjvStorage({
                storage: getRxStorageRemoteWebsocket({
                    url: 'ws://localhost:' + port,
                    mode: 'storage'
                })
            });
            const storageInstanceA = await storage.createStorageInstance({
                databaseInstanceToken: randomToken(10),
                databaseName: randomToken(10),
                collectionName: 'human',
                devMode: true,
                multiInstance: false,
                options: {},
                schema: fillWithDefaultSettings(schemas.human)
            });
            const storageInstanceB = await storage.createStorageInstance({
                databaseInstanceToken: randomToken(10),
                databaseName: randomToken(10),
                collectionName: 'human',
                devMode: true,
                multiInstance: false,
                options: {},
                schema: fillWithDefaultSettings(schemas.human)
            });
            const storageInstanceOther = await getStorage(port).createStorageInstance({
                databaseInstanceToken: randomToken(10),
                databaseName: randomToken(10),
                collectionName: 'human',
                devMode: true,
                multiInstance: false,
                options: {},
                schema: fillWithDefaultSettings(schemas.human)
            });

            assert.strictEqual(
                storageInstanceA.internals.messageChannel,
                storageInstanceB.internals.messageChannel
            );
            assert.notStrictEqual(
                storageInstanceA.internals.messageChannel,
                storageInstanceOther.internals.messageChannel
            );

            await storageInstanceA.close();
            await storageInstanceB.close();
            await storageInstanceOther.close();
            await colServer.database.close();
        });
        it('mode: database', async () => {
            const port = await nextPort();
            const colServer = await humansCollection.create(0, undefined, false, false, memoryStorageWithValidation);
            const server = await startRxStorageRemoteWebsocketServer({
                port,
                database: colServer.database
            });
            assert.ok(server);

            const storage = getRxStorageRemoteWebsocket({
                url: 'ws://localhost:' + port,
                mode: 'database'
            });
            const databaseName = randomToken(10);
            const storageInstanceA = await storage.createStorageInstance({
                databaseInstanceToken: randomToken(10),
                databaseName,
                collectionName: 'human',
                devMode: true,
                multiInstance: false,
                options: {},
                schema: fillWithDefaultSettings(schemas.human)
            });
            const storageInstanceB = await storage.createStorageInstance({
                databaseInstanceToken: randomToken(10),
                databaseName,
                collectionName: 'human',
                devMode: true,
                multiInstance: false,
                options: {},
                schema: fillWithDefaultSettings(schemas.human)
            });
            const storageInstanceOther = await storage.createStorageInstance({
                databaseInstanceToken: randomToken(10),
                databaseName: randomToken(10),
                collectionName: 'human',
                devMode: true,
                multiInstance: false,
                options: {},
                schema: fillWithDefaultSettings(schemas.human)
            });

            assert.strictEqual(
                storageInstanceA.internals.messageChannel,
                storageInstanceB.internals.messageChannel
            );
            assert.notStrictEqual(
                storageInstanceA.internals.messageChannel,
                storageInstanceOther.internals.messageChannel
            );

            await storageInstanceA.close();
            await storageInstanceB.close();
            await storageInstanceOther.close();
            await colServer.database.close();
        });
        it('mode: collection', async () => {
            const port = await nextPort();

            const database = await createRxDatabase({
                name: randomToken(10),
                storage: memoryStorageWithValidation
            });
            await database.addCollections({
                one: {
                    schema: schemas.human
                },
                two: {
                    schema: schemas.human
                }
            });
            const server = await startRxStorageRemoteWebsocketServer({
                port,
                database
            });
            assert.ok(server);

            const storage = getRxStorageRemoteWebsocket({
                url: 'ws://localhost:' + port,
                mode: 'collection'
            });
            const databaseName = randomToken(10);
            const storageInstanceA = await storage.createStorageInstance({
                databaseInstanceToken: randomToken(10),
                databaseName,
                collectionName: 'one',
                devMode: true,
                multiInstance: false,
                options: {},
                schema: fillWithDefaultSettings(schemas.human)
            });
            const storageInstanceB = await storage.createStorageInstance({
                databaseInstanceToken: randomToken(10),
                databaseName,
                collectionName: 'one',
                devMode: true,
                multiInstance: false,
                options: {},
                schema: fillWithDefaultSettings(schemas.human)
            });
            const storageInstanceOther = await storage.createStorageInstance({
                databaseInstanceToken: randomToken(10),
                databaseName,
                collectionName: 'two',
                devMode: true,
                multiInstance: false,
                options: {},
                schema: fillWithDefaultSettings(schemas.human)
            });

            assert.strictEqual(
                storageInstanceA.internals.messageChannel,
                storageInstanceB.internals.messageChannel
            );
            assert.notStrictEqual(
                storageInstanceA.internals.messageChannel,
                storageInstanceOther.internals.messageChannel
            );

            await storageInstanceA.close();
            await storageInstanceB.close();
            await storageInstanceOther.close();
            await database.close();
        });
    });
    describe('other', () => {
        /**
         * Many people forgot to rebuild their webworkers and shared workers when updating
         * RxDB which lead to strange bugs.
         * To prevent this, the remote storage itself should ensure that it only communicates
         * with remote instances that have the same RxDB version.
         */
        it('should throw when the remote was build on a different RxDB version', async () => {
            const port = await nextPort();

            const database = await createRxDatabase({
                name: randomToken(10),
                storage: memoryStorageWithValidation
            });
            await database.addCollections({
                one: {
                    schema: schemas.human
                },
                two: {
                    schema: schemas.human
                }
            });
            const server = await startRxStorageRemoteWebsocketServer({
                port,
                database,
                fakeVersion: 'wrong-version'
            });
            assert.ok(server);

            const storage = getRxStorageRemoteWebsocket({
                url: 'ws://localhost:' + port,
                mode: 'collection'
            });

            await assertThrows(
                () => storage.createStorageInstance({
                    databaseInstanceToken: randomToken(10),
                    databaseName: randomToken(10),
                    collectionName: 'one',
                    devMode: true,
                    multiInstance: false,
                    options: {},
                    schema: fillWithDefaultSettings(schemas.human)
                }),
                Error,
                ['RM1', 'wrong-version']
            );

            await database.close();
        });
    });
    describe('remove()', () => {
        it('should complete the changeStream observable when remove() is called', async () => {
            const port = await nextPort();
            const server = await startRxStorageRemoteWebsocketServer({
                port,
                storage: memoryStorageWithValidation
            });
            assert.ok(server);

            const storage = getRxStorageRemoteWebsocket({
                url: 'ws://localhost:' + port,
                mode: 'storage'
            });
            const storageInstance = await storage.createStorageInstance({
                databaseInstanceToken: randomToken(10),
                databaseName: randomToken(10),
                collectionName: randomToken(10),
                devMode: true,
                multiInstance: false,
                options: {},
                schema: fillWithDefaultSettings(schemas.human)
            });

            let completed = false;
            storageInstance.changeStream().subscribe({
                complete() {
                    completed = true;
                }
            });

            await storageInstance.remove();

            /**
             * The changeStream() observable must complete
             * after calling remove(), just like it does after close().
             */
            assert.strictEqual(completed, true);
        });
    });
    describe('custom requests', () => {
        it('should send the message and get the answer', async () => {
            const port = await nextPort();
            const server = await startRxStorageRemoteWebsocketServer({
                port,
                storage: memoryStorageWithValidation,
                customRequestHandler: (input: any) => {
                    if (input === 'foobar') {
                        return 'barfoo';
                    } else {
                        throw new Error('input not matching');
                    }
                }
            });
            assert.ok(server);
            const clientStorage = getRxStorageRemoteWebsocket({
                url: 'ws://localhost:' + port,
                mode: 'storage'
            });

            const result = await clientStorage.customRequest('foobar');
            assert.strictEqual(result, 'barfoo');
        });
        it('should work with multiple clients doing custom requests', async () => {
            const port = await nextPort();
            type Message = {
                identifier: string;
            };
            type Response = {
                response: true;
                identifier: string;
            };
            const server = await startRxStorageRemoteWebsocketServer({
                port,
                storage: memoryStorageWithValidation,
                customRequestHandler(input: Message) {
                    return {
                        response: true,
                        identifier: input.identifier
                    };
                }
            });
            assert.ok(server);
            const clientsAmount = 5;
            await Promise.all(
                new Array(clientsAmount).fill(0).map(async (_v, idx) => {
                    const clientStorage = getRxStorageRemoteWebsocket({
                        url: 'ws://localhost:' + port,
                        mode: 'storage'
                    });
                    const result = await clientStorage.customRequest<Message, Response>({
                        identifier: 'idx-' + idx
                    });
                    assert.strictEqual(result.identifier, 'idx-' + idx);
                })
            );
        });
    });
});
