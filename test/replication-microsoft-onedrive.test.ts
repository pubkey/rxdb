import assert from 'assert';
import {
    addRxPlugin,
    ensureNotFalsy,
    randomToken,
    runXTimes,
    RxCollection
} from '../plugins/core/index.mjs';
import {
    createEmptyFile,
    ensureFolderExists,
    initDriveStructure,
    fillFileIfEtagMatches,
    DriveStructure,
    startTransaction,
    commitTransaction,
    startTransactionTryOnce,
    updateDocumentFiles,
    TRANSACTION_BLOCKED_FLAG,
    getDocumentFiles,
    insertDocumentFiles,
    deleteFile,
    runInTransaction,
    isTransactionTimedOut,
    fetchDocumentContents,
    fetchChanges,
    fetchConflicts,
    writeToWal,
    readWalContent,
    processWalFile,
    listFilesInFolder,
    handleUpstreamBatch,
    OneDriveCheckpointType,
    SyncOptionsOneDrive,
    OneDriveState,
    replicateMicrosoftOneDrive,
    SignalingState,
    readMessages,
    getDriveBaseUrl,
    cleanupOldSignalingMessages,
    SignalingOptions,
    readJsonFileContent,
    fileNameFromDocId,
    docIdFromFileName
} from '../plugins/replication-microsoft-onedrive/index.mjs';
import config from './unit/config.ts';
import {
    schemaObjects,
    HumanDocumentType,
    ensureReplicationHasNoErrors,
    humansCollection,
    awaitCollectionsHaveEqualState,
    isNode,
    runReplicationBaseTestSuite,
    TEST_DATA_CHARSET
} from '../plugins/test-utils/index.mjs';
import { RxDBDevModePlugin } from '../plugins/dev-mode/index.mjs';
import { RxDBLeaderElectionPlugin } from '../plugins/leader-election/index.mjs';
import { RxDBAttachmentsPlugin } from '../plugins/attachments/index.mjs';

import { MICROSOFT_ONEDRIVE_MOCK_BROWSER_PORT } from './helper/microsoft-onedrive-mock-port.ts';
import { assertThrows, wait, waitUntil } from 'async-test-util';
import type {
    RxReplicationWriteToMasterRow,
    WithDeletedAndAttachments
} from '../plugins/core/index.mjs';
import { SimplePeerWrtc, createSimplePeerWrtc } from '../plugins/replication-webrtc/index.mjs';
import Peer from 'simple-peer';


const PRIMARY_PATH = 'passportId';


function toRxDocumentData<RxDocType>(doc: RxDocType): WithDeletedAndAttachments<RxDocType> {
    return Object.assign(
        {},
        doc,
        {
            _deleted: false,
            _attachments: {},
        }
    );
}
function toWriteRow<RxDocType>(doc: RxDocType, assumedMasterState?: RxDocType): RxReplicationWriteToMasterRow<RxDocType> {
    const ret: RxReplicationWriteToMasterRow<RxDocType> = {
        newDocumentState: toRxDocumentData(doc),
    };
    if (assumedMasterState) {
        ret.assumedMasterState = toRxDocumentData(assumedMasterState);
    }
    return ret;
}

let wrtc: SimplePeerWrtc = 'not loaded' as any;

/**
 * Replaces globalThis.fetch while fn() runs.
 * The interceptor can return a response, or undefined
 * to let the request go to the server.
 */
async function withFetchInterceptor<T>(
    interceptor: (url: string, init: RequestInit | undefined, originalFetch: typeof fetch) => Promise<Response | undefined>,
    fn: () => Promise<T>
): Promise<T> {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: any, init?: RequestInit) => {
        const url: string = typeof input === 'string' ? input : input.url;
        const response = await interceptor(url, init, originalFetch);
        return response ?? originalFetch(input, init);
    }) as any;
    try {
        return await fn();
    } finally {
        globalThis.fetch = originalFetch;
    }
}

function hasAuthorizationHeader(init: RequestInit | undefined): boolean {
    const headers: any = init?.headers;
    if (!headers) {
        return false;
    }
    if (typeof headers.has === 'function') {
        return headers.has('Authorization');
    }
    return Object.keys(headers).some(key => key.toLowerCase() === 'authorization');
}

/**
 * Starts a microsoft-onedrive-mock server on a free port.
 * Only works in Node.js, the imports are hidden from webpack.
 */
async function startMockServer() {
    const getPort = (await import('' + 'get-port' + '')).default;
    const { startServer } = await import('' + 'microsoft-onedrive-mock' + '');
    const port: number = await getPort();
    const server = startServer(port);
    if (!server.listening) {
        await new Promise(res => server.once('listening', res));
    }
    return { port, server };
}

/**
 * Whenever you change something in this file, run `npm run test:replication-microsoft-onedrive` to verify that the changes are correct.
 */
describe('replication-microsoft-onedrive.test.ts', function () {
    addRxPlugin(RxDBDevModePlugin);
    addRxPlugin(RxDBLeaderElectionPlugin);
    addRxPlugin(RxDBAttachmentsPlugin);
    this.timeout(200 * 1000);
    let server: any;
    let serverUrl: string;
    let port: number;

    config.storage.init?.();

    async function syncOnce(
        collection: RxCollection<any, any, any, any>,
        oneDrive: OneDriveState,
        syncOptions?: Pick<SyncOptionsOneDrive<any>, 'pull' | 'push' | 'attachments'>
    ) {
        const replicationState = await replicateMicrosoftOneDrive({
            replicationIdentifier: 'foobar',
            collection,
            oneDrive,
            live: false,
            pull: syncOptions?.pull ?? {},
            push: syncOptions?.push ?? {},
            attachments: syncOptions?.attachments,
        });
        ensureReplicationHasNoErrors(replicationState as any);
        await replicationState.awaitInitialReplication();
    }

    async function sync(
        collection: RxCollection<any, any, any, any>,
        oneDrive: OneDriveState,
        signalingOptions: SignalingOptions
    ) {
        const replicationState = await replicateMicrosoftOneDrive<any>({
            replicationIdentifier: 'foobar',
            collection,
            oneDrive,
            signalingOptions,
            live: true,
            pull: {},
            push: {},
        });
        ensureReplicationHasNoErrors(replicationState as any);
        await replicationState.awaitInitialReplication();
        return replicationState;
    }

    before(async () => {
        if (isNode) {
            const started = await startMockServer();
            port = started.port;
            server = started.server;
        } else {
            port = MICROSOFT_ONEDRIVE_MOCK_BROWSER_PORT;
        }
        serverUrl = 'http://localhost:' + port + '/v1.0';
    });

    after(() => {
        if (server) server.close();
    });

    let options: {
        authToken: string;
        apiEndpoint: string;
        driveId: string;
        folderPath: string;
        initData: DriveStructure;
        transactionTimeout: number;
        signalingOptions: SignalingOptions;
    };
    beforeEach(() => {
        options = {
            authToken: 'valid-token',
            apiEndpoint: serverUrl,
            driveId: 'me/drive',
            folderPath: 'rxdb-test-folder-' + randomToken(8),
            transactionTimeout: 500,
            initData: null as any,
            signalingOptions: { wrtc }
        };
    });

    describe('init', () => {
        it('import WebRTC polyfills on Node.js', async () => {
            if (isNode) {
                const wrtcModule = await import('' + 'node-datachannel/polyfill' + '');
                wrtc = createSimplePeerWrtc(wrtcModule.default) as any;
            } else {
                wrtc = undefined as any;
            }
        });
    });

    describe('helpers', () => {
        describe('ensureFolderExists()', () => {
            it('should create the folder', async () => {
                const folderId = await ensureFolderExists(options, options.folderPath + '/test1/lol');
                assert.ok(folderId);
                assert.ok(folderId.length > 2);
            });
            it('create the same folder on two different parents', async () => {
                const folderId = await ensureFolderExists(options, options.folderPath + '/sub1/itsme');
                const folderId2 = await ensureFolderExists(options, options.folderPath + '/sub2/itsme');
                assert.ok(folderId !== folderId2);
            });
            it('should use the existing folder when called twice', async () => {
                const folderId = await ensureFolderExists(options, options.folderPath + '/foo/bar/lol');
                const folderId2 = await ensureFolderExists(options, options.folderPath + '/foo/bar/lol');
                assert.deepStrictEqual(folderId, folderId2);
            });
            it('when called in parallel, it should still use the same folder', async () => {
                const results = await Promise.all(
                    new Array(10).fill(0).map(() => ensureFolderExists(options, options.folderPath + '/foo/bar/lol'))
                );
                const set = new Set(results);
                assert.strictEqual(set.size, 1);
            });
        });
        describe('createEmptyFile()', () => {
            it('should create the file', async () => {
                const parentId = await ensureFolderExists(options, options.folderPath + '/foo/bar/lol');
                const file = await createEmptyFile(
                    options,
                    parentId,
                    'empty.txt'
                );
                assert.ok(file.fileId);
                assert.ok(file.fileId.length > 0);
                assert.ok(file.etag.length > 0);
            });
            it('creating the same file twice should not create two files (series)', async () => {
                const parentId = await ensureFolderExists(options, options.folderPath + '/foo/bar/lol');
                const file = await createEmptyFile(
                    options,
                    parentId,
                    'empty.txt'
                );
                const file2 = await createEmptyFile(
                    options,
                    parentId,
                    'empty.txt'
                );
                assert.strictEqual(file.fileId, file2.fileId);
            });
            it('creating the same file twice should not create two files (parallel)', async () => {
                const parentId = await ensureFolderExists(options, options.folderPath + '/foo/bar/lol');
                const files = await Promise.all(
                    new Array(10).fill(0).map(() => createEmptyFile(
                        options,
                        parentId,
                        'empty.txt'
                    ))
                );
                const fileId = ensureNotFalsy(files[0]).fileId;
                files.forEach(file => assert.strictEqual(fileId, file.fileId));
            });
        });
        describe('fillFileIfEtagMatches()', () => {
            it('should write data into the file', async () => {
                const parentId = await ensureFolderExists(options, options.folderPath + '/foo/bar/lol');
                const file = await createEmptyFile(
                    options,
                    parentId,
                    'empty.txt'
                );
                const content = await fillFileIfEtagMatches(
                    options,
                    file.fileId,
                    file.etag,
                    {
                        foo: 'bar'
                    }
                );
                assert.strictEqual(content.content.foo, 'bar');
            });
        });
        describe('fileNameFromDocId()', () => {
            const specialIds = [
                TEST_DATA_CHARSET,
                'abc',
                'ABC',
                'aBc.json',
                '!a~0041',
                'a/b\\c?d<e>f|g"h',
                '😊💩🏳️‍🌈',
                'constructor',
                'ends.with.dot.'
            ];
            it('should only use chars that are allowed in OneDrive names and paths', () => {
                specialIds.forEach(id => {
                    const fileName = fileNameFromDocId(id);
                    assert.ok(/^[a-z0-9\-_.!~]+\.json$/.test(fileName), 'invalid file name ' + fileName);
                });
            });
            it('should decode back to the same document id', () => {
                specialIds.forEach(id => {
                    assert.strictEqual(docIdFromFileName(fileNameFromDocId(id)), id);
                });
            });
            it('should give ids that only differ in case different file names', () => {
                const names = ['abc', 'ABC', 'Abc', 'aBC', 'ä', 'Ä'].map(id => fileNameFromDocId(id).toLowerCase());
                assert.strictEqual(new Set(names).size, names.length);
            });
        });
        describe('findFolder()', () => {
            it('should find a folder whose name differs in case, like OneDrive does', async () => {
                const parentId = await ensureFolderExists(options, options.folderPath);
                const folderId = await ensureFolderExists(options, options.folderPath + '/CaseFolder');
                const sameFolderId = await ensureFolderExists(options, options.folderPath + '/casefolder');
                assert.strictEqual(sameFolderId, folderId);
                const children = await listFilesInFolder(options, parentId);
                assert.strictEqual(children.length, 1);
            });
        });
        describe('readJsonFileContent()', () => {
            it('should download the content from the downloadUrl without an Authorization header', async () => {
                const parentId = await ensureFolderExists(options, options.folderPath);
                const file = await createEmptyFile(options, parentId, 'download.json');
                await fillFileIfEtagMatches(options, file.fileId, file.etag, { foo: 'bar' });

                const downloadRequests: boolean[] = [];
                const read = await withFetchInterceptor((url, init) => {
                    if (url.includes('/download/')) {
                        downloadRequests.push(hasAuthorizationHeader(init));
                    }
                    return Promise.resolve(undefined);
                }, () => readJsonFileContent<any>(options, file.fileId));

                assert.deepStrictEqual(read.content, { foo: 'bar' });
                assert.deepStrictEqual(downloadRequests, [false]);
            });
            it('the returned etag must be usable for If-Match', async () => {
                const parentId = await ensureFolderExists(options, options.folderPath);
                const file = await createEmptyFile(options, parentId, 'etag.json');
                await fillFileIfEtagMatches(options, file.fileId, file.etag, { v: 1 });
                const read = await readJsonFileContent<any>(options, file.fileId);
                const written = await fillFileIfEtagMatches(options, file.fileId, read.etag, { v: 2 });
                assert.strictEqual(written.status, 200);
            });
        });
        describe('listFilesInFolder()', () => {
            it('should find the subfolders', async () => {
                const parentId = await ensureFolderExists(options, options.folderPath + '/foo/bar/lol');
                await createEmptyFile(
                    options,
                    parentId,
                    'empty.txt'
                );
                const content = await listFilesInFolder(options, parentId);
                assert.strictEqual(content.length, 1);
                assert.strictEqual(content[0].name, 'empty.txt');
            });
        });
    });
    describe('init', () => {
        it('should throw if folderPath is missing or root', async () => {
            options.folderPath = '';
            await assertThrows(
                () => initDriveStructure(options),
                'RxError',
                'ODR1'
            );

            options.folderPath = '/';
            await assertThrows(
                () => initDriveStructure(options),
                'RxError',
                'ODR1'
            );

            options.folderPath = 'root';
            await assertThrows(
                () => initDriveStructure(options),
                'RxError',
                'ODR1'
            );

            (options as any).folderPath = undefined;
            await assertThrows(
                () => initDriveStructure(options),
                'RxError',
                'ODR1'
            );
        });
        it('must not throw', async () => {
            const initData = await initDriveStructure(options);
            assert.ok(initData.replicationIdentifier);
        });
        it('calling twice must result in same identifier', async () => {
            const initData = await initDriveStructure(options);
            const initData2 = await initDriveStructure(options);
            assert.strictEqual(initData.replicationIdentifier, initData2.replicationIdentifier);
        });
        it('calling in parallel must result in same identifier', async () => {
            const result = await Promise.all(
                new Array(10).fill(0).map(() => initDriveStructure(options))
            );
            const first = result[0].replicationIdentifier;
            const firstFolderId = result[0].docsFolderId;
            result.forEach(r => assert.strictEqual(r.replicationIdentifier, first));
            result.forEach(r => assert.strictEqual(r.docsFolderId, firstFolderId));
        });
    });
    describe('transaction', () => {
        beforeEach(async () => {
            options = {
                authToken: 'valid-token',
                apiEndpoint: serverUrl,
                driveId: 'me/drive',
                folderPath: 'test-folder-' + Math.random(),
                transactionTimeout: 30000,
                initData: null as any,
                signalingOptions: { wrtc }
            };
            options.initData = await initDriveStructure(options);
        });
        it('must not throw to open and close a transaction', async () => {
            let txn = await startTransactionTryOnce(options, options.initData);
            await commitTransaction(options, options.initData, txn);
            txn = await startTransactionTryOnce(options, options.initData);
            await commitTransaction(options, options.initData, txn);
        });
        it('runInTransaction() must release the lock when the inner function throws', async () => {
            await assertThrows(
                () => runInTransaction(options, options.initData, PRIMARY_PATH, () => Promise.reject(new Error('inner error'))),
                Error,
                'inner error'
            );
            const txn = await startTransactionTryOnce(options, options.initData);
            assert.notDeepStrictEqual(txn, TRANSACTION_BLOCKED_FLAG);
            await commitTransaction(options, options.initData, txn);
        });
        it('should not start transaction if already running', async () => {
            const txn1 = await startTransactionTryOnce(options, options.initData);
            assert.strictEqual(typeof (txn1 as any).retry, 'undefined');

            const txn2 = await startTransactionTryOnce(options, options.initData);
            assert.deepStrictEqual(txn2, TRANSACTION_BLOCKED_FLAG); // Should be locked

            await commitTransaction(options, options.initData, txn1);

            // Now it should work
            const txn3 = await startTransactionTryOnce(options, options.initData);
            assert.ok(txn3);
            await commitTransaction(options, options.initData, txn3);
        });
        it('isTransactionTimedOut() should be false on new transaction', async () => {
            const txn1 = await startTransactionTryOnce(options, options.initData);
            const result = await isTransactionTimedOut(
                options,
                options.initData
            );

            assert.strictEqual(result.expired, false, 'should not be expired');
            await commitTransaction(options, options.initData, txn1);
        });
        it('isTransactionTimedOut() should return true after some time', async () => {
            options.transactionTimeout = 100;
            await startTransactionTryOnce(options, options.initData);
            await waitUntil(async () => {
                const result = await isTransactionTimedOut(
                    options,
                    options.initData
                );
                return result.expired;
            }, 40000, 100);
        });
        it('isTransactionTimedOut() must work without a readable Date header, like in browsers', async () => {
            options.transactionTimeout = 100;
            await startTransactionTryOnce(options, options.initData);
            await withFetchInterceptor(async (url, init, originalFetch) => {
                const res = await originalFetch(url, init);
                const headers = new Headers(res.headers);
                headers.delete('date');
                return new Response(await res.arrayBuffer(), { status: res.status, headers });
            }, async () => {
                const first = await isTransactionTimedOut(options, options.initData);
                assert.strictEqual(first.expired, false);
                await waitUntil(async () => {
                    const result = await isTransactionTimedOut(options, options.initData);
                    return result.expired;
                }, 5000, 50);
            });
        });
        it('isTransactionTimedOut() should throw when the request fails', async () => {
            const err: any = await withFetchInterceptor(() => {
                return Promise.resolve(new Response(
                    JSON.stringify({ error: { code: 'activityLimitReached', message: 'Too many requests' } }),
                    { status: 429, headers: { 'Content-Type': 'application/json' } }
                ));
            }, () => isTransactionTimedOut(options, options.initData)).then(() => undefined, e => e);
            assert.ok(err, 'must throw');
            assert.strictEqual(err.code, 'FETCH');
            assert.strictEqual(err.parameters.status, 429);
            assert.ok(String(err.parameters.errorText).includes('activityLimitReached'));
        });
        it('should close expired transaction from other instance', async () => {
            options.transactionTimeout = 100;
            await startTransactionTryOnce(options, options.initData);
            /** here it should automatically wait->retry until the tx timed out */
            const txn2 = await startTransaction(options, options.initData);
            await commitTransaction(options, options.initData, txn2);
        });
        it('on parallel calls each at one point should have the tx lock', async () => {
            let parallelCount = 0;
            await Promise.all(
                new Array(3).fill(0).map(async () => {
                    const txn2 = await startTransaction(options, options.initData);
                    parallelCount = parallelCount + 1;
                    await commitTransaction(options, options.initData, txn2);
                    parallelCount = parallelCount - 1;
                })
            );
        });
        it('closing timed out in parallel should work', async () => {
            options.transactionTimeout = 1000;
            await startTransaction(options, options.initData);
            await wait(options.transactionTimeout * 2);
            await Promise.all(
                new Array(3).fill(0).map(async () => {
                    const txn2 = await startTransaction(options, options.initData);
                    await commitTransaction(options, options.initData, txn2);
                })
            );
        });
    });
    describe('document handling', () => {
        beforeEach(async () => {
            options = {
                authToken: 'valid-token',
                apiEndpoint: serverUrl,
                driveId: 'me/drive',
                folderPath: 'test-folder-' + Math.random(),
                transactionTimeout: 30000,
                initData: null as any,
                signalingOptions: { wrtc }
            };
            options.initData = await initDriveStructure(options);
        });
        it('insertDocumentFiles()', async () => {
            const docs = new Array(10).fill(0).map(() => schemaObjects.humanData());
            await insertDocumentFiles(
                options,
                options.initData,
                PRIMARY_PATH,
                docs
            );
        });

        it('getDocumentFiles()', async () => {
            const docs = new Array(10).fill(0).map(() => schemaObjects.humanData());
            docs[0].passportId = 'foobar';
            await insertDocumentFiles(
                options,
                options.initData,
                PRIMARY_PATH,
                docs
            );
            const found = await getDocumentFiles(
                options,
                options.initData,
                docs.map(d => (d as any)[PRIMARY_PATH])
            );
            assert.strictEqual(found.files.length, 10);
        });
        it('fetchDocumentContents()', async () => {
            const docs = new Array(10).fill(0).map(() => schemaObjects.humanData());
            const ids = docs.map(d => (d as any)[PRIMARY_PATH]);
            await insertDocumentFiles(
                options,
                options.initData,
                PRIMARY_PATH,
                docs
            );
            const found = await getDocumentFiles(
                options,
                options.initData,
                ids
            );
            const fileIds: string[] = found.files.map((f: any) => ensureNotFalsy(f.id));
            const batchResult = await fetchDocumentContents<HumanDocumentType>(
                options,
                fileIds
            );
            fileIds.forEach(fileId => {
                assert.ok(batchResult.byId[fileId].passportId);
            });
        });
        it('should store documents whose ids contain any special char or only differ in case', async () => {
            const ids = [
                TEST_DATA_CHARSET,
                'abc',
                'ABC',
                'Abc',
                'ä',
                'Ä',
                'with*star',
                'with:colon',
                'with%percent&amp',
                '😊💩'
            ];
            const docs = ids.map(id => schemaObjects.humanData(id));
            await insertDocumentFiles(options, options.initData, PRIMARY_PATH, docs);
            const found = await getDocumentFiles(options, options.initData, ids);
            assert.deepStrictEqual(
                found.files.map(f => docIdFromFileName(f.name)).sort(),
                ids.slice(0).sort()
            );
            const contents = await fetchDocumentContents<HumanDocumentType>(options, found.files.map(f => f.id));
            assert.deepStrictEqual(
                contents.ordered.map(d => d.passportId).sort(),
                ids.slice(0).sort()
            );
        });
        it('getDocumentFiles() should throw when a request inside of the batch fails', async () => {
            const docs = new Array(2).fill(0).map(() => schemaObjects.humanData());
            await insertDocumentFiles(options, options.initData, PRIMARY_PATH, docs);
            const err: any = await withFetchInterceptor(async (url, init, originalFetch) => {
                if (!url.endsWith('/$batch')) {
                    return undefined;
                }
                const res = await originalFetch(url, init);
                const data = await res.json();
                data.responses[0] = {
                    id: data.responses[0].id,
                    status: 403,
                    body: { error: { code: 'accessDenied', message: 'Access denied' } }
                };
                return new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }, () => getDocumentFiles(options, options.initData, docs.map(d => d.passportId))).then(() => undefined, e => e);
            assert.ok(err, 'must throw');
            assert.strictEqual(err.code, 'ODR20');
            assert.strictEqual(err.parameters.args.status, 403);
        });
        it('fetchDocumentContents() after updateDocumentFiles()', async () => {
            const docs = new Array(3).fill(0).map(() => schemaObjects.humanData());
            const ids = docs.map(d => (d as any)[PRIMARY_PATH]);
            await insertDocumentFiles<any>(
                options,
                options.initData,
                PRIMARY_PATH,
                docs
            );
            docs.forEach(doc => (doc as any).foo = 'bar');
            const found = await getDocumentFiles(
                options,
                options.initData,
                ids
            );
            const fileIdByDocId: any = {};
            found.files.forEach((file, i) => {
                const docId = docs[i][PRIMARY_PATH];
                fileIdByDocId[docId] = file.id;
            });
            await updateDocumentFiles(
                options,
                PRIMARY_PATH,
                docs,
                fileIdByDocId
            );
            const fileIds: string[] = found.files.map((f: any) => ensureNotFalsy(f.id));
            const batchResult = await fetchDocumentContents<any>(
                options,
                fileIds
            );
            fileIds.forEach(fileId => {
                assert.ok(batchResult.byId[fileId].passportId);
                assert.strictEqual(batchResult.byId[fileId].foo, 'bar', 'must have the updated property');
            });
        });
    });
    describe('downstream', () => {
        beforeEach(async () => {
            options = {
                authToken: 'valid-token',
                apiEndpoint: serverUrl,
                driveId: 'me/drive',
                folderPath: 'test-folder-' + Math.random(),
                transactionTimeout: 30000,
                initData: null as any,
                signalingOptions: { wrtc }
            };
            options.initData = await initDriveStructure(options);
        });
        it('fetchChanges() should get one document', async () => {
            const docs = new Array(1).fill(0).map(() => schemaObjects.humanData());
            await insertDocumentFiles(
                options,
                options.initData,
                PRIMARY_PATH,
                docs
            );
            const changes = await fetchChanges<HumanDocumentType>(
                options,
                options.initData,
                undefined,
                10
            );
            assert.strictEqual(changes.documents.length, 1);
            assert.ok(changes.checkpoint);
            const first = ensureNotFalsy(changes.documents[0]);
            assert.ok(first.passportId);
        });
        runXTimes(1, () => {
            it('fetchChanges() should be able to iterate over the checkpoint', async () => {
                const insertAmount = 10;
                const docs = new Array(insertAmount).fill(0).map((_, i) => schemaObjects.humanData('doc-' + i));
                await insertDocumentFiles(
                    options,
                    options.initData,
                    PRIMARY_PATH,
                    docs
                );
                let lastCheckpoint;
                let totalFiles: HumanDocumentType[] = [];

                let done = false;
                let c = 0;
                while (!done) {
                    if (totalFiles.length > insertAmount) {
                        throw new Error('too many docs already ' + totalFiles.length);
                    }
                    c++;
                    const changesResult: {
                        checkpoint: OneDriveCheckpointType | undefined;
                        documents: HumanDocumentType[];
                    } = await fetchChanges<HumanDocumentType>(
                        options,
                        options.initData,
                        lastCheckpoint,
                        3
                    );
                    totalFiles = totalFiles.concat(changesResult.documents);
                    lastCheckpoint = changesResult.checkpoint;
                    if (changesResult.documents.length === 0) {
                        done = true;
                    }

                    if (c > 10) {
                        throw new Error('circuit breaker');
                    }
                }

                assert.strictEqual(totalFiles.length, 10);
                const ids = totalFiles.map(f => f.passportId);
                docs.forEach(doc => assert.ok(ids.includes(doc.passportId), 'must have id ' + doc.passportId));

                // should not find stuff afterwards
                const changesAfter = await fetchChanges<HumanDocumentType>(
                    options,
                    options.initData,
                    lastCheckpoint,
                    3
                );
                assert.strictEqual(changesAfter.documents.length, 0, 'no more changes afterwards');

                // should find changes again if added later
                await insertDocumentFiles(
                    options,
                    options.initData,
                    PRIMARY_PATH,
                    [schemaObjects.humanData('doc-after')]
                );
                const changesAfterWrite = await fetchChanges<HumanDocumentType>(
                    options,
                    options.initData,
                    lastCheckpoint,
                    3
                );
                lastCheckpoint = changesAfterWrite.checkpoint;
                assert.strictEqual(changesAfterWrite.documents.length, 1, 'one more change after later insert');

                // should find the change after update
                const firstDoc = docs[0];
                firstDoc.firstName = 'updated';
                const docFiles = await getDocumentFiles(
                    options,
                    options.initData,
                    [firstDoc.passportId]
                );
                await updateDocumentFiles(
                    options,
                    PRIMARY_PATH,
                    [firstDoc],
                    { [firstDoc.passportId]: docFiles.files[0].id }
                );

                const changesAfterUpdate = await fetchChanges<HumanDocumentType>(
                    options,
                    options.initData,
                    lastCheckpoint,
                    3
                );
                // lastCheckpoint = changesAfterUpdate.checkpoint;
                assert.strictEqual(changesAfterUpdate.documents.length, 1, 'one more change after update');
            });
        });
        it('fetchChanges() should pull a document that was updated again in the same second as the checkpoint', async () => {
            /**
             * OneDrive stores lastModifiedDateTime with seconds only,
             * so an update right after a pull can keep the time of the checkpoint.
             */
            const sameModifiedTime = new Date().toISOString().split('.')[0] + 'Z';
            async function setModifiedTime(itemId: string) {
                const res = await fetch(getDriveBaseUrl(options) + '/items/' + itemId, {
                    method: 'PATCH',
                    headers: {
                        Authorization: 'Bearer ' + options.authToken,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ lastModifiedDateTime: sameModifiedTime })
                });
                assert.ok(res.ok);
            }
            const docs = new Array(2).fill(0).map((_, i) => schemaObjects.humanData('same-second-' + i));
            await insertDocumentFiles(options, options.initData, PRIMARY_PATH, docs);
            const docFiles = await getDocumentFiles(options, options.initData, docs.map(d => d.passportId));
            for (const file of docFiles.files) {
                await setModifiedTime(file.id);
            }
            const firstPull = await fetchChanges<HumanDocumentType>(options, options.initData, undefined, 10);
            assert.strictEqual(firstPull.documents.length, 2);

            const updated = Object.assign({}, docs[0], { firstName: 'updated-in-same-second' });
            const fileId = ensureNotFalsy(docFiles.files.find(f => docIdFromFileName(f.name) === updated.passportId)).id;
            await updateDocumentFiles(options, PRIMARY_PATH, [updated], { [updated.passportId]: fileId });
            await setModifiedTime(fileId);

            const secondPull = await fetchChanges<HumanDocumentType>(options, options.initData, firstPull.checkpoint, 10);
            assert.deepStrictEqual(secondPull.documents.map(d => d.firstName), ['updated-in-same-second']);

            const thirdPull = await fetchChanges<HumanDocumentType>(options, options.initData, secondPull.checkpoint, 10);
            assert.strictEqual(thirdPull.documents.length, 0);
        });
        it('fetchChanges() should iterate over more documents with the same lastModifiedDateTime than fit into one page', async () => {
            const insertAmount = 10;
            const docs = new Array(insertAmount).fill(0).map((_, i) => schemaObjects.humanData('doc-' + i));
            await insertDocumentFiles(
                options,
                options.initData,
                PRIMARY_PATH,
                docs
            );
            const docFiles = await getDocumentFiles(
                options,
                options.initData,
                docs.map(d => d.passportId)
            );
            const sameModifiedTime = new Date().toISOString();
            for (const file of docFiles.files) {
                const res = await fetch(getDriveBaseUrl(options) + '/items/' + file.id, {
                    method: 'PATCH',
                    headers: {
                        Authorization: 'Bearer ' + options.authToken,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ lastModifiedDateTime: sameModifiedTime })
                });
                assert.ok(res.ok);
            }

            let lastCheckpoint: OneDriveCheckpointType | undefined;
            let pulled: HumanDocumentType[] = [];
            let c = 0;
            while (true) {
                c++;
                if (c > insertAmount * 2) {
                    throw new Error('circuit breaker');
                }
                const changesResult = await fetchChanges<HumanDocumentType>(
                    options,
                    options.initData,
                    lastCheckpoint,
                    1
                );
                if (changesResult.documents.length === 0) {
                    break;
                }
                pulled = pulled.concat(changesResult.documents);
                lastCheckpoint = changesResult.checkpoint;
            }
            assert.deepStrictEqual(
                pulled.map(d => d.passportId).sort(),
                docs.map(d => d.passportId).sort()
            );
        });

    });
    describe('upstream', () => {
        beforeEach(async () => {
            options = {
                authToken: 'valid-token',
                apiEndpoint: serverUrl,
                driveId: 'me/drive',
                folderPath: 'test-folder-' + Math.random(),
                transactionTimeout: 30000,
                initData: null as any,
                signalingOptions: { wrtc }
            };
            options.initData = await initDriveStructure(options);
        });
        describe('fetchConflicts()', () => {
            it('should not have a conflict on inserts', async () => {
                const rows = new Array(10).fill(0).map((_, i) => toWriteRow(schemaObjects.humanData('doc-' + i)));
                const conflictResult = await fetchConflicts(
                    options,
                    options.initData,
                    PRIMARY_PATH,
                    rows
                );
                assert.deepStrictEqual(conflictResult.conflicts, []);
            });
            it('should not have a conflict on updates of documents with dots in the id', async () => {
                const docs = ['a.b', 'a.b.c', '1.0', 'foo.json'].map(id => schemaObjects.humanData(id));
                await insertDocumentFiles(
                    options,
                    options.initData,
                    PRIMARY_PATH,
                    docs.map(doc => toRxDocumentData(doc))
                );
                const rows = docs.map(doc => toWriteRow(Object.assign({}, doc, { firstName: 'changed' }), doc));
                const conflictResult = await fetchConflicts(
                    options,
                    options.initData,
                    PRIMARY_PATH,
                    rows
                );
                assert.deepStrictEqual(conflictResult.conflicts, []);
                assert.strictEqual(conflictResult.nonConflicts.length, docs.length);
            });
        });
        describe('WAL file', () => {
            it('should write to the wal file', async () => {
                const rows = new Array(10).fill(0).map((_, i) => toWriteRow(schemaObjects.humanData('doc-' + i)));
                await writeToWal(
                    options,
                    options.initData,
                    rows
                );
            });
            it('should throw on conflict', async () => {
                const rows = new Array(10).fill(0).map((_, i) => toWriteRow(schemaObjects.humanData('doc-' + i)));
                await writeToWal(
                    options,
                    options.initData,
                    rows
                );
                await assertThrows(
                    () => writeToWal(
                        options,
                        options.initData,
                        rows
                    ),
                    'RxError',
                    'ODR19'
                );
            });
            it('should read the wal content', async () => {
                const empty = await readWalContent(
                    options,
                    options.initData
                );
                assert.strictEqual(typeof empty.rows, 'undefined');
                const rows = new Array(10).fill(0).map((_, i) => toWriteRow(schemaObjects.humanData('doc-' + i)));
                await writeToWal(
                    options,
                    options.initData,
                    rows
                );
                const notEmpty = await readWalContent(
                    options,
                    options.initData
                );
                assert.deepStrictEqual(notEmpty.rows, rows);
            });
            it('readWalContent() should return an etag that is usable for If-Match', async () => {
                await writeToWal(options, options.initData, [toWriteRow(schemaObjects.humanData())]);
                /**
                 * A change of only the metadata changes the eTag of the item
                 * but not the ETag of a download, which belongs to the content.
                 */
                const patched = await fetch(getDriveBaseUrl(options) + '/items/' + options.initData.walFile.fileId, {
                    method: 'PATCH',
                    headers: {
                        Authorization: 'Bearer ' + options.authToken,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ description: 'changed' })
                });
                assert.ok(patched.ok);
                const content = await readWalContent(options, options.initData);
                assert.ok(content.rows);
                const written = await fillFileIfEtagMatches(options, options.initData.walFile.fileId, content.etag, undefined);
                assert.strictEqual(written.status, 200);
            });
            it('should not crash processing empty wal file', async () => {
                await processWalFile(
                    options,
                    options.initData,
                    PRIMARY_PATH
                );
                await processWalFile(
                    options,
                    options.initData,
                    PRIMARY_PATH
                );
            });
            it('process a non-empty wal file with inserts', async () => {
                const rows = new Array(10).fill(0).map((_, i) => toWriteRow(schemaObjects.humanData('doc-' + i)));
                await writeToWal(
                    options,
                    options.initData,
                    rows
                );
                await processWalFile(
                    options,
                    options.initData,
                    PRIMARY_PATH
                );
                let docsFiles = await listFilesInFolder(
                    options,
                    options.initData.docsFolderId
                );
                assert.strictEqual(docsFiles.length, 10);
                await processWalFile(
                    options,
                    options.initData,
                    PRIMARY_PATH
                );
                const rows2 = new Array(10).fill(0).map((_, i) => toWriteRow(schemaObjects.humanData('doc2-' + i)));
                await writeToWal(
                    options,
                    options.initData,
                    rows2
                );
                await processWalFile(
                    options,
                    options.initData,
                    PRIMARY_PATH
                );
                docsFiles = await listFilesInFolder(
                    options,
                    options.initData.docsFolderId
                );
                assert.strictEqual(docsFiles.length, 20);
            });
            it('process a wal file with document ids that are names of Object.prototype members', async () => {
                const ids = ['constructor', 'toString', 'hasOwnProperty', 'valueOf', '__proto__'];
                async function processRows(age: number) {
                    await writeToWal(
                        options,
                        options.initData,
                        ids.map(id => toWriteRow(schemaObjects.humanData(id, age)))
                    );
                    await processWalFile(
                        options,
                        options.initData,
                        PRIMARY_PATH
                    );
                    const docsFiles = await listFilesInFolder(
                        options,
                        options.initData.docsFolderId
                    );
                    const contents = await fetchDocumentContents<WithDeletedAndAttachments<HumanDocumentType>>(
                        options,
                        docsFiles.map(d => d.id)
                    );
                    assert.deepStrictEqual(
                        contents.ordered.map(doc => doc.passportId + ':' + doc.age).sort(),
                        ids.map(id => id + ':' + age).sort()
                    );
                }
                await processRows(1);
                await processRows(2);
            });
            it('process a non-empty wal file with updates', async () => {
                const rows = new Array(10).fill(0).map((_, i) => toWriteRow(schemaObjects.humanData('doc-' + i)));
                await writeToWal(
                    options,
                    options.initData,
                    rows
                );
                await processWalFile(
                    options,
                    options.initData,
                    PRIMARY_PATH
                );
                await processWalFile(
                    options,
                    options.initData,
                    PRIMARY_PATH
                );
                let docsFiles = await listFilesInFolder(
                    options,
                    options.initData.docsFolderId
                );
                assert.strictEqual(docsFiles.length, 10);

                const rows2 = new Array(10).fill(0).map((_, i) => toWriteRow(schemaObjects.humanData('doc-' + i)));
                await writeToWal(
                    options,
                    options.initData,
                    rows2
                );
                await processWalFile(
                    options,
                    options.initData,
                    PRIMARY_PATH
                );
                docsFiles = await listFilesInFolder(
                    options,
                    options.initData.docsFolderId
                );
                assert.strictEqual(docsFiles.length, 10);
            });
        });
        describe('full push batch', () => {
            it('should process a full batch with conflict handling', async () => {
                const docs = new Array(3).fill(0).map((_, i) => schemaObjects.humanData('doc-' + i, 1));
                const rows = docs.map(d => toWriteRow(d));
                await handleUpstreamBatch(
                    options,
                    options.initData,
                    PRIMARY_PATH,
                    rows
                );
                await processWalFile(
                    options,
                    options.initData,
                    PRIMARY_PATH
                );

                const docs2 = new Array(3).fill(0).map((_, i) => schemaObjects.humanData('doc-' + i, 2));
                const rows2 = docs2.map(d => toWriteRow(d));
                const nonConflict = new Array(4).fill(0).map((_, i) => toWriteRow(schemaObjects.humanData('no-conflict-' + i)));

                const conflicts = await handleUpstreamBatch(
                    options,
                    options.initData,
                    PRIMARY_PATH,
                    rows2.concat(nonConflict)
                );
                assert.strictEqual(conflicts.length, 3, 'must have 3 conflicts');
                await processWalFile(
                    options,
                    options.initData,
                    PRIMARY_PATH
                );

                let docsFiles = await listFilesInFolder(
                    options,
                    options.initData.docsFolderId
                );
                assert.strictEqual(docsFiles.length, 7);

                // non-conflict updates
                const docs3 = new Array(3).fill(0).map((_, i) => schemaObjects.humanData('doc-' + i, 42));
                const rows3 = docs.map((d, i) => toWriteRow(docs3[i], d));

                const conflicts2 = await handleUpstreamBatch(
                    options,
                    options.initData,
                    PRIMARY_PATH,
                    rows3
                );
                assert.deepStrictEqual(conflicts2, [], 'not update conflicts');
                await processWalFile(
                    options,
                    options.initData,
                    PRIMARY_PATH
                );

                docsFiles = await listFilesInFolder(
                    options,
                    options.initData.docsFolderId
                );
                const contentsByFileId = await fetchDocumentContents<WithDeletedAndAttachments<HumanDocumentType>>(
                    options,
                    docsFiles.map(d => ensureNotFalsy(d.id))
                );
                contentsByFileId.ordered.forEach(file => {
                    if (file.passportId.startsWith('doc-')) {
                        assert.strictEqual(file.age, 42, 'must have updated the age on ' + file.passportId);
                    }
                });
            });
        });
    });
    describe('non-live replication', () => {
        beforeEach(async () => {
            options = {
                authToken: 'valid-token',
                apiEndpoint: serverUrl,
                driveId: 'me/drive',
                folderPath: 'test-folder-' + Math.random(),
                transactionTimeout: 30000,
                initData: null as any,
                signalingOptions: { wrtc }
            };
            options.initData = await initDriveStructure(options);
        });
        it('should keep the master state as default conflict handler', async () => {
            const c1 = await humansCollection.create(1);
            const c2 = await humansCollection.create(0);

            await syncOnce(c1, options);
            await syncOnce(c2, options);

            const doc1 = await c1.findOne().exec(true);
            const doc2 = await c2.findOne().exec(true);

            // make update on both sides
            await doc1.incrementalPatch({ firstName: 'c1' });
            await doc2.incrementalPatch({ firstName: 'c2' });

            await syncOnce(c2, options);

            await wait(200); // Allow mock server state to fully settle to prevent transaction eTag races.

            // cause conflict
            await syncOnce(c1, options);

            /**
             * Must have kept the master state c2
             */
            assert.strictEqual(doc1.getLatest().firstName, 'c2');

            c1.database.close();
            c2.database.close();
        });

        it('should push an update of a document whose file was deleted on the drive', async () => {
            const c1 = await humansCollection.create(1);
            const c2 = await humansCollection.create(0);
            await syncOnce(c1, options);
            await syncOnce(c1, options);

            const files = await listFilesInFolder(options, options.initData.docsFolderId);
            assert.strictEqual(files.length, 1);
            await deleteFile(options, ensureNotFalsy(files[0].id));

            const doc = await c1.findOne().exec(true);
            await doc.incrementalPatch({ firstName: 'changed' });
            const replicationState = await replicateMicrosoftOneDrive({
                replicationIdentifier: 'foobar',
                collection: c1,
                oneDrive: options,
                live: false,
                pull: {},
                push: {}
            });
            const errors: any[] = [];
            replicationState.error$.subscribe(err => errors.push(err));
            await Promise.race([replicationState.awaitInitialReplication(), wait(3000)]);
            await replicationState.cancel();
            assert.deepStrictEqual(errors, []);

            await syncOnce(c2, options);
            const doc2 = await c2.findOne(doc.primary).exec(true);
            assert.strictEqual(doc2.firstName, 'changed');

            c1.database.close();
            c2.database.close();
        });

        it('should push an update of a document with an attachment when attachments are disabled', async () => {
            const c1 = await humansCollection.createAttachments(0);
            const doc = await c1.insert(schemaObjects.humanData('att-disabled-update', 1));
            await doc.putAttachment({
                id: 'local.txt',
                data: new Blob(['local'], { type: 'text/plain' }),
                type: 'text/plain'
            });
            async function pushOnce() {
                const replicationState = await replicateMicrosoftOneDrive<any>({
                    replicationIdentifier: 'push-only',
                    collection: c1,
                    oneDrive: options,
                    live: false,
                    push: {},
                    attachments: false
                });
                ensureReplicationHasNoErrors(replicationState as any);
                await replicationState.awaitInitialReplication();
                await replicationState.cancel();
            }
            await pushOnce();
            await doc.getLatest().incrementalPatch({ age: 99 });
            await pushOnce();

            assert.strictEqual(doc.getLatest().age, 99, 'the local update must not be reverted');

            const c2 = await humansCollection.createAttachments(0);
            await syncOnce(c2, options, { attachments: false });
            const doc2 = await c2.findOne('att-disabled-update').exec(true);
            assert.strictEqual(doc2.age, 99, 'the update must be pushed');

            await c1.database.close();
            await c2.database.close();
        });
    });
    /**
     * Base replication tests shared across all replication backends.
     * Each test gets a fresh server state via the `beforeEach` above, so
     * `cleanUpServer` is a no-op here.
     */
    runReplicationBaseTestSuite({
        cleanUpServer: async () => { /* fresh folder path from beforeEach */ },
        startReplication: async (collection: RxCollection<any>) => {
            const replicationState = await replicateMicrosoftOneDrive<any>({
                replicationIdentifier: 'foobar-base-suite',
                collection,
                oneDrive: options,
                live: true,
                pull: {},
                push: {},
            });
            ensureReplicationHasNoErrors(replicationState as any);
            return replicationState;
        },
        syncOnce: (collection: RxCollection<any>) => syncOnce(collection, options),
        getAllServerDocs: async () => {
            const initData = await initDriveStructure(options);
            /**
             * The WAL must be read before the files are listed.
             * A concurrent processWalFile() first writes the document files
             * and then clears the WAL, so reading in this order
             * always sees a pushed document in at least one of both places.
             */
            const walContent = await readWalContent<any>(options, initData);
            const files = await listFilesInFolder(options, initData.docsFolderId);
            const contents = await fetchDocumentContents<any>(options, files.map(f => f.id));
            const docs: any[] = [...contents.ordered];
            if (walContent.rows) {
                const existingIds = new Set(docs.map((d: any) => d[PRIMARY_PATH]));
                for (const row of walContent.rows) {
                    const docId = (row.newDocumentState as any)[PRIMARY_PATH];
                    if (existingIds.has(docId)) {
                        const idx = docs.findIndex((d: any) => d[PRIMARY_PATH] === docId);
                        docs[idx] = row.newDocumentState;
                    } else {
                        existingIds.add(docId);
                        docs.push(row.newDocumentState);
                    }
                }
            }
            return docs;
        },
        softDeletes: true,
        isDeleted: (doc: any) => doc._deleted === true,
        getPrimaryOfServerDoc: (doc: any) => doc.passportId,
        syncOnceWithAttachments: (collection: RxCollection<any>) => syncOnce(collection, options),
        syncOnceWithAttachmentsDisabled: (collection: RxCollection<any>) => syncOnce(collection, options, {
            attachments: false
        })
    });
    describe('WebRTC signaling', () => {
        beforeEach(async () => {
            options = {
                authToken: 'valid-token',
                apiEndpoint: serverUrl,
                driveId: 'me/drive',
                folderPath: 'test-folder-' + Math.random(),
                transactionTimeout: 30000,
                initData: null as any,
                signalingOptions: { wrtc }
            };
            options.initData = await initDriveStructure(options);
        });
        it('should emit signaling data', async () => {
            const emitted: any[] = [];
            const peer = new Peer({
                initiator: true,
                trickle: true,
                wrtc
            });
            peer.on('error', (e: any) => console.error('peer error:', e));
            peer.on('signal', (signalData: any) => {
                emitted.push(signalData);
            });

            await waitUntil(() => emitted.length > 0);


            peer.destroy();
        });
        it('should not throw', async () => {
            const state = new SignalingState(
                options,
                options.initData,
                { wrtc }
            );
            await state.processNewMessages();
            await state.sendMessage('foobar');
            await cleanupOldSignalingMessages(
                options,
                options.initData.signalingFolderId
            );
            await state.close();
        });
        it('cleanupOldSignalingMessages() should delete the messages that are older than maxAgeMs', async () => {
            const folderId = options.initData.signalingFolderId;
            const state = new SignalingState(options, options.initData, { wrtc });
            await state.sendMessage({ x: 'old1' });
            await state.sendMessage({ x: 'old2' });
            await waitUntil(async () => (await listFilesInFolder(options, folderId)).length === 3);
            /**
             * OneDrive stores lastModifiedDateTime with seconds only,
             * so a file can look up to one second older than it is.
             */
            await wait(3000);
            await state.sendMessage({ x: 'new' });
            state.close();

            const deleted = await cleanupOldSignalingMessages(options, folderId, 1500);
            assert.strictEqual(deleted, 3);
            const files = await listFilesInFolder(options, folderId);
            assert.strictEqual(files.length, 1);
            const content = await readMessages(options, options.initData, new Set());
            assert.deepStrictEqual(content.map(m => m.data), [{ x: 'new' }]);
        });
        it('a session should connect to a new session after its signaling messages were cleaned up', async () => {
            const folderId = options.initData.signalingFolderId;
            const signalingOptions: SignalingOptions = { wrtc, config: { iceServers: [] } };
            const stayingState = new SignalingState(options, options.initData, signalingOptions);
            await waitUntil(async () => (await listFilesInFolder(options, folderId)).length === 1);
            await wait(50);
            assert.strictEqual(await cleanupOldSignalingMessages(options, folderId, 0), 1);

            /**
             * The staying session is only the WebRTC initiator for session ids
             * that are bigger than its own, so use a new session with a smaller id.
             */
            let newState = new SignalingState(options, options.initData, signalingOptions);
            while (newState.sessionId > stayingState.sessionId) {
                newState.close();
                newState = new SignalingState(options, options.initData, signalingOptions);
            }
            const isConnectedTo = (state: SignalingState, other: SignalingState) => {
                const peer = state.peerBySenderId.get(other.sessionId);
                return !!peer && peer.connected;
            };
            await waitUntil(() => isConnectedTo(stayingState, newState) && isConnectedTo(newState, stayingState), 15000);
            newState.close();
            stayingState.close();
        });
        it('should not cause unhandled rejections when sending signaling messages fails', async () => {
            if (!isNode) {
                // uses process.on() and starts its own mock server
                return;
            }
            const unhandled: any[] = [];
            const onUnhandled = (err: any) => unhandled.push(err);
            process.on('unhandledRejection', onUnhandled);

            const started = await startMockServer();
            const offlinePort = started.port;
            const offlineServer = started.server;
            const offlineOptions = Object.assign({}, options, {
                apiEndpoint: 'http://localhost:' + offlinePort + '/v1.0'
            });
            const initData = await initDriveStructure(offlineOptions);

            /**
             * A sender id that is bigger than every session id,
             * so the new state is the initiator and sends a signal to it.
             */
            const otherSenderId = 'z'.repeat(13);
            const fileName = otherSenderId + '_1794000000000_' + randomToken(12) + '.json';
            const response = await fetch(
                getDriveBaseUrl(offlineOptions) + '/items/' + initData.signalingFolderId + ':/' + encodeURIComponent(fileName) + ':/content',
                {
                    method: 'PUT',
                    headers: {
                        Authorization: 'Bearer ' + offlineOptions.authToken,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ i: 'exist' })
                }
            );
            assert.ok(response.ok);

            const state = new SignalingState(offlineOptions, initData, { wrtc, config: { iceServers: [] } });
            const sub = state.resync$.subscribe(() => {
                offlineServer.close();
                offlineServer.closeAllConnections();
            });
            await waitUntil(() => state.peerBySenderId.has(otherSenderId));

            const stateWhileOffline = new SignalingState(offlineOptions, initData, { wrtc });
            await wait(1000);

            sub.unsubscribe();
            state.close();
            stateWhileOffline.close();
            process.off('unhandledRejection', onUnhandled);
            assert.deepStrictEqual(unhandled.map(err => String(err)), []);
        });
        it('should not read new messages on visibilitychange after close()', async () => {
            const g: any = globalThis;
            const hadWindow = Object.prototype.hasOwnProperty.call(g, 'window');
            const hadDocument = Object.prototype.hasOwnProperty.call(g, 'document');
            if (!hadWindow) {
                g.window = new EventTarget();
            }
            if (!hadDocument) {
                g.document = new EventTarget();
            }
            try {
                const state = new SignalingState(
                    options,
                    options.initData,
                    { wrtc }
                );
                await state.processNewMessages();
                state.close();

                let resetCalls = 0;
                state.resetReadLoop = () => {
                    resetCalls++;
                    return Promise.resolve();
                };
                g.window.dispatchEvent(new Event('online'));
                g.document.dispatchEvent(new Event('visibilitychange'));
                assert.strictEqual(resetCalls, 0);
            } finally {
                /**
                 * Only remove what this test added.
                 * In browsers window and document exist and cannot be reassigned.
                 */
                if (!hadWindow) {
                    delete g.window;
                }
                if (!hadDocument) {
                    delete g.document;
                }
            }
        });
        it('should not create peers from a read that was queued when close() was called', async () => {
            const otherState = new SignalingState(
                options,
                options.initData,
                { wrtc }
            );
            await otherState.sendMessage({ i: 'exist' });

            const state = new SignalingState(
                options,
                options.initData,
                { wrtc }
            );
            state.close();
            // resolves after the reads that were queued before close()
            await state.processNewMessages();
            assert.strictEqual(state.peerBySenderId.size, 0);

            otherState.close();
        });
        it('two clients should now about each other', async () => {
            const state1 = new SignalingState(
                options,
                options.initData,
                { wrtc }
            );
            await state1.processNewMessages();
            const state2 = new SignalingState(
                options,
                options.initData,
                { wrtc }
            );

            await waitUntil(() => {
                return state1.peerBySenderId.size === 1;
            });
            await waitUntil(() => {
                return state2.peerBySenderId.size === 1;
            });


            // ping each other
            let pinged = false;
            state1.resync$.subscribe(() => pinged = true);
            state2.pingPeers('RESYNC');
            await waitUntil(() => {
                return !!pinged;
            });



            await state1.close();
            await state2.close();
        });
        it('should not skip a message that was sent in the same millisecond as an already read one', async () => {
            const processedMessageIds = new Set<string>();
            async function insertMessage(fileName: string, data: any) {
                const url = getDriveBaseUrl(options) + '/items/' + options.initData.signalingFolderId + ':/' + encodeURIComponent(fileName) + ':/content';
                const response = await fetch(url, {
                    method: 'PUT',
                    headers: {
                        Authorization: 'Bearer ' + options.authToken,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify(data)
                });
                assert.ok(response.ok);
            }

            /**
             * now() can return the same millisecond with a different
             * decimal part, like 1794000000000.01 and 1794000000000.02
             */
            await insertMessage('sender_1794000000000.01_msgone.json', { nr: 1 });
            const firstRead = await readMessages(options, options.initData, processedMessageIds);
            assert.deepStrictEqual(firstRead.map(m => m.data), [{ nr: 1 }]);

            await insertMessage('sender_1794000000000.02_msgtwo.json', { nr: 2 });
            const secondRead = await readMessages(options, options.initData, processedMessageIds);
            assert.deepStrictEqual(secondRead.map(m => m.data), [{ nr: 2 }]);
        });
        it('a new session should connect to a peer that already has signaling messages for an earlier session', async () => {
            const signalingOptions: SignalingOptions = { wrtc, config: { iceServers: [] } };
            const isConnectedTo = (state: SignalingState, other: SignalingState) => {
                const peer = state.peerBySenderId.get(other.sessionId);
                return !!peer && peer.connected;
            };
            const stayingState = new SignalingState(options, options.initData, signalingOptions);
            let reconnectingState = new SignalingState(options, options.initData, signalingOptions);
            for (let i = 0; i < 6; i++) {
                const state = reconnectingState;
                await waitUntil(() => isConnectedTo(stayingState, state) && isConnectedTo(state, stayingState), 15000);
                state.close();
                reconnectingState = new SignalingState(options, options.initData, signalingOptions);
                stayingState.resetReadLoop();
            }
            reconnectingState.close();
            stayingState.close();
        });
    });
    describe('live replication', () => {
        beforeEach(async () => {
            options = {
                authToken: 'valid-token',
                apiEndpoint: serverUrl,
                driveId: 'me/drive',
                folderPath: 'test-folder-' + Math.random(),
                transactionTimeout: 30000,
                initData: null as any,
                signalingOptions: { wrtc, config: { iceServers: [] } }

            };
            options.initData = await initDriveStructure(options);
        });
        it('should realtime sync on both sides', async () => {
            const collectionA = await humansCollection.createHumanWithTimestamp(0, 'aa' + randomToken(10), false);
            const collectionB = await humansCollection.createHumanWithTimestamp(0, 'bb' + randomToken(10), false);
            await collectionA.insert(schemaObjects.humanWithTimestampData({ id: 'a-init', name: 'colA init' }));
            await collectionB.insert(schemaObjects.humanWithTimestampData({ id: 'b-init', name: 'colB init' }));


            const replicationStateA = await sync(collectionA, options, options.signalingOptions);
            await replicationStateA.awaitInitialReplication();

            const replicationStateB = await sync(collectionB, options, options.signalingOptions);
            await replicationStateB.awaitInitialReplication();

            await awaitCollectionsHaveEqualState(collectionA, collectionB, 'initial', 10000);


            // insert one
            await collectionA.insert(schemaObjects.humanWithTimestampData({ id: 'insert', name: 'InsertName' }));
            await awaitCollectionsHaveEqualState(collectionA, collectionB, 'insert', 10000);

            // delete one
            await collectionB.findOne().remove();
            await awaitCollectionsHaveEqualState(collectionA, collectionB, 'delete', 10000);

            // insert many
            await collectionA.bulkInsert(
                new Array(10)
                    .fill(0)
                    .map(() => schemaObjects.humanWithTimestampData({ name: 'insert-many' }))
            );
            await awaitCollectionsHaveEqualState(collectionA, collectionB, 'insert many', 10000);

            // insert at both collections at the same time
            await Promise.all([
                collectionA.insert(schemaObjects.humanWithTimestampData({ name: 'insert-parallel-A' })),
                collectionB.insert(schemaObjects.humanWithTimestampData({ name: 'insert-parallel-B' }))
            ]);
            await awaitCollectionsHaveEqualState(collectionA, collectionB, 'insert parallel', 10000);

            collectionA.database.close();
            collectionB.database.close();
        }).timeout(1000 * 60);
        it('a write of a live push-only replication should reach a live pulling client', async () => {
            const collectionA = await humansCollection.createHumanWithTimestamp(0, 'aa' + randomToken(10), false);
            const collectionB = await humansCollection.createHumanWithTimestamp(0, 'bb' + randomToken(10), false);

            const replicationStateB = await sync(collectionB, options, options.signalingOptions);
            const replicationStateA = await replicateMicrosoftOneDrive<any>({
                replicationIdentifier: 'foobar',
                collection: collectionA,
                oneDrive: options,
                signalingOptions: options.signalingOptions,
                live: true,
                push: {}
            });
            ensureReplicationHasNoErrors(replicationStateA as any);
            await replicationStateA.awaitInitialReplication();

            await collectionA.insert(schemaObjects.humanWithTimestampData({ id: 'from-push-only', name: 'x' }));
            await replicationStateA.awaitInSync();

            await waitUntil(async () => {
                const doc = await collectionB.findOne('from-push-only').exec();
                return !!doc;
            }, 8 * 1000, 200);

            await replicationStateA.cancel();
            await replicationStateB.cancel();
            await collectionA.database.close();
            await collectionB.database.close();
        });
        it('pause() directly after the creation should pause the started replication', async () => {
            const collection = await humansCollection.createHumanWithTimestamp(0, 'aa' + randomToken(10), false);
            const replicationState = await replicateMicrosoftOneDrive<any>({
                replicationIdentifier: 'foobar',
                collection,
                oneDrive: options,
                signalingOptions: options.signalingOptions,
                live: true,
                pull: {},
                push: {}
            });
            const signalingState = ensureNotFalsy(replicationState.signalingState);

            await replicationState.pause();
            assert.strictEqual(replicationState.isPaused(), true);
            assert.strictEqual(signalingState.closed, true);

            const startPromise = replicationState.start();
            await replicationState.pause();
            await startPromise;
            assert.strictEqual(replicationState.isPaused(), true);
            assert.strictEqual(ensureNotFalsy(replicationState.signalingState).closed, true);

            await replicationState.start();
            assert.strictEqual(replicationState.isPaused(), false);
            assert.strictEqual(ensureNotFalsy(replicationState.signalingState).closed, false);
            await replicationState.awaitInitialReplication();

            await replicationState.cancel();
            await collection.database.close();
        });
        it('pause() should close the signaling state and start() should open a new one', async () => {
            const collectionA = await humansCollection.createHumanWithTimestamp(0, 'aa' + randomToken(10), false);
            const collectionB = await humansCollection.createHumanWithTimestamp(0, 'bb' + randomToken(10), false);
            const collectionC = await humansCollection.createHumanWithTimestamp(0, 'cc' + randomToken(10), false);
            const collectionD = await humansCollection.createHumanWithTimestamp(0, 'dd' + randomToken(10), false);
            const replicationState = await sync(collectionA, options, options.signalingOptions);
            const firstSignalingState = ensureNotFalsy(replicationState.signalingState);
            assert.strictEqual(firstSignalingState.closed, false);

            await replicationState.pause();
            assert.strictEqual(firstSignalingState.closed, true);

            await collectionC.insert(schemaObjects.humanWithTimestampData({ id: 'during-pause' }));
            await syncOnce(collectionC, options);

            await replicationState.start();
            const secondSignalingState = ensureNotFalsy(replicationState.signalingState);
            assert.ok(secondSignalingState !== firstSignalingState);
            assert.strictEqual(secondSignalingState.closed, false);
            await waitUntil(async () => !!(await collectionA.findOne('during-pause').exec()), 20000);

            await collectionD.insert(schemaObjects.humanWithTimestampData({ id: 'after-resume' }));
            await syncOnce(collectionD, options);
            await sync(collectionB, options, options.signalingOptions);
            await waitUntil(async () => !!(await collectionA.findOne('after-resume').exec()), 20000);

            await replicationState.cancel();
            assert.strictEqual(secondSignalingState.closed, true);

            await assertThrows(() => replicationState.start(), 'RxError', 'RC_START_CANCELED');
            assert.ok(replicationState.signalingState === secondSignalingState);

            await collectionA.database.close();
            await collectionB.database.close();
            await collectionC.database.close();
            await collectionD.database.close();
        });
    });
});
