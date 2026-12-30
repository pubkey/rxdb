/**
 * Uses the dexie storage with a patched Promise.prototype.then().
 * This is run in a separate node-process via plugin.test.ts
 * because Dexie.js checks the Promise only once on import.
 */

import assert from 'assert';

/**
 * exit with non-zero on unhandledRejection
 */
process.on('unhandledRejection', function (err) {
    console.log('dexie-patched-promise.node.ts: unhandledRejection');
    console.error(err);
    process.exit(1);
});

type DocType = {
    id: string;
    age: number;
};

const run = async function () {
    const nativeThen = Promise.prototype.then;
    Promise.prototype.then = function (this: any, onFulfilled: any, onRejected: any) {
        return nativeThen.call(this, onFulfilled, onRejected);
    } as any;

    // must be imported after the Promise was patched
    const { Dexie } = await import('dexie');
    const { indexedDB, IDBKeyRange } = await import('fake-indexeddb');
    const {
        createBlob,
        createRxDatabase,
        addRxPlugin,
        randomToken
    } = await import('../../plugins/core/index.mjs');
    const { getRxStorageDexie } = await import('../../plugins/storage-dexie/index.mjs');
    const { RxDBAttachmentsPlugin } = await import('../../plugins/attachments/index.mjs');
    addRxPlugin(RxDBAttachmentsPlugin);

    // ensure that Dexie.js is affected by the patch
    const plainDexie = new Dexie(randomToken(10), { indexedDB, IDBKeyRange });
    plainDexie.version(1).stores({ docs: 'id' });
    await assert.rejects(
        () => plainDexie.transaction('rw', plainDexie.table('docs'), async () => {
            await Promise.resolve();
            await plainDexie.table('docs').put({ id: 'alice' });
        }),
        { name: 'PrematureCommitError' }
    );
    plainDexie.close();

    // the premium hint would be written to stderr
    console.warn = () => { };

    const db = await createRxDatabase({
        name: randomToken(10),
        storage: getRxStorageDexie({ indexedDB, IDBKeyRange })
    });
    await db.addCollections({
        humans: {
            schema: {
                version: 0,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    },
                    age: {
                        type: 'number',
                        minimum: 0,
                        maximum: 150,
                        multipleOf: 1
                    }
                },
                required: ['id', 'age'],
                indexes: ['age'],
                attachments: {}
            }
        }
    });
    const collection = db.humans;

    // bulkWrite()
    const insertResult = await collection.bulkInsert([
        { id: 'alice', age: 20 },
        { id: 'bob', age: 30 },
        { id: 'carol', age: 40 }
    ]);
    assert.deepStrictEqual(insertResult.error, []);
    const conflictResult = await collection.bulkInsert([{ id: 'alice', age: 21 }]);
    assert.strictEqual(conflictResult.error.length, 1);

    // query()
    const foundDocs = await collection.find({
        selector: { age: { $gt: 25 } },
        sort: [{ age: 'desc' }]
    }).exec();
    assert.deepStrictEqual(foundDocs.map((d: DocType) => d.id), ['carol', 'bob']);

    // count()
    assert.strictEqual(
        await collection.count({ selector: { age: { $gt: 25 } } }).exec(),
        2
    );

    // getAttachmentData()
    const alice = await collection.findOne('alice').exec(true);
    await alice.putAttachment({
        id: 'note.txt',
        data: createBlob('foobar', 'text/plain'),
        type: 'text/plain'
    });
    const attachment = alice.getLatest().getAttachment('note.txt');
    assert.ok(attachment);
    assert.strictEqual(await attachment.getStringData(), 'foobar');
    await attachment.remove();

    // findDocumentsById() and cleanup()
    const storageInstance = collection.storageInstance;
    await collection.findOne('bob').remove();
    assert.strictEqual((await storageInstance.findDocumentsById(['alice', 'bob'], false)).length, 1);
    assert.strictEqual((await storageInstance.findDocumentsById(['alice', 'bob'], true)).length, 2);
    await new Promise(res => setTimeout(res, 10));
    await storageInstance.cleanup(0);
    assert.strictEqual((await storageInstance.findDocumentsById(['alice', 'bob'], true)).length, 1);

    await db.remove();
};

run();
