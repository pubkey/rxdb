import assert from 'assert';
import fs from 'node:fs';
import path from 'node:path';
import {
    addRxPlugin,
    ensureNotFalsy,
    randomToken,
    RxCollection
} from '../plugins/core/index.mjs';
import {
    attachmentFilePath,
    ATTACHMENTS_FOLDER_NAME,
    cleanupOldSignalingMessages,
    commitTransaction,
    deletePath,
    docFileName,
    docIdFromFileName,
    DOCS_FOLDER_NAME,
    ensureFolderExists,
    fetchChanges,
    fetchConflicts,
    handleUpstreamBatch,
    initWebDAVStructure,
    listFolder,
    LOCKS_FOLDER_NAME,
    parsePropfindResponse,
    probeWebDAVServer,
    processWalFile,
    readBinaryFile,
    readJsonFile,
    readMessages,
    readStateSeq,
    readStateFile,
    addToChangeLog,
    readChangeLog,
    CHANGES_FILE_NAME,
    EMPTY_CHANGE_LOG,
    WebDAVChangeLog,
    replicateWebDAV,
    runInTransaction,
    SIGNALING_FOLDER_NAME,
    SignalingOptions,
    SignalingState,
    startTransaction,
    startTransactionTryOnce,
    SyncOptionsWebDAV,
    WAL_FILE_NAME,
    WebDAVCheckpointType,
    WebDAVOptionsWithDefaults,
    WebDAVWalContent,
    writeJsonFile
} from '../src/plugins/replication-webdav/index.ts';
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
import { assertThrows, wait, waitUntil } from 'async-test-util';
import {
    RxReplicationWriteToMasterRow,
    WithDeletedAndAttachments
} from '../src/index.ts';
import { SimplePeerWrtc, createSimplePeerWrtc } from '../src/plugins/replication-webrtc/index.ts';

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

/**
 * The tests run against real WebDAV servers.
 * Start them with config/webdav/start-servers.sh
 */
function nextcloudPassword(): string {
    const appPasswordFile = path.join('config', 'webdav', '.nextcloud-app-password');
    if (fs.existsSync(appPasswordFile)) {
        return fs.readFileSync(appPasswordFile, 'utf-8').trim();
    }
    return 'webdav-test-password-1';
}
type TestServer = {
    name: string;
    url: string;
    headers?: Record<string, string>;
};
const TEST_SERVERS: TestServer[] = [
    {
        name: 'apache',
        url: process.env.WEBDAV_APACHE_URL || 'http://localhost:8081'
    },
    {
        name: 'nextcloud',
        url: process.env.WEBDAV_NEXTCLOUD_URL || 'http://localhost:8082/remote.php/dav/files/admin',
        headers: {
            Authorization: 'Basic ' + Buffer.from('admin:' + nextcloudPassword()).toString('base64')
        }
    }
].filter(server => !process.env.WEBDAV_SERVER || process.env.WEBDAV_SERVER === server.name);
/**
 * To run the tests against any other server, set WEBDAV_CUSTOM_URL
 * and for Basic authentication WEBDAV_CUSTOM_AUTH=user:password
 */
if (process.env.WEBDAV_CUSTOM_URL) {
    TEST_SERVERS.length = 0;
    TEST_SERVERS.push({
        name: 'custom',
        url: process.env.WEBDAV_CUSTOM_URL,
        headers: process.env.WEBDAV_CUSTOM_AUTH
            ? { Authorization: 'Basic ' + Buffer.from(process.env.WEBDAV_CUSTOM_AUTH).toString('base64') }
            : undefined
    });
}

const SPECIAL_DOC_IDS = [
    'plain',
    'with space',
    'with/slash',
    'with.dot.json',
    '100%',
    'a%2Fb',
    'umlaut-äöü-日本',
    'quote\'<>&',
    '__proto__',
    'constructor',
    'UPPER',
    'upper',
    '#hash?query=1'
];

/**
 * Servers that verify a password with a slow hash on each
 * request need several seconds for one push and pull cycle.
 */
const LIVE_SYNC_TIMEOUT = 40 * 1000;

let wrtc: SimplePeerWrtc = 'not loaded' as any;

/**
 * Whenever you change something in this file, run `npm run test:replication-webdav` to verify that the changes are correct.
 */
describe('replication-webdav.test.ts', function () {
    addRxPlugin(RxDBDevModePlugin);
    addRxPlugin(RxDBLeaderElectionPlugin);
    addRxPlugin(RxDBAttachmentsPlugin);
    this.timeout(300 * 1000);
    config.storage.init?.();

    describe('init', () => {
        it('import WebRTC polyfills on Node.js', async () => {
            if (isNode) {
                // @ts-ignore
                const wrtcModule = await import('node-datachannel/polyfill');
                wrtc = createSimplePeerWrtc(wrtcModule.default) as any;
            }
        });
    });

    describe('parsePropfindResponse()', () => {
        it('should parse the response of Apache mod_dav', () => {
            const xml = `<?xml version="1.0" encoding="utf-8"?>
<D:multistatus xmlns:D="DAV:" xmlns:ns0="DAV:">
<D:response xmlns:lp1="DAV:" xmlns:lp2="http://apache.org/dav/props/">
<D:href>/folder/docs/</D:href>
<D:propstat>
<D:prop>
<lp1:resourcetype><D:collection/></lp1:resourcetype>
<lp1:getlastmodified>Tue, 15 Dec 2026 10:00:00 GMT</lp1:getlastmodified>
</D:prop>
<D:status>HTTP/1.1 200 OK</D:status>
</D:propstat>
</D:response>
<D:response xmlns:lp1="DAV:" xmlns:lp2="http://apache.org/dav/props/">
<D:href>/folder/docs/a%2520b%2526c.json</D:href>
<D:propstat>
<D:prop>
<lp1:resourcetype/>
<lp1:getlastmodified>Tue, 15 Dec 2026 10:00:01 GMT</lp1:getlastmodified>
</D:prop>
<D:status>HTTP/1.1 200 OK</D:status>
</D:propstat>
</D:response>
</D:multistatus>`;
            const entries = parsePropfindResponse(xml);
            assert.strictEqual(entries.length, 2);
            assert.strictEqual(entries[0].isFolder, true);
            assert.strictEqual(entries[1].isFolder, false);
            assert.strictEqual(entries[1].href, '/folder/docs/a%2520b%2526c.json');
            assert.strictEqual(entries[1].lastModified, Date.UTC(2026, 11, 15, 10, 0, 1));
        });
        it('should parse the response of Nextcloud', () => {
            const xml = '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:" xmlns:s="http://sabredav.org/ns" xmlns:oc="http://owncloud.org/ns" xmlns:nc="http://nextcloud.org/ns">' +
                '<d:response><d:href>/remote.php/dav/files/admin/folder/</d:href><d:propstat><d:prop><d:getlastmodified>Tue, 15 Dec 2026 10:00:00 GMT</d:getlastmodified><d:resourcetype><d:collection/></d:resourcetype><d:getetag>&quot;abc&quot;</d:getetag></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>' +
                '<d:response><d:href>/remote.php/dav/files/admin/folder/a&amp;b.json</d:href><d:propstat><d:prop><d:getlastmodified>Tue, 15 Dec 2026 10:00:05 GMT</d:getlastmodified><d:resourcetype/><d:getetag>&quot;def&quot;</d:getetag></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>' +
                '</d:multistatus>';
            const entries = parsePropfindResponse(xml);
            assert.strictEqual(entries.length, 2);
            assert.strictEqual(entries[0].isFolder, true);
            assert.strictEqual(entries[1].isFolder, false);
            assert.strictEqual(entries[1].href, '/remote.php/dav/files/admin/folder/a&b.json');
            assert.strictEqual(entries[1].lastModified, Date.UTC(2026, 11, 15, 10, 0, 5));
        });
        it('should set lastModified to 0 when the server does not send it', () => {
            const xml = '<multistatus xmlns="DAV:"><response><href>/a.json</href><propstat><prop><resourcetype/></prop></propstat></response></multistatus>';
            const entries = parsePropfindResponse(xml);
            assert.strictEqual(entries.length, 1);
            assert.strictEqual(entries[0].lastModified, 0);
            assert.strictEqual(entries[0].isFolder, false);
        });
    });

    describe('docFileName()', () => {
        it('should be reversible for all ids', () => {
            SPECIAL_DOC_IDS.forEach(id => {
                const fileName = docFileName(id);
                assert.ok(!fileName.includes('/'), fileName);
                assert.strictEqual(docIdFromFileName(fileName), id);
            });
        });
    });

    describe('addToChangeLog()', () => {
        it('should give each document its own sequence number', () => {
            const changeLog = addToChangeLog(EMPTY_CHANGE_LOG, ['a', 'b']);
            assert.deepStrictEqual(changeLog, { seq: 2, oldestSeq: 0, changes: [['a', 1], ['b', 2]] });
            assert.deepStrictEqual(EMPTY_CHANGE_LOG.changes, []);
        });
        it('should only keep the last change of a document', () => {
            let changeLog = addToChangeLog(EMPTY_CHANGE_LOG, ['a', 'b', 'c']);
            changeLog = addToChangeLog(changeLog, ['a']);
            assert.deepStrictEqual(changeLog, { seq: 4, oldestSeq: 0, changes: [['b', 2], ['c', 3], ['a', 4]] });
        });
        it('should remove the oldest changes and remember up to which sequence number', () => {
            let changeLog = addToChangeLog(EMPTY_CHANGE_LOG, ['a', 'b', 'c'], 3);
            changeLog = addToChangeLog(changeLog, ['d', 'e'], 3);
            assert.deepStrictEqual(changeLog, { seq: 5, oldestSeq: 2, changes: [['c', 3], ['d', 4], ['e', 5]] });
        });
    });

    TEST_SERVERS.forEach(server => {
        describe('server: ' + server.name, () => {
            let options: WebDAVOptionsWithDefaults;
            let signalingOptions: SignalingOptions;
            function newOptions(): WebDAVOptionsWithDefaults {
                return {
                    url: server.url,
                    headers: server.headers,
                    folderPath: 'rxdb-test/folder-' + randomToken(10),
                    transactionTimeout: 4000,
                    pollInterval: 60 * 1000
                };
            }
            beforeEach(() => {
                options = newOptions();
                signalingOptions = { wrtc, config: { iceServers: [] } };
            });

            async function syncOnce(
                collection: RxCollection<any, any, any, any>,
                webdav: WebDAVOptionsWithDefaults,
                syncOptions?: Pick<SyncOptionsWebDAV<any>, 'pull' | 'push' | 'attachments'>
            ) {
                const replicationState = await replicateWebDAV({
                    replicationIdentifier: 'foobar',
                    collection,
                    webdav,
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
                webdav: WebDAVOptionsWithDefaults,
                useSignalingOptions: SignalingOptions
            ) {
                const replicationState = await replicateWebDAV<any>({
                    replicationIdentifier: 'foobar',
                    collection,
                    webdav,
                    signalingOptions: useSignalingOptions,
                    live: true,
                    pull: {},
                    push: {},
                });
                ensureReplicationHasNoErrors(replicationState as any);
                await replicationState.awaitInitialReplication();
                return replicationState;
            }
            function getAllServerDocs(): Promise<any[]> {
                return runInTransaction(options, async () => {
                    const changes = await fetchChanges<any>(options, {}, undefined, 100000);
                    return changes.documents;
                });
            }

            describe('helpers', () => {
                it('ensureFolderExists() should create nested folders', async () => {
                    await ensureFolderExists(options, ['a', 'b']);
                    const listing = await listFolder(options, ['a']);
                    assert.deepStrictEqual(listing.entries.map(e => e.name), ['b']);
                    assert.strictEqual(listing.entries[0].isFolder, true);
                });
                it('ensureFolderExists() should not throw when called twice or in parallel', async () => {
                    await ensureFolderExists(options, ['a']);
                    await ensureFolderExists(options, ['a']);
                    await Promise.all(
                        new Array(5).fill(0).map(() => ensureFolderExists(options, ['parallel']))
                    );
                    const listing = await listFolder(options, []);
                    assert.deepStrictEqual(listing.entries.map(e => e.name).sort(), ['a', 'parallel']);
                });
                it('listFolder() should return the server time and the modification time', async () => {
                    await ensureFolderExists(options, []);
                    await writeJsonFile(options, ['file.json'], { foo: 'bar' });
                    const listing = await listFolder(options, []);
                    assert.strictEqual(listing.entries.length, 1);
                    assert.strictEqual(listing.entries[0].name, 'file.json');
                    assert.strictEqual(listing.entries[0].isFolder, false);
                    assert.ok(listing.serverTime > 0);
                    assert.ok(Math.abs(listing.serverTime - listing.entries[0].lastModified) < 5000);
                });
                it('readJsonFile() should return undefined for a missing file and undefined content for an empty file', async () => {
                    await ensureFolderExists(options, []);
                    assert.strictEqual(await readJsonFile(options, ['missing.json']), undefined);
                    await writeJsonFile(options, ['empty.json'], undefined);
                    const empty = ensureNotFalsy(await readJsonFile(options, ['empty.json']));
                    assert.strictEqual(empty.content, undefined);
                    await writeJsonFile(options, ['filled.json'], { foo: 'bar' });
                    const filled = ensureNotFalsy(await readJsonFile<any>(options, ['filled.json']));
                    assert.deepStrictEqual(filled.content, { foo: 'bar' });
                    assert.ok(filled.lastModified > 0);
                    assert.ok(filled.serverTime > 0);
                });
                it('deletePath() should return false when the file does not exist', async () => {
                    await ensureFolderExists(options, []);
                    await writeJsonFile(options, ['file.json'], {});
                    assert.strictEqual(await deletePath(options, ['file.json']), true);
                    assert.strictEqual(await deletePath(options, ['file.json']), false);
                });
                it('should store and list files for all kinds of document ids', async () => {
                    await ensureFolderExists(options, [DOCS_FOLDER_NAME]);
                    for (const id of SPECIAL_DOC_IDS) {
                        await writeJsonFile(options, [DOCS_FOLDER_NAME, docFileName(id)], { id });
                    }
                    const listing = await listFolder(options, [DOCS_FOLDER_NAME]);
                    assert.deepStrictEqual(
                        listing.entries.map(e => docIdFromFileName(e.name)).sort(),
                        SPECIAL_DOC_IDS.slice(0).sort()
                    );
                    for (const entry of listing.entries) {
                        const file = ensureNotFalsy(await readJsonFile<any>(options, [DOCS_FOLDER_NAME, entry.name]));
                        assert.strictEqual(file.content.id, docIdFromFileName(entry.name));
                    }
                });
                it('headers can be a function', async () => {
                    let calls = 0;
                    const withFn = Object.assign({}, options, {
                        headers: () => {
                            calls++;
                            return Promise.resolve(server.headers || {});
                        }
                    });
                    await ensureFolderExists(withFn, []);
                    await listFolder(withFn, []);
                    assert.ok(calls >= 2);
                });
            });

            describe('probe', () => {
                it('should not throw and remove its files', async () => {
                    await ensureFolderExists(options, []);
                    await probeWebDAVServer(options);
                    const listing = await listFolder(options, []);
                    assert.deepStrictEqual(listing.entries, []);
                });
            });

            describe('initWebDAVStructure()', () => {
                it('calling twice must result in same identifier', async () => {
                    const first = await initWebDAVStructure(options);
                    const second = await initWebDAVStructure(options);
                    assert.ok(first.replicationIdentifier.length > 5);
                    assert.strictEqual(first.replicationIdentifier, second.replicationIdentifier);
                });
                it('calling in parallel must result in same identifier', async () => {
                    const results = await Promise.all(
                        new Array(4).fill(0).map(() => initWebDAVStructure(options))
                    );
                    const ids = new Set(results.map(r => r.replicationIdentifier));
                    assert.strictEqual(ids.size, 1);
                });
                it('should throw WDV1 when the folder has other content', async () => {
                    await ensureFolderExists(options, []);
                    await writeJsonFile(options, ['holiday-photo.json'], {});
                    await assertThrows(
                        () => initWebDAVStructure(options),
                        'RxError',
                        'WDV1'
                    );
                });
            });

            describe('transaction', () => {
                beforeEach(async () => {
                    await initWebDAVStructure(options);
                });
                it('must not throw to open and close a transaction', async () => {
                    const lock = await startTransaction(options);
                    await commitTransaction(options, lock);
                    const listing = await listFolder(options, [LOCKS_FOLDER_NAME]);
                    assert.deepStrictEqual(listing.entries, []);
                });
                it('runInTransaction() must release the lock when the inner function throws', async () => {
                    await assertThrows(
                        () => runInTransaction(options, () => Promise.reject(new TypeError('foobar'))),
                        'TypeError',
                        'foobar'
                    );
                    const listing = await listFolder(options, [LOCKS_FOLDER_NAME]);
                    assert.deepStrictEqual(listing.entries, []);
                });
                it('should not start a transaction when one is already running', async () => {
                    const lock = await startTransaction(options);
                    const second = await startTransactionTryOnce(options);
                    assert.strictEqual(second, undefined);
                    const listing = await listFolder(options, [LOCKS_FOLDER_NAME]);
                    assert.deepStrictEqual(listing.entries.map(e => e.name), [lock.fileName]);
                    await commitTransaction(options, lock);
                });
                it('should take over the lock of a crashed client after the timeout', async () => {
                    const crashed = await startTransaction(options);
                    const startTime = Date.now();
                    const lock = await startTransaction(options);
                    assert.ok(Date.now() - startTime >= options.transactionTimeout - 1500);
                    await assertThrows(
                        () => commitTransaction(options, crashed),
                        'RxError',
                        'WDV6'
                    );
                    await commitTransaction(options, lock);
                });
                it('on parallel calls only one client must be inside of the transaction at the same time', async () => {
                    let inside = 0;
                    let maxInside = 0;
                    let done = 0;
                    await Promise.all(
                        new Array(6).fill(0).map(() => runInTransaction(options, async () => {
                            inside++;
                            maxInside = Math.max(maxInside, inside);
                            await wait(50);
                            inside--;
                            done++;
                        }))
                    );
                    assert.strictEqual(done, 6);
                    assert.strictEqual(maxInside, 1);
                });
            });

            describe('upstream', () => {
                beforeEach(async () => {
                    await initWebDAVStructure(options);
                });
                it('fetchConflicts() should not have a conflict on inserts', async () => {
                    const rows = new Array(3).fill(0).map(() => toWriteRow(schemaObjects.humanData()));
                    const result = await fetchConflicts(options, PRIMARY_PATH as any, rows);
                    assert.strictEqual(result.conflictRows.length, 0);
                    assert.strictEqual(result.nonConflicts.length, 3);
                });
                it('handleUpstreamBatch() should write the documents and return the conflicts', async () => {
                    const docs = SPECIAL_DOC_IDS.map(id => schemaObjects.humanData(id));
                    const firstResult = await runInTransaction(
                        options,
                        () => handleUpstreamBatch(options, PRIMARY_PATH as any, docs.map(d => toWriteRow(d)))
                    );
                    assert.deepStrictEqual(firstResult.conflicts, []);
                    const firstState = ensureNotFalsy(firstResult.state);
                    assert.strictEqual(firstState.seq, SPECIAL_DOC_IDS.length);
                    assert.deepStrictEqual(await readStateFile(options), firstState);
                    const changeLog = await readChangeLog(options);
                    assert.strictEqual(changeLog.seq, SPECIAL_DOC_IDS.length);
                    assert.deepStrictEqual(
                        changeLog.changes.map(change => change[0]).sort(),
                        SPECIAL_DOC_IDS.slice(0).sort()
                    );

                    const serverDocs = await getAllServerDocs();
                    assert.deepStrictEqual(
                        serverDocs.map(d => d.passportId).sort(),
                        SPECIAL_DOC_IDS.slice(0).sort()
                    );

                    /**
                     * - first doc is updated with the correct assumed state
                     * - second doc is updated with a wrong assumed state
                     * - third doc is inserted again without assumed state
                     */
                    const secondResult = await runInTransaction(
                        options,
                        () => handleUpstreamBatch(options, PRIMARY_PATH as any, [
                            toWriteRow(Object.assign({}, docs[0], { firstName: 'updated' }), docs[0]),
                            toWriteRow(
                                Object.assign({}, docs[1], { firstName: 'updated' }),
                                Object.assign({}, docs[1], { firstName: 'wrong-assumption' })
                            ),
                            toWriteRow(Object.assign({}, docs[2], { firstName: 'updated' }))
                        ])
                    );
                    assert.deepStrictEqual(
                        secondResult.conflicts.map((d: any) => d.passportId).sort(),
                        [docs[1].passportId, docs[2].passportId].sort()
                    );
                    const secondState = ensureNotFalsy(secondResult.state);
                    assert.ok(secondState.token !== firstState.token);
                    assert.strictEqual(secondState.seq, firstState.seq + 1);
                    const afterUpdate = await getAllServerDocs();
                    const updated = afterUpdate.filter(d => d.firstName === 'updated');
                    assert.deepStrictEqual(updated.map(d => d.passportId), [docs[0].passportId]);
                });
                it('should not change the state token when all rows have a conflict', async () => {
                    const doc = schemaObjects.humanData();
                    const first = await runInTransaction(
                        options,
                        () => handleUpstreamBatch(options, PRIMARY_PATH as any, [toWriteRow(doc)])
                    );
                    const second = await runInTransaction(
                        options,
                        () => handleUpstreamBatch(options, PRIMARY_PATH as any, [toWriteRow(doc)])
                    );
                    assert.strictEqual(second.conflicts.length, 1);
                    assert.strictEqual(second.state, undefined);
                    assert.deepStrictEqual(await readStateFile(options), first.state);
                });
                it('two writes of the same document must never have the same modification time', async () => {
                    let doc = schemaObjects.humanData('same-second');
                    const modificationTimes: number[] = [];
                    let previous: HumanDocumentType | undefined;
                    for (let i = 0; i < 3; i++) {
                        const usePrevious = previous;
                        const useDoc = doc;
                        await runInTransaction(
                            options,
                            () => handleUpstreamBatch(options, PRIMARY_PATH as any, [toWriteRow(useDoc, usePrevious)])
                        );
                        const file = ensureNotFalsy(
                            await readJsonFile<any>(options, [DOCS_FOLDER_NAME, docFileName('same-second')])
                        );
                        assert.strictEqual(file.content.age, doc.age);
                        modificationTimes.push(file.lastModified);
                        previous = doc;
                        doc = Object.assign({}, doc, { age: ensureNotFalsy(doc.age) + 1 });
                    }
                    assert.strictEqual(new Set(modificationTimes).size, 3, JSON.stringify(modificationTimes));
                });
                it('the WAL of a crashed client must be processed by the next transaction', async () => {
                    const doc = schemaObjects.humanData('from-wal');
                    const walContent: WebDAVWalContent<HumanDocumentType> = {
                        writeAfter: 0,
                        docs: [{ id: 'from-wal', doc: toRxDocumentData(doc) }]
                    };
                    await writeJsonFile(options, [WAL_FILE_NAME], walContent);
                    const serverDocs = await getAllServerDocs();
                    assert.deepStrictEqual(serverDocs.map(d => d.passportId), ['from-wal']);
                    const wal = ensureNotFalsy(await readJsonFile(options, [WAL_FILE_NAME]));
                    assert.strictEqual(wal.content, undefined);
                    assert.strictEqual(await readStateSeq(options), 1);
                    assert.deepStrictEqual((await readChangeLog(options)).changes, [['from-wal', 1]]);
                });
                it('processWalFile() should not crash on a missing or empty WAL file', async () => {
                    assert.strictEqual(await processWalFile(options), undefined);
                    await writeJsonFile(options, [WAL_FILE_NAME], undefined);
                    assert.strictEqual(await processWalFile(options), undefined);
                });
            });

            describe('downstream', () => {
                beforeEach(async () => {
                    await initWebDAVStructure(options);
                });
                async function pullAll(batchSize: number, startCheckpoint?: WebDAVCheckpointType) {
                    const docs: any[] = [];
                    let checkpoint = startCheckpoint;
                    const cache = {};
                    while (true) {
                        const useCheckpoint = checkpoint;
                        const result = await runInTransaction(
                            options,
                            () => fetchChanges<any>(options, cache, useCheckpoint, batchSize)
                        );
                        checkpoint = result.checkpoint;
                        if (result.documents.length === 0) {
                            break;
                        }
                        assert.ok(result.documents.length <= batchSize);
                        docs.push(...result.documents);
                    }
                    return { docs, checkpoint };
                }
                it('fetchChanges() should return nothing on an empty folder', async () => {
                    const result = await pullAll(10);
                    assert.deepStrictEqual(result.docs, []);
                    assert.strictEqual(result.checkpoint, undefined);
                });
                it('fetchChanges() should iterate over many documents that were written in the same second', async () => {
                    const docs = new Array(25).fill(0).map(() => schemaObjects.humanData());
                    await runInTransaction(
                        options,
                        () => handleUpstreamBatch(options, PRIMARY_PATH as any, docs.map(d => toWriteRow(d)))
                    );
                    const result = await pullAll(4);
                    assert.strictEqual(result.docs.length, 25);
                    assert.strictEqual(new Set(result.docs.map(d => d.passportId)).size, 25);
                });
                it('fetchChanges() should return new and updated documents after the checkpoint', async () => {
                    const docs = new Array(5).fill(0).map(() => schemaObjects.humanData());
                    await runInTransaction(
                        options,
                        () => handleUpstreamBatch(options, PRIMARY_PATH as any, docs.map(d => toWriteRow(d)))
                    );
                    const first = await pullAll(3);
                    assert.strictEqual(first.docs.length, 5);

                    /**
                     * Directly write again, so that the new document
                     * is likely written in the same second as the previous ones.
                     */
                    const newDoc = schemaObjects.humanData();
                    const updatedDoc = Object.assign({}, docs[0], { firstName: 'updated' });
                    await runInTransaction(
                        options,
                        () => handleUpstreamBatch(options, PRIMARY_PATH as any, [
                            toWriteRow(newDoc),
                            toWriteRow(updatedDoc, docs[0])
                        ])
                    );
                    const second = await pullAll(3, first.checkpoint);
                    assert.deepStrictEqual(
                        second.docs.map(d => d.passportId).sort(),
                        [newDoc.passportId, updatedDoc.passportId].sort()
                    );
                    assert.strictEqual(
                        second.docs.find(d => d.passportId === updatedDoc.passportId).firstName,
                        'updated'
                    );

                    const third = await pullAll(3, second.checkpoint);
                    assert.deepStrictEqual(third.docs, []);
                });
                it('fetchChanges() should read the change log instead of listing the folder after the first complete pull', async () => {
                    const docs = new Array(5).fill(0).map(() => schemaObjects.humanData());
                    await runInTransaction(
                        options,
                        () => handleUpstreamBatch(options, PRIMARY_PATH as any, docs.map(d => toWriteRow(d)))
                    );
                    const first = await pullAll(10);
                    assert.strictEqual(first.docs.length, 5);
                    assert.strictEqual(ensureNotFalsy(first.checkpoint).seq, 5);

                    const updatedDocs = [docs[1], docs[3]].map(d => Object.assign({}, d, { firstName: 'updated' }));
                    await runInTransaction(
                        options,
                        () => handleUpstreamBatch(options, PRIMARY_PATH as any, [
                            toWriteRow(updatedDocs[0], docs[1]),
                            toWriteRow(updatedDocs[1], docs[3])
                        ])
                    );

                    const requests: string[] = [];
                    const countingOptions = Object.assign({}, options, {
                        fetch: (url: any, init: any) => {
                            requests.push(init.method);
                            return fetch(url, init);
                        }
                    });
                    const result = await fetchChanges<any>(countingOptions, {}, first.checkpoint, 10);
                    assert.deepStrictEqual(
                        result.documents.map(d => d.passportId).sort(),
                        updatedDocs.map(d => d.passportId).sort()
                    );
                    assert.strictEqual(ensureNotFalsy(result.checkpoint).seq, 7);
                    /**
                     * One request for the change log and one for each changed document.
                     */
                    assert.deepStrictEqual(requests, ['GET', 'GET', 'GET']);

                    const noChanges = await fetchChanges<any>(countingOptions, {}, result.checkpoint, 10);
                    assert.deepStrictEqual(noChanges.documents, []);
                    assert.strictEqual(requests.length, 4);
                });
                it('fetchChanges() should iterate over the change log in batches', async () => {
                    const first = await pullAll(10);
                    const docs = new Array(7).fill(0).map(() => schemaObjects.humanData());
                    await runInTransaction(
                        options,
                        () => handleUpstreamBatch(options, PRIMARY_PATH as any, [toWriteRow(docs[0])])
                    );
                    const afterOne = await pullAll(10, first.checkpoint);
                    assert.strictEqual(ensureNotFalsy(afterOne.checkpoint).seq, 1);
                    await runInTransaction(
                        options,
                        () => handleUpstreamBatch(options, PRIMARY_PATH as any, docs.slice(1).map(d => toWriteRow(d)))
                    );
                    const result = await pullAll(4, afterOne.checkpoint);
                    assert.deepStrictEqual(
                        result.docs.map(d => d.passportId).sort(),
                        docs.slice(1).map(d => d.passportId).sort()
                    );
                    assert.strictEqual(ensureNotFalsy(result.checkpoint).seq, 7);
                });
                it('fetchChanges() should fall back to the folder listing when the change log does not reach back to the checkpoint', async () => {
                    const docs = new Array(4).fill(0).map(() => schemaObjects.humanData());
                    await runInTransaction(
                        options,
                        () => handleUpstreamBatch(options, PRIMARY_PATH as any, docs.map(d => toWriteRow(d)))
                    );
                    const first = await pullAll(10);
                    assert.strictEqual(ensureNotFalsy(first.checkpoint).seq, 4);

                    const updatedDoc = Object.assign({}, docs[0], { firstName: 'updated' });
                    const newDoc = schemaObjects.humanData();
                    await runInTransaction(
                        options,
                        () => handleUpstreamBatch(options, PRIMARY_PATH as any, [
                            toWriteRow(updatedDoc, docs[0]),
                            toWriteRow(newDoc)
                        ])
                    );
                    /**
                     * Simulate a change log from which the
                     * changes after the checkpoint were removed.
                     */
                    const truncated: WebDAVChangeLog = { seq: 6, oldestSeq: 6, changes: [] };
                    await writeJsonFile(options, [CHANGES_FILE_NAME], truncated);

                    const second = await pullAll(10, first.checkpoint);
                    assert.deepStrictEqual(
                        second.docs.map(d => d.passportId).sort(),
                        [updatedDoc.passportId, newDoc.passportId].sort()
                    );
                    assert.strictEqual(ensureNotFalsy(second.checkpoint).seq, 6);
                });
                it('fetchChanges() should reuse the folder listing while the state token is the same', async () => {
                    const docs = new Array(3).fill(0).map(() => schemaObjects.humanData());
                    await runInTransaction(
                        options,
                        () => handleUpstreamBatch(options, PRIMARY_PATH as any, docs.map(d => toWriteRow(d)))
                    );
                    let propfinds = 0;
                    const countingOptions = Object.assign({}, options, {
                        fetch: (url: any, init: any) => {
                            if (init.method === 'PROPFIND' && (url + '').includes('/' + DOCS_FOLDER_NAME)) {
                                propfinds++;
                            }
                            return fetch(url, init);
                        }
                    });
                    const cache = {};
                    await fetchChanges<any>(countingOptions, cache, undefined, 10);
                    await fetchChanges<any>(countingOptions, cache, undefined, 10);
                    assert.strictEqual(propfinds, 1);

                    await runInTransaction(
                        options,
                        () => handleUpstreamBatch(options, PRIMARY_PATH as any, [toWriteRow(schemaObjects.humanData())])
                    );
                    const result = await fetchChanges<any>(countingOptions, cache, undefined, 10);
                    assert.strictEqual(propfinds, 2);
                    assert.strictEqual(result.documents.length, 4);
                });
            });

            describe('non-live replication', () => {
                it('should sync the documents between two collections', async () => {
                    const c1 = await humansCollection.create(3);
                    const c2 = await humansCollection.create(3);
                    await syncOnce(c1, options);
                    await syncOnce(c2, options);
                    await syncOnce(c1, options);
                    await awaitCollectionsHaveEqualState(c1, c2);
                    assert.strictEqual((await c1.find().exec()).length, 6);
                    await c1.database.close();
                    await c2.database.close();
                });
                it('should sync documents with special ids, updates and deletes', async () => {
                    const c1 = await humansCollection.create(0);
                    const c2 = await humansCollection.create(0);
                    await c1.bulkInsert(SPECIAL_DOC_IDS.map(id => schemaObjects.humanData(id)));
                    await syncOnce(c1, options);
                    await syncOnce(c2, options);
                    await awaitCollectionsHaveEqualState(c1, c2);

                    const doc = await c2.findOne('with/slash').exec(true);
                    await doc.incrementalPatch({ firstName: 'updated' });
                    await (await c2.findOne('100%').exec(true)).remove();
                    await syncOnce(c2, options);
                    await syncOnce(c1, options);
                    await awaitCollectionsHaveEqualState(c1, c2);
                    assert.strictEqual((await c1.findOne('with/slash').exec(true)).firstName, 'updated');
                    assert.strictEqual(await c1.findOne('100%').exec(), null);

                    await c1.database.close();
                    await c2.database.close();
                });
                it('should keep the master state as default conflict handler', async () => {
                    const c1 = await humansCollection.create(1);
                    const c2 = await humansCollection.create(0);
                    await syncOnce(c1, options);
                    await syncOnce(c2, options);

                    const doc1 = await c1.findOne().exec(true);
                    const doc2 = await c2.findOne().exec(true);
                    await doc1.incrementalPatch({ firstName: 'c1' });
                    await doc2.incrementalPatch({ firstName: 'c2' });
                    await syncOnce(c2, options);
                    await syncOnce(c1, options);
                    assert.strictEqual(doc1.getLatest().firstName, 'c2');

                    await c1.database.close();
                    await c2.database.close();
                });
            });

            describe('attachments', () => {
                it('should store each attachment in its own binary file', async () => {
                    const c1 = await humansCollection.createAttachments(0);
                    const doc = await c1.insert(schemaObjects.humanData('with/attachment', 1));
                    await doc.putAttachment({
                        id: 'cat.txt',
                        data: new Blob(['meow'], { type: 'text/plain' }),
                        type: 'text/plain'
                    });
                    await syncOnce(c1, options);

                    const serverDocs = await getAllServerDocs();
                    assert.strictEqual(serverDocs.length, 1);
                    const stub = serverDocs[0]._attachments['cat.txt'];
                    assert.strictEqual(stub.length, 4);
                    assert.strictEqual(stub.data, undefined);
                    assert.strictEqual(serverDocs[0]._attachments_data, undefined);

                    const blob = ensureNotFalsy(await readBinaryFile(
                        options,
                        attachmentFilePath('with/attachment', stub.digest),
                        'text/plain'
                    ));
                    assert.strictEqual(await blob.text(), 'meow');

                    const c2 = await humansCollection.createAttachments(0);
                    await syncOnce(c2, options);
                    const doc2 = await c2.findOne('with/attachment').exec(true);
                    const attachment = ensureNotFalsy(doc2.getAttachment('cat.txt'));
                    assert.strictEqual(await attachment.getStringData(), 'meow');

                    await c1.database.close();
                    await c2.database.close();
                });
                it('should delete the file of a replaced or removed attachment', async () => {
                    const c1 = await humansCollection.createAttachments(0);
                    const doc = await c1.insert(schemaObjects.humanData('doc', 1));
                    await doc.putAttachment({
                        id: 'cat.txt',
                        data: new Blob(['meow'], { type: 'text/plain' }),
                        type: 'text/plain'
                    });
                    await doc.getLatest().putAttachment({
                        id: 'dog.txt',
                        data: new Blob(['woof'], { type: 'text/plain' }),
                        type: 'text/plain'
                    });
                    await syncOnce(c1, options);
                    const folder = [ATTACHMENTS_FOLDER_NAME, encodeURIComponent('doc')];
                    assert.strictEqual((await listFolder(options, folder)).entries.length, 2);

                    await doc.getLatest().putAttachment({
                        id: 'cat.txt',
                        data: new Blob(['meow meow'], { type: 'text/plain' }),
                        type: 'text/plain'
                    });
                    await syncOnce(c1, options);
                    assert.strictEqual((await listFolder(options, folder)).entries.length, 2);

                    await ensureNotFalsy(doc.getLatest().getAttachment('dog.txt')).remove();
                    await syncOnce(c1, options);
                    assert.strictEqual((await listFolder(options, folder)).entries.length, 1);

                    const c2 = await humansCollection.createAttachments(0);
                    await syncOnce(c2, options);
                    const doc2 = await c2.findOne('doc').exec(true);
                    assert.strictEqual(doc2.allAttachments().length, 1);
                    assert.strictEqual(
                        await ensureNotFalsy(doc2.getAttachment('cat.txt')).getStringData(),
                        'meow meow'
                    );

                    await c1.database.close();
                    await c2.database.close();
                });
                it('should round-trip binary data', async () => {
                    const bytes = new Uint8Array(100 * 1000);
                    for (let i = 0; i < bytes.length; i++) {
                        bytes[i] = i % 256;
                    }
                    const c1 = await humansCollection.createAttachments(0);
                    const doc = await c1.insert(schemaObjects.humanData('binary', 1));
                    await doc.putAttachment({
                        id: 'data.bin',
                        data: new Blob([bytes], { type: 'application/octet-stream' }),
                        type: 'application/octet-stream'
                    });
                    await syncOnce(c1, options);
                    const c2 = await humansCollection.createAttachments(0);
                    await syncOnce(c2, options);
                    const doc2 = await c2.findOne('binary').exec(true);
                    const blob = await ensureNotFalsy(doc2.getAttachment('data.bin')).getData();
                    const received = new Uint8Array(await blob.arrayBuffer());
                    assert.strictEqual(received.length, bytes.length);
                    assert.ok(received.every((value, index) => value === bytes[index]));
                    await c1.database.close();
                    await c2.database.close();
                });
                it('should not store attachments when they are disabled', async () => {
                    const c1 = await humansCollection.createAttachments(0);
                    const doc = await c1.insert(schemaObjects.humanData('att-disabled', 1));
                    await doc.putAttachment({
                        id: 'local.txt',
                        data: new Blob(['local'], { type: 'text/plain' }),
                        type: 'text/plain'
                    });
                    await syncOnce(c1, options, { attachments: false });
                    await doc.getLatest().incrementalPatch({ age: 99 });
                    await syncOnce(c1, options, { attachments: false });
                    assert.strictEqual(doc.getLatest().age, 99);

                    const serverDocs = await getAllServerDocs();
                    assert.deepStrictEqual(serverDocs[0]._attachments, {});
                    assert.deepStrictEqual((await listFolder(options, [ATTACHMENTS_FOLDER_NAME])).entries, []);

                    const c2 = await humansCollection.createAttachments(0);
                    await syncOnce(c2, options, { attachments: false });
                    const doc2 = await c2.findOne('att-disabled').exec(true);
                    assert.strictEqual(doc2.age, 99);

                    await c1.database.close();
                    await c2.database.close();
                });
            });

            runReplicationBaseTestSuite({
                /**
                 * A WebDAV server stores the documents as JSON files without a schema,
                 * so documents with unknown fields, fields of the wrong type
                 * or a primary key that is too long are accepted.
                 */
                skipEndpointChecks: [
                    'push-reject-unknown-field',
                    'push-reject-wrong-type',
                    'push-reject-long-primary-key',
                    /**
                     * The pull.stream$ only emits when another client has written,
                     * and the tester is the only client.
                     */
                    'stream-emits-writes',
                    'stream-emits-updates',
                    'stream-emits-deletes'
                ],
                cleanUpServer: async () => { /* fresh folder path from beforeEach */ },
                startReplication: async (collection: RxCollection<any>) => {
                    const replicationState = await replicateWebDAV<any>({
                        replicationIdentifier: 'foobar-base-suite',
                        collection,
                        webdav: options,
                        live: true,
                        pull: {},
                        push: {},
                    });
                    ensureReplicationHasNoErrors(replicationState as any);
                    return replicationState;
                },
                syncOnce: (collection: RxCollection<any>) => syncOnce(collection, options),
                getAllServerDocs,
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
                    await initWebDAVStructure(options);
                });
                it('should send and read messages', async () => {
                    const state = new SignalingState(options, signalingOptions);
                    await state.sendMessage({ foo: 'bar' });
                    const messages = await readMessages(options, new Set());
                    assert.ok(messages.length >= 1);
                    assert.ok(messages.every(m => m.senderId === state.sessionId));
                    assert.ok(messages.find(m => m.data.foo === 'bar'));
                    state.close();
                });
                it('should read the messages of one sender in the order they were sent', async () => {
                    const state = new SignalingState(options, signalingOptions);
                    for (let i = 0; i < 8; i++) {
                        await state.sendMessage({ nr: i });
                    }
                    const messages = await readMessages(options, new Set());
                    const numbers = messages.filter(m => typeof m.data.nr === 'number').map(m => m.data.nr);
                    assert.deepStrictEqual(numbers, [0, 1, 2, 3, 4, 5, 6, 7]);
                    state.close();
                });
                it('cleanupOldSignalingMessages() should delete the messages that are older than maxAgeMs', async () => {
                    await writeJsonFile(options, [SIGNALING_FOLDER_NAME, 'sender_1_old.json'], { i: 'exist' });
                    await wait(3100);
                    await writeJsonFile(options, [SIGNALING_FOLDER_NAME, 'sender_2_new.json'], { i: 'exist' });
                    const deleted = await cleanupOldSignalingMessages(options, 2000);
                    assert.strictEqual(deleted, 1);
                    const listing = await listFolder(options, [SIGNALING_FOLDER_NAME]);
                    assert.deepStrictEqual(listing.entries.map(e => e.name), ['sender_2_new.json']);
                });
                it('two clients should know about each other', async () => {
                    const state1 = new SignalingState(options, signalingOptions);
                    await state1.processNewMessages();
                    const state2 = new SignalingState(options, signalingOptions);

                    const isConnectedTo = (state: SignalingState, other: SignalingState) => {
                        const peer = state.peerBySenderId.get(other.sessionId);
                        return !!peer && peer.connected;
                    };
                    await waitUntil(() => isConnectedTo(state1, state2) && isConnectedTo(state2, state1), 30000);

                    let pinged = false;
                    state1.resync$.subscribe(() => pinged = true);
                    pinged = false;
                    state2.pingPeers('RESYNC');
                    await waitUntil(() => pinged);

                    state1.close();
                    state2.close();
                });
            });

            describe('live replication', () => {
                it('should detect changes of other clients by polling when no WebRTC connection exists', async () => {
                    options.pollInterval = 500;
                    const collectionA = await humansCollection.createHumanWithTimestamp(0, 'aa' + randomToken(10), false);
                    const collectionB = await humansCollection.createHumanWithTimestamp(0, 'bb' + randomToken(10), false);

                    /**
                     * Without the wrtc polyfill, no WebRTC
                     * connection can be created in Node.js.
                     */
                    const noWebRTC: SignalingOptions = {};
                    const replicationStateA = await sync(collectionA, options, noWebRTC);
                    const replicationStateB = await sync(collectionB, options, noWebRTC);
                    await wait(1500);

                    await collectionA.insert(schemaObjects.humanWithTimestampData({ id: 'insert-a' }));
                    await awaitCollectionsHaveEqualState(collectionA, collectionB, 'insert a', LIVE_SYNC_TIMEOUT);
                    await collectionB.insert(schemaObjects.humanWithTimestampData({ id: 'insert-b' }));
                    await awaitCollectionsHaveEqualState(collectionA, collectionB, 'insert b', LIVE_SYNC_TIMEOUT);
                    await (await collectionA.findOne('insert-b').exec(true)).remove();
                    await awaitCollectionsHaveEqualState(collectionA, collectionB, 'delete', LIVE_SYNC_TIMEOUT);

                    assert.strictEqual(ensureNotFalsy(replicationStateA.signalingState).peerBySenderId.size, 0);
                    assert.strictEqual(ensureNotFalsy(replicationStateB.signalingState).peerBySenderId.size, 0);
                    await collectionA.database.close();
                    await collectionB.database.close();
                });
                it('checkForRemoteChanges() should only detect the pushes of other clients', async () => {
                    const collectionA = await humansCollection.createHumanWithTimestamp(0, 'aa' + randomToken(10), false);
                    const collectionB = await humansCollection.createHumanWithTimestamp(0, 'bb' + randomToken(10), false);
                    const replicationStateA = await sync(collectionA, options, {});
                    assert.strictEqual(await replicationStateA.checkForRemoteChanges(), false);

                    await collectionA.insert(schemaObjects.humanWithTimestampData({ id: 'own-write' }));
                    await replicationStateA.awaitInSync();
                    assert.strictEqual(await replicationStateA.checkForRemoteChanges(), false);

                    await collectionB.insert(schemaObjects.humanWithTimestampData({ id: 'other-write' }));
                    await syncOnce(collectionB, options);
                    assert.strictEqual(await replicationStateA.checkForRemoteChanges(), true);
                    await waitUntil(async () => !!(await collectionA.findOne('other-write').exec()));
                    await replicationStateA.awaitInSync();
                    assert.strictEqual(await replicationStateA.checkForRemoteChanges(), false);

                    await collectionA.database.close();
                    await collectionB.database.close();
                });
                it('should realtime sync on both sides via WebRTC pings', async () => {
                    const collectionA = await humansCollection.createHumanWithTimestamp(0, 'aa' + randomToken(10), false);
                    const collectionB = await humansCollection.createHumanWithTimestamp(0, 'bb' + randomToken(10), false);
                    await collectionA.insert(schemaObjects.humanWithTimestampData({ id: 'a-init', name: 'colA init' }));
                    await collectionB.insert(schemaObjects.humanWithTimestampData({ id: 'b-init', name: 'colB init' }));

                    const replicationStateA = await sync(collectionA, options, signalingOptions);
                    const replicationStateB = await sync(collectionB, options, signalingOptions);
                    await awaitCollectionsHaveEqualState(collectionA, collectionB, 'initial', LIVE_SYNC_TIMEOUT);

                    const isConnected = (state: typeof replicationStateA) => {
                        const peers = Array.from(ensureNotFalsy(state.signalingState).peerBySenderId.values());
                        return peers.length === 1 && peers[0].connected;
                    };
                    await waitUntil(() => isConnected(replicationStateA) && isConnected(replicationStateB), 30000);

                    await collectionA.insert(schemaObjects.humanWithTimestampData({ id: 'insert', name: 'InsertName' }));
                    await awaitCollectionsHaveEqualState(collectionA, collectionB, 'insert', LIVE_SYNC_TIMEOUT);

                    await collectionB.findOne().remove();
                    await awaitCollectionsHaveEqualState(collectionA, collectionB, 'delete', LIVE_SYNC_TIMEOUT);

                    await collectionA.bulkInsert(
                        new Array(10)
                            .fill(0)
                            .map(() => schemaObjects.humanWithTimestampData({ name: 'insert-many' }))
                    );
                    await awaitCollectionsHaveEqualState(collectionA, collectionB, 'insert many', LIVE_SYNC_TIMEOUT);

                    await Promise.all([
                        collectionA.insert(schemaObjects.humanWithTimestampData({ name: 'insert-parallel-A' })),
                        collectionB.insert(schemaObjects.humanWithTimestampData({ name: 'insert-parallel-B' }))
                    ]);
                    await awaitCollectionsHaveEqualState(collectionA, collectionB, 'insert parallel', LIVE_SYNC_TIMEOUT);

                    await collectionA.database.close();
                    await collectionB.database.close();
                });
                it('pause() should close the signaling state and start() should open a new one', async () => {
                    const collectionA = await humansCollection.createHumanWithTimestamp(0, 'aa' + randomToken(10), false);
                    const replicationState = await sync(collectionA, options, signalingOptions);
                    const first = ensureNotFalsy(replicationState.signalingState);
                    assert.strictEqual(first.closed, false);
                    await replicationState.pause();
                    assert.strictEqual(first.closed, true);
                    await replicationState.start();
                    const second = ensureNotFalsy(replicationState.signalingState);
                    assert.ok(first !== second);
                    assert.strictEqual(second.closed, false);
                    await replicationState.cancel();
                    assert.strictEqual(second.closed, true);
                    await collectionA.database.close();
                });
            });
        });
    });
});
