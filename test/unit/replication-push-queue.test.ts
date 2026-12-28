/**
 * Pushes where the master has stored the write but its answer never reached the client.
 * Closing and reopening the database in between must lead
 * to the same result as keeping it open.
 */
import assert from 'assert';
import { wait, waitUntil } from 'async-test-util';
import config from './config.ts';
import {
    addRxPlugin,
    blobToString,
    createBlob,
    createRxDatabase,
    randomToken,
    PUSH_QUEUE_ITEM_ID,
    PUSH_QUEUE_ROWS_KEY
} from '../../plugins/core/index.mjs';
import type {
    RxCollection,
    RxDatabase,
    RxJsonSchema,
    RxStorage
} from '../../plugins/core/index.mjs';
import { isDeno } from '../../plugins/test-utils/index.mjs';
import { replicateRxCollection } from '../../plugins/replication/index.mjs';
import type { RxReplicationState } from '../../plugins/replication/index.mjs';
import { RxDBAttachmentsPlugin } from '../../plugins/attachments/index.mjs';
import { RxDBMigrationSchemaPlugin } from '../../plugins/migration-schema/index.mjs';
import { wrappedKeyEncryptionCryptoJsStorage } from '../../plugins/encryption-crypto-js/index.mjs';

type NoteDocType = { id: string; text: string; };

const DOC_ID = 'note1';
const PASSWORD = 'myLongAndStupidPassword';

function getSchema(options: Partial<RxJsonSchema<NoteDocType>> = {}): RxJsonSchema<NoteDocType> {
    return Object.assign({
        version: 0,
        primaryKey: 'id',
        type: 'object',
        properties: {
            id: { type: 'string', maxLength: 100 },
            text: { type: 'string' }
        },
        required: ['id', 'text']
    }, options) as any;
}

/**
 * A client together with a minimal master
 * that stores the full states of a single document.
 */
class TestClient {
    public readonly name = randomToken(10);
    public master: any = { id: DOC_ID, text: 'original', _deleted: false };
    public masterVersion = 1;
    public pushes: string[] = [];
    public resolveInputs: string[] = [];
    public offline = false;
    /**
     * What happens to the next push: Its answer gets lost after the master
     * has stored it, or the request never reaches the master.
     */
    public failNextPush: 'answer-lost' | 'request-lost' | false = false;
    public goOfflineAfterFail = false;
    public schema: RxJsonSchema<NoteDocType> = getSchema();
    public migrationStrategies: any = {};
    public password?: string;
    public database: RxDatabase = undefined as any;
    public replication: RxReplicationState<NoteDocType, number> = undefined as any;

    constructor(public readonly storage: RxStorage<any, any> = config.storage.getStorage()) { }

    get collection(): RxCollection<NoteDocType> {
        return this.database.notes as any;
    }

    async open() {
        this.database = await createRxDatabase({
            name: this.name,
            storage: this.storage,
            password: this.password,
            multiInstance: false
        });
        await this.database.addCollections({
            notes: {
                schema: this.schema,
                migrationStrategies: this.migrationStrategies,
                conflictHandler: {
                    isEqual: (a: any, b: any) => this.toComparable(a) === this.toComparable(b),
                    resolve: (input: any) => {
                        this.resolveInputs.push(input.newDocumentState.text + '|' + input.realMasterState.text);
                        return input.realMasterState;
                    }
                }
            }
        });
    }

    toComparable(doc: any): string {
        const attachments = Object.entries(doc._attachments || {}).map(([id, a]: any) => [id, a.digest]).sort();
        return JSON.stringify([doc.text, !!doc._deleted, attachments]);
    }

    startReplication() {
        this.replication = replicateRxCollection<NoteDocType, number>({
            collection: this.collection,
            replicationIdentifier: 'push-queue-test',
            live: true,
            retryTime: 50,
            waitForLeadership: false,
            pull: {
                handler: (checkpoint) => {
                    if (this.offline) {
                        return Promise.reject(new Error('offline'));
                    }
                    return Promise.resolve({
                        documents: (checkpoint ?? 0) < this.masterVersion ? [Object.assign({}, this.master)] : [],
                        checkpoint: this.masterVersion
                    });
                }
            },
            push: {
                handler: (rows) => {
                    if (this.offline) {
                        return Promise.reject(new Error('offline'));
                    }
                    const row: any = rows[0];
                    const fail = this.failNextPush;
                    this.failNextPush = false;
                    if (fail && this.goOfflineAfterFail) {
                        this.offline = true;
                    }
                    if (fail === 'request-lost') {
                        return Promise.reject(new Error('request lost'));
                    }
                    const isConflict = this.toComparable(row.assumedMasterState) !== this.toComparable(this.master);
                    this.pushes.push(row.assumedMasterState.text + '->' + row.newDocumentState.text);
                    if (!isConflict) {
                        this.writeToMaster(row.newDocumentState);
                    }
                    if (fail) {
                        return Promise.reject(new Error('answer lost'));
                    }
                    return Promise.resolve(isConflict ? [Object.assign({}, this.master)] : []);
                }
            }
        });
    }

    writeToMaster(doc: any) {
        this.master = doc;
        this.masterVersion++;
    }

    async getText() {
        return (await this.collection.findOne(DOC_ID).exec(true)).text;
    }

    async edit(text: string) {
        const doc = await this.collection.findOne(DOC_ID).exec(true);
        await doc.incrementalPatch({ text });
    }

    /**
     * Runs the edits either while the replication retries the failed push,
     * or after the database was closed and opened again.
     */
    async failPush(
        fail: 'answer-lost' | 'request-lost',
        reopen: boolean,
        firstEdit: () => Promise<any>,
        beforeRetry: () => Promise<any>
    ) {
        this.failNextPush = fail;
        this.goOfflineAfterFail = true;
        await firstEdit();
        await waitUntil(() => this.offline);
        if (reopen) {
            await this.database.close();
            await this.open();
        }
        await beforeRetry();
        this.offline = false;
        if (reopen) {
            this.startReplication();
        }
        await this.awaitSettled();
    }

    async awaitSettled() {
        await this.replication.awaitInSync();
        this.replication.reSync();
        await wait(20);
        await this.replication.awaitInSync();
    }

    async getStoredQueueRows() {
        const metaInstance = this.replication.metaInstance as any;
        const docs = await metaInstance.findDocumentsById([PUSH_QUEUE_ITEM_ID + '|1'], false);
        return docs[0].docData[PUSH_QUEUE_ROWS_KEY];
    }
}

async function createClient(client = new TestClient()) {
    await client.open();
    client.startReplication();
    await client.replication.awaitInitialReplication();
    await client.replication.awaitInSync();
    return client;
}

describe('replication-push-queue.test.ts', () => {
    addRxPlugin(RxDBAttachmentsPlugin);
    addRxPlugin(RxDBMigrationSchemaPlugin);

    if (!config.storage.hasReplication || !config.storage.hasPersistence) {
        return;
    }

    [false, true].forEach(reopen => {
        describe(reopen ? 'database closed and reopened' : 'database kept open', () => {
            it('answer lost, no further edit: no conflict', async () => {
                const client = await createClient();
                await client.failPush('answer-lost', reopen, () => client.edit('first'), () => Promise.resolve());
                assert.strictEqual(await client.getText(), 'first');
                assert.strictEqual(client.master.text, 'first');
                assert.deepStrictEqual(client.pushes, ['original->first', 'original->first']);
                assert.deepStrictEqual(client.resolveInputs, []);
                assert.deepStrictEqual(await client.getStoredQueueRows(), []);
                await client.database.close();
            });
            it('answer lost, then a second edit: the second edit must not be lost', async () => {
                const client = await createClient();
                await client.failPush('answer-lost', reopen, () => client.edit('first'), () => client.edit('second'));
                assert.strictEqual(await client.getText(), 'second');
                assert.strictEqual(client.master.text, 'second');
                assert.deepStrictEqual(client.pushes, ['original->first', 'original->first', 'first->second']);
                assert.deepStrictEqual(client.resolveInputs, []);
                await client.database.close();
            });
            it('answer lost, then the edit is reverted: the revert must reach the master', async () => {
                const client = await createClient();
                await client.failPush('answer-lost', reopen, () => client.edit('first'), () => client.edit('original'));
                assert.strictEqual(await client.getText(), 'original');
                assert.strictEqual(client.master.text, 'original');
                assert.deepStrictEqual(client.pushes, ['original->first', 'original->first', 'first->original']);
                assert.deepStrictEqual(client.resolveInputs, []);
                await client.database.close();
            });
            it('request lost, then a second edit: both edits are pushed in order', async () => {
                const client = await createClient();
                await client.failPush('request-lost', reopen, () => client.edit('first'), () => client.edit('second'));
                assert.strictEqual(await client.getText(), 'second');
                assert.strictEqual(client.master.text, 'second');
                assert.deepStrictEqual(client.pushes, ['original->first', 'first->second']);
                assert.deepStrictEqual(client.resolveInputs, []);
                await client.database.close();
            });
            it('answer lost, then another client writes: resolve() runs once with the newest local state', async () => {
                const client = await createClient();
                await client.failPush('answer-lost', reopen, () => client.edit('first'), async () => {
                    client.writeToMaster({ id: DOC_ID, text: 'other-client', _deleted: false });
                    await client.edit('second');
                });
                assert.strictEqual(await client.getText(), 'other-client');
                assert.strictEqual(client.master.text, 'other-client');
                assert.deepStrictEqual(client.resolveInputs, ['second|other-client']);
                assert.deepStrictEqual(await client.getStoredQueueRows(), []);
                await client.database.close();
            });
        });
    });

    it('must resend the migrated states after a schema migration', async () => {
        const client = await createClient();
        client.failNextPush = 'answer-lost';
        client.goOfflineAfterFail = true;
        await client.edit('first');
        await waitUntil(() => client.offline);
        await client.database.close();

        client.schema = getSchema({ version: 1 });
        client.migrationStrategies = {
            1: (doc: any) => {
                doc.text = doc.text + '-v1';
                return doc;
            }
        };
        // the master was migrated in the same way
        client.master = Object.assign({}, client.master, { text: client.master.text + '-v1' });
        await client.open();
        await client.edit('second');
        client.offline = false;
        client.startReplication();
        await client.awaitSettled();

        assert.strictEqual(await client.getText(), 'second');
        assert.strictEqual(client.master.text, 'second');
        assert.deepStrictEqual(client.pushes, ['original->first', 'original-v1->first-v1', 'first-v1->second']);
        assert.deepStrictEqual(client.resolveInputs, []);
        await client.database.close();
    });

    // Blobs are broken in Deno with fake-indexeddb, see replication.test.ts
    const testAttachments = config.storage.hasAttachments && !(isDeno && config.storage.name === 'dexie');

    it('must resend a big batch after a restart without storing big queue documents', async () => {
        const name = randomToken(10);
        const master = new Map<string, any>();
        let loseAnswer = false;
        let offline = false;
        const open = async () => {
            const db = await createRxDatabase({ name, storage: config.storage.getStorage(), multiInstance: false });
            await db.addCollections({ notes: { schema: getSchema() } });
            return db;
        };
        const replicate = (db: RxDatabase) => replicateRxCollection<NoteDocType, number>({
            collection: db.notes as any,
            replicationIdentifier: 'push-queue-big-batch',
            live: true,
            retryTime: 50,
            waitForLeadership: false,
            push: {
                handler: (rows) => {
                    if (offline) {
                        return Promise.reject(new Error('offline'));
                    }
                    const conflicts: any[] = [];
                    rows.forEach(row => {
                        const current = master.get(row.newDocumentState.id);
                        if (current && current.text !== row.assumedMasterState?.text) {
                            conflicts.push(current);
                        } else {
                            master.set(row.newDocumentState.id, row.newDocumentState);
                        }
                    });
                    if (loseAnswer) {
                        offline = true;
                        return Promise.reject(new Error('answer lost'));
                    }
                    return Promise.resolve(conflicts);
                }
            }
        });
        let database = await open();
        let replication = replicate(database);
        await database.notes.insert({ id: 'big', text: '0' + 'x'.repeat(80 * 1000) });
        await replication.awaitInitialReplication();
        await replication.awaitInSync();

        loseAnswer = true;
        const big = await database.notes.findOne('big').exec(true);
        await Promise.all([
            big.patch({ text: '1' + 'x'.repeat(80 * 1000) }),
            database.notes.bulkInsert(new Array(30).fill(0).map((_, i) => ({ id: 'bulk-' + i, text: 'first' + 'x'.repeat(15000) })))
        ]);
        await waitUntil(() => offline);

        const queueIds = [PUSH_QUEUE_ITEM_ID].concat(new Array(40).fill(0).map((_, i) => 'q' + i.toString(36).padStart(3, '0')));
        const getQueueDocs = () => (replication.metaInstance as any).findDocumentsById(queueIds.map(id => id + '|1'), false);
        const queueDocs = await getQueueDocs();
        assert.ok(queueDocs.length > 1);
        queueDocs.forEach((doc: any) => assert.ok(JSON.stringify(doc).length < 90 * 1000));

        await database.close();
        database = await open();
        const ids = (await database.notes.find().exec()).map((doc: any) => doc.primary);
        for (const id of ids) {
            await (await database.notes.findOne(id).exec(true)).patch({ text: 'second' });
        }
        loseAnswer = false;
        offline = false;
        replication = replicate(database);
        await replication.awaitInitialReplication();
        await replication.awaitInSync();
        assert.strictEqual(master.size, 31);
        master.forEach(doc => assert.strictEqual(doc.text, 'second'));
        (await database.notes.find().exec()).forEach((doc: any) => assert.strictEqual(doc.text, 'second'));
        (await getQueueDocs()).forEach((doc: any) => assert.deepStrictEqual(doc.docData[PUSH_QUEUE_ROWS_KEY], []));
        await database.close();
    });

    it('must not store encrypted fields or attachments of the queue in plain text', async () => {
        const written: string[] = [];
        const baseStorage = config.storage.getStorage();
        const spyStorage: RxStorage<any, any> = Object.assign({}, baseStorage, {
            async createStorageInstance(params: any) {
                const instance = await baseStorage.createStorageInstance<any>(params);
                const bulkWrite = instance.bulkWrite.bind(instance);
                instance.bulkWrite = async (rows: any[], context: string) => {
                    for (const row of rows) {
                        written.push(JSON.stringify(row.document));
                        for (const attachment of Object.values(row.document._attachments) as any[]) {
                            if (attachment.data) {
                                written.push(await blobToString(attachment.data));
                            }
                        }
                    }
                    return bulkWrite(rows, context);
                };
                return instance;
            }
        });
        const client = new TestClient(wrappedKeyEncryptionCryptoJsStorage({ storage: spyStorage }));
        client.password = PASSWORD;
        client.schema = getSchema(Object.assign(
            { encrypted: ['text'] as any },
            testAttachments ? { attachments: { encrypted: true } } : {}
        ));
        await createClient(client);
        client.failNextPush = 'answer-lost';
        client.goOfflineAfterFail = true;
        await client.edit('secret-text');
        await waitUntil(() => client.offline);

        const queueRows = await client.getStoredQueueRows();
        assert.strictEqual(queueRows[0].newDocumentState.text, 'secret-text');
        if (testAttachments) {
            client.offline = false;
            await client.awaitSettled();
            client.failNextPush = 'answer-lost';
            const doc = await client.collection.findOne(DOC_ID).exec(true);
            await doc.putAttachment({ id: 'a.txt', data: createBlob('secret-attachment', 'text/plain'), type: 'text/plain' });
            await waitUntil(() => client.offline);
        }
        assert.ok(written.some(str => str.includes('"itemId":"' + PUSH_QUEUE_ITEM_ID + '"')));
        assert.ok(!written.some(str => str.includes('secret-')));

        client.offline = false;
        await client.awaitSettled();
        assert.strictEqual(client.master.text, 'secret-text');
        await client.database.close();
    });

    if (!testAttachments) {
        return;
    }
    [false, true].forEach(migrate => {
        it('must resend the attachments that were replaced locally after the push' + (migrate ? ' and a schema migration' : ''), async () => {
            const client = new TestClient();
            client.schema = getSchema({ attachments: {} });
            await createClient(client);
            const putAttachment = async (content: string) => {
                const doc = await client.collection.findOne(DOC_ID).exec(true);
                await doc.putAttachment({ id: 'a|b.txt', data: createBlob(content, 'text/plain'), type: 'text/plain' });
            };
            client.failNextPush = 'request-lost';
            client.goOfflineAfterFail = true;
            await putAttachment('first-content');
            await waitUntil(() => client.offline);
            await client.database.close();

            if (migrate) {
                client.schema = getSchema({ attachments: {}, version: 1 });
                client.migrationStrategies = { 1: (doc: any) => doc };
            }
            await client.open();
            await putAttachment('second-content');
            const receivedContents: string[] = [];
            const writeToMaster = client.writeToMaster.bind(client);
            const received: Promise<any>[] = [];
            client.writeToMaster = (doc: any) => {
                received.push(blobToString(doc._attachments['a|b.txt'].data).then(str => receivedContents.push(str)));
                writeToMaster(doc);
            };
            client.offline = false;
            client.startReplication();
            await client.awaitSettled();
            await Promise.all(received);

            assert.deepStrictEqual(receivedContents, ['first-content', 'second-content']);
            assert.deepStrictEqual(client.resolveInputs, []);
            const metaDoc = (await (client.replication.metaInstance as any).findDocumentsById([PUSH_QUEUE_ITEM_ID + '|1'], false))[0];
            assert.deepStrictEqual(Object.keys(metaDoc._attachments), []);
            await client.database.close();
        });
    });
});
