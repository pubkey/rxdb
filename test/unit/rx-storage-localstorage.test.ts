import assert from 'assert';
import config from './config.ts';
import {
    createRxDatabase,
    randomToken,
    addRxPlugin,
    fillWithDefaultSettings,
    now,
    createRevision,
    EventBulk
} from '../../plugins/core/index.mjs';
import {
    getRxStorageLocalstorage,
    getLocalStorageMock
} from '../../plugins/storage-localstorage/index.mjs';
import { wrappedValidateAjvStorage } from '../../plugins/validate-ajv/index.mjs';
import { RxDBAttachmentsPlugin } from '../../plugins/attachments/index.mjs';
import { waitUntil } from 'async-test-util';

addRxPlugin(RxDBAttachmentsPlugin);

/**
 * Tests specific to the localstorage storage where the behavior
 * cannot be observed through the generic rx-storage-implementations
 * test suite.
 */
describe('rx-storage-localstorage.test.ts', () => {
    if (config.storage.name !== 'localstorage') {
        return;
    }
    it('remove() must delete all localStorage keys for the database, including attachments', async () => {
        const mock = getLocalStorageMock();
        const storage = wrappedValidateAjvStorage({
            storage: getRxStorageLocalstorage({ localStorage: mock })
        });
        const dbName = randomToken(10);
        const db = await createRxDatabase({
            name: dbName,
            storage,
            eventReduce: false
        });

        const cols = await db.addCollections({
            docs: {
                schema: {
                    version: 0,
                    primaryKey: 'id',
                    type: 'object',
                    properties: {
                        id: { type: 'string', maxLength: 100 },
                        name: { type: 'string', maxLength: 100 }
                    },
                    required: ['id', 'name'],
                    attachments: {}
                }
            }
        });

        const doc = await cols.docs.insert({ id: 'att-test', name: 'Test' });
        await doc.putAttachment({
            id: 'myfile.txt',
            data: new Blob(['hello attachment'], { type: 'text/plain' }),
            type: 'text/plain'
        });

        function getDbKeys(): string[] {
            const keys: string[] = [];
            for (let i = 0; i < mock.length; i++) {
                const key = mock.key(i);
                if (key && key.includes(dbName)) {
                    keys.push(key);
                }
            }
            return keys;
        }

        const keysBefore = getDbKeys();
        assert.ok(
            keysBefore.some(k => k.includes('attachment')),
            'should have attachment keys before remove'
        );

        await db.remove();

        const keysAfter = getDbKeys();
        assert.strictEqual(
            keysAfter.length,
            0,
            'remove() must clean up all keys, but found leaked: ' + keysAfter.join(', ')
        );
    });
    it('changeStream() of another instance with the localStorage mock must emit each event bulk only once', async () => {
        const storage = getRxStorageLocalstorage({ localStorage: getLocalStorageMock() });
        const databaseName = randomToken(10);
        const schema = fillWithDefaultSettings({
            version: 0,
            primaryKey: 'id',
            type: 'object',
            properties: {
                id: { type: 'string', maxLength: 100 },
                name: { type: 'string' }
            },
            required: ['id', 'name']
        });
        const createInstance = () => storage.createStorageInstance<{ id: string; name: string; }>({
            databaseInstanceToken: randomToken(10),
            databaseName,
            collectionName: 'todos',
            schema,
            options: {},
            multiInstance: true,
            devMode: true
        });
        const writer = await createInstance();
        const reader = await createInstance();

        const writerBulks: EventBulk<any, any>[] = [];
        const readerBulks: EventBulk<any, any>[] = [];
        const writerSub = writer.changeStream().subscribe(bulk => writerBulks.push(bulk));
        const readerSub = reader.changeStream().subscribe(bulk => readerBulks.push(bulk));

        await writer.bulkWrite([{
            document: {
                id: 'todo1',
                name: 'Learn RxDB',
                _attachments: {},
                _deleted: false,
                _meta: { lwt: now() },
                _rev: createRevision(randomToken(10))
            }
        }], 'test');

        await waitUntil(() => readerBulks.length >= 1);
        await new Promise(res => setTimeout(res, 100));
        assert.strictEqual(writerBulks.length, 1);
        assert.deepStrictEqual(
            readerBulks.map(bulk => bulk.id),
            [writerBulks[0].id]
        );

        writerSub.unsubscribe();
        readerSub.unsubscribe();
        await writer.close();
        await reader.close();
    });
});
