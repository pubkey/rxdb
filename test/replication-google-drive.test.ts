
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
    readFolder,
    initDriveStructure,
    fillFileIfEtagMatches,
    getFileEtag,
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
    docIdFromFileName,
    isTransactionTimedOut,
    fetchDocumentContents,
    fetchChanges,
    fetchConflicts,
    writeToWal,
    readWalContent,
    processWalFile,
    listFilesInFolder,
    handleUpstreamBatch,
    GoogleDriveCheckpointType,
    GoogleDriveSpace,
    SyncOptionsGoogleDrive,
    GoogleDriveOptions,
    replicateGoogleDrive,
    SignalingState,
    cleanupOldSignalingMessages,
    SignalingOptions,
    readMessages,
    insertMultipartFile,
    readJsonFileContent,
    findFolder,
    parseBatchResponse
} from '../plugins/replication-google-drive/index.mjs';
import config from './unit/config.ts';
import {
    schemaObjects,
    HumanDocumentType,
    ensureReplicationHasNoErrors,
    humansCollection,
    awaitCollectionsHaveEqualState,
    isNode,
    runReplicationBaseTestSuite
} from '../plugins/test-utils/index.mjs';
import { RxDBDevModePlugin } from '../plugins/dev-mode/index.mjs';
import { RxDBLeaderElectionPlugin } from '../plugins/leader-election/index.mjs';
import { RxDBAttachmentsPlugin } from '../plugins/attachments/index.mjs';

import { GOOGLE_DRIVE_MOCK_BROWSER_PORT } from './helper/google-drive-mock-port.ts';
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
 * Lets the interceptor answer or delay fetch() calls of the plugin.
 * When the interceptor returns undefined, the request goes to the server.
 */
async function withFetchInterceptor<T>(
    interceptor: (url: string, init: RequestInit | undefined) => Promise<Response | undefined>,
    fn: () => Promise<T>
): Promise<T> {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (input: any, init?: RequestInit) => {
        const url: string = typeof input === 'string' ? input : input.url;
        const response = await interceptor(url, init);
        return response ?? originalFetch(input, init);
    }) as any;
    try {
        return await fn();
    } finally {
        globalThis.fetch = originalFetch;
    }
}

function errorResponse(status: number, message: string) {
    return new Response(
        JSON.stringify({ error: { code: status, message } }),
        { status, headers: { 'Content-Type': 'application/json' } }
    );
}

/**
 * Asserts that the error of a failed request
 * contains the status and the response body.
 */
async function assertFetchError(fn: () => Promise<any>, status: number, bodyPart: string) {
    const err: any = await fn().then(() => undefined, (e: any) => e);
    assert.ok(err, 'must throw');
    assert.strictEqual(err.code, 'FETCH');
    assert.strictEqual(err.parameters.status, status);
    assert.ok(
        String(err.parameters.errorText).includes(bodyPart),
        'error must contain the response body: ' + err.parameters.errorText
    );
}

/**
 * Starts a google-drive-mock server on a free port.
 * Only works in Node.js, the string concatenation keeps webpack
 * from bundling these Node.js modules into the browser tests.
 */
async function startMockServer() {
    const getPort = (await import('' + 'get-port' + '')).default;
    const { startServer } = await import('' + 'google-drive-mock' + '');
    const port: number = await getPort();
    return {
        port,
        server: startServer(port)
    };
}

/**
 * Whenever you change something in this file, run `npm run test:replication-google-drive` to verify that the changes are correct.
 */
describe('replication-google-drive.test.ts', function () {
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
        googleDrive: GoogleDriveOptions,
        syncOptions?: Pick<SyncOptionsGoogleDrive<any>, 'pull' | 'push' | 'attachments'>
    ) {
        const replicationState = await replicateGoogleDrive({
            replicationIdentifier: 'foobar',
            collection,
            googleDrive,
            live: false,
            pull: syncOptions?.pull ?? {},
            push: syncOptions?.push ?? {},
            attachments: syncOptions?.attachments,
        });
        ensureReplicationHasNoErrors(replicationState as any);
        await replicationState.awaitInitialReplication();
        await replicationState.cancel();
    }

    async function sync(
        collection: RxCollection<any, any, any, any>,
        googleDrive: GoogleDriveOptions,
        signalingOptions: SignalingOptions
    ) {
        const replicationState = await replicateGoogleDrive<any>({
            replicationIdentifier: 'foobar',
            collection,
            googleDrive,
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
            port = GOOGLE_DRIVE_MOCK_BROWSER_PORT;
        }
        serverUrl = 'http://localhost:' + port;
    });

    after(() => {
        if (server) server.close();
    });

    let options: {
        oauthClientId: string;
        authToken: string;
        apiEndpoint: string;
        folderPath: string;
        space: GoogleDriveSpace;
        initData: DriveStructure;
        transactionTimeout: number;
        signalingOptions: SignalingOptions;
    };
    beforeEach(() => {
        options = {
            oauthClientId: 'mock-client-id',
            authToken: 'valid-token',
            apiEndpoint: serverUrl,
            folderPath: 'rxdb-test-folder-' + randomToken(8),
            space: 'drive',
            transactionTimeout: 500,
            initData: null as any,
            signalingOptions: { wrtc }
        };
    });

    describe('init', () => {
        it('import WebRTC polyfills on Node.js', async () => {
            if (isNode) {
                // @ts-ignore
                const wrtcModule = await import('node-datachannel/polyfill');
                wrtc = createSimplePeerWrtc(wrtcModule.default) as any;
            } else {
                // browsers have WebRTC built in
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
                assert.ok(file.fileId.length > 4);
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
            it('the returned etag must be usable for the next If-Match', async () => {
                const parentId = await ensureFolderExists(options, options.folderPath + '/foo/bar/lol');
                const file = await createEmptyFile(options, parentId, 'empty.txt');
                const first = await fillFileIfEtagMatches(options, file.fileId, file.etag, { nr: 1 });
                assert.strictEqual(first.status, 200);
                const second = await fillFileIfEtagMatches(options, file.fileId, first.etag, { nr: 2 });
                assert.strictEqual(second.status, 200);
                assert.deepStrictEqual(second.content, { nr: 2 });
                assert.strictEqual(second.etag, await getFileEtag(options, file.fileId));
            });
            it('should return the current content on a stale etag', async () => {
                const parentId = await ensureFolderExists(options, options.folderPath + '/foo/bar/lol');
                const file = await createEmptyFile(options, parentId, 'empty.txt');
                await fillFileIfEtagMatches(options, file.fileId, file.etag, { by: 'first' });
                const stale = await fillFileIfEtagMatches(options, file.fileId, file.etag, { by: 'second' });
                assert.strictEqual(stale.status, 412);
                assert.deepStrictEqual(stale.content, { by: 'first' });
                assert.strictEqual(stale.etag, await getFileEtag(options, file.fileId));
            });
        });
        describe('readJsonFileContent()', () => {
            it('the returned etag must be usable for If-Match', async () => {
                const parentId = await ensureFolderExists(options, options.folderPath + '/foo/bar/lol');
                const file = await createEmptyFile(options, parentId, 'empty.txt');
                await fillFileIfEtagMatches(options, file.fileId, file.etag, { foo: 'bar' });
                const read = await readJsonFileContent(options, file.fileId);
                assert.deepStrictEqual(read.content, { foo: 'bar' });
                const write = await fillFileIfEtagMatches(options, file.fileId, read.etag, { foo: 'baz' });
                assert.strictEqual(write.status, 200);
            });
            it('should read the etag before the content so that a write in between is not overwritten', async () => {
                const parentId = await ensureFolderExists(options, options.folderPath + '/foo/bar/lol');
                const file = await createEmptyFile(options, parentId, 'empty.txt');
                let wroteInBetween = false;
                const read = await withFetchInterceptor(async (url) => {
                    if (!wroteInBetween && url.includes(file.fileId) && url.includes('alt=media')) {
                        wroteInBetween = true;
                        const etag = await getFileEtag(options, file.fileId);
                        await fillFileIfEtagMatches(options, file.fileId, etag, { by: 'other' });
                    }
                    return undefined;
                }, () => readJsonFileContent<any>(options, file.fileId));
                assert.ok(wroteInBetween);
                assert.deepStrictEqual(read.content, { by: 'other' });

                const write = await fillFileIfEtagMatches(options, file.fileId, read.etag, { by: 'me' });
                assert.strictEqual(write.status, 412);
                assert.deepStrictEqual(write.content, { by: 'other' });
            });
        });
        describe('failing search requests', () => {
            /**
             * A failed search must throw. When it is treated
             * as "nothing found", the plugin creates duplicate folders and files.
             */
            const failSearches = (url: string) => Promise.resolve(
                url.includes('/drive/v3/files?') && url.includes('q=') ?
                    errorResponse(429, 'Rate Limit Exceeded') :
                    undefined
            );
            it('findFolder() should throw on an invalid token instead of returning nothing', async () => {
                const wrongTokenOptions = Object.assign({}, options, { authToken: 'invalid-token' });
                await assertFetchError(
                    () => findFolder(wrongTokenOptions, 'root', options.folderPath),
                    401,
                    'error'
                );
            });
            it('ensureFolderExists() should throw and not create a folder when the search fails', async () => {
                let createRequests = 0;
                await assertFetchError(
                    () => withFetchInterceptor((url, init) => {
                        if (init?.method === 'POST') {
                            createRequests++;
                        }
                        return failSearches(url);
                    }, () => ensureFolderExists(options, options.folderPath)),
                    429,
                    'Rate Limit Exceeded'
                );
                assert.strictEqual(createRequests, 0);
            });
            it('createEmptyFile() should throw when the search after the creation fails', async () => {
                const parentId = await ensureFolderExists(options, options.folderPath);
                await assertFetchError(
                    () => withFetchInterceptor(failSearches, () => createEmptyFile(options, parentId, 'empty.txt')),
                    429,
                    'Rate Limit Exceeded'
                );
            });
            it('readFolder() should throw when the path lookup fails', async () => {
                await ensureFolderExists(options, options.folderPath + '/foo');
                await assertFetchError(
                    () => withFetchInterceptor(failSearches, () => readFolder(options, options.folderPath + '/foo')),
                    429,
                    'Rate Limit Exceeded'
                );
            });
            it('isTransactionTimedOut() should throw when the metadata request fails', async () => {
                const initData = await initDriveStructure(options);
                await assertFetchError(
                    () => withFetchInterceptor(
                        (url) => Promise.resolve(
                            url.endsWith('/drive/v2/files/' + initData.transactionFile.fileId) ?
                                errorResponse(403, 'User Rate Limit Exceeded') :
                                undefined
                        ),
                        () => isTransactionTimedOut(options, initData)
                    ),
                    403,
                    'User Rate Limit Exceeded'
                );
            });
        });
        describe('parseBatchResponse()', () => {
            it('should parse a response that starts with an empty line like the real API sends it', () => {
                const body = '\r\n--batch_abc\r\n' +
                    'Content-Type: application/http\r\n' +
                    'Content-ID: <response-item-0>\r\n\r\n' +
                    'HTTP/1.1 200 OK\r\n' +
                    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
                    '{"id":"file1"}\r\n' +
                    '--batch_abc--\r\n';
                const result = parseBatchResponse(body);
                assert.strictEqual(result.length, 1);
                assert.strictEqual(result[0].status, 200);
                assert.deepStrictEqual(result[0].body, { id: 'file1' });
            });
        });
        describe('readFolder()', () => {
            it('should find the subfolders', async () => {
                const parentId = await ensureFolderExists(options, options.folderPath + '/foo/bar/lol');
                await createEmptyFile(
                    options,
                    parentId,
                    'empty.txt'
                );
                const content = await readFolder(options, options.folderPath + '/foo/bar/lol');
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
                'GDR1'
            );

            options.folderPath = '/';
            await assertThrows(
                () => initDriveStructure(options),
                'RxError',
                'GDR1'
            );

            options.folderPath = 'root';
            await assertThrows(
                () => initDriveStructure(options),
                'RxError',
                'GDR1'
            );

            (options as any).folderPath = undefined;
            await assertThrows(
                () => initDriveStructure(options),
                'RxError',
                'GDR1'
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
                oauthClientId: 'mock-client-id',
                authToken: 'valid-token',
                apiEndpoint: serverUrl,
                folderPath: 'test-folder-' + Math.random(),
                space: 'drive',
                transactionTimeout: 1000,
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
            options.transactionTimeout = 100;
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
                oauthClientId: 'mock-client-id',
                authToken: 'valid-token',
                apiEndpoint: serverUrl,
                folderPath: 'test-folder-' + Math.random(),
                space: 'drive',
                transactionTimeout: 1000,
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
        it('getDocumentFiles() without ids should return no files', async () => {
            const found = await getDocumentFiles(options, options.initData, []);
            assert.deepStrictEqual(found.files, []);
        });
        it('processWalFile() should process a WAL that contains an empty array', async () => {
            await writeToWal(options, options.initData, []);
            await processWalFile(options, options.initData, PRIMARY_PATH);
            const content = await readWalContent(options, options.initData);
            assert.strictEqual(content.rows, undefined);
        });
        it('getDocumentFiles() with quotes, backslashes and query keywords in the ids', async () => {
            const ids = ['a\'b\'c', 'a\\b', 'ab\\', 'a\\\'b', 'x or y', 'x and y', 'a(b', 'a)b'];
            await insertDocumentFiles(
                options,
                options.initData,
                PRIMARY_PATH,
                ids.map(id => schemaObjects.humanData(id))
            );
            const found = await getDocumentFiles(
                options,
                options.initData,
                ids
            );
            assert.deepStrictEqual(
                found.files.map(f => docIdFromFileName(f.name)).sort(),
                ids.slice(0).sort()
            );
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
            const fileMetaByDocId: any = {};
            await Promise.all(found.files.map(async (file) => {
                const docId = docIdFromFileName(file.name);
                const etag = await getFileEtag(options, ensureNotFalsy(file.id));
                fileMetaByDocId[docId] = { fileId: file.id, etag };
            }));
            await updateDocumentFiles(
                options,
                PRIMARY_PATH,
                docs,
                fileMetaByDocId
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
        it('updateDocumentFiles() should throw GDR20 on stale etag', async () => {
            const docs = new Array(1).fill(0).map(() => schemaObjects.humanData());
            const ids = docs.map(d => (d as any)[PRIMARY_PATH]);
            await insertDocumentFiles<any>(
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
            const fileMetaByDocId: any = {};
            await Promise.all(found.files.map(async (file) => {
                const docId = docIdFromFileName(file.name);
                const etag = await getFileEtag(options, ensureNotFalsy(file.id));
                fileMetaByDocId[docId] = { fileId: file.id, etag };
            }));

            await updateDocumentFiles(
                options,
                PRIMARY_PATH,
                docs,
                fileMetaByDocId
            );

            await assertThrows(
                () => updateDocumentFiles(
                    options,
                    PRIMARY_PATH,
                    docs,
                    fileMetaByDocId
                ),
                'RxError',
                'GDR20'
            );
        });
    });
    describe('downstream', () => {
        beforeEach(async () => {
            options = {
                oauthClientId: 'mock-client-id',
                authToken: 'valid-token',
                apiEndpoint: serverUrl,
                folderPath: 'test-folder-' + Math.random(),
                space: 'drive',
                transactionTimeout: 1000,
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
                        checkpoint: GoogleDriveCheckpointType | undefined;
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
                const etag = await getFileEtag(options, ensureNotFalsy(docFiles.files[0].id));
                await updateDocumentFiles(
                    options,
                    PRIMARY_PATH,
                    [firstDoc],
                    { [firstDoc.passportId]: { fileId: docFiles.files[0].id, etag } }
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
        it('fetchChanges() should iterate over more documents with the same modifiedTime than fit into one page', async () => {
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
                const res = await fetch(options.apiEndpoint + '/drive/v3/files/' + file.id, {
                    method: 'PATCH',
                    headers: {
                        Authorization: 'Bearer ' + options.authToken,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ modifiedTime: sameModifiedTime })
                });
                assert.ok(res.ok);
            }

            let lastCheckpoint: GoogleDriveCheckpointType | undefined;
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
                oauthClientId: 'mock-client-id',
                authToken: 'valid-token',
                apiEndpoint: serverUrl,
                folderPath: 'test-folder-' + Math.random(),
                space: 'drive',
                transactionTimeout: 1000,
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
                    'GDR19'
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
                const content = await readWalContent(options, options.initData);
                const write = await fillFileIfEtagMatches(
                    options,
                    options.initData.walFile.fileId,
                    content.etag,
                    undefined
                );
                assert.strictEqual(write.status, 200);
            });
            /**
             * In browsers, a repeated download of the same file is revalidated
             * from the HTTP cache with If-None-Match. The 304 answer has no ETag header,
             * so the ETag of a download is not readable there.
             */
            it('should read the WAL and run transactions when the same files are downloaded repeatedly', async () => {
                const contents = [];
                for (let i = 0; i < 3; i++) {
                    contents.push(await readWalContent(options, options.initData));
                }
                const walEtag = await getFileEtag(options, options.initData.walFile.fileId);
                contents.forEach(content => {
                    assert.strictEqual(typeof content.rows, 'undefined');
                    assert.strictEqual(content.etag, walEtag);
                });

                for (let i = 0; i < 3; i++) {
                    const transaction = await startTransaction(options, options.initData);
                    await commitTransaction(options, options.initData, transaction);
                }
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
                    docsFiles.map(d => d.id)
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

            const init = await initDriveStructure(options);
            const files = await listFilesInFolder(options, init.docsFolderId);
            assert.strictEqual(files.length, 1);
            await deleteFile(options, ensureNotFalsy(files[0].id));

            const doc = await c1.findOne().exec(true);
            await doc.incrementalPatch({ firstName: 'changed' });
            const replicationState = await replicateGoogleDrive({
                replicationIdentifier: 'foobar',
                collection: c1,
                googleDrive: options,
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
                const replicationState = await replicateGoogleDrive<any>({
                    replicationIdentifier: 'push-only',
                    collection: c1,
                    googleDrive: options,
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
        /**
         * Google Drive stores the documents as JSON files without a schema,
         * so documents with unknown fields, fields of the wrong type
         * or a primary key that is too long are accepted.
         */
        skipEndpointChecks: [
            'push-reject-unknown-field',
            'push-reject-wrong-type',
            'push-reject-long-primary-key',
            /**
             * The pull.stream$ only emits when another client pings
             * over WebRTC, and the tester is the only client.
             */
            'stream-emits-writes',
            'stream-emits-updates',
            'stream-emits-deletes'
        ],
        cleanUpServer: async () => { /* fresh folder path from beforeEach */ },
        startReplication: async (collection: RxCollection<any>) => {
            const replicationState = await replicateGoogleDrive<any>({
                replicationIdentifier: 'foobar-base-suite',
                collection,
                googleDrive: options,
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
    describe('appDataFolder space', () => {
        function appDataOptions(folderPath: string = '') {
            return {
                oauthClientId: 'mock-client-id',
                authToken: 'valid-token',
                apiEndpoint: serverUrl,
                folderPath,
                space: 'appDataFolder' as const,
                transactionTimeout: 500,
                initData: null as any,
                signalingOptions: { wrtc }
            };
        }
        it('initDriveStructure() should not throw with empty folderPath', async () => {
            const initData = await initDriveStructure(appDataOptions());
            assert.ok(initData.replicationIdentifier);
            assert.strictEqual(initData.rootFolderId, 'appDataFolder');
        });
        it('should scope list requests to the appDataFolder space and parent there', async () => {
            const originalFetch = globalThis.fetch;
            const listUrls: string[] = [];
            const createBodies: any[] = [];
            globalThis.fetch = ((input: any, init: any) => {
                const url = typeof input === 'string' ? input : input.url;
                const method = (init && init.method) || 'GET';
                if (url.includes('/drive/v3/files') && method === 'GET') {
                    listUrls.push(url);
                }
                if (
                    url.includes('/drive/v3/files') &&
                    method === 'POST' &&
                    init && typeof init.body === 'string'
                ) {
                    try {
                        createBodies.push(JSON.parse(init.body));
                    } catch (_err) { }
                }
                return originalFetch(input, init);
            }) as any;
            try {
                await initDriveStructure(appDataOptions('app-' + randomToken(8)));
            } finally {
                globalThis.fetch = originalFetch;
            }
            assert.ok(listUrls.length > 0, 'should have made list requests');
            assert.ok(
                listUrls.every(u => u.includes('spaces=appDataFolder')),
                'every files.list request must scope to the appDataFolder space'
            );
            const rootChild = createBodies.find(b => b.parents && b.parents.includes('appDataFolder'));
            assert.ok(rootChild, 'the top folder must be created with parent appDataFolder');
        });
        it('should round-trip documents through the appDataFolder', async () => {
            const folderPath = 'app-' + randomToken(8);
            const c1 = await humansCollection.create(1);
            const c2 = await humansCollection.create(0);

            await syncOnce(c1, appDataOptions(folderPath));
            await syncOnce(c2, appDataOptions(folderPath));

            await awaitCollectionsHaveEqualState(c1, c2);

            c1.database.close();
            c2.database.close();
        });
    });
    describe('WebRTC signaling', () => {
        beforeEach(async () => {
            options = {
                oauthClientId: 'mock-client-id',
                authToken: 'valid-token',
                apiEndpoint: serverUrl,
                folderPath: 'test-folder-' + Math.random(),
                space: 'drive',
                transactionTimeout: 1000,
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
            await wait(500);
            await state.sendMessage({ x: 'new' });
            state.close();

            const deleted = await cleanupOldSignalingMessages(options, folderId, 300);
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
            if (!offlineServer.listening) {
                await new Promise(res => offlineServer.once('listening', res));
            }
            const offlineOptions = Object.assign({}, options, {
                apiEndpoint: 'http://localhost:' + offlinePort
            });
            const initData = await initDriveStructure(offlineOptions);

            /**
             * A sender id that is bigger than every session id,
             * so the new state is the initiator and sends a signal to it.
             */
            const otherSenderId = 'z'.repeat(13);
            await insertMultipartFile(
                offlineOptions,
                initData.signalingFolderId,
                otherSenderId + '_1794000000000_' + randomToken(12) + '.json',
                { i: 'exist' }
            );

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
        it('should not skip a message that was sent in the same millisecond as an already read one', async () => {
            const processedMessageIds = new Set<string>();
            const signalingFolderId = options.initData.signalingFolderId;

            /**
             * now() can return the same millisecond with a different
             * decimal part, like 1794000000000.01 and 1794000000000.02
             */
            await insertMultipartFile(options, signalingFolderId, 'sender_1794000000000.01_msgone.json', { nr: 1 });
            const firstRead = await readMessages(options, options.initData, processedMessageIds);
            assert.deepStrictEqual(firstRead.map(m => m.data), [{ nr: 1 }]);

            await insertMultipartFile(options, signalingFolderId, 'sender_1794000000000.02_msgtwo.json', { nr: 2 });
            const secondRead = await readMessages(options, options.initData, processedMessageIds);
            assert.deepStrictEqual(secondRead.map(m => m.data), [{ nr: 2 }]);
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
                oauthClientId: 'mock-client-id',
                authToken: 'valid-token',
                apiEndpoint: serverUrl,
                folderPath: 'test-folder-' + Math.random(),
                space: 'drive',
                transactionTimeout: 1000,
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

            await awaitCollectionsHaveEqualState(collectionA, collectionB, 'initial', 1000);


            // insert one
            await collectionA.insert(schemaObjects.humanWithTimestampData({ id: 'insert', name: 'InsertName' }));
            await awaitCollectionsHaveEqualState(collectionA, collectionB, 'insert');

            // delete one
            await collectionB.findOne().remove();
            await awaitCollectionsHaveEqualState(collectionA, collectionB, 'delete');

            // insert many
            await collectionA.bulkInsert(
                new Array(10)
                    .fill(0)
                    .map(() => schemaObjects.humanWithTimestampData({ name: 'insert-many' }))
            );
            await awaitCollectionsHaveEqualState(collectionA, collectionB, 'insert many');

            // insert at both collections at the same time
            await Promise.all([
                collectionA.insert(schemaObjects.humanWithTimestampData({ name: 'insert-parallel-A' })),
                collectionB.insert(schemaObjects.humanWithTimestampData({ name: 'insert-parallel-B' }))
            ]);
            await awaitCollectionsHaveEqualState(collectionA, collectionB, 'insert parallel');

            collectionA.database.close();
            collectionB.database.close();
        });
        it('should sync a write that happens while the WebRTC connection is dropped', async () => {
            const collectionA = await humansCollection.createHumanWithTimestamp(0, 'aa' + randomToken(10), false);
            const collectionB = await humansCollection.createHumanWithTimestamp(0, 'bb' + randomToken(10), false);

            const replicationStateA = await sync(collectionA, options, options.signalingOptions);
            const replicationStateB = await sync(collectionB, options, options.signalingOptions);
            const signalingA = ensureNotFalsy(replicationStateA.signalingState);
            const signalingB = ensureNotFalsy(replicationStateB.signalingState);
            await waitUntil(() => {
                const peerA = signalingA.peerBySenderId.get(signalingB.sessionId);
                const peerB = signalingB.peerBySenderId.get(signalingA.sessionId);
                return !!peerA && peerA.connected && !!peerB && peerB.connected;
            }, 20 * 1000);

            // drop the WebRTC connection
            ensureNotFalsy(signalingA.peerBySenderId.get(signalingB.sessionId)).destroy();
            await waitUntil(() => signalingA.peerBySenderId.size === 0 && signalingB.peerBySenderId.size === 0, 10 * 1000);
            await replicationStateB.awaitInSync();
            await wait(500);

            await collectionA.insert(schemaObjects.humanWithTimestampData({ id: 'while-dropped', name: 'x' }));
            await replicationStateA.awaitInSync();

            await waitUntil(async () => {
                const doc = await collectionB.findOne('while-dropped').exec();
                return !!doc;
            }, 20 * 1000, 200);

            collectionA.database.close();
            collectionB.database.close();
        });
        it('a write of a live push-only replication should reach a live pulling client', async () => {
            const collectionA = await humansCollection.createHumanWithTimestamp(0, 'aa' + randomToken(10), false);
            const collectionB = await humansCollection.createHumanWithTimestamp(0, 'bb' + randomToken(10), false);

            const replicationStateB = await sync(collectionB, options, options.signalingOptions);
            const replicationStateA = await replicateGoogleDrive<any>({
                replicationIdentifier: 'foobar',
                collection: collectionA,
                googleDrive: options,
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
            const replicationState = await replicateGoogleDrive<any>({
                replicationIdentifier: 'foobar',
                collection,
                googleDrive: options,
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
