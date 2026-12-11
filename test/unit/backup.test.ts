import * as path from 'node:path';
import * as fs from 'node:fs';
import nodeFs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

import assert from 'assert';
import { waitUntil } from 'async-test-util';
import { firstValueFrom } from 'rxjs';
import config, { getRootPath } from './config.ts';

import {
    addRxPlugin,
    createBlob,
    createRxDatabase,
    randomToken
} from '../../plugins/core/index.mjs';
import {
    schemaObjects,
    schemas,
    isNode,
    createAttachments,
    humansCollection,
    enableKeyCompression
} from '../../plugins/test-utils/index.mjs';
import { wrappedKeyCompressionStorage } from '../../plugins/key-compression/index.mjs';
import {
    backupSingleDocument,
    clearFolder,
    RxBackupState,
    getMeta,
    toFileName
} from '../../plugins/backup/index.mjs';
import { BackupMetaFileContent, RxBackupWriteEvent } from '../../plugins/core/index.mjs';

describe('backup.test.ts', () => {

    if (!isNode) {
        // backup to filesystem only works on node.js not in browsers
        return;
    }

    const backupRootPath = path.join(
        getRootPath(),
        'test_tmp',
        '_backups'
    );
    clearFolder(backupRootPath);
    let lastBackupDirIndex = 0;
    const getBackupDir = () => {
        lastBackupDirIndex = lastBackupDirIndex + 1;
        return path.join(backupRootPath, lastBackupDirIndex + '');
    };

    describe('init', () => {
        it('add plugin', async () => {
            const { RxDBBackupPlugin } = await import('../../plugins/backup/index.mjs');
            addRxPlugin(RxDBBackupPlugin);
        });
    });
    describe('.backupSingleDocument()', () => {
        it('should backup a single document', async () => {
            if (!config.storage.hasAttachments) {
                return;
            }
            const collection = await createAttachments(1);
            const firstDoc = await collection.findOne().exec(true);
            await firstDoc.putAttachment({
                id: 'cat.txt',
                data: createBlob('lol', 'text/plain'),
                type: 'text/plain'
            });

            const directory = getBackupDir();

            await backupSingleDocument(
                firstDoc.getLatest(),
                {
                    directory,
                    attachments: true,
                    live: false
                }
            );

            assert.ok(fs.existsSync(path.join(directory, toFileName(firstDoc.primary))));
            assert.ok(fs.existsSync(path.join(directory, toFileName(firstDoc.primary), 'attachments', 'cat.txt')));
            assert.ok(
                fs.existsSync(
                    path.join(directory, toFileName(firstDoc.primary), 'document.json')
                )
            );

            collection.database.close();
        });
    });
    describe('RxDatabase.backup() live=false', () => {
        it('should backup all docs with attachments', async () => {
            if (!config.storage.hasAttachments) {
                return;
            }
            const collection = await createAttachments(1);
            const firstDoc = await collection.findOne().exec(true);
            await firstDoc.putAttachment({
                id: 'cat.txt',
                data: createBlob('lol', 'text/plain'),
                type: 'text/plain'
            });
            const directory = getBackupDir();
            const options = {
                live: false,
                directory,
                attachments: true
            };

            const backupState = collection.database.backup(options);
            await backupState.awaitInitialBackup();

            assert.ok(fs.existsSync(path.join(directory, toFileName(firstDoc.primary))));
            assert.ok(fs.existsSync(path.join(directory, toFileName(firstDoc.primary), 'attachments', 'cat.txt')));
            assert.ok(
                fs.existsSync(
                    path.join(directory, toFileName(firstDoc.primary), 'document.json')
                )
            );

            const meta: BackupMetaFileContent = await getMeta(options);
            assert.ok(meta.collectionStates.human.checkpoint);

            collection.database.close();
        });
        it('should emit write events', async () => {
            if (!config.storage.hasAttachments) {
                return;
            }
            const collection = await createAttachments(1);
            const directory = getBackupDir();
            const options = {
                live: false,
                directory,
                attachments: true
            };
            const emitted: RxBackupWriteEvent[] = [];
            const backupState: RxBackupState = collection.database.backup(options);
            const sub = backupState.writeEvents$.subscribe(ev => emitted.push(ev));
            await backupState.awaitInitialBackup();

            await waitUntil(() => emitted.length > 0);
            assert.strictEqual(emitted[0].deleted, false);

            collection.database.close();
            sub.unsubscribe();
        });
        it('should backup a collection without attachments when attachments=true', async () => {
            const collection = await humansCollection.create(1);
            const firstDoc = await collection.findOne().exec(true);
            const directory = getBackupDir();
            const options = {
                live: false,
                directory,
                attachments: true
            };

            const backupState = collection.database.backup(options);
            await backupState.awaitInitialBackup();

            const docFolder = path.join(directory, toFileName(firstDoc.primary));
            const content = JSON.parse(
                fs.readFileSync(path.join(docFolder, 'document.json'), 'utf-8')
            );
            assert.strictEqual(content.passportId, firstDoc.primary);
            assert.deepStrictEqual(fs.readdirSync(docFolder), ['document.json']);

            const meta: BackupMetaFileContent = await getMeta(options);
            assert.ok(meta.collectionStates.human.checkpoint);

            await collection.database.close();
        });
    });
    describe('RxDatabase.backup() live=true', () => {
        it('should backup ongoing writes', async () => {
            if (!config.storage.hasAttachments) {
                return;
            }
            const collection = await createAttachments(1);
            const firstDoc = await collection.findOne().exec(true);
            await firstDoc.putAttachment({
                id: 'cat.txt',
                data: createBlob('lol', 'text/plain'),
                type: 'text/plain'
            });
            const directory = getBackupDir();
            const backupState = collection.database.backup({
                live: true,
                directory,
                attachments: true
            });
            await backupState.awaitInitialBackup();

            const doc2 = await collection.insert(schemaObjects.humanData());

            await waitUntil(() => {
                return fs.existsSync(path.join(directory, toFileName(doc2.primary)));
            });
            await waitUntil(() => {
                return fs.existsSync(
                    path.join(directory, toFileName(doc2.primary), 'document.json')
                );
            });

            await collection.database.close();
            // backupState should be stopped
            assert.strictEqual(backupState.isStopped, true);
        });
        it('live backup must write documents of a collection that is added after backup() was called', async () => {
            const collection = await humansCollection.create(1);
            const db = collection.database;
            const directory = getBackupDir();
            const backupState = db.backup({
                live: true,
                directory,
                attachments: false
            });
            await backupState.awaitInitialBackup();

            const cols = await db.addCollections({
                other: {
                    schema: schemas.human
                }
            });
            const doc = await cols.other.insert(schemaObjects.humanData('other-doc'));
            await waitUntil(
                () => fs.existsSync(path.join(directory, toFileName(doc.primary), 'document.json')),
                5000
            );

            await db.close();
        });
        it('cancel() should wait for the running persist so that a new backup can continue on the same directory', async () => {
            const collection = await humansCollection.create(10);
            const directory = getBackupDir();
            const options = {
                live: true,
                directory,
                batchSize: 1
            };
            const metaPath = path.join(directory, 'backup_meta.json');

            const backupState = collection.database.backup(options);
            await firstValueFrom(backupState.writeEvents$);
            const cancelResult = await backupState.cancel();
            assert.strictEqual(cancelResult, true);

            // the canceled run must have stored its checkpoint completely
            const meta: BackupMetaFileContent = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
            assert.ok(meta.collectionStates.human, 'meta file must contain the collection state');
            assert.ok(meta.collectionStates.human.checkpoint);

            const backupState2 = collection.database.backup({
                live: false,
                directory,
                batchSize: 1
            });
            await backupState2.awaitInitialBackup();
            const docs = await collection.find().exec();
            docs.forEach(doc => {
                assert.ok(
                    fs.existsSync(path.join(directory, toFileName(doc.primary), 'document.json'))
                );
            });
            assert.deepStrictEqual(
                JSON.parse(fs.readFileSync(metaPath, 'utf-8')),
                await getMeta(options)
            );

            await collection.database.close();
        });
    });
    describe('garbage collection', () => {
        it('should release finished and canceled backup states while the database stays open', async function () {
            const gc = global.gc;
            if (
                !gc ||
                config.storage.name.includes('random-delay')
            ) {
                return;
            }
            this.timeout(60 * 1000);
            const collection = await humansCollection.create(2);
            const database = collection.database;

            async function runBackups(): Promise<WeakRef<RxBackupState>[]> {
                const oneTimeBackup = database.backup({
                    live: false,
                    directory: getBackupDir()
                });
                await oneTimeBackup.awaitInitialBackup();

                const liveBackup = database.backup({
                    live: true,
                    directory: getBackupDir()
                });
                await liveBackup.awaitInitialBackup();
                await liveBackup.cancel();
                return [
                    new WeakRef(oneTimeBackup),
                    new WeakRef(liveBackup)
                ];
            }
            const weakRefs = await runBackups();

            const intervalId = setInterval(() => gc(), 100);
            try {
                await waitUntil(
                    () => weakRefs.every(ref => !ref.deref()),
                    10 * 1000,
                    100
                );
            } finally {
                clearInterval(intervalId);
            }

            await database.close();
        });
    });
    describe('issues', () => {
        it('writes must not hang after the live backup was canceled inside of a change event handler', async () => {
            const collection = await humansCollection.createBySchema(
                enableKeyCompression(schemas.human),
                'human',
                wrappedKeyCompressionStorage({ storage: config.storage.getStorage() })
            );
            const backupState = collection.database.backup({
                live: true,
                directory: getBackupDir()
            });
            await backupState.awaitInitialBackup();
            const sub = collection.insert$.subscribe(() => {
                backupState.cancel();
            });

            let resolved = false;
            const insertPromise = collection.insert(schemaObjects.humanData()).then(() => resolved = true);
            await waitUntil(() => resolved, 2000).catch(() => { });
            assert.strictEqual(resolved, true, 'insert() did not resolve');
            await insertPromise;
            sub.unsubscribe();
            await collection.database.close();
        });
        /**
         * When a batch of changes contains only deleted documents,
         * the deletion handler was skipped because findByIds() returned
         * an empty result and the loop exited early.
         * The folders of the deleted documents remained in the backup.
         */
        it('should remove the folder of a deleted document', async () => {
            if (!config.storage.hasAttachments) {
                return;
            }
            const collection = await createAttachments(1);
            const firstDoc = await collection.findOne().exec(true);
            const docId = firstDoc.primary;
            const directory = getBackupDir();
            const options = {
                live: false,
                directory,
                attachments: true
            };

            const backupState1 = collection.database.backup(options);
            await backupState1.awaitInitialBackup();

            const docFolder = path.join(directory, toFileName(docId));
            assert.ok(
                fs.existsSync(docFolder),
                'doc folder should exist after initial backup'
            );

            // remove the only document in the collection
            await firstDoc.getLatest().remove();

            // run backup again, it should pick up from the last checkpoint
            // and remove the folder of the deleted document
            const emitted: RxBackupWriteEvent[] = [];
            const backupState2 = collection.database.backup(options);
            const sub = backupState2.writeEvents$.subscribe(ev => emitted.push(ev));
            await backupState2.awaitInitialBackup();

            assert.strictEqual(
                fs.existsSync(docFolder),
                false,
                'the folder of the deleted document must not exist anymore'
            );
            const deletedEvents = emitted.filter(ev => ev.deleted);
            assert.strictEqual(
                deletedEvents.length,
                1,
                'exactly one delete event must be emitted'
            );
            assert.strictEqual(deletedEvents[0].documentId, docId);

            sub.unsubscribe();
            await collection.database.close();
        });
        it('should backup the latest state of a document that is written again while the backup run is in progress', async () => {
            const collection = await humansCollection.create(0);
            const insertResult = await collection.bulkInsert(
                new Array(10).fill(0).map((_v, idx) => schemaObjects.humanData('doc' + idx, 1))
            );
            assert.deepStrictEqual(insertResult.error, []);
            const directory = getBackupDir();
            const options = {
                live: false,
                directory,
                attachments: false,
                batchSize: 1
            };

            const backupState = collection.database.backup(options);

            /**
             * Update the first document that was written to the backup
             * while the run still has to process the other documents.
             */
            let updatedDocId: string | undefined;
            let updatePromise: Promise<any> | undefined;
            const sub = backupState.writeEvents$.subscribe(ev => {
                if (!updatePromise) {
                    updatedDocId = ev.documentId;
                    updatePromise = insertResult.success
                        .find(doc => doc.primary === ev.documentId)
                        ?.incrementalPatch({ age: 2 });
                }
            });
            await backupState.awaitInitialBackup();
            sub.unsubscribe();
            assert.ok(updatedDocId);
            await updatePromise;

            // a second run on the same directory continues from the stored checkpoint
            const backupState2 = collection.database.backup(options);
            await backupState2.awaitInitialBackup();

            const docInDatabase = await collection.findOne(updatedDocId).exec(true);
            assert.strictEqual(docInDatabase.age, 2);
            const content = JSON.parse(
                fs.readFileSync(path.join(directory, toFileName(updatedDocId), 'document.json'), 'utf-8')
            );
            assert.strictEqual(content.age, 2);

            await collection.database.close();
        });
        it('a failed backup run must not stop later runs', async () => {
            const collection = await humansCollection.create(1);
            const directory = getBackupDir();
            const movedDirectory = directory + '_moved';
            const backupState = collection.database.backup({
                live: false,
                directory,
                attachments: false
            });
            await backupState.awaitInitialBackup();

            // the backup directory is not reachable for some time
            fs.renameSync(directory, movedDirectory);
            const doc2 = await collection.insert(schemaObjects.humanData());
            await assert.rejects(
                () => backupState.persistOnce(),
                (err: any) => err.code === 'ENOENT'
            );

            // the backup directory is reachable again
            fs.renameSync(movedDirectory, directory);
            await backupState.persistOnce();
            assert.ok(
                fs.existsSync(
                    path.join(directory, toFileName(doc2.primary), 'document.json')
                )
            );

            await collection.database.close();
        });
        it('live backup must continue after a failed run and emit the error', async () => {
            const collection = await humansCollection.create(1);
            const directory = getBackupDir();
            const movedDirectory = directory + '_moved';
            const backupState = collection.database.backup({
                live: true,
                directory,
                attachments: false
            });
            const errors: any[] = [];
            const emitted: RxBackupWriteEvent[] = [];
            const subs = [
                backupState.error$.subscribe(err => errors.push(err)),
                backupState.writeEvents$.subscribe(ev => emitted.push(ev))
            ];
            await backupState.awaitInitialBackup();

            // the backup directory is not reachable for some time
            fs.renameSync(directory, movedDirectory);
            const doc2 = await collection.insert(schemaObjects.humanData());
            await waitUntil(() => errors.length > 0);
            assert.strictEqual(errors[0].code, 'ENOENT');

            // the backup directory is reachable again
            fs.renameSync(movedDirectory, directory);
            const doc3 = await collection.insert(schemaObjects.humanData());
            /**
             * The write event is emitted after the file was written,
             * so both must be awaited.
             */
            await waitUntil(() => {
                return [doc2, doc3].every(doc => fs.existsSync(
                    path.join(directory, toFileName(doc.primary), 'document.json')
                ) && emitted.find(ev => ev.documentId === doc.primary && !ev.deleted));
            });

            /**
             * awaitInitialBackup() must reject
             * when the initial backup run fails.
             */
            const directory2 = getBackupDir();
            const backupState2 = collection.database.backup({
                live: false,
                directory: directory2,
                attachments: false
            });
            fs.renameSync(directory2, directory2 + '_moved');
            await assert.rejects(
                () => backupState2.awaitInitialBackup(),
                (err: any) => err.code === 'ENOENT'
            );
            // also when called after the run has failed
            await assert.rejects(
                () => backupState2.awaitInitialBackup(),
                (err: any) => err.code === 'ENOENT'
            );

            subs.forEach(sub => sub.unsubscribe());
            await collection.database.close();
        });
        it('toFileName() must return unique file names that are valid on all operating systems', () => {
            const ids = [
                'foobar',
                'a:b',
                'a%3Ab',
                'a*b',
                'a\\b',
                'a/b',
                '..',
                '.',
                'a.',
                'CON',
                'con.txt',
                'äöü😊',
                'a?b<c>d|e"f',
                'a\u0001b',
                'backup_meta.json',
                '任'.repeat(90),
                '任'.repeat(89) + 'a',
                '|'.repeat(100),
                '|'.repeat(99) + 'a'
            ];
            const fileNames = ids.map(id => toFileName(id));
            assert.strictEqual(new Set(fileNames).size, ids.length);
            fileNames.forEach(fileName => {
                assert.ok(!/[<>:"/\\|?*]/.test(fileName), fileName);
                assert.ok(Array.from(fileName).every(char => char.charCodeAt(0) >= 32), fileName);
                assert.ok(!fileName.endsWith('.') && !fileName.endsWith(' '), fileName);
                assert.ok(!/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(fileName), fileName);
                assert.notStrictEqual(fileName, 'backup_meta.json');
                assert.ok(Buffer.byteLength(fileName) <= 255, fileName);
            });
            assert.strictEqual(toFileName('foobar'), 'foobar');
            assert.strictEqual(toFileName('äöü😊'), 'äöü😊');
        });
        it('should backup documents with ids that contain special chars', async () => {
            const collection = await humansCollection.create(0);
            const ids = ['a:b', 'a*b', 'a\\b', 'a/b', 'a%b', '..', 'nul', 'a?b<c>d|e'];
            const insertResult = await collection.bulkInsert(ids.map(id => schemaObjects.humanData(id)));
            assert.deepStrictEqual(insertResult.error, []);
            const directory = getBackupDir();
            const backupState = collection.database.backup({
                live: false,
                directory,
                attachments: false
            });
            await backupState.awaitInitialBackup();

            const folders = fs.readdirSync(directory).filter(f => f !== 'backup_meta.json' && f !== 'human');
            assert.strictEqual(folders.length, ids.length);
            ids.forEach(id => {
                const content = JSON.parse(
                    fs.readFileSync(path.join(directory, toFileName(id), 'document.json'), 'utf-8')
                );
                assert.strictEqual(content.passportId, id);
            });

            await collection.database.close();
        });
        it('should backup a document whose id is the name of the meta file', async () => {
            const collection = await humansCollection.create(0);
            const ids = ['backup_meta.json', 'foobar'];
            const insertResult = await collection.bulkInsert(ids.map(id => schemaObjects.humanData(id)));
            assert.deepStrictEqual(insertResult.error, []);
            const options = {
                live: false,
                directory: getBackupDir(),
                attachments: false
            };
            const backupState = collection.database.backup(options);
            await backupState.awaitInitialBackup();

            ids.forEach(id => {
                const content = JSON.parse(
                    fs.readFileSync(path.join(options.directory, toFileName(id), 'document.json'), 'utf-8')
                );
                assert.strictEqual(content.passportId, id);
            });
            const meta = await getMeta(options);
            assert.ok(meta.collectionStates.human.checkpoint);

            await collection.database.close();
        });
        it('should backup documents with ids whose file name is longer than 255 bytes', async () => {
            const collection = await humansCollection.create(0);
            const ids = [
                '任'.repeat(90),
                '任'.repeat(89) + 'a',
                '|'.repeat(100),
                'foobar'
            ];
            const insertResult = await collection.bulkInsert(ids.map(id => schemaObjects.humanData(id)));
            assert.deepStrictEqual(insertResult.error, []);
            const options = {
                live: false,
                directory: getBackupDir(),
                attachments: false
            };
            const backupState = collection.database.backup(options);
            await backupState.awaitInitialBackup();

            ids.forEach(id => {
                const content = JSON.parse(
                    fs.readFileSync(path.join(options.directory, toFileName(id), 'document.json'), 'utf-8')
                );
                assert.strictEqual(content.passportId, id);
            });
            const meta = await getMeta(options);
            assert.ok(meta.collectionStates.human.checkpoint);

            await collection.database.close();
        });
        it('should not write the meta file in parallel when multiple collections are backed up', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });
            await db.addCollections({
                first: { schema: schemas.human },
                second: { schema: schemas.human }
            });
            await db.first.insert(schemaObjects.humanData());
            await db.second.insert(schemaObjects.humanData());

            const directory = getBackupDir();
            const metaFileLocation = path.join(directory, 'backup_meta.json');

            /**
             * Parallel fs.writeFile() calls to the same file
             * can leave the file with mixed content.
             * The writes to the meta file are delayed here
             * so that parallel writes overlap every time.
             */
            const originalWriteFile = nodeFs.writeFile;
            let runningMetaWrites = 0;
            let maxRunningMetaWrites = 0;
            (nodeFs as any).writeFile = function (location: any, data: any, encoding: any, callback: any) {
                if (location !== metaFileLocation) {
                    return (originalWriteFile as any)(location, data, encoding, callback);
                }
                runningMetaWrites++;
                maxRunningMetaWrites = Math.max(maxRunningMetaWrites, runningMetaWrites);
                setTimeout(() => {
                    (originalWriteFile as any)(location, data, encoding, (err: any) => {
                        runningMetaWrites--;
                        callback(err);
                    });
                }, 50);
            };
            syncBuiltinESMExports();

            try {
                const backupState = db.backup({
                    live: false,
                    directory,
                    attachments: false
                });
                await backupState.awaitInitialBackup();
            } finally {
                (nodeFs as any).writeFile = originalWriteFile;
                syncBuiltinESMExports();
            }

            await db.close();

            assert.strictEqual(maxRunningMetaWrites, 1);
            const meta: BackupMetaFileContent = JSON.parse(fs.readFileSync(metaFileLocation, 'utf-8'));
            assert.deepStrictEqual(Object.keys(meta.collectionStates).sort(), ['first', 'second']);
        });
    });
});
