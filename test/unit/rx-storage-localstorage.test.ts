import assert from 'assert';
import config from './config.ts';
import {
    createRxDatabase,
    randomToken,
    addRxPlugin
} from '../../plugins/core/index.mjs';
import {
    getRxStorageLocalstorage,
    getLocalStorageMock
} from '../../plugins/storage-localstorage/index.mjs';
import { wrappedValidateAjvStorage } from '../../plugins/validate-ajv/index.mjs';
import { RxDBAttachmentsPlugin } from '../../plugins/attachments/index.mjs';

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
});
