import assert from 'assert';
import config from './config.ts';
import AsyncTestUtil, { randomBoolean } from 'async-test-util';

import {
    schemaObjects,
    schemas,
    humansCollection,
    getPassword,
    isNode,
    isDeno,
    HumanDocumentType,
    getEncryptedStorage,
    randomStringWithSpecialChars,
    isBun
} from '../../plugins/test-utils/index.mjs';
import {
    clone,
    createRxDatabase,
    randomToken,
    RxDatabase,
    RxDocument,
    RxAttachment,
    RxJsonSchema,
    MigrationStrategies,
    WithAttachmentsData,
    RxCollection,
    ensureNotFalsy,
    RxStorageInstance,
    blobToBase64String,
    createBlobFromBase64,
    createBlob,
    blobToString,
    RxDocumentWriteData,
    addRxPlugin,
    randomOfArray,
    promiseWait
} from '../../plugins/core/index.mjs';
import {
    wrappedAttachmentsCompressionStorage,
    decompressBlob
} from '../../plugins/attachments-compression/index.mjs';
import { RxDBMigrationSchemaPlugin } from '../../plugins/migration-schema/index.mjs';
addRxPlugin(RxDBMigrationSchemaPlugin);
import { RxDBUpdatePlugin } from '../../plugins/update/index.mjs';
addRxPlugin(RxDBUpdatePlugin);


const STATIC_FILE_SERVER_URL = 'http://localhost:18001/';

describe('attachments.test.ts', () => {
    if (!config.storage.hasAttachments) {
        return;
    }

    // Deno's structuredClone() silently destroys Blob data, returning {}. https://github.com/denoland/deno/issues/12067#issuecomment-1975001079
    // fake-indexeddb (used by dexie in non-browser envs) relies on
    // structuredClone, so Blob attachment roundtrips are broken in Deno+dexie.
    // These tests pass fine on Node and Bun, which is sufficient coverage.
    if (isDeno && config.storage.name === 'dexie') {
        return;
    }

    async function createEncryptedAttachmentsCollection(
        size = 20,
        name = 'human',
        multiInstance = true
    ): Promise<RxCollection<HumanDocumentType, {}, {}>> {
        if (!name) {
            name = 'human';
        }
        const db = await createRxDatabase<{ [prop: string]: RxCollection<HumanDocumentType>; }>({
            name: randomToken(10),
            password: await getPassword(),
            storage: getEncryptedStorage(),
            multiInstance,
            eventReduce: true,
            ignoreDuplicate: true
        });

        const schemaJson = clone(schemas.human);
        schemaJson.attachments = {
            encrypted: true
        };

        const collections = await db.addCollections({
            [name]: {
                schema: schemaJson
            }
        });

        // insert data
        if (size > 0) {
            const docsData = new Array(size)
                .fill(0)
                .map(() => schemaObjects.humanData());
            await collections[name].bulkInsert(docsData);
        }

        return collections[name];
    }
    function renderImageBlob(imageBlob: Blob) {
        return new Promise<void>((res, rej) => {
            const objectUrl = URL.createObjectURL(imageBlob);
            const image = document.createElement('img');
            image.setAttribute('src', objectUrl);
            image.onerror = (err) => {
                rej(err);
            };
            image.onload = () => {
                res();
                image.remove();
            };
            document.body.appendChild(image);
        });
    }

    describe('base64 blob transformations', () => {
        it('should create the same base64 string in the browser as it did on node.js', async () => {
            if (isNode || isBun) {
                return;
            }
            const attachmentUrl = STATIC_FILE_SERVER_URL + 'files/no-sql.png';
            const base64StringNode = await fetch(STATIC_FILE_SERVER_URL + 'base64/no-sql.png').then(r => r.text());

            const fileSource = await fetch(attachmentUrl);
            const fileData = await fileSource.blob();
            const b64stringBrowser = await blobToBase64String(fileData);

            assert.strictEqual(
                b64stringBrowser,
                base64StringNode
            );
        });
        it('image attachment should be usable as img-element after base64<->Blob transformations', async function () {
            if (isNode || isDeno || isBun) {
                return;
            }
            const attachmentUrl = STATIC_FILE_SERVER_URL + 'files/no-sql.png';
            const fileSource = await fetch(attachmentUrl);
            const fileData = await fileSource.blob();
            await renderImageBlob(fileData);

            const b64string = await blobToBase64String(fileData);
            const blob = await createBlobFromBase64(
                b64string,
                'image/png'
            );
            await renderImageBlob(blob);
        });
    });

    describe('.putAttachment()', () => {
        it('should insert one attachment', async () => {
            const c = await humansCollection.createAttachments(1);
            const doc = await c.findOne().exec(true);
            const attachment = await doc.putAttachment({
                id: 'cat.txt',
                data: createBlob('meow', 'text/plain'),
                type: 'text/plain'
            });
            assert.ok(attachment);
            assert.strictEqual(attachment.id, 'cat.txt');
            assert.strictEqual(attachment.type, 'text/plain');
            c.database.close();
        });
        it('should not copy the attachments when an RxDocument instance is inserted into another collection', async () => {
            const c = await humansCollection.createAttachments(1);
            const other = await humansCollection.createAttachments(0);
            const doc = await c.findOne().exec(true);
            await doc.putAttachment({
                id: 'cat.txt',
                data: createBlob('meow', 'text/plain'),
                type: 'text/plain'
            });
            const withAttachment = doc.getLatest();
            assert.strictEqual(withAttachment.allAttachments().length, 1);

            const copy = await other.insert(withAttachment);
            assert.deepStrictEqual(copy.toJSON(), withAttachment.toJSON());
            assert.strictEqual(copy.allAttachments().length, 0);

            // upsert() into the own collection keeps the stored attachments
            const upserted = await c.upsert(withAttachment);
            assert.strictEqual(upserted.allAttachments().length, 1);

            c.database.close();
            other.database.close();
        });
        it('should store and return an empty attachment', async () => {
            const c = await humansCollection.createAttachments(1);
            const doc = await c.findOne().exec(true);

            const attachment = await doc.putAttachment({
                id: 'empty.txt',
                data: createBlob('', 'text/plain'),
                type: 'text/plain'
            });
            assert.strictEqual(attachment.id, 'empty.txt');
            assert.strictEqual(attachment.length, 0);
            assert.strictEqual(await attachment.getStringData(), '');

            const updated = await doc.getLatest().putAttachment({
                id: 'empty.txt',
                data: createBlob('meow', 'text/plain'),
                type: 'text/plain'
            });
            assert.strictEqual(await updated.getStringData(), 'meow');
            const emptyAgain = await doc.getLatest().putAttachment({
                id: 'empty.txt',
                data: createBlob('', 'text/plain'),
                type: 'text/plain'
            });
            assert.strictEqual(emptyAgain.length, 0);

            const found = ensureNotFalsy(doc.getLatest().getAttachment('empty.txt'));
            assert.strictEqual(found.type, 'text/plain');
            const blob = await found.getData();
            assert.strictEqual(blob.size, 0);
            assert.strictEqual(await found.getStringData(), '');

            await c.database.remove();
        });
        it('should insert two attachments', async () => {
            const c = await humansCollection.createAttachments(1);
            let doc = await c.findOne().exec(true);
            await doc.putAttachment({
                id: 'cat.txt',
                data: createBlob('meow', 'text/plain'),
                type: 'text/plain'
            });
            await doc.putAttachment({
                id: 'cat2.txt',
                data: createBlob('meowmeow', 'text/plain'),
                type: 'text/plain'
            });

            doc = await c.findOne().exec(true);
            const catAttachment = doc.getAttachment('cat.txt');
            const stringCat = await ensureNotFalsy(catAttachment).getStringData();
            assert.strictEqual(stringCat, 'meow');

            const cat2Attachment = doc.getAttachment('cat2.txt');
            const stringCat2 = await ensureNotFalsy(cat2Attachment).getStringData();
            assert.strictEqual(stringCat2, 'meowmeow');

            c.database.close();
        });
        it('should insert 4 attachments in parallel', async () => {
            const c = await humansCollection.createAttachments(1);
            const doc = await c.findOne().exec(true);
            const attachments = await Promise.all(
                new Array(4)
                    .fill(0)
                    .map(() => doc.putAttachment({
                        id: AsyncTestUtil.randomString(5) + '.txt',
                        data: createBlob('meow I am a kitty with a knife ' + AsyncTestUtil.randomString(5), 'text/plain'),
                        type: 'text/plain'
                    }))
            );
            assert.strictEqual(attachments.length, 4);
            assert.ok(attachments[1].id);
            c.database.close();
        });
        it('should insert an attachment with a big content', async () => {
            const c = await humansCollection.createAttachments(1);
            const doc = await c.findOne().exec(true);
            await doc.putAttachment({
                id: 'cat2.txt',
                data: createBlob([
                    AsyncTestUtil.randomString(100),
                    AsyncTestUtil.randomString(100),
                    AsyncTestUtil.randomString(100)
                ].join(' '), 'text/plain'), // use space here
                type: 'text/plain'
            });
            await c.database.close();
        });
    });
    describe('attachment ids that are names of Object.prototype members', () => {
        const ids = ['constructor', 'toString', 'hasOwnProperty', 'valueOf', '__proto__'];
        async function createTwoInstances() {
            const name = randomToken(10);
            type Collections = { humans: RxCollection<HumanDocumentType, {}, {}>; };
            const schemaJson: RxJsonSchema<HumanDocumentType> = clone(schemas.human);
            schemaJson.attachments = {};
            const dbs: RxDatabase<Collections>[] = [];
            const collections: RxCollection<HumanDocumentType, {}, {}>[] = [];
            for (let i = 0; i < 2; i++) {
                const db = await createRxDatabase<Collections>({
                    name,
                    storage: config.storage.getStorage(),
                    multiInstance: true,
                    ignoreDuplicate: true
                });
                const cols = await db.addCollections<Collections>({
                    humans: {
                        schema: schemaJson
                    }
                });
                dbs.push(db);
                collections.push(cols.humans);
            }
            return { dbs, collections };
        }
        it('should return null on a document without attachments', async () => {
            const c = await humansCollection.createAttachments(1);
            const doc = await c.findOne().exec(true);
            ids.forEach(id => assert.ok(doc.getAttachment(id) === null, id));
            assert.strictEqual(doc.allAttachments().length, 0);
            await c.database.close();
        });
        ids.forEach(id => {
            it('should store, read and remove the attachment with the id "' + id + '"', async () => {
                const c = await humansCollection.createAttachments(1);
                let doc = await c.findOne().exec(true);
                const putResult = await doc.putAttachment({
                    id,
                    data: createBlob('meow ' + id, 'text/plain'),
                    type: 'text/plain'
                });
                assert.strictEqual(putResult.id, id);
                assert.strictEqual(putResult.type, 'text/plain');
                assert.strictEqual(await putResult.getStringData(), 'meow ' + id);

                // reload via a second query
                doc = await c.findOne(doc.primary).exec(true);
                const attachment = ensureNotFalsy(doc.getAttachment(id), 'attachment missing ' + id);
                assert.strictEqual(attachment.id, id);
                assert.strictEqual(attachment.type, 'text/plain');
                assert.strictEqual(attachment.length, ('meow ' + id).length);
                assert.strictEqual(await attachment.getStringData(), 'meow ' + id);
                assert.deepStrictEqual(doc.allAttachments().map(a => a.id), [id]);
                ids
                    .filter(otherId => otherId !== id)
                    .forEach(otherId => assert.ok(doc.getAttachment(otherId) === null, otherId));

                // overwrite with other data
                await doc.putAttachment({
                    id,
                    data: createBlob('woof', 'text/plain'),
                    type: 'text/plain'
                });
                doc = await c.findOne(doc.primary).exec(true);
                assert.strictEqual(await ensureNotFalsy(doc.getAttachment(id)).getStringData(), 'woof');

                // an update of the document must keep the attachment
                await doc.incrementalPatch({ age: 7 });
                doc = await c.findOne(doc.primary).exec(true);
                assert.strictEqual(doc.age, 7);
                assert.strictEqual(await ensureNotFalsy(doc.getAttachment(id)).getStringData(), 'woof');

                await ensureNotFalsy(doc.getAttachment(id)).remove();
                doc = await c.findOne(doc.primary).exec(true);
                assert.ok(doc.getAttachment(id) === null, id);
                assert.strictEqual(doc.allAttachments().length, 0);

                await c.database.close();
            });
        });
        it('should store all of them on the same document and read them from another instance', async () => {
            if (!config.storage.hasMultiInstance) {
                return;
            }
            const { dbs, collections } = await createTwoInstances();
            const docData = schemaObjects.humanData();
            await collections[0].insert(docData);
            const doc = await collections[0].findOne(docData.passportId).exec(true);
            const half = Math.ceil(ids.length / 2);
            await doc.putAttachments(
                ids.slice(0, half).map(id => ({
                    id,
                    data: createBlob('meow ' + id, 'text/plain'),
                    type: 'text/plain'
                }))
            );
            for (const id of ids.slice(half)) {
                await doc.getLatest().putAttachmentBase64({
                    id,
                    length: ('meow ' + id).length,
                    data: await blobToBase64String(createBlob('meow ' + id, 'text/plain')),
                    type: 'text/plain'
                });
            }
            assert.deepStrictEqual(
                doc.getLatest().allAttachments().map(a => a.id).sort(),
                ids.slice(0).sort()
            );

            await AsyncTestUtil.waitUntil(async () => {
                const otherDoc = await collections[1].findOne(docData.passportId).exec(true);
                return otherDoc.allAttachments().length === ids.length;
            });
            const doc2 = await collections[1].findOne(docData.passportId).exec(true);
            for (const id of ids) {
                const attachment = ensureNotFalsy(doc2.getAttachment(id), 'attachment missing ' + id);
                assert.strictEqual(attachment.type, 'text/plain');
                assert.strictEqual(await attachment.getStringData(), 'meow ' + id);
            }

            // removing one must keep the others
            await ensureNotFalsy(doc2.getAttachment('toString')).remove();
            await ensureNotFalsy(doc2.getLatest().getAttachment('__proto__')).remove();
            const remaining = ids.filter(id => id !== 'toString' && id !== '__proto__');
            assert.deepStrictEqual(
                doc2.getLatest().allAttachments().map(a => a.id).sort(),
                remaining.slice(0).sort()
            );
            for (const id of remaining) {
                assert.strictEqual(
                    await ensureNotFalsy(doc2.getLatest().getAttachment(id)).getStringData(),
                    'meow ' + id
                );
            }

            await Promise.all(dbs.map(db => db.close()));
        });
    });
    describe('.getAttachment()', () => {
        it('should get the attachment', async () => {
            const c = await humansCollection.createAttachments(1);
            let doc = await c.findOne().exec(true);
            await doc.putAttachment({
                id: 'cat.txt',
                data: createBlob('meow I am a kitty with a knife', 'text/plain'),
                type: 'text/plain'
            });
            doc = await c.findOne().exec(true);
            const attachment: any = doc.getAttachment('cat.txt');
            assert.ok(attachment);
            await c.database.close();
        });
        it('should find the attachment after another doc-update', async () => {
            const c = await humansCollection.createAttachments(1);
            let doc = await c.findOne().exec(true);
            await doc.putAttachment({
                id: 'cat.txt',
                data: createBlob('meow I am a kitty with a knife', 'text/plain'),
                type: 'text/plain'
            });

            doc = await doc.incrementalPatch({
                age: 7
            });

            const attachment: any = doc.getAttachment('cat.txt');
            assert.ok(attachment);
            assert.strictEqual(attachment.type, 'text/plain');
            await c.database.close();
        });
        it('should find the attachment after database is re-created', async () => {
            if (!config.storage.hasPersistence) {
                return;
            }
            const name = randomToken(10);
            const db = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                multiInstance: false,
                ignoreDuplicate: true
            });
            const schemaJson = AsyncTestUtil.clone(schemas.human);
            schemaJson.attachments = {};
            const collections = await db.addCollections({
                humans: {
                    schema: schemaJson
                }
            });
            await collections.humans.insert(schemaObjects.humanData());
            const doc = await collections.humans.findOne().exec(true);
            const docAge = doc.age;
            await doc.putAttachment({
                id: 'cat.txt',
                data: createBlob('meow I am a kitty with a knife', 'text/plain'),
                type: 'text/plain'
            });
            await db.close();
            const db2 = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                multiInstance: false,
                ignoreDuplicate: true
            });
            const cols2 = await db2.addCollections({
                humans: {
                    schema: schemaJson
                }
            });
            const c2 = cols2.humans;
            const doc2 = await c2.findOne().exec();
            assert.strictEqual(docAge, doc2.age);
            const attachment = doc2.getAttachment('cat.txt');
            assert.ok(attachment);
            assert.strictEqual(attachment.type, 'text/plain');
            c2.database.remove();
        });
        it('should remove all attachments when a document gets deleted', async () => {
            const c = await humansCollection.createAttachments(1);
            let doc = await c.findOne().exec(true);
            const attachmentId = 'cat.txt';
            const attachment = await doc.putAttachment({
                id: attachmentId,
                data: createBlob('meow I am a kitty with a knife', 'text/plain'),
                type: 'text/plain'
            });
            await c.storageInstance.getAttachmentData(doc.primary, attachmentId, attachment.digest);

            doc = await c.findOne().exec(true);
            await doc.remove();
            let hasThrown = false;
            try {
                await c.storageInstance.getAttachmentData(doc.primary, attachmentId, attachment.digest);
            } catch (err) {
                hasThrown = true;
            }
            assert.ok(hasThrown);

            c.database.remove();
        });
    });
    describe('atomicity', () => {
        it('write and read many attachments in parallel', async () => {
            const c = await humansCollection.createAttachments(1);
            const doc = await c.findOne().exec(true);

            let x = 10;
            const attachmentIds: string[] = [];
            const promises: Promise<any>[] = [];
            while (x > 0) {
                x--;
                /**
                 * The first operation is always an add,
                 * otherwise the reads would wait forever when
                 * randomBoolean() never returns true.
                 */
                if (x === 9 || randomBoolean()) {
                    // add
                    const id = randomStringWithSpecialChars(10, 14) + '-att';
                    promises.push(
                        doc.putAttachment({
                            id,
                            data: createBlob(randomStringWithSpecialChars(10, 14), 'text/plain'),
                            type: 'text/plain'
                        }).then((attachment) => {
                            attachment.getStringData();
                            attachmentIds.push(id);
                        })
                    );
                } else {
                    // read
                    promises.push(
                        (async () => {
                            while (true) {
                                const id = randomOfArray(attachmentIds);
                                if (!id) {
                                    await promiseWait(10);
                                } else {
                                    const attachment = doc.getLatest().getAttachment(id);
                                    await ensureNotFalsy(attachment, 'missing attachment ' + id).getData();
                                    break;
                                }
                            }
                        })()
                    );
                }
            }

            await Promise.all(promises);
            await c.database.close();
        });
    });
    describe('RxAttachment.getData()', () => {
        it('should get the data', async () => {
            const c = await humansCollection.createAttachments(1);
            let doc = await c.findOne().exec(true);
            const dat = AsyncTestUtil.randomString(100) + ' ' + AsyncTestUtil.randomString(100);
            await doc.putAttachment({
                id: 'cat.txt',
                data: createBlob(dat, 'text/plain'),
                type: 'text/plain'
            });
            doc = await c.findOne().exec(true);
            const attachment: any = doc.getAttachment('cat.txt');
            const data = await attachment.getData();
            const dataString = await blobToString(data);
            assert.strictEqual(dataString, dat);
            c.database.remove();
        });
        it('should settle when it is called after the database was closed', async () => {
            const c = await humansCollection.createAttachments(1);
            let doc = await c.findOne().exec(true);
            await doc.putAttachment({
                id: 'cat.txt',
                data: createBlob('meow', 'text/plain'),
                type: 'text/plain'
            });
            doc = await c.findOne().exec(true);
            const attachment = ensureNotFalsy(doc.getAttachment('cat.txt'));
            await c.database.close();

            let timeout: ReturnType<typeof setTimeout> | undefined;
            const settled = await Promise.race([
                attachment.getData().then(() => true, () => true),
                new Promise<boolean>(res => {
                    timeout = setTimeout(() => res(false), 2000);
                })
            ]);
            clearTimeout(timeout);
            assert.strictEqual(settled, true, 'getData() must settle');
        });
    });
    describe('RxAttachment.getStringData()', () => {
        it('should get the data as string', async () => {
            const c = await humansCollection.createAttachments(1);
            let doc = await c.findOne().exec(true);
            const dat = AsyncTestUtil.randomString(100) + ' ' + AsyncTestUtil.randomString(100);
            await doc.putAttachment({
                id: 'cat.txt',
                data: createBlob(dat, 'text/plain'),
                type: 'text/plain'
            });
            doc = await c.findOne().exec(true);
            const attachment: any = doc.getAttachment('cat.txt');
            const data = await attachment.getStringData();
            assert.strictEqual(data, dat);
            c.database.remove();
        });
    });
    describe('RxAttachment.remove()', () => {
        it('should remove the attachment', async () => {
            const c = await humansCollection.createAttachments(1);
            let doc = await c.findOne().exec(true);
            await doc.putAttachment({
                id: 'cat.txt',
                data: createBlob('meow I am a kitty with a knife', 'text/plain'),
                type: 'text/plain'
            });
            doc = await c.findOne().exec(true);
            const attachment: any = doc.getAttachment('cat.txt');
            assert.ok(attachment);

            await attachment.remove();

            // ensure it does not exist
            doc = await c.findOne().exec(true);
            const shouldBeNull = doc.getAttachment('cat.txt');
            assert.strictEqual(null, shouldBeNull);

            c.database.remove();
        });
        it('should resolve putAttachment() when a later write of the same batch removes the attachment', async () => {
            const c = await humansCollection.createAttachments(1);
            let doc = await c.findOne().exec(true);
            await doc.putAttachment({
                id: 'cat.txt',
                data: createBlob('meow', 'text/plain'),
                type: 'text/plain'
            });
            doc = doc.getLatest();
            const attachment = ensureNotFalsy(doc.getAttachment('cat.txt'));

            /**
             * The slow modifier keeps the write queue busy
             * so that the following two writes run in the same batch.
             */
            const slowWrite = doc.incrementalModify(async (docData) => {
                await promiseWait(100);
                return docData;
            });
            const newData = createBlob('meow I am a kitty with a knife', 'text/jpeg');
            const putPromise = doc.putAttachment({
                id: 'cat.txt',
                data: newData,
                type: 'text/jpeg'
            });
            await promiseWait(20);
            const removePromise = attachment.remove();

            await slowWrite;
            const putResult = await putPromise;
            await removePromise;

            assert.strictEqual(putResult.id, 'cat.txt');
            assert.strictEqual(putResult.type, 'text/jpeg');
            assert.strictEqual(putResult.length, newData.size);
            assert.strictEqual(putResult.digest, await c.database.hashFunction(newData));
            assert.strictEqual(putResult.doc.getAttachment('cat.txt'), null);

            doc = await c.findOne().exec(true);
            assert.strictEqual(doc.getAttachment('cat.txt'), null);

            c.database.remove();
        });
    });
    describe('.allAttachments()', () => {
        it('should find all attachments', async () => {
            const c = await humansCollection.createAttachments(1);
            let doc = await c.findOne().exec(true);
            await Promise.all(
                new Array(10)
                    .fill(0)
                    .map(() => doc.putAttachment({
                        id: AsyncTestUtil.randomString(5) + '.txt',
                        data: createBlob('meow I am a kitty with a knife ' + AsyncTestUtil.randomString(500), 'text/plain'),
                        type: 'text/plain'
                    }))
            );
            doc = await c.findOne().exec(true);
            const attachments = doc.allAttachments();
            assert.strictEqual(attachments.length, 10);
            c.database.close();
        });
        it('should lazy-load the data for the attachment', async () => {
            const c = await humansCollection.createAttachments(1);
            let doc = await c.findOne().exec(true);
            await doc.putAttachment({
                id: 'janosch.txt',
                data: createBlob('foo bar', 'text/plain'),
                type: 'text/plain'
            });
            doc = await c.findOne().exec(true);
            const attachments = doc.allAttachments();
            const attachment = attachments[0];
            const data = await attachment.getData();
            const dataString = await blobToString(data);
            assert.deepStrictEqual(dataString, 'foo bar');
            c.database.close();
        });
    });
    describe('plain base64 operations', () => {
        describe('.putAttachmentBase64()', () => {
            it('should be possible to write attachment as plain base64 string and read it again', async () => {
                const c = await humansCollection.createAttachments(1);
                const doc = await c.findOne().exec(true);

                const text = 'meowä😎';
                const blob = createBlob(text, 'text/plain');
                const dataString = await blobToBase64String(blob);
                const attachment = await doc.putAttachmentBase64({
                    id: 'cat.txt',
                    length: 4,
                    data: dataString,
                    type: 'text/plain'
                });
                assert.ok(attachment);
                assert.strictEqual(attachment.id, 'cat.txt');
                assert.strictEqual(attachment.type, 'text/plain');

                // ensure reading the data again has the same result
                const dataAfter = await attachment.getDataBase64();
                const blobAfter = await createBlobFromBase64(
                    dataAfter,
                    'text/plain'
                );
                const dataStringAfter = await blobToString(blobAfter);
                assert.deepStrictEqual(dataStringAfter, text);


                await c.database.close();
            });
            it('should store the decoded base64 data when the type contains a comma or a hash', async () => {
                const c = await humansCollection.createAttachments(1);
                const doc = await c.findOne().exec(true);
                const dataString = await blobToBase64String(createBlob('hello', 'text/plain'));

                const types = [
                    'multipart/mixed; boundary="a,b"',
                    'application/x#y'
                ];
                for (const [index, type] of types.entries()) {
                    const attachment = await doc.getLatest().putAttachmentBase64({
                        id: 'file' + index,
                        length: 5,
                        data: dataString,
                        type
                    });
                    assert.strictEqual(attachment.type, type);
                    assert.strictEqual(attachment.length, 5);
                    assert.strictEqual(await attachment.getStringData(), 'hello');
                    assert.strictEqual(await attachment.getDataBase64(), dataString);
                }

                await c.database.close();
            });
        });
    });
    describe('schema', () => {
        it('should throw when attachments not defined in the schema', async () => {
            const c = await humansCollection.create(1);
            const doc: any = await c.findOne().exec();
            await AsyncTestUtil.assertThrows(
                () => doc.putAttachment({
                    id: AsyncTestUtil.randomString(5) + '.txt',
                    data: createBlob('meow I am a kitty with a knife ', 'text/plain'),
                    type: 'text/plain'
                }),
                'RxError',
                'schema'
            );
            c.database.close();
        });
    });
    describe('encryption', () => {
        it('should store the data encrypted', async () => {
            const c = await createEncryptedAttachmentsCollection(1);
            const doc = await c.findOne().exec(true);
            const insertData = 'foo bar aaa';
            const attachment = await doc.putAttachment({
                id: 'cat.txt',
                data: createBlob(insertData, 'text/plain'),
                type: 'text/plain'
            });


            /**
             * The data stored in the storage must be encrypted.
             * Encryption plugins can store the ciphertext as binary
             * which is not valid base64, so the raw stored data is compared.
             */
            const lowLevelStorage: RxStorageInstance<HumanDocumentType, any, any> = (doc.collection.storageInstance.originalStorageInstance as any).originalStorageInstance;
            const encryptedData = await lowLevelStorage.getAttachmentData(doc.primary, 'cat.txt', attachment.digest);
            const storedString = await blobToString(encryptedData);
            assert.ok(!storedString.includes(insertData));

            // getting the data again must be decrypted
            const data = await attachment.getStringData();
            assert.strictEqual(data, insertData);
            c.database.close();
        });
        it('should re-insert a removed document with an encrypted inline attachment', async () => {
            const c = await createEncryptedAttachmentsCollection(0);
            const docData = schemaObjects.humanData();
            const doc = await c.insert(docData);
            await doc.remove();

            const insertData = 'foo bar aaa';
            await c.insert({
                ...docData,
                _attachments: [{
                    id: 'cat.txt',
                    type: 'text/plain',
                    data: createBlob(insertData, 'text/plain')
                }]
            });

            const reInserted = await c.findOne(docData.passportId).exec(true);
            const attachment = ensureNotFalsy(reInserted.getAttachment('cat.txt'));
            const data = await attachment.getStringData();
            assert.strictEqual(data, insertData);
            c.database.close();
        });
        it('should be able to render an encrypted stored image attachment', async () => {
            if (isNode || isDeno || isBun) {
                return;
            }
            const c = await createEncryptedAttachmentsCollection(1);


            const attachmentUrl = STATIC_FILE_SERVER_URL + 'files/no-sql.png';
            const fileSource = await fetch(attachmentUrl);
            const fileData = await fileSource.blob();

            const doc = await c.findOne().exec(true);
            await doc.putAttachment({
                data: fileData,
                id: 'image',
                type: 'image/png'
            });

            const attachment = ensureNotFalsy(doc.getLatest().getAttachment('image'));
            const refetchedBlob = await attachment.getData();

            await renderImageBlob(refetchedBlob as Blob);

            c.database.close();
        });
    });
    describe('.allAttachments$', () => {
        it('should emit on subscription', async () => {
            const c = await createEncryptedAttachmentsCollection(1);
            const doc = await c.findOne().exec(true);
            await doc.putAttachment({
                id: 'cat.txt',
                data: createBlob('foo bar', 'text/plain'),
                type: 'text/plain'
            });

            const emitted: any[] = [];
            const sub = doc.allAttachments$
                .subscribe((attachments: any[]) => emitted.push(attachments));
            await AsyncTestUtil.waitUntil(() => emitted.length === 1);

            assert.strictEqual(emitted[0].length, 1);
            assert.ok(emitted[0][0].doc);

            sub.unsubscribe();
            await c.database.close();
        });
        it('should have the latest document reference on emitted attachments', async () => {
            const c = await createEncryptedAttachmentsCollection(1);
            const doc = await c.findOne().exec(true);

            // Add first attachment
            await doc.putAttachment({
                id: 'a1.txt',
                data: createBlob('data1', 'text/plain'),
                type: 'text/plain'
            });

            // Subscribe to allAttachments$ on the current doc
            const emitted: any[] = [];
            const sub = doc.allAttachments$
                .subscribe((attachments: any[]) => emitted.push(attachments));

            // Wait for the first emission (should have 1 attachment)
            await AsyncTestUtil.waitUntil(() => emitted.length >= 1);
            assert.strictEqual(emitted[emitted.length - 1].length, 1);

            // Add a second attachment
            const latestDoc = doc.getLatest();
            await latestDoc.putAttachment({
                id: 'a2.txt',
                data: createBlob('data2', 'text/plain'),
                type: 'text/plain'
            });

            // Wait for the emission with 2 attachments
            await AsyncTestUtil.waitUntil(() => {
                return emitted.length >= 2 && emitted[emitted.length - 1].length === 2;
            });
            const latestEmission = emitted[emitted.length - 1];
            assert.strictEqual(latestEmission.length, 2);

            // The attachment's doc reference should be the latest version
            // which knows about both attachments
            for (const attachment of latestEmission) {
                const attachmentsFromDoc = attachment.doc.allAttachments();
                assert.strictEqual(
                    attachmentsFromDoc.length,
                    2,
                    'attachment.doc should reference the latest document version with all attachments, ' +
                    'but got ' + attachmentsFromDoc.length + ' attachments'
                );
            }

            sub.unsubscribe();
            await c.database.close();
        });
        it('should only emit when the set of attachments actually changes', async () => {
            const c = await humansCollection.createAttachments(1);
            let doc = await c.findOne().exec(true);
            await doc.putAttachment({
                id: 'a.txt',
                data: createBlob('hello', 'text/plain'),
                type: 'text/plain'
            });
            doc = doc.getLatest();

            const emitted: RxDocument[] = [];
            const sub = doc.allAttachments$
                .subscribe((attachments: any[]) => emitted.push(attachments as any));

            // Wait for the initial emission (1 attachment)
            await AsyncTestUtil.waitUntil(() => emitted.length === 1);
            assert.strictEqual((emitted[0] as any).length, 1);

            // Update the document's non-attachment fields multiple times.
            // Attachments do not change during these writes.
            doc = await doc.getLatest().incrementalPatch({ age: 10 });
            doc = await doc.getLatest().incrementalPatch({ age: 20 });
            doc = await doc.getLatest().incrementalPatch({ age: 30 });

            // Give any pending emissions time to propagate.
            await promiseWait(200);

            assert.strictEqual(
                emitted.length,
                1,
                'allAttachments$ should not emit when attachments are unchanged, but emitted ' +
                emitted.length + ' times'
            );

            // Now actually change the attachments and verify we DO get an emission.
            await doc.getLatest().putAttachment({
                id: 'b.txt',
                data: createBlob('world', 'text/plain'),
                type: 'text/plain'
            });

            await AsyncTestUtil.waitUntil(() => emitted.length === 2);
            assert.strictEqual((emitted[1] as any).length, 2);

            sub.unsubscribe();
            await c.database.close();
        });
        it('should emit when an existing attachment is replaced with other content', async () => {
            const c = await humansCollection.createAttachments(1);
            let doc = await c.findOne().exec(true);
            const firstAttachment = await doc.putAttachment({
                id: 'a.txt',
                data: createBlob('hello', 'text/plain'),
                type: 'text/plain'
            });
            doc = doc.getLatest();

            const emitted: RxAttachment<HumanDocumentType>[][] = [];
            const sub = doc.allAttachments$
                .subscribe(attachments => emitted.push(attachments));
            await AsyncTestUtil.waitUntil(() => emitted.length === 1);
            assert.strictEqual(emitted[0].length, 1);
            assert.strictEqual(emitted[0][0].digest, firstAttachment.digest);

            const replacedAttachment = await doc.getLatest().putAttachment({
                id: 'a.txt',
                data: createBlob('other content with another length', 'text/plain'),
                type: 'text/plain'
            });
            assert.notStrictEqual(replacedAttachment.digest, firstAttachment.digest);

            await AsyncTestUtil.waitUntil(() => emitted.length === 2);
            assert.strictEqual(emitted[1].length, 1);
            const emittedAttachment = emitted[1][0];
            assert.strictEqual(emittedAttachment.id, 'a.txt');
            assert.strictEqual(emittedAttachment.digest, replacedAttachment.digest);
            assert.strictEqual(emittedAttachment.length, replacedAttachment.length);
            assert.strictEqual(
                await emittedAttachment.getStringData(),
                'other content with another length'
            );

            // an unrelated field update must still not emit
            await doc.getLatest().incrementalPatch({ age: 10 });
            await promiseWait(200);
            assert.strictEqual(emitted.length, 2);

            sub.unsubscribe();
            await c.database.close();
        });
    });
    describe('multiInstance', () => {
        if (!config.storage.hasMultiInstance) {
            return;
        }
        it('should emit on other instance', async () => {
            const name = randomToken(10);
            type Collections = { humans: RxCollection<HumanDocumentType, {}, {}>; };
            type Document = RxDocument<HumanDocumentType>;
            const db = await createRxDatabase<Collections>({
                name,
                storage: config.storage.getStorage(),
                multiInstance: true,
                ignoreDuplicate: true
            });
            const schemaJson: RxJsonSchema<HumanDocumentType> = AsyncTestUtil.clone(schemas.human);
            schemaJson.attachments = {};


            const c = await db.addCollections<Collections>({
                humans: {
                    schema: schemaJson
                }
            });

            const db2 = await createRxDatabase<Collections>({
                name,
                storage: config.storage.getStorage(),
                multiInstance: true,
                ignoreDuplicate: true
            });
            const c2 = await db2.addCollections<Collections>({
                humans: {
                    schema: schemaJson
                }
            });

            await c.humans.insert(schemaObjects.humanData());
            const doc: Document = await c.humans.findOne().exec(true);
            const doc2: Document = await c2.humans.findOne().exec(true);
            assert.strictEqual(doc.age, doc2.age);

            const doc2Streamed: any[] = [];
            const sub = doc2.allAttachments$
                .subscribe(atc => {
                    doc2Streamed.push(atc);
                });

            const putAttachment = await doc.putAttachment({
                id: 'cat.txt',
                data: createBlob('meow I am a kitty', 'text/plain'),
                type: 'text/plain'
            });

            await AsyncTestUtil.waitUntil(() => {
                return doc2Streamed.length === 2;
            }, 10 * 1000, 100);
            const attachment = doc2Streamed[1][0];
            const data = await attachment.getStringData();
            assert.strictEqual(data, 'meow I am a kitty');

            // remove again
            await putAttachment.remove();

            await AsyncTestUtil.waitUntil(
                () => doc2Streamed.length === 3
            );

            assert.strictEqual(doc2Streamed[2].length, 0);
            sub.unsubscribe();
            db.close();
            await db2.close();
        });
    });
    describe('migration', () => {
        if (
            !config.storage.hasPersistence ||
            !config.storage.hasReplication
        ) {
            return;
        }
        it('should keep the attachments during migration', async () => {
            const dbName = randomToken(10);
            type DocData = {
                id: string;
            };
            const schema0: RxJsonSchema<DocData> = {
                version: 0,
                type: 'object',
                primaryKey: 'id',
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    }
                },
                attachments: {},
                required: ['id']
            };
            const schema1: RxJsonSchema<DocData> = clone(schema0);
            schema1.version = 1;

            const db = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });
            const col = await db.addCollections({
                heroes: {
                    schema: schema0
                }
            });
            const doc: RxDocument<DocData> = await col.heroes.insert({
                id: 'alice'
            });
            await doc.putAttachment({
                id: 'foobar',
                data: createBlob('barfoo', 'text/plain'),
                type: 'text/plain'
            });
            await db.close();

            const db2 = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });

            const migrationStrategies: MigrationStrategies = {
                1: (oldDoc: WithAttachmentsData<DocData>) => {
                    const attachmentData = oldDoc._attachments;
                    assert.ok(attachmentData);
                    return oldDoc;
                }
            };

            const col2 = await db2.addCollections({
                heroes: {
                    schema: schema1,
                    migrationStrategies
                }
            });

            const doc2: RxDocument<DocData> = await col2.heroes.findOne().exec();

            assert.strictEqual(doc2.allAttachments().length, 1);
            const firstAttachment = doc2.allAttachments()[0];
            const data = await firstAttachment.getStringData();
            assert.strictEqual(data, 'barfoo');

            db2.close();
        });
        it('should delete the attachment during migration', async () => {
            const dbName = randomToken(10);
            type DocData = {
                id: string;
            };
            const schema0: RxJsonSchema<DocData> = {
                version: 0,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    }
                },
                attachments: {},
                required: ['id']
            };
            const schema1: RxJsonSchema<DocData> = clone(schema0);
            schema1.version = 1;

            const db = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });
            const col = await db.addCollections({
                heroes: {
                    schema: schema0
                }
            });
            const doc: RxDocument<DocData> = await col.heroes.insert({
                id: 'alice'
            });
            await doc.putAttachment({
                id: 'foobar',
                data: createBlob('barfoo', 'text/plain'),
                type: 'text/plain'
            });
            await db.close();

            const db2 = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });
            const migrationStrategies: MigrationStrategies = {
                1: (oldDoc: WithAttachmentsData<DocData>) => {
                    oldDoc._attachments = {};
                    return oldDoc;
                }
            };
            const col2 = await db2.addCollections({
                heroes: {
                    schema: schema1,
                    migrationStrategies
                }
            });
            const doc2: RxDocument<DocData> = await col2.heroes.findOne().exec();
            assert.strictEqual(doc2.allAttachments().length, 0);

            db2.close();
        });
        it('should be able to change the attachment data during migration', async () => {
            const dbName = randomToken(10);
            type DocData = {
                id: string;
            };
            const schema0: RxJsonSchema<DocData> = {
                version: 0,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    }
                },
                attachments: {},
                required: ['id']
            };
            const schema1: RxJsonSchema<DocData> = clone(schema0);
            schema1.version = 1;

            const db = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });
            const col = await db.addCollections({
                heroes: {
                    schema: schema0
                }
            });
            const doc: RxDocument<DocData> = await col.heroes.insert({
                id: 'alice'
            });
            await doc.putAttachment({
                id: 'foobar',
                data: createBlob('barfoo1', 'text/plain'),
                type: 'text/plain'
            });
            await db.close();

            const db2 = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });
            const migrationStrategies: MigrationStrategies = {
                1: async (oldDoc: RxDocumentWriteData<DocData>) => {
                    if (!oldDoc._attachments) {
                        throw new Error('oldDoc._attachments missing');
                    }
                    const myAttachment = oldDoc._attachments.foobar;
                    const blob = await createBlob(
                        'barfoo2',
                        myAttachment.type
                    );
                    (myAttachment as any).data = blob;

                    oldDoc._attachments = {
                        foobar: myAttachment
                    };
                    return oldDoc;
                }
            };
            const col2 = await db2.addCollections({
                heroes: {
                    schema: schema1,
                    migrationStrategies
                }
            });

            const doc2: RxDocument<DocData> = await col2.heroes.findOne().exec();
            assert.strictEqual(doc2.allAttachments().length, 1);
            const firstAttachment = doc2.allAttachments()[0];
            const data = await firstAttachment.getStringData();
            assert.strictEqual(data, 'barfoo2');


            db2.close();
        });
        it('should store the data of a later write after the attachment data was changed during migration', async () => {
            const dbName = randomToken(10);
            type DocData = {
                id: string;
            };
            const schema0: RxJsonSchema<DocData> = {
                version: 0,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    }
                },
                attachments: {},
                required: ['id']
            };
            const schema1: RxJsonSchema<DocData> = clone(schema0);
            schema1.version = 1;

            const db = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });
            const col = await db.addCollections({
                heroes: {
                    schema: schema0
                }
            });
            const doc: RxDocument<DocData> = await col.heroes.insert({
                id: 'alice'
            });
            await doc.putAttachment({
                id: 'foobar',
                data: createBlob('barfoo1', 'text/plain'),
                type: 'text/plain'
            });
            await db.close();

            const db2 = await createRxDatabase({
                name: dbName,
                storage: config.storage.getStorage(),
            });
            const migrationStrategies: MigrationStrategies = {
                1: async (oldDoc: RxDocumentWriteData<DocData>) => {
                    const attachments = ensureNotFalsy(oldDoc._attachments);
                    attachments.foobar = {
                        ...attachments.foobar,
                        data: await createBlob('barfoo2', attachments.foobar.type)
                    };
                    return oldDoc;
                }
            };
            const col2 = await db2.addCollections({
                heroes: {
                    schema: schema1,
                    migrationStrategies
                }
            });

            const doc2: RxDocument<DocData> = await col2.heroes.findOne().exec(true);
            assert.strictEqual(await ensureNotFalsy(doc2.getAttachment('foobar')).getStringData(), 'barfoo2');

            await doc2.putAttachment({
                id: 'foobar',
                data: createBlob('barfoo1', 'text/plain'),
                type: 'text/plain'
            });
            const doc3: RxDocument<DocData> = await col2.heroes.findOne().exec(true);
            assert.strictEqual(await ensureNotFalsy(doc3.getAttachment('foobar')).getStringData(), 'barfoo1');

            await db2.close();
        });
    });
    describe('orm', () => {
        it('should be able to call the defined function', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                multiInstance: false,
                ignoreDuplicate: true
            });
            const schemaJson = AsyncTestUtil.clone(schemas.human);
            schemaJson.attachments = {};
            const c = await db.addCollections({
                humans: {
                    schema: schemaJson,
                    attachments: {
                        foobar() {
                            return 'foobar ' + this.type;
                        }
                    }
                }
            });
            await c.humans.insert(schemaObjects.humanData());
            const doc = await c.humans.findOne().exec();
            const attachment = await doc.putAttachment({
                id: 'cat.txt',
                data: createBlob('meow I am a kitty', 'text/plain'),
                type: 'text/plain'
            });

            assert.strictEqual(attachment.foobar(), 'foobar text/plain');
            db.close();
        });
    });
    describe('encryption + compression combined', () => {
        if (!config.storage.hasAttachments) {
            return;
        }
        it('should roundtrip compressible attachment through encryption and compression', async () => {

            const db = await createRxDatabase({
                name: randomToken(10),
                password: await getPassword(),
                storage: wrappedAttachmentsCompressionStorage({
                    storage: getEncryptedStorage()
                }),
                multiInstance: false,
                eventReduce: true,
                ignoreDuplicate: true
            });

            const schemaJson = clone(schemas.human);
            schemaJson.attachments = {
                encrypted: true,
                compression: 'gzip'
            };

            const collections = await db.addCollections({
                human: { schema: schemaJson }
            });
            const c = collections.human;

            const docsData = [schemaObjects.humanData()];
            await c.bulkInsert(docsData);
            const doc = await c.findOne().exec(true);

            // Store text attachment (compressible + encrypted)
            const textData = 'encrypted and compressed data '.repeat(20);
            const originalBlob = createBlob(textData, 'text/plain');
            const attachment = await doc.putAttachment({
                id: 'secret.txt',
                data: originalBlob,
                type: 'text/plain'
            });
            assert.ok(attachment);

            // Walk the storage chain to access intermediate layers
            const storageChain: any[] = [];
            let current: any = doc.collection.storageInstance;
            while (current) {
                storageChain.push(current);
                current = current.originalStorageInstance;
            }
            const baseStorage = storageChain[storageChain.length - 1];
            const encryptionWrapper = storageChain[storageChain.length - 2];

            // 1. Raw data from base storage should not be plaintext (encrypted)
            const rawData: Blob = await baseStorage.getAttachmentData(doc.primary, 'secret.txt', attachment.digest);
            const rawString = await blobToString(rawData);
            assert.notStrictEqual(rawString, textData, 'raw stored data should not be plaintext (encrypted)');

            // 2. Data from encryption layer is decrypted but still compressed
            const decryptedCompressedData: Blob = await encryptionWrapper.getAttachmentData(doc.primary, 'secret.txt', attachment.digest);

            // Compressed size should be strictly smaller than original text
            assert.ok(
                decryptedCompressedData.size < originalBlob.size,
                'compressed data (' + decryptedCompressedData.size + ') should be smaller than original (' + originalBlob.size + ')'
            );

            // 3. Manually decompress to verify it matches original
            const manuallyDecompressed = await decompressBlob('gzip', decryptedCompressedData);
            const manuallyDecompressedString = await blobToString(manuallyDecompressed);
            assert.strictEqual(manuallyDecompressedString, textData, 'manually decompressed data should match original');

            // 4. Full API roundtrip should return original
            const retrieved = await attachment.getData();
            const retrievedString = await blobToString(retrieved);
            assert.strictEqual(retrievedString, textData);

            db.close();
        });
        it('should roundtrip non-compressible attachment through encryption and compression', async () => {

            const db = await createRxDatabase({
                name: randomToken(10),
                password: await getPassword(),
                storage: wrappedAttachmentsCompressionStorage({
                    storage: getEncryptedStorage()
                }),
                multiInstance: false,
                eventReduce: true,
                ignoreDuplicate: true
            });

            const schemaJson = clone(schemas.human);
            schemaJson.attachments = {
                encrypted: true,
                compression: 'gzip'
            };

            const collections = await db.addCollections({
                human: { schema: schemaJson }
            });
            const c = collections.human;

            await c.bulkInsert([schemaObjects.humanData()]);
            const doc = await c.findOne().exec(true);

            // Store binary attachment (non-compressible type)
            const binaryData = new Uint8Array(150);
            for (let i = 0; i < binaryData.length; i++) {
                binaryData[i] = i % 256;
            }
            const jpegBlob = new Blob([binaryData], { type: 'image/jpeg' });

            const attachment = await doc.putAttachment({
                id: 'photo.jpg',
                data: jpegBlob,
                type: 'image/jpeg'
            });
            assert.ok(attachment);

            // Walk the storage chain
            const storageChain: any[] = [];
            let current: any = doc.collection.storageInstance;
            while (current) {
                storageChain.push(current);
                current = current.originalStorageInstance;
            }
            const baseStorage = storageChain[storageChain.length - 1];
            const encryptionWrapper = storageChain[storageChain.length - 2];

            // 1. Raw data from base storage should differ from original (encrypted)
            const rawData: Blob = await baseStorage.getAttachmentData(doc.primary, 'photo.jpg', attachment.digest);
            const rawBytes = new Uint8Array(await rawData.arrayBuffer());
            let isDifferent = rawBytes.length !== binaryData.length;
            if (!isDifferent) {
                for (let i = 0; i < binaryData.length; i++) {
                    if (rawBytes[i] !== binaryData[i]) {
                        isDifferent = true;
                        break;
                    }
                }
            }
            assert.ok(isDifferent, 'raw stored data should differ from original (encrypted)');

            // 2. Data from encryption layer: decrypted, NOT compressed (non-compressible type)
            const decryptedData: Blob = await encryptionWrapper.getAttachmentData(doc.primary, 'photo.jpg', attachment.digest);

            // Non-compressible: stored size should equal original (no compression, no marker)
            assert.strictEqual(
                decryptedData.size,
                binaryData.length,
                'decrypted non-compressed data (' + decryptedData.size + ') should equal original (' + binaryData.length + ')'
            );

            // 3. Full API roundtrip should return original binary data
            const retrieved = await attachment.getData();
            const retrievedBytes = new Uint8Array(await retrieved.arrayBuffer());
            assert.strictEqual(retrievedBytes.length, binaryData.length);
            for (let i = 0; i < binaryData.length; i++) {
                assert.strictEqual(retrievedBytes[i], binaryData[i]);
            }

            db.close();
        });
        it('should read the attachment when the encryption is wrapped around the compression', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                password: await getPassword(),
                storage: getEncryptedStorage(
                    wrappedAttachmentsCompressionStorage({
                        storage: config.storage.getStorage()
                    })
                ),
                multiInstance: false,
                eventReduce: true,
                ignoreDuplicate: true
            });

            const schemaJson = clone(schemas.human);
            schemaJson.attachments = {
                encrypted: true,
                compression: 'gzip'
            };

            const collections = await db.addCollections({
                human: { schema: schemaJson }
            });
            const c = collections.human;

            await c.bulkInsert([schemaObjects.humanData()]);
            const doc = await c.findOne().exec(true);

            const textData = 'encrypted and compressed data '.repeat(20);
            const attachment = await doc.putAttachment({
                id: 'secret.txt',
                data: createBlob(textData, 'text/plain'),
                type: 'text/plain'
            });
            assert.strictEqual(await attachment.getStringData(), textData);

            // a write to the document must not break the attachment
            const patchedDoc = await doc.getLatest().incrementalPatch({ firstName: 'foobar' });
            assert.strictEqual(
                await ensureNotFalsy(patchedDoc.getAttachment('secret.txt')).getStringData(),
                textData
            );

            // read the document from the storage
            const queriedDoc = await c.findOne().exec(true);
            assert.strictEqual(
                await ensureNotFalsy(queriedDoc.getAttachment('secret.txt')).getStringData(),
                textData
            );

            // non-compressible types must work too
            const binaryData = new Uint8Array([1, 2, 3, 255, 254]);
            const binaryAttachment = await queriedDoc.putAttachment({
                id: 'photo.jpg',
                data: new Blob([binaryData], { type: 'image/jpeg' }),
                type: 'image/jpeg'
            });
            const retrievedBytes = new Uint8Array(await (await binaryAttachment.getData()).arrayBuffer());
            assert.deepStrictEqual(Array.from(retrievedBytes), Array.from(binaryData));

            db.close();
        });
    });
    describe('inline attachments on insert/upsert', () => {
        it('insert with inline attachments computes digest and length', async () => {
            const col = await humansCollection.createAttachments(0);
            const testBlob = createBlob('hello inline', 'text/plain');
            const docData = schemaObjects.humanData();
            (docData as any)._attachments = [
                {
                    id: 'inline.txt',
                    type: 'text/plain',
                    data: testBlob
                }
            ];
            const doc = await col.insert(docData);
            const attachment = doc.getAttachment('inline.txt');
            assert.ok(attachment);
            assert.strictEqual(attachment.type, 'text/plain');
            assert.strictEqual(attachment.length, testBlob.size);
            assert.ok(attachment.digest.length > 0);

            const retrievedData = await attachment.getData();
            const text = await blobToString(retrievedData);
            assert.strictEqual(text, 'hello inline');
            col.database.close();
        });
        it('insert of a deleted document must store the data of an attachment that the deleted document had', async () => {
            const col = await humansCollection.createAttachments(0);
            const docData = schemaObjects.humanData();
            const getInsertData = () => ({
                ...clone(docData),
                _attachments: [
                    {
                        id: 'inline.txt',
                        type: 'text/plain',
                        data: createBlob('hello inline', 'text/plain')
                    }
                ]
            });
            const doc = await col.insert(getInsertData());
            await doc.remove();

            const reInserted = await col.insert(getInsertData());
            const attachment = ensureNotFalsy(reInserted.getAttachment('inline.txt'));
            const text = await blobToString(await attachment.getData());
            assert.strictEqual(text, 'hello inline');

            const docFromQuery = await col.findOne(docData.passportId).exec(true);
            const textAfterQuery = await ensureNotFalsy(docFromQuery.getAttachment('inline.txt')).getStringData();
            assert.strictEqual(textAfterQuery, 'hello inline');
            col.database.close();
        });
        it('bulkInsert with inline attachments', async () => {
            const col = await humansCollection.createAttachments(0);
            const doc1Data = schemaObjects.humanData();
            (doc1Data as any)._attachments = [
                {
                    id: 'file1.txt',
                    type: 'text/plain',
                    data: createBlob('doc1 content', 'text/plain')
                }
            ];
            const doc2Data = schemaObjects.humanData();
            (doc2Data as any)._attachments = [
                {
                    id: 'file2.txt',
                    type: 'text/plain',
                    data: createBlob('doc2 content', 'text/plain')
                }
            ];

            const result = await col.bulkInsert([doc1Data, doc2Data]);
            assert.strictEqual(result.success.length, 2);

            for (const doc of result.success) {
                const attachments = doc.allAttachments();
                assert.strictEqual(attachments.length, 1);
                const att = attachments[0];
                assert.ok(att.digest.length > 0);
                const data = await att.getData();
                const text = await blobToString(data);
                assert.ok(text.includes('content'));
            }
            col.database.close();
        });
        it('bulkInsert with inline attachments must not freeze the Blob of the caller', async () => {
            const col = await humansCollection.createAttachments(0);
            const testBlob = createBlob('hello inline', 'text/plain');
            const docData = schemaObjects.humanData();
            (docData as any)._attachments = [
                {
                    id: 'inline.txt',
                    type: 'text/plain',
                    data: testBlob
                }
            ];
            await col.bulkInsert([docData]);

            assert.strictEqual(Object.isFrozen(testBlob), false);
            assert.strictEqual(await blobToString(testBlob), 'hello inline');
            await col.database.close();
        });
        it('upsert with inline attachments on new document', async () => {
            const col = await humansCollection.createAttachments(0);
            const docData = schemaObjects.humanData();
            (docData as any)._attachments = [
                {
                    id: 'upsert.txt',
                    type: 'text/plain',
                    data: createBlob('upsert content', 'text/plain')
                }
            ];
            const doc = await col.upsert(docData);
            const attachment = doc.getAttachment('upsert.txt');
            assert.ok(attachment);
            const text = await blobToString(await attachment.getData());
            assert.strictEqual(text, 'upsert content');
            col.database.close();
        });
        it('upsert with inline attachments on existing document preserves and merges', async () => {
            const col = await humansCollection.createAttachments(0);
            // Insert first with an attachment
            const docData = schemaObjects.humanData();
            (docData as any)._attachments = [
                {
                    id: 'first.txt',
                    type: 'text/plain',
                    data: createBlob('first attachment', 'text/plain')
                }
            ];
            await col.insert(docData);

            // Upsert same primary with a different attachment
            const upsertData = Object.assign({}, docData);
            (upsertData as any)._attachments = [
                {
                    id: 'second.txt',
                    type: 'text/plain',
                    data: createBlob('second attachment', 'text/plain')
                }
            ];
            upsertData.age = 99;
            const upsertedDoc = await col.upsert(upsertData);
            assert.strictEqual(upsertedDoc.age, 99);

            // Both attachments should exist
            const allAtts = upsertedDoc.allAttachments();
            assert.strictEqual(allAtts.length, 2);
            const names = allAtts.map((a: any) => a.id).sort();
            assert.deepStrictEqual(names, ['first.txt', 'second.txt']);
            col.database.close();
        });
        it('incrementalUpsert with inline attachments preserves existing', async () => {
            const col = await humansCollection.createAttachments(0);
            // Insert first with an attachment
            const docData = schemaObjects.humanData();
            (docData as any)._attachments = [
                {
                    id: 'original.txt',
                    type: 'text/plain',
                    data: createBlob('original content', 'text/plain')
                }
            ];
            await col.insert(docData);

            // incrementalUpsert same primary with a new attachment
            const upsertData = Object.assign({}, docData);
            (upsertData as any)._attachments = [
                {
                    id: 'added.txt',
                    type: 'text/plain',
                    data: createBlob('added content', 'text/plain')
                }
            ];
            upsertData.age = 77;
            const doc = await col.incrementalUpsert(upsertData);
            assert.strictEqual(doc.age, 77);

            // Both attachments should exist
            const allAtts = doc.allAttachments();
            assert.strictEqual(allAtts.length, 2);
            const names = allAtts.map((a: any) => a.id).sort();
            assert.deepStrictEqual(names, ['added.txt', 'original.txt']);
            col.database.close();
        });
        it('upsert with deleteExistingAttachments removes unlisted attachments', async () => {
            const col = await humansCollection.createAttachments(0);
            // Insert with two attachments
            const docData = schemaObjects.humanData();
            (docData as any)._attachments = [
                {
                    id: 'keep.txt',
                    type: 'text/plain',
                    data: createBlob('keep this', 'text/plain')
                },
                {
                    id: 'remove.txt',
                    type: 'text/plain',
                    data: createBlob('remove this', 'text/plain')
                }
            ];
            await col.insert(docData);

            // Upsert with only one attachment and deleteExistingAttachments=true
            const upsertData = Object.assign({}, docData);
            (upsertData as any)._attachments = [
                {
                    id: 'keep.txt',
                    type: 'text/plain',
                    data: createBlob('keep this updated', 'text/plain')
                }
            ];
            upsertData.age = 50;
            const doc = await col.upsert(upsertData, { deleteExistingAttachments: true });
            assert.strictEqual(doc.age, 50);

            // Only 'keep.txt' should exist
            const allAtts = doc.allAttachments();
            assert.strictEqual(allAtts.length, 1);
            assert.strictEqual(allAtts[0].id, 'keep.txt');
            col.database.close();
        });
        it('insert with inline attachments of a document that was removed before', async () => {
            const col = await humansCollection.createAttachments(0);
            const docData = schemaObjects.humanData('reinserted');
            const doc = await col.insert(docData);
            await doc.remove();

            await col.insert({
                ...docData,
                _attachments: [
                    {
                        id: 'inline.txt',
                        type: 'text/plain',
                        data: createBlob('reinserted content', 'text/plain')
                    }
                ]
            });

            const found = await col.findOne('reinserted').exec(true);
            const attachment = ensureNotFalsy(found.getAttachment('inline.txt'));
            const text = await blobToString(await attachment.getData());
            assert.strictEqual(text, 'reinserted content');
            await col.database.close();
        });
        it('incrementalUpsert() of a removed document must not keep the attachments of the removed document', async () => {
            const col = await humansCollection.createAttachments(0);
            const docData = schemaObjects.humanData('reupserted');
            const doc = await col.insert(docData);
            await doc.putAttachment({
                id: 'removed.txt',
                type: 'text/plain',
                data: createBlob('removed content', 'text/plain')
            });
            await doc.getLatest().remove();

            const upserted = await col.incrementalUpsert(docData);
            assert.deepStrictEqual(upserted.allAttachments().map(a => a.id), []);
            assert.strictEqual(upserted.getAttachment('removed.txt'), null);

            const found = await col.findOne('reupserted').exec(true);
            assert.deepStrictEqual(found.allAttachments().map(a => a.id), []);
            await col.database.close();
        });
    });
    describe('issues', () => {
        it('#455 attachments not working', async () => {
            const myschema = {
                version: 0,
                primaryKey: 'name',
                type: 'object',
                properties: {
                    name: {
                        type: 'string',
                        maxLength: 100
                    },
                },
                attachments: {
                    encrypted: false,
                },
            };
            const myDB = await createRxDatabase({
                name: 'mylocaldb' + randomToken(10),
                storage: config.storage.getStorage(),
                multiInstance: true
            });
            const myCollections = await myDB.addCollections({
                mycollection: {
                    schema: myschema
                }
            });
            const myCollection = myCollections.mycollection;
            await myCollection.insert({
                name: 'mydoc'
            });
            const doc = await myCollection.findOne('mydoc').exec();
            await doc.putAttachment({
                id: 'sampledata',
                data: createBlob('foo bar', 'text/plain'),
                type: 'application/octet-stream'
            });

            const doc2 = await myCollection.findOne('mydoc').exec();
            const attachment2 = doc2.getAttachment('sampledata');
            const data = await attachment2.getStringData();
            assert.strictEqual(data, 'foo bar');
            await myDB.close();
        });
        it('calling allAttachments() fails when document has none', async () => {
            const name = randomToken(10);
            const db = await createRxDatabase({
                name,
                storage: config.storage.getStorage(),
                multiInstance: false,
                ignoreDuplicate: true
            });
            const schemaJson = AsyncTestUtil.clone(schemas.human);
            schemaJson.attachments = {};
            const c = await db.addCollections({
                humans: {
                    schema: schemaJson
                }
            });
            await c.humans.insert(schemaObjects.humanData());
            const doc = await c.humans.findOne().exec();

            const attachments = await doc.allAttachments();
            assert.strictEqual(attachments.length, 0);

            db.close();
        });
        it('#4107 reproduce 412 error', async () => {
            const attName = 'red_dot_1px_image';
            const redDotBase64 =
                'data:image/bmp;base64,Qk06AAAAAAAAADYAAAAoAAAAAQAAAAEAAAABABgAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAJBztAA==';
            const convertBase64ToBlob = (base64Image: string) => {
                const parts = base64Image.split(';base64,');
                const imageType = parts[0].split(':')[1];
                const decodedData = atob(parts[1]);
                const uInt8Array = new Uint8Array(decodedData.length);
                for (let i = 0; i < decodedData.length; ++i) {
                    uInt8Array[i] = decodedData.charCodeAt(i);
                }
                return new Blob([uInt8Array], { type: imageType });
            };

            const mySchema = {
                version: 0,
                primaryKey: 'passportId',
                type: 'object',
                properties: {
                    passportId: {
                        type: 'string',
                        maxLength: 100,
                    },
                    firstName: {
                        type: 'string',
                    },
                    lastName: {
                        type: 'string',
                    },
                    age: {
                        type: 'integer',
                        minimum: 0,
                        maximum: 150,
                    },
                },
                attachments: {
                    encrypted: false,
                },
            };

            // generate a random database-name
            const name = randomToken(10);

            // create an encrypted storage
            const encryptedStorage = getEncryptedStorage();

            // create a database
            const db = await createRxDatabase({
                name,
                storage: encryptedStorage,
                password: await getPassword(),
                eventReduce: false,
                multiInstance: true,
                ignoreDuplicate: true
            });

            // create a collection
            const collections = await db.addCollections({
                mycollection: {
                    schema: mySchema,
                },
            });

            // insert a document
            await collections.mycollection.insert({
                passportId: 'foobar',
                firstName: 'Bob',
                lastName: 'Kelso',
                age: 56,
            });

            // find the document in the other tab
            let myDocument = await db.mycollection.findOne().exec(true);

            /*
             * assert things,
             * here your tests should fail to show that there is a bug
             */
            assert.strictEqual(myDocument.age, 56);

            // generate blob for attachment
            const blob = convertBase64ToBlob(redDotBase64);

            // put blob as attachment in storage
            const attachment = await myDocument.putAttachment({
                id: attName,
                data: blob,
                type: blob.type,
            });
            assert.ok(attachment);
            myDocument = await db.mycollection.findOne().exec(true);

            // trying update document later and getting Error "A pre-existing attachment stub wasn't found" because digest mismatch
            myDocument = await myDocument.update({
                $set: {
                    age: 60,
                },
            });

            assert.strictEqual(myDocument.age, 60);

            db.close();
        });
    });
    describe('MIME type preservation', () => {
        it('getData() should return a Blob with the correct MIME type', async () => {
            const c = await humansCollection.createAttachments(1);
            const doc = await c.findOne().exec(true);
            await doc.putAttachment({
                id: 'test.txt',
                data: createBlob('hello', 'text/plain'),
                type: 'text/plain'
            });
            const latestDoc = await c.findOne().exec(true);
            const attachment = latestDoc.getAttachment('test.txt');
            const blob = await ensureNotFalsy(attachment).getData();
            // Bun normalizes text/* and some other MIME types by appending ';charset=utf-8'
            // in the Blob constructor, which cannot be suppressed. This is a known Bun issue:
            // https://github.com/oven-sh/bun/issues/15078
            // https://github.com/oven-sh/bun/issues/19603
            const blobType = isBun ? blob.type.split(';')[0].trim() : blob.type;
            assert.strictEqual(blobType, 'text/plain', 'Blob should preserve text/plain MIME type');
            c.database.close();
        });
        it('getData() should preserve MIME type for binary types', async () => {
            const c = await humansCollection.createAttachments(1);
            const doc = await c.findOne().exec(true);
            const binaryData = new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0]);
            const jpegBlob = new Blob([binaryData], { type: 'image/jpeg' });
            await doc.putAttachment({
                id: 'photo.jpg',
                data: jpegBlob,
                type: 'image/jpeg'
            });
            const latestDoc = await c.findOne().exec(true);
            const attachment = latestDoc.getAttachment('photo.jpg');
            const blob = await ensureNotFalsy(attachment).getData();
            assert.strictEqual(blob.type, 'image/jpeg', 'Blob should preserve image/jpeg MIME type');
            c.database.close();
        });
        it('getData() should preserve MIME type for application/json', async () => {
            const c = await humansCollection.createAttachments(1);
            const doc = await c.findOne().exec(true);
            await doc.putAttachment({
                id: 'data.json',
                data: createBlob('{"key":"value"}', 'application/json'),
                type: 'application/json'
            });
            const latestDoc = await c.findOne().exec(true);
            const attachment = latestDoc.getAttachment('data.json');
            const blob = await ensureNotFalsy(attachment).getData();
            // Bun normalizes application/json to 'application/json;charset=utf-8'. See text/plain test above.
            const blobType = isBun ? blob.type.split(';')[0].trim() : blob.type;
            assert.strictEqual(blobType, 'application/json', 'Blob should preserve application/json MIME type');
            c.database.close();
        });
    });
    describe('.putAttachments()', () => {
        it('should write multiple attachments in a single operation', async () => {
            const c = await humansCollection.createAttachments(1);
            const doc = await c.findOne().exec(true);
            const attachments = await doc.putAttachments([
                {
                    id: 'cat.txt',
                    data: createBlob('meow', 'text/plain'),
                    type: 'text/plain'
                },
                {
                    id: 'dog.txt',
                    data: createBlob('woof', 'text/plain'),
                    type: 'text/plain'
                }
            ]);
            assert.strictEqual(attachments.length, 2);
            const ids = attachments.map(a => a.id).sort();
            assert.deepStrictEqual(ids, ['cat.txt', 'dog.txt']);

            const latestDoc = await c.findOne().exec(true);
            const all = latestDoc.allAttachments();
            assert.strictEqual(all.length, 2);

            const catAtt = latestDoc.getAttachment('cat.txt');
            assert.ok(catAtt);
            const catData = await ensureNotFalsy(catAtt).getData();
            const catText = await blobToString(catData);
            assert.strictEqual(catText, 'meow');

            const dogAtt = latestDoc.getAttachment('dog.txt');
            assert.ok(dogAtt);
            const dogData = await ensureNotFalsy(dogAtt).getData();
            const dogText = await blobToString(dogData);
            assert.strictEqual(dogText, 'woof');
            c.database.close();
        });
        it('should work with a single attachment', async () => {
            const c = await humansCollection.createAttachments(1);
            const doc = await c.findOne().exec(true);
            const attachments = await doc.putAttachments([
                {
                    id: 'single.txt',
                    data: createBlob('only one', 'text/plain'),
                    type: 'text/plain'
                }
            ]);
            assert.strictEqual(attachments.length, 1);
            assert.strictEqual(attachments[0].id, 'single.txt');
            c.database.close();
        });
    });
    describe('inline attachment edge cases', () => {
        it('insert with _attachments: [] should succeed with no attachments', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                multiInstance: false,
                ignoreDuplicate: true
            });
            const schemaJson = clone(schemas.human);
            schemaJson.attachments = {};
            const collections = await db.addCollections({
                humans: { schema: schemaJson }
            });
            const col = collections.humans;
            const docData = schemaObjects.humanData();
            (docData as any)._attachments = [];
            const doc = await col.insert(docData);
            const allAtts = doc.allAttachments();
            assert.strictEqual(allAtts.length, 0);
            await db.close();
        });
        it('insert with _attachments: null should succeed with no attachments', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                multiInstance: false,
                ignoreDuplicate: true
            });
            const schemaJson = clone(schemas.human);
            schemaJson.attachments = {};
            const collections = await db.addCollections({
                humans: { schema: schemaJson }
            });
            const col = collections.humans;
            const docData = schemaObjects.humanData();
            (docData as any)._attachments = null;
            const doc = await col.insert(docData);
            const allAtts = doc.allAttachments();
            assert.strictEqual(allAtts.length, 0);
            await db.close();
        });
        it('should throw AT2 for invalid inline attachment (missing data)', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                multiInstance: false,
                ignoreDuplicate: true
            });
            const schemaJson = clone(schemas.human);
            schemaJson.attachments = {};
            const collections = await db.addCollections({
                humans: { schema: schemaJson }
            });
            const col = collections.humans;
            const docData = schemaObjects.humanData();
            (docData as any)._attachments = [
                { id: 'bad.txt', type: 'text/plain', data: 'not a blob' }
            ];
            await AsyncTestUtil.assertThrows(
                () => col.insert(docData),
                'RxError',
                'AT2'
            );
            await db.close();
        });
        it('should throw AT3 for duplicate attachment ids', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                multiInstance: false,
                ignoreDuplicate: true
            });
            const schemaJson = clone(schemas.human);
            schemaJson.attachments = {};
            const collections = await db.addCollections({
                humans: { schema: schemaJson }
            });
            const col = collections.humans;
            const docData = schemaObjects.humanData();
            (docData as any)._attachments = [
                { id: 'same.txt', type: 'text/plain', data: createBlob('a', 'text/plain') },
                { id: 'same.txt', type: 'text/plain', data: createBlob('b', 'text/plain') }
            ];
            await AsyncTestUtil.assertThrows(
                () => col.insert(docData),
                'RxError',
                'AT3'
            );
            await db.close();
        });
    });
    describe('attachment data cleanup on remove', () => {
        it('should remove attachment binary data from storage when an individual attachment is removed', async () => {
            const c = await humansCollection.createAttachments(1);
            let doc = await c.findOne().exec(true);
            const attachmentId = 'cat.txt';
            const attachment = await doc.putAttachment({
                id: attachmentId,
                data: createBlob('meow I am a kitty with a knife', 'text/plain'),
                type: 'text/plain'
            });
            const digest = attachment.digest;

            // Verify attachment data is stored
            const dataBefore = await c.storageInstance.getAttachmentData(doc.primary, attachmentId, digest);
            assert.ok(dataBefore);

            // Remove the individual attachment
            doc = doc.getLatest();
            const att = ensureNotFalsy(doc.getAttachment(attachmentId));
            await att.remove();

            // Verify attachment metadata is removed from the document
            doc = await c.findOne().exec(true);
            const shouldBeNull = doc.getAttachment(attachmentId);
            assert.strictEqual(shouldBeNull, null);

            // The attachment binary data should also be removed from storage
            let hasThrown = false;
            try {
                await c.storageInstance.getAttachmentData(doc.primary, attachmentId, digest);
            } catch (err) {
                hasThrown = true;
            }
            assert.ok(hasThrown, 'Removed attachment binary data should be cleaned up from storage');

            await c.database.remove();
        });
    });
});
