import assert from 'assert';
import config from './config.ts';
import AsyncTestUtil from 'async-test-util';

import {
    schemaObjects,
    schemas,
    humansCollection,
    HumanDocumentType,
    isDeno
} from '../../plugins/test-utils/index.mjs';
import {
    clone,
    createRxDatabase,
    randomToken,
    RxCollection,
    createBlob,
    blobToString,
    CompressionMode,
    ensureNotFalsy,
    addRxPlugin,
    fillWithDefaultSettings,
    now,
    defaultHashSha256,
    getChangedDocumentsSince,
    RxDocumentData,
    RxDocumentWriteData
} from '../../plugins/core/index.mjs';
import { RxDBMigrationSchemaPlugin } from '../../plugins/migration-schema/index.mjs';
import { RxDBAttachmentsPlugin } from '../../plugins/attachments/index.mjs';

import {
    wrappedAttachmentsCompressionStorage,
    compressBlob,
    decompressBlob,
    isCompressibleType
} from '../../plugins/attachments-compression/index.mjs';

addRxPlugin(RxDBMigrationSchemaPlugin);
addRxPlugin(RxDBAttachmentsPlugin);

const modes: CompressionMode[] = ['deflate', 'gzip'];
modes.forEach(mode => {
    describe('attachments-compression.test.ts (mode: ' + mode + ')', () => {
        if (
            !config.storage.hasAttachments
        ) {
            return;
        }

        // Deno's structuredClone() silently destroys Blob data, returning {}. https://github.com/denoland/deno/issues/12067#issuecomment-1975001079
        // fake-indexeddb (used by dexie in non-browser envs) relies on
        // structuredClone, so Blob attachment roundtrips are broken in Deno+dexie.
        // These tests pass fine on Node and Bun, which is sufficient coverage.
        if (isDeno && config.storage.name === 'dexie') {
            return;
        }

        async function createCompressedAttachmentsCollection(
            size = 1,
            name = 'human',
            multiInstance = true
        ): Promise<RxCollection<HumanDocumentType, {}, {}>> {
            if (!name) {
                name = 'human';
            }
            const db = await createRxDatabase<{ [prop: string]: RxCollection<HumanDocumentType>; }>({
                name: randomToken(10),
                storage: wrappedAttachmentsCompressionStorage({
                    storage: config.storage.getStorage()
                }),
                multiInstance,
                eventReduce: true,
                ignoreDuplicate: true
            });

            const schemaJson = clone(schemas.human);
            schemaJson.attachments = {
                compression: mode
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


        describe('basics', () => {
            it('compress->decompress', async () => {
                const plainData = 'foobar';
                const blob = createBlob(plainData, 'text/plain');
                const compressed = await compressBlob(mode, blob);
                const decompressed = await decompressBlob(mode, compressed);

                const plainDecompressed = await blobToString(decompressed);
                assert.strictEqual(
                    plainData,
                    plainDecompressed
                );
            });

        });

        describe('CRUD', () => {
            it('should insert one attachment', async () => {
                const c = await createCompressedAttachmentsCollection();
                const doc = await c.findOne().exec(true);
                const attachment = await doc.putAttachment({
                    id: 'cat.txt',
                    data: createBlob('meow', 'text/plain'),
                    type: 'text/plain'
                });
                assert.ok(attachment);
                assert.strictEqual(attachment.id, 'cat.txt');
                assert.strictEqual(attachment.type, 'text/plain');
                c.database.remove();
            });
            it('should get the attachment', async () => {
                const c = await createCompressedAttachmentsCollection();
                let doc = await c.findOne().exec(true);
                await doc.putAttachment({
                    id: 'cat.txt',
                    data: createBlob('meow I am a kitty with a knife', 'text/plain'),
                    type: 'text/plain'
                });
                doc = await c.findOne().exec(true);
                const attachment: any = doc.getAttachment('cat.txt');
                assert.ok(attachment);
                c.database.close();
            });
            it('should get the data', async () => {
                const c = await createCompressedAttachmentsCollection();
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
                c.database.close();
            });
        });
        describe('compare size', () => {
            it('should have a smaller size when compression is used', async () => {
                if (isDeno) {
                    // too slow on deno
                    return;
                }
                const c = await createCompressedAttachmentsCollection(1);
                const c2 = await humansCollection.createAttachments(1);

                const plainData = 'foobar '.repeat(10);

                const docCompressed = await c.findOne().exec(true);
                const attachmentCompressed = await docCompressed.putAttachment({
                    id: 'cat.txt',
                    data: createBlob(plainData, 'text/plain'),
                    type: 'text/plain'
                });

                const docB = await c2.findOne().exec(true);
                const attachmentB = await docB.putAttachment({
                    id: 'cat.txt',
                    data: createBlob(plainData, 'text/plain'),
                    type: 'text/plain'
                });
                assert.ok(
                    (attachmentCompressed.length * 1.5) < attachmentB.length
                );
                c.database.close();
                c2.database.close();
            });
        });

        describe('selective compression', () => {
            it('should compress a compressible type (text/plain) and roundtrip correctly', async () => {
                const c = await createCompressedAttachmentsCollection(1);
                const doc = await c.findOne().exec(true);
                const plainData = 'hello world repeating text '.repeat(20);
                const originalBlob = createBlob(plainData, 'text/plain');
                const attachment = await doc.putAttachment({
                    id: 'readme.txt',
                    data: originalBlob,
                    type: 'text/plain'
                });
                assert.ok(attachment);

                // Stored size should be smaller than original (text compresses well)
                assert.ok(
                    attachment.length < originalBlob.size,
                    'compressed attachment (' + attachment.length + ') should be smaller than original (' + originalBlob.size + ')'
                );

                const data = await attachment.getData();
                const dataString = await blobToString(data);
                assert.strictEqual(dataString, plainData);
                c.database.close();
            });
            it('should NOT compress a non-compressible type (image/jpeg) but still roundtrip correctly', async () => {
                const c = await createCompressedAttachmentsCollection(1);
                const doc = await c.findOne().exec(true);

                // Create fake JPEG-like binary data
                const binaryData = new Uint8Array(200);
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

                // Stored size should be exactly the original (not compressed, no overhead)
                assert.strictEqual(
                    attachment.length,
                    binaryData.length,
                    'non-compressible type stored size (' + attachment.length + ') should equal original (' + binaryData.length + ')'
                );

                const data = await attachment.getData();
                const retrievedBytes = new Uint8Array(await data.arrayBuffer());
                assert.strictEqual(retrievedBytes.length, binaryData.length);
                for (let i = 0; i < binaryData.length; i++) {
                    assert.strictEqual(retrievedBytes[i], binaryData[i]);
                }
                c.database.close();
            });
            it('should compress text but not jpeg on the same document', async () => {
                if (isDeno) {
                    return;
                }
                const c = await createCompressedAttachmentsCollection(1);
                const c2 = await humansCollection.createAttachments(1);
                const doc = await c.findOne().exec(true);
                const docUncompressed = await c2.findOne().exec(true);

                const textData = 'repeating text data for compression '.repeat(20);
                const binaryData = new Uint8Array(200);
                for (let i = 0; i < binaryData.length; i++) {
                    binaryData[i] = i % 256;
                }
                const jpegBlob = new Blob([binaryData], { type: 'image/jpeg' });

                // Store both on compressed collection
                const textAttachment = await doc.putAttachment({
                    id: 'readme.txt',
                    data: createBlob(textData, 'text/plain'),
                    type: 'text/plain'
                });
                const jpegAttachment = await doc.putAttachment({
                    id: 'photo.jpg',
                    data: jpegBlob,
                    type: 'image/jpeg'
                });

                // Store text on uncompressed collection for size comparison
                const textAttachmentUncompressed = await docUncompressed.putAttachment({
                    id: 'readme.txt',
                    data: createBlob(textData, 'text/plain'),
                    type: 'text/plain'
                });

                // Compressed text should be strictly smaller than uncompressed
                assert.ok(
                    textAttachment.length < textAttachmentUncompressed.length,
                    'compressed text (' + textAttachment.length + ') should be smaller than uncompressed (' + textAttachmentUncompressed.length + ')'
                );

                // JPEG stored size should be exactly the original (not compressed, no overhead)
                assert.strictEqual(
                    jpegAttachment.length,
                    binaryData.length,
                    'non-compressible JPEG stored size (' + jpegAttachment.length + ') should equal original (' + binaryData.length + ')'
                );

                // Both should roundtrip correctly
                const textResult = await blobToString(await textAttachment.getData());
                assert.strictEqual(textResult, textData);

                const jpegResult = new Uint8Array(await (await jpegAttachment.getData()).arrayBuffer());
                assert.strictEqual(jpegResult.length, binaryData.length);

                c.database.close();
                c2.database.close();
            });
        });

        describe('isCompressibleType()', () => {
            const defaultTypes = [
                'text/*',
                'application/json',
                'image/svg+xml'
            ];
            it('should match wildcard patterns', () => {
                assert.strictEqual(isCompressibleType('text/plain', defaultTypes), true);
                assert.strictEqual(isCompressibleType('text/html', defaultTypes), true);
                assert.strictEqual(isCompressibleType('text/css', defaultTypes), true);
            });
            it('should match exact patterns', () => {
                assert.strictEqual(isCompressibleType('application/json', defaultTypes), true);
                assert.strictEqual(isCompressibleType('image/svg+xml', defaultTypes), true);
            });
            it('should be case-insensitive', () => {
                assert.strictEqual(isCompressibleType('TEXT/PLAIN', defaultTypes), true);
                assert.strictEqual(isCompressibleType('Application/JSON', defaultTypes), true);
            });
            it('should NOT match non-compressible types', () => {
                assert.strictEqual(isCompressibleType('image/jpeg', defaultTypes), false);
                assert.strictEqual(isCompressibleType('image/png', defaultTypes), false);
                assert.strictEqual(isCompressibleType('video/mp4', defaultTypes), false);
                assert.strictEqual(isCompressibleType('audio/mpeg', defaultTypes), false);
            });
            it('should match types that include RFC 2045 parameters like charset', () => {
                // Blobs often expose a MIME type with parameters (e.g. 'application/json;charset=utf-8').
                // The parameter suffix must not prevent matching against an exact compressible pattern
                // like 'application/json'. Without the fix, these attachments silently bypass compression.
                assert.strictEqual(
                    isCompressibleType('application/json; charset=utf-8', defaultTypes),
                    true,
                    'application/json with charset parameter should be compressible'
                );
                assert.strictEqual(
                    isCompressibleType('application/json;charset=UTF-8', defaultTypes),
                    true,
                    'application/json with no-space charset parameter should be compressible'
                );
                assert.strictEqual(
                    isCompressibleType('image/svg+xml; charset=utf-8', defaultTypes),
                    true,
                    'image/svg+xml with charset parameter should be compressible'
                );
                // Non-compressible types with parameters must still be rejected.
                assert.strictEqual(
                    isCompressibleType('image/jpeg; boundary=foo', defaultTypes),
                    false,
                    'image/jpeg with parameter must not become compressible'
                );
            });
        });

        describe('MIME type preservation', () => {
            it('full roundtrip through storage should preserve MIME type on getData()', async () => {
                const c = await createCompressedAttachmentsCollection(1);
                const doc = await c.findOne().exec(true);
                await doc.putAttachment({
                    id: 'readme.txt',
                    data: createBlob('hello world', 'text/plain'),
                    type: 'text/plain'
                });
                const latestDoc = await c.findOne().exec(true);
                const attachment = latestDoc.getAttachment('readme.txt');
                const blob = await ensureNotFalsy(attachment).getData();
                assert.ok(
                    blob.type === 'text/plain' || blob.type === 'text/plain;charset=utf-8',
                    'retrieved Blob should have text/plain MIME type after compression roundtrip, got: ' + blob.type
                );
                c.database.close();
            });
            it('full roundtrip should preserve MIME type for non-compressible type', async () => {
                const c = await createCompressedAttachmentsCollection(1);
                const doc = await c.findOne().exec(true);
                const binaryData = new Uint8Array(50);
                for (let i = 0; i < binaryData.length; i++) {
                    binaryData[i] = i % 256;
                }
                const jpegBlob = new Blob([binaryData], { type: 'image/jpeg' });
                await doc.putAttachment({
                    id: 'photo.jpg',
                    data: jpegBlob,
                    type: 'image/jpeg'
                });
                const latestDoc = await c.findOne().exec(true);
                const attachment = latestDoc.getAttachment('photo.jpg');
                const blob = await ensureNotFalsy(attachment).getData();
                assert.strictEqual(blob.type, 'image/jpeg', 'retrieved Blob should have image/jpeg MIME type (non-compressed path)');
                c.database.close();
            });
        });
        describe('issues', () => {
            it('re-inserting a removed document with an inline attachment must store the attachment data', async () => {
                const c = await createCompressedAttachmentsCollection(0);
                const docData = schemaObjects.humanData();
                const textData = 'compress me '.repeat(30);
                const doc = await c.insert(docData);
                await doc.remove();
                await c.insert({
                    ...docData,
                    _attachments: [{
                        id: 'a.txt',
                        type: 'text/plain',
                        data: createBlob(textData, 'text/plain')
                    }]
                });
                const reinserted = await c.findOne(docData.passportId).exec(true);
                const attachmentData = await ensureNotFalsy(reinserted.getAttachment('a.txt')).getStringData();
                assert.strictEqual(attachmentData, textData);
                c.database.close();
            });
            it('must read a compressed attachment after a migration to a schema that does not compress its type', async () => {
                const dbName = randomToken(10);
                const storage = wrappedAttachmentsCompressionStorage({
                    storage: config.storage.getStorage()
                });
                const getSchema = (version: number, compressibleTypes?: string[]) => {
                    const schemaJson = clone(schemas.human);
                    schemaJson.version = version;
                    schemaJson.attachments = {
                        compression: mode,
                        compressibleTypes
                    };
                    return schemaJson;
                };
                const textData = 'compress me '.repeat(30);

                const db = await createRxDatabase({
                    name: dbName,
                    storage,
                    multiInstance: false
                });
                const cols = await db.addCollections({
                    humans: {
                        schema: getSchema(0)
                    }
                });
                const docData = schemaObjects.humanData();
                const doc = await cols.humans.insert(docData);
                await doc.putAttachment({
                    id: 'a.txt',
                    type: 'text/plain',
                    data: createBlob(textData, 'text/plain')
                });
                await db.close();

                const db2 = await createRxDatabase({
                    name: dbName,
                    storage,
                    multiInstance: false
                });
                const cols2 = await db2.addCollections({
                    humans: {
                        schema: getSchema(1, ['application/json']),
                        migrationStrategies: {
                            1: (d: any) => d
                        }
                    }
                });
                const migratedDoc = await cols2.humans.findOne(docData.passportId).exec(true);
                const attachmentData = await ensureNotFalsy(migratedDoc.getAttachment('a.txt')).getStringData();
                assert.strictEqual(attachmentData, textData);
                await db2.close();
            });
            it('must not reorder bulkWrite() calls so that getChangedDocumentsSince() does not miss a document', async () => {
                const storage = wrappedAttachmentsCompressionStorage({
                    storage: config.storage.getStorage()
                });
                const schemaJson = clone(schemas.human);
                schemaJson.attachments = {
                    compression: mode
                };
                const storageInstance = await storage.createStorageInstance<HumanDocumentType>({
                    databaseInstanceToken: randomToken(10),
                    databaseName: randomToken(10),
                    collectionName: randomToken(10),
                    schema: fillWithDefaultSettings(schemaJson),
                    options: {},
                    multiInstance: false,
                    devMode: false
                });
                const lwt = now();
                const getDocData = (passportId: string, time: number): RxDocumentData<HumanDocumentType> => Object.assign(
                    schemaObjects.humanData(passportId),
                    {
                        _deleted: false,
                        _rev: '1-aaaaaaaaaa',
                        _meta: { lwt: time },
                        _attachments: {}
                    }
                );
                const textData = 'compress me '.repeat(30);
                const withAttachment: RxDocumentWriteData<HumanDocumentType> = {
                    ...getDocData('a', lwt),
                    _attachments: {
                        'a.txt': {
                            type: 'text/plain',
                            length: textData.length,
                            digest: await defaultHashSha256(textData),
                            data: createBlob(textData, 'text/plain')
                        }
                    }
                };
                const firstWrite = storageInstance.bulkWrite([{ document: withAttachment }], 'test');
                await storageInstance.bulkWrite([{ document: getDocData('b', lwt + 1) }], 'test');
                const changesBefore = await getChangedDocumentsSince(storageInstance, 10);
                await firstWrite;
                const changesAfter = await getChangedDocumentsSince(storageInstance, 10, changesBefore.checkpoint);

                const returnedIds = changesBefore.documents.concat(changesAfter.documents).map(d => d.passportId);
                assert.deepStrictEqual(returnedIds, ['a', 'b']);

                await storageInstance.remove();
            });
        });


    });

});
