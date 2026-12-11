
import config from './config.ts';
import {
    randomToken,
    now,
    fillWithDefaultSettings,
    categorizeBulkWriteRows,
    getPrimaryFieldOfPrimaryKey,
    BulkWriteRow,
    wrapRxStorageInstance,
    promiseWait
} from '../../plugins/core/index.mjs';
import {
    schemaObjects,
    schemas,
    isFastMode,
    EXAMPLE_REVISION_1,
    HumanDocumentType
} from '../../plugins/test-utils/index.mjs';
import assert from 'assert';
import AsyncTestUtil from 'async-test-util';


const testContext = 'rx-storage-helper.test.ts';

describe('rx-storage-helper.test.ts', () => {
    describe('.categorizeBulkWriteRows()', () => {
        it('performance', async () => {
            const instance = await config.storage.getStorage().createStorageInstance({
                databaseInstanceToken: randomToken(10),
                databaseName: randomToken(10),
                collectionName: randomToken(10),
                schema: fillWithDefaultSettings(schemas.human),
                options: {},
                multiInstance: false,
                devMode: true
            });
            const primaryPath = getPrimaryFieldOfPrimaryKey(schemas.human.primaryKey);
            const amount = isFastMode() ? 100 : 10000;
            const writeRows: BulkWriteRow<HumanDocumentType>[] = new Array(amount).fill(0).map(() => {
                const document = Object.assign(
                    schemaObjects.humanData(),
                    {
                        _deleted: false,
                        _rev: EXAMPLE_REVISION_1,
                        _attachments: {},
                        _meta: {
                            lwt: now()
                        }
                    }
                );
                return { document };
            });

            const startTime = performance.now();

            await categorizeBulkWriteRows(
                instance,
                primaryPath,
                new Map(),
                writeRows,
                testContext
            );

            const endTime = performance.now();
            const time = endTime - startTime;

            // console.log('time ' + time);
            // process.exit();


            assert.ok(typeof time === 'number');
            instance.remove();
        });
    });
    describe('wrapRxStorageInstance()', () => {
        it('should emit the changeStream() events in write order when modifyFromStorage() takes a different time per document', async () => {
            const schema = fillWithDefaultSettings(schemas.human);
            const instance = await config.storage.getStorage().createStorageInstance<HumanDocumentType>({
                databaseInstanceToken: randomToken(10),
                databaseName: randomToken(10),
                collectionName: randomToken(10),
                schema,
                options: {},
                multiInstance: false,
                devMode: true
            });
            const wrapped = wrapRxStorageInstance<HumanDocumentType>(
                schema,
                instance,
                docData => docData as any,
                async (docData) => {
                    if (docData.firstName === 'slow') {
                        await promiseWait(50);
                    }
                    return docData;
                }
            );
            const emitted: string[] = [];
            const sub = wrapped.changeStream().subscribe(bulk => {
                bulk.events.forEach(event => emitted.push(event.documentId));
            });

            const ids = ['v0', 'v1', 'v2', 'v3'];
            for (const id of ids) {
                await instance.bulkWrite([{
                    document: Object.assign(
                        schemaObjects.humanData(id),
                        {
                            firstName: id === 'v0' || id === 'v1' ? 'slow' : 'fast',
                            _deleted: false,
                            _attachments: {},
                            _rev: EXAMPLE_REVISION_1,
                            _meta: { lwt: now() }
                        }
                    )
                }], testContext);
            }

            await AsyncTestUtil.waitUntil(() => emitted.length === ids.length);
            assert.deepStrictEqual(emitted, ids);

            sub.unsubscribe();
            await instance.remove();
        });
    });
});
