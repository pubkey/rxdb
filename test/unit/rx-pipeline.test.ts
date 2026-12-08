import assert from 'assert';
import config from './config.ts';

import {
    RxCollection,
    RxDocument,
    addRxPlugin,
    createRxDatabase,
    promiseWait,
    randomToken
} from '../../plugins/core/index.mjs';
import {
    HumanDocumentType,
    HumanWithTimestampDocumentType,
    getConfig
} from '../../plugins/test-utils/index.mjs';
import {
    schemaObjects,
    schemas,
    humansCollection
} from '../../plugins/test-utils/index.mjs';
import { wrappedValidateAjvStorage } from '../../plugins/validate-ajv/index.mjs';
import { RxDBPipelinePlugin, getCheckpointDoc, stackKeepsFlaggedFunctionAfterAwait } from '../../plugins/pipeline/index.mjs';
import { RxDBLocalDocumentsPlugin } from '../../plugins/local-documents/index.mjs';
addRxPlugin(RxDBPipelinePlugin);
addRxPlugin(RxDBLocalDocumentsPlugin);
import { RxDBCleanupPlugin } from '../../plugins/cleanup/index.mjs';
addRxPlugin(RxDBCleanupPlugin);
import { RxDBLeaderElectionPlugin } from '../../plugins/leader-election/index.mjs';
import { assertThrows, waitUntil } from 'async-test-util';
addRxPlugin(RxDBLeaderElectionPlugin);

describe('rx-pipeline.test.js', () => {
    if (
        config.storage.name.includes('random-delay')
    ) {
        // TODO
        return;
    }
    describe('basics', () => {
        it('add and remove a pipeline', async () => {
            const c1 = await humansCollection.create(0);
            await c1.database.waitForLeadership();
            const c2 = await humansCollection.create(0);
            const pipeline = await c1.addPipeline({
                destination: c2,
                handler: async (docs) => {
                    for (const doc of docs) {
                        await c2.insert(schemaObjects.humanData(doc.passportId));
                    }
                },
                identifier: randomToken(10)
            });
            await c1.insert(schemaObjects.humanData('foobar'));
            await pipeline.close();
            c1.database.close();
            c2.database.close();
        });
        it('should no longer be referenced by the collections after close()', async () => {
            const c1 = await humansCollection.create(0);
            await c1.database.waitForLeadership();
            const c2 = await humansCollection.create(0);
            const sourceOnCloseBefore = c1.onClose.length;
            const destinationOnCloseBefore = c2.onClose.length;
            const destinationOnRemoveBefore = c2.onRemove.length;
            const identifier = randomToken(10);
            for (let i = 0; i < 3; i++) {
                const pipeline = await c1.addPipeline({
                    destination: c2,
                    handler: async (docs) => {
                        for (const doc of docs) {
                            await c2.upsert(schemaObjects.humanData(doc.passportId));
                        }
                    },
                    identifier
                });
                await c1.insert(schemaObjects.humanData());
                await pipeline.awaitIdle();
                await pipeline.close();
            }
            assert.strictEqual(c1.onClose.length, sourceOnCloseBefore);
            assert.strictEqual(c2.onClose.length, destinationOnCloseBefore);
            /**
             * The checkpoint of the identifier must be removed with the destination,
             * so one onRemove handler per identifier is kept.
             */
            assert.strictEqual(c2.onRemove.length, destinationOnRemoveBefore + 1);
            await c1.database.close();
            await c2.database.close();
        });
        it('write some document depending on another', async () => {
            const c1 = await humansCollection.create(0);
            const c2 = await humansCollection.create(0);
            await c1.addPipeline({
                destination: c2,
                handler: async (docs) => {
                    for (const doc of docs) {
                        await c2.insert(schemaObjects.humanData(doc.passportId));
                    }
                },
                identifier: randomToken(10)
            });

            await c1.insert(schemaObjects.humanData('foobar'));

            /**
             * Here we run the query on the destination directly after
             * a write to the source. The pipeline should automatically halt
             * the reads to the destination until the pipeline is idle.
             */
            const doc2 = await c2.findOne().exec(true);
            assert.strictEqual(doc2.passportId, 'foobar');

            await c1.database.close();
            await c2.database.close();
        });
        it('write some document depending on another with schema validator', async () => {
            const storage = wrappedValidateAjvStorage({
                storage: getConfig().storage.getStorage()
            });
            const c1 = await humansCollection.create(0, undefined, undefined, undefined, storage);
            const c2 = await humansCollection.create(0, undefined, undefined, undefined, storage);
            await c1.addPipeline({
                destination: c2,
                handler: async (docs) => {
                    for (const doc of docs) {
                        await c2.insert(schemaObjects.humanData(doc.passportId));
                    }
                },
                identifier: randomToken(10)
            });

            await c1.insert(schemaObjects.humanData('foobar'));

            /**
             * Here we run the query on the destination directly after
             * a write to the source. The pipeline should automatically halt
             * the reads to the destination until the pipeline is idle.
             */
            const doc2 = await c2.findOne().exec(true);
            assert.strictEqual(doc2.passportId, 'foobar');

            await c1.database.close();
            await c2.database.close();
        });
        // it('write some document depending on another', async () => {
        //     const dbs = await multipleOnSameDB(0);
        //     const c1 = dbs.collection;
        //     const c2 = dbs.collection2;
        //     await c1.addPipeline({
        //         destination: c2,
        //         handler: async (docs) => {
        //             for (const doc of docs) {
        //                 const insertData = schemaObjects.humanData(doc.passportId);
        //                 console.dir({ insertData });
        //                 await c2.insert(insertData);
        //             }
        //         },
        //         identifier: randomToken(10)
        //     });
        //     await c1.insert(schemaObjects.humanData('foobar'));

        //     /**
        //      * Here we run the query on the destination directly after
        //      * a write to the source. The pipeline should automatically halt
        //      * the reads to the destination until the pipeline is idle.
        //      */
        //     const doc2 = await c2.findOne().exec(true);
        //     assert.strictEqual(doc2.passportId, 'foobar');

        //     await c1.database.close();
        //     await c2.database.close();
        // });
        it('should store the transformed data to the destination', async () => {
            const c1 = await humansCollection.create(0);
            await c1.database.waitForLeadership();
            const c2 = await humansCollection.create(0);
            const pipeline = await c1.addPipeline({
                destination: c2,
                handler: async (docs) => {
                    for (const doc of docs) {
                        await c2.insert(schemaObjects.humanData(doc.passportId));
                    }
                },
                identifier: randomToken(10)
            });
            await c1.insert(schemaObjects.humanData('foobar'));
            await pipeline.close();
            c1.database.close();
            c2.database.close();
        });
    });
    describe('.awaitIdle()', () => {
        it('should not resolve before the documents that existed at creation are processed', async () => {
            if (!config.storage.hasMultiInstance) {
                return;
            }
            const c1 = await humansCollection.createMultiInstance(randomToken(10), 3);
            const c2 = await humansCollection.create(0);
            const pipeline = await c1.addPipeline({
                destination: c2,
                handler: async (docs) => {
                    for (const doc of docs) {
                        await c2.insert(schemaObjects.humanData(doc.passportId));
                    }
                },
                identifier: randomToken(10)
            });
            await pipeline.awaitIdle();
            const destinationDocs = await c2.find().exec();
            assert.strictEqual(destinationDocs.length, 3);

            await c1.database.close();
            await c2.database.close();
        });
        it('should block reads on the destination until the documents that existed at creation are processed', async () => {
            if (!config.storage.hasMultiInstance) {
                return;
            }
            const c1 = await humansCollection.createMultiInstance(randomToken(10), 3);
            const c2 = await humansCollection.create(0);
            await c1.addPipeline({
                destination: c2,
                handler: async (docs) => {
                    for (const doc of docs) {
                        await c2.insert(schemaObjects.humanData(doc.passportId));
                    }
                },
                identifier: randomToken(10)
            });
            const destinationDocs = await c2.find().exec();
            assert.strictEqual(destinationDocs.length, 3);

            await c1.database.close();
            await c2.database.close();
        });
        it('should resolve on a non-leader instance when the leader has processed all documents', async () => {
            if (!config.storage.hasMultiInstance) {
                return;
            }
            const identifier = randomToken(10);
            const name = randomToken(10);
            const c1 = await humansCollection.createMultiInstance(name, 5);
            await c1.database.waitForLeadership();
            const c2 = await humansCollection.createMultiInstance(name);
            const destination1 = await humansCollection.createMultiInstance(name + 'dest');
            const destination2 = await humansCollection.createMultiInstance(name + 'dest');
            const p2 = await c2.addPipeline({
                destination: destination2,
                handler: () => { },
                batchSize: 2,
                identifier
            });
            await c1.addPipeline({
                destination: destination1,
                handler: async (docs) => {
                    await promiseWait(20);
                    for (const doc of docs) {
                        await destination1.insert(schemaObjects.humanData(doc.passportId));
                    }
                },
                batchSize: 2,
                identifier
            });
            await p2.awaitIdle();
            const destinationDocs = await destination2.find().exec();
            assert.strictEqual(destinationDocs.length, 5);

            await c1.database.close();
            await c2.database.close();
            await destination1.database.close();
            await destination2.database.close();
        });
        it('should not resolve on a non-leader instance before all documents of a bulk write that is bigger than the batchSize are processed', async () => {
            if (!config.storage.hasMultiInstance) {
                return;
            }
            const identifier = randomToken(10);
            const name = randomToken(10);
            const c1 = await humansCollection.createMultiInstance(name);
            await c1.database.waitForLeadership();
            const c2 = await humansCollection.createMultiInstance(name);
            const destination1 = await humansCollection.createMultiInstance(name + 'dest');
            const destination2 = await humansCollection.createMultiInstance(name + 'dest');
            const p2 = await c2.addPipeline({
                destination: destination2,
                handler: () => { },
                batchSize: 2,
                identifier
            });
            const p1 = await c1.addPipeline({
                destination: destination1,
                handler: async (docs) => {
                    await promiseWait(20);
                    for (const doc of docs) {
                        await destination1.insert(schemaObjects.humanData(doc.passportId));
                    }
                },
                batchSize: 2,
                identifier
            });
            await p1.awaitIdle();
            await p2.awaitIdle();

            await c2.bulkInsert(new Array(5).fill(0).map(() => schemaObjects.humanData()));
            await p2.awaitIdle();
            const destinationDocs = await destination2.find().exec();
            assert.strictEqual(destinationDocs.length, 5);

            await c1.database.close();
            await c2.database.close();
            await destination1.database.close();
            await destination2.database.close();
        });
        it('should resolve on a non-leader instance when the leader adds its pipeline after a write with a multiple of the batchSize documents', async () => {
            if (!config.storage.hasMultiInstance) {
                return;
            }
            const identifier = randomToken(10);
            const name = randomToken(10);
            const c1 = await humansCollection.createMultiInstance(name);
            await c1.database.waitForLeadership();
            const c2 = await humansCollection.createMultiInstance(name);
            const destination1 = await humansCollection.createMultiInstance(name + 'dest');
            const destination2 = await humansCollection.createMultiInstance(name + 'dest');
            const p2 = await c2.addPipeline({
                destination: destination2,
                handler: () => { },
                batchSize: 2,
                identifier
            });
            await c2.bulkInsert(new Array(4).fill(0).map(() => schemaObjects.humanData()));
            await promiseWait(200);
            const p1 = await c1.addPipeline({
                destination: destination1,
                handler: async (docs) => {
                    for (const doc of docs) {
                        await destination1.insert(schemaObjects.humanData(doc.passportId));
                    }
                },
                batchSize: 2,
                identifier
            });
            await p1.awaitIdle();
            assert.strictEqual((await destination1.find().exec()).length, 4);
            const result = await Promise.race([
                p2.awaitIdle().then(() => 'resolved'),
                promiseWait(3000).then(() => 'timeout')
            ]);
            assert.strictEqual(result, 'resolved');

            await c1.database.close();
            await c2.database.close();
            await destination1.database.close();
            await destination2.database.close();
        });
        it('should have updated its internal timestamps', async () => {
            const c1 = await humansCollection.create(0);
            await c1.database.waitForLeadership();
            const c2 = await humansCollection.create(0);
            const pipeline = await c1.addPipeline({
                destination: c2,
                handler: async (docs) => {
                    for (const doc of docs) {
                        await c2.insert(schemaObjects.humanData(doc.passportId));
                    }
                },
                identifier: randomToken(10)
            });
            await c1.insert(schemaObjects.humanData('foobar'));
            const doc2 = await c2.findOne().exec(true);
            assert.strictEqual(doc2.passportId, 'foobar');

            assert.ok(pipeline.lastSourceDocTime.getValue() > 10);
            assert.ok(pipeline.lastProcessedDocTime.getValue() > 10);

            c1.database.close();
            c2.database.close();
        });
        it('should become idle when cleanup() purged a tombstone that was not processed yet', async () => {
            const c1 = await humansCollection.create(0);
            await c1.database.waitForLeadership();
            const c2 = await humansCollection.create(0);

            let handlerStarted: () => void = () => { };
            const handlerStartedPromise = new Promise<void>(res => handlerStarted = res);
            let releaseHandler: () => void = () => { };
            const releaseHandlerPromise = new Promise<void>(res => releaseHandler = res);

            const pipeline = await c1.addPipeline({
                destination: c2,
                handler: async (docs) => {
                    handlerStarted();
                    await releaseHandlerPromise;
                    for (const doc of docs) {
                        if (!doc.deleted) {
                            await c2.insert(schemaObjects.humanData(doc.passportId));
                        }
                    }
                },
                identifier: randomToken(10)
            });

            // the handler is held while it processes the first document
            await c1.insert(schemaObjects.humanData('first'));
            await handlerStartedPromise;

            const second = await c1.insert(schemaObjects.humanData('second'));
            await second.remove();
            await c1.cleanup(0);
            releaseHandler();

            const idleResult = await Promise.race([
                pipeline.awaitIdle().then(() => 'idle'),
                promiseWait(2000).then(() => 'timeout')
            ]);
            assert.strictEqual(idleResult, 'idle');

            const readResult = await Promise.race([
                c2.find().exec().then(docs => docs.map(d => d.passportId)),
                promiseWait(2000).then(() => 'timeout')
            ]);
            assert.deepStrictEqual(readResult, ['first']);

            await pipeline.close();
            c1.database.close();
            c2.database.close();
        });
    });
    describe('error handling', () => {
        it('should resolve when the destination collection was closed', async () => {
            const c1 = await humansCollection.create(0);
            await c1.database.waitForLeadership();
            const c2 = await humansCollection.create(0);
            const pipeline = await c1.addPipeline({
                destination: c2,
                handler: async (docs) => {
                    for (const doc of docs) {
                        await c2.insert(schemaObjects.humanData(doc.passportId));
                    }
                },
                identifier: randomToken(10)
            });
            await c1.insert(schemaObjects.humanData('foobar'));
            await pipeline.awaitIdle();

            await c2.database.close();
            await c1.insert(schemaObjects.humanData('foobar2'));

            const result = await Promise.race([
                pipeline.awaitIdle().then(() => 'idle'),
                promiseWait(1000).then(() => 'timeout')
            ]);
            assert.strictEqual(result, 'idle');

            await c1.database.close();
        });
        it('should finish the running batch when the destination collection is closed', async () => {
            const c1 = await humansCollection.create(0);
            await c1.database.waitForLeadership();
            const c2 = await humansCollection.create(0);
            const written: string[] = [];
            const pipeline = await c1.addPipeline({
                destination: c2,
                handler: async (docs) => {
                    for (const doc of docs) {
                        await promiseWait(50);
                        await c2.insert(schemaObjects.humanData(doc.passportId));
                        written.push(doc.passportId);
                    }
                },
                identifier: randomToken(10)
            });
            await c1.bulkInsert([
                schemaObjects.humanData('foobar1'),
                schemaObjects.humanData('foobar2'),
                schemaObjects.humanData('foobar3')
            ]);
            await promiseWait(20);
            const idlePromise = pipeline.awaitIdle();
            await c2.database.close();
            await idlePromise;
            assert.strictEqual(written.length, 3);

            await c1.database.close();
        });
        it('should not swallow the error if the handler throws', async () => {
            const c1 = await humansCollection.create(0);
            await c1.database.waitForLeadership();
            const c2 = await humansCollection.create(0);
            const pipeline = await c1.addPipeline({
                destination: c2,
                handler: () => {
                    throw new Error('myErrorNonAsync');
                },
                identifier: randomToken(10)
            });
            await c1.insert(schemaObjects.humanData('foobar'));

            await assertThrows(
                () => pipeline.awaitIdle(),
                undefined,
                'myErrorNonAsync'
            );
            c1.database.close();
            c2.database.close();
        });
        it('should not swallow the error if the handler throws (async)', async () => {
            const c1 = await humansCollection.create(0);
            await c1.database.waitForLeadership();
            const c2 = await humansCollection.create(0);
            const pipeline = await c1.addPipeline({
                destination: c2,
                handler: async () => {
                    await promiseWait(0);
                    await promiseWait(0);
                    throw new Error('myErrorAsync');
                },
                identifier: randomToken(10)
            });
            await pipeline.awaitIdle();
            await c1.insert(schemaObjects.humanData('foobar'));

            await assertThrows(
                () => pipeline.awaitIdle(),
                undefined,
                'myErrorAsync'
            );
            await pipeline.close();
            await c1.database.close();
            await c2.database.close();
        });
        it('should not break reads on destination after handler throws', async () => {
            const c1 = await humansCollection.create(0);
            await c1.database.waitForLeadership();
            const c2 = await humansCollection.create(0);

            // Insert a pre-existing document directly into the destination.
            // This document is written independently of the pipeline.
            await c2.insert(schemaObjects.humanData('pre-existing'));

            const pipeline = await c1.addPipeline({
                destination: c2,
                handler: () => {
                    throw new Error('handlerErrorPoisonsDestination');
                },
                identifier: randomToken(10)
            });

            // Trigger the failing handler by writing to the source.
            await c1.insert(schemaObjects.humanData('trigger-error'));

            // The pipeline's awaitIdle rejects as expected.
            await assertThrows(
                () => pipeline.awaitIdle(),
                undefined,
                'handlerErrorPoisonsDestination'
            );

            // Reads on the destination should still work because the destination
            // is a regular collection that existed before the pipeline. The pipeline
            // being in an errored state should not poison unrelated reads on the
            // destination collection.
            const docs = await c2.find().exec();
            assert.strictEqual(docs.length, 1);
            assert.strictEqual(docs[0].passportId, 'pre-existing');

            await pipeline.close();
            await c1.database.close();
            await c2.database.close();
        });
    });
    describe('checkpoints', () => {
        it('should continue from the correct checkpoint', async () => {
            const dbName = randomToken(10);
            const identifier = randomToken(10);
            const cDestination = await humansCollection.create(0);
            const c1 = await humansCollection.createHumanWithTimestamp(1, dbName);
            const ids: string[] = [];
            const handler = (docs: RxDocument<HumanWithTimestampDocumentType>[]) => {
                for (const doc of docs) {
                    if (ids.includes(doc.primary)) {
                        throw new Error('duplicate id ' + doc.primary);
                    }
                    ids.push(doc.primary);
                }
            };
            await c1.addPipeline({
                destination: cDestination,
                handler,
                identifier
            });
            await c1.insert(schemaObjects.humanWithTimestampData());

            await cDestination.database.close();
            await c1.database.close();
        });
        it('should start from the beginning when the destination collection was removed', async () => {
            const identifier = randomToken(10);
            const source = await humansCollection.create(3);
            const destinationDatabase = (await humansCollection.create(0)).database;
            const runPipeline = async () => {
                const destination = destinationDatabase.collections.human;
                const pipeline = await source.addPipeline({
                    destination,
                    waitForLeadership: false,
                    handler: async (docs) => {
                        for (const doc of docs) {
                            await destination.upsert(schemaObjects.humanData(doc.passportId));
                        }
                    },
                    identifier
                });
                await pipeline.awaitIdle();
                return destination;
            };

            const destinationBefore = await runPipeline();
            assert.strictEqual((await destinationBefore.find().exec()).length, 3);
            await destinationBefore.remove();

            await destinationDatabase.addCollections({
                human: { schema: schemas.human }
            });
            const destinationAfter = await runPipeline();
            assert.strictEqual((await destinationAfter.find().exec()).length, 3);

            await destinationDatabase.close();
            await source.database.close();
        });
        it('should start from the beginning when the destination collection was removed after the pipeline was closed', async () => {
            const identifier = randomToken(10);
            const source = await humansCollection.create(3);
            const destinationDatabase = (await humansCollection.create(0)).database;
            const runPipeline = async () => {
                const destination = destinationDatabase.collections.human;
                const pipeline = await source.addPipeline({
                    destination,
                    waitForLeadership: false,
                    handler: async (docs) => {
                        for (const doc of docs) {
                            await destination.upsert(schemaObjects.humanData(doc.passportId));
                        }
                    },
                    identifier
                });
                await pipeline.awaitIdle();
                return { destination, pipeline };
            };

            const before = await runPipeline();
            assert.strictEqual((await before.destination.find().exec()).length, 3);
            await before.pipeline.close();
            await before.destination.remove();

            await destinationDatabase.addCollections({
                human: { schema: schemas.human }
            });
            const after = await runPipeline();
            assert.strictEqual((await after.destination.find().exec()).length, 3);

            await destinationDatabase.close();
            await source.database.close();
        });
        it('should remove the checkpoint when the collection that is source and destination is removed', async () => {
            const collection = await humansCollection.create(3);
            const pipeline = await collection.addPipeline({
                destination: collection,
                waitForLeadership: false,
                handler: () => { },
                identifier: randomToken(10)
            });
            await pipeline.awaitIdle();
            assert.ok(await getCheckpointDoc(pipeline));
            await collection.remove();
            assert.strictEqual(await getCheckpointDoc(pipeline), undefined);
            await collection.database.close();
        });
    });
    describe('multiInstance', () => {
        if (
            !config.storage.hasMultiInstance
            // config.storage.name === 'remote' // TODO
        ) {
            return;
        }
        it('should only run the pipeline at the leader', async () => {
            const identifier = randomToken(10);
            const name = randomToken(10);
            const c1 = await humansCollection.createMultiInstance(name);
            await c1.database.waitForLeadership();
            const c2 = await humansCollection.createMultiInstance(name);
            const runAt: string[] = [];
            const p1 = await c1.addPipeline({
                destination: c2,
                handler: () => {
                    runAt.push('c1');
                },
                identifier
            });
            const p2 = await c2.addPipeline({
                destination: c2,
                handler: () => {
                    runAt.push('c2');
                },
                identifier
            });
            await c1.insert(schemaObjects.humanData());
            await c2.insert(schemaObjects.humanData());

            await p1.awaitIdle();
            await p2.awaitIdle();

            assert.ok(runAt.length > 0);
            runAt.forEach(i => assert.strictEqual(i, 'c1'));

            await c1.database.close();
            await c2.database.close();
        });
        it('should halt reads on other tab while pipeline is running', async () => {
            const identifier = randomToken(10);
            const name = randomToken(10);
            const c1 = await humansCollection.createMultiInstance(name);
            await c1.database.waitForLeadership();
            const c2 = await humansCollection.createMultiInstance(name);
            const runAt: string[] = [];
            await c1.addPipeline({
                destination: c2,
                handler: async () => {
                    await promiseWait(0);
                    runAt.push('c1.1');
                    await promiseWait(50);
                    runAt.push('c1.2');
                },
                identifier
            });
            await c2.addPipeline({
                destination: c2,
                handler: () => {
                    runAt.push('c2');
                },
                identifier
            });
            await c1.insert(schemaObjects.humanData());
            runAt.push('doneInsert');
            await c2.find().exec();
            runAt.push('doneQuery');

            assert.deepStrictEqual(runAt, ['doneInsert', 'c1.1', 'c1.2', 'doneQuery']);

            await c1.database.close();
            await c2.database.close();
        });
        it('should settle a pending awaitIdle() and pending destination reads when the pipeline is closed', async () => {
            const identifier = randomToken(10);
            const name = randomToken(10);
            const c1 = await humansCollection.createMultiInstance(name);
            await c1.database.waitForLeadership();
            const c2 = await humansCollection.createMultiInstance(name);

            // c2 is not the leader, so this pipeline never processes anything.
            const pipeline = await c2.addPipeline({
                destination: c2,
                handler: () => { },
                identifier
            });
            await c2.insert(schemaObjects.humanData());

            const settled: string[] = [];
            const idlePromise = pipeline.awaitIdle().then(() => settled.push('awaitIdle'));
            const readPromise = c2.find().exec().then(() => settled.push('read'));
            await promiseWait(50);
            assert.deepStrictEqual(settled, []);

            await pipeline.close();
            await Promise.race([
                Promise.all([idlePromise, readPromise]),
                promiseWait(1000)
            ]);
            assert.deepStrictEqual(settled.sort(), ['awaitIdle', 'read']);

            // calls after the close must not hang either
            await pipeline.awaitIdle();
            await c2.find().exec();

            await c1.database.close();
            await c2.database.close();
        });
    });
    describe('transactional behavior', () => {
        it('should not block reads/writes that come from inside the pipeline handler', async () => {
            const c1 = await humansCollection.create(0);
            await c1.database.waitForLeadership();
            const c2 = await humansCollection.create(0);
            const pipeline = await c1.addPipeline({
                destination: c2,
                handler: async function myHandler1(docs) {
                    await c2.find().exec();
                    await c1.find().exec();

                    for (const doc of docs) {
                        await c2.insert(schemaObjects.humanData(doc.passportId));
                    }
                },
                identifier: randomToken(10)
            });

            await c1.insert(schemaObjects.humanData('foobar'));
            await pipeline.awaitIdle();

            await c1.database.close();
            await c2.database.close();
        });
        it('should not emit partially processed data to an observed query on the destination', async () => {
            if (!(await stackKeepsFlaggedFunctionAfterAwait())) {
                return;
            }
            const c1 = await humansCollection.create(0);
            await c1.database.waitForLeadership();
            const c2 = await humansCollection.create(0);
            const pipeline = await c1.addPipeline({
                destination: c2,
                handler: async (docs) => {
                    for (const doc of docs) {
                        await c2.insert(schemaObjects.humanData(doc.passportId + '-a'));
                        await promiseWait(20);
                        await c2.insert(schemaObjects.humanData(doc.passportId + '-b'));
                    }
                },
                identifier: randomToken(10)
            });
            await pipeline.awaitIdle();

            const emitted: string[][] = [];
            const sub = c2.find({ sort: [{ passportId: 'asc' }] }).$.subscribe(docs => {
                emitted.push(docs.map(d => d.passportId));
            });
            await waitUntil(() => emitted.length === 1);

            await c1.insert(schemaObjects.humanData('foobar'));
            await pipeline.awaitIdle();
            await waitUntil(() => emitted[emitted.length - 1].length === 2);

            assert.deepStrictEqual(emitted, [
                [],
                ['foobar-a', 'foobar-b']
            ]);

            sub.unsubscribe();
            await c1.database.close();
            await c2.database.close();
        });
        it('should not block reads that come from inside the pipeline handler when already cached outside', async () => {
            const c1 = await humansCollection.create(0);
            await c1.database.waitForLeadership();
            const c2 = await humansCollection.create(0);

            const cachedQuery = c2.find({ selector: { passportId: { $ne: 'foobar' } } });
            await cachedQuery.exec();

            const pipeline = await c1.addPipeline({
                destination: c2,
                handler: async function myHandler2() {
                    await cachedQuery.exec();
                },
                identifier: randomToken(10)
            });
            await c1.insert(schemaObjects.humanData('foobar'));
            await pipeline.awaitIdle();

            await c1.database.close();
            await c2.database.close();
        });
        it('should not block a read of the handler that runs after an awaited timer', async () => {
            const c1 = await humansCollection.create(0);
            await c1.database.waitForLeadership();
            const c2 = await humansCollection.create(0);
            const pipeline = await c1.addPipeline({
                destination: c2,
                handler: async (docs) => {
                    await promiseWait(10);
                    const existing = await c2.find().exec();
                    assert.strictEqual(existing.length, 0);
                    for (const doc of docs) {
                        await c2.insert(schemaObjects.humanData(doc.passportId));
                    }
                },
                identifier: randomToken(10)
            });

            await c1.insert(schemaObjects.humanData('foobar'));
            const result = await Promise.race([
                pipeline.awaitIdle().then(() => 'idle'),
                promiseWait(2000).then(() => 'timeout')
            ]);
            assert.strictEqual(result, 'idle');
            const doc2 = await c2.findOne().exec(true);
            assert.strictEqual(doc2.passportId, 'foobar');

            await c1.database.close();
            await c2.database.close();
        });
        it('should not block a read of the handler that is called from nested functions', async () => {
            const c1 = await humansCollection.create(0);
            await c1.database.waitForLeadership();
            const c2 = await humansCollection.create(0);
            /**
             * Mocha sets the limit to Infinity,
             * 10 is the default of Node.js and Chrome.
             */
            const stackTraceLimitBefore = Error.stackTraceLimit;
            Error.stackTraceLimit = 10;
            async function countDestinationDocs(depth: number): Promise<number> {
                if (depth > 0) {
                    return countDestinationDocs(depth - 1);
                }
                const existing = await c2.find().exec();
                return existing.length;
            }
            const pipeline = await c1.addPipeline({
                destination: c2,
                handler: async (docs) => {
                    const count = await countDestinationDocs(20);
                    assert.strictEqual(count, 0);
                    for (const doc of docs) {
                        await c2.insert(schemaObjects.humanData(doc.passportId));
                    }
                },
                identifier: randomToken(10)
            });

            await c1.insert(schemaObjects.humanData('foobar'));
            const result = await Promise.race([
                pipeline.awaitIdle().then(() => 'idle'),
                promiseWait(2000).then(() => 'timeout')
            ]);
            Error.stackTraceLimit = stackTraceLimitBefore;
            assert.strictEqual(result, 'idle');
            const doc2 = await c2.findOne().exec(true);
            assert.strictEqual(doc2.passportId, 'foobar');

            await c1.database.close();
            await c2.database.close();
        });
        it('should be able to do writes dependent on reads', async () => {
            const c1 = await humansCollection.create(0);
            await c1.database.waitForLeadership();
            const c2 = await humansCollection.create(1);

            await c1.addPipeline({
                destination: c2,
                handler: async function myHandler3() {
                    const c2Docs = await c2.find().exec();
                    for (const doc of c2Docs) {
                        const useData = doc.toMutableJSON(true);
                        useData.firstName = 'foobar';
                        await c2.upsert(useData);
                    }
                },
                identifier: randomToken(10)
            });
            await c1.insert(schemaObjects.humanData('foobar'));

            const c2After = await c2.findOne({ selector: { firstName: 'foobar' } }).exec(true);
            assert.strictEqual(c2After.firstName, 'foobar');


            await c1.database.close();
            await c2.database.close();
        });
        it('should not block reads when localDocument inserted', async () => {
            const c1 = await humansCollection.create(0);
            await c1.database.waitForLeadership();
            const c2 = await humansCollection.create(0);

            await c1.addPipeline({
                destination: c2,
                handler: async (docs) => {
                    for (const doc of docs) {
                        await c2.insert(schemaObjects.humanData(doc.passportId));
                    }
                },
                identifier: randomToken(10)
            });
            await c1.insert(schemaObjects.humanData('foobar'));
            const doc2 = await c2.findOne().exec(true);
            assert.strictEqual(doc2.passportId, 'foobar');

            await c1.insertLocal('LOCAL_KEY', { data: true });
            const doc2AfterLocalInserted = await c2.findOne().exec(true);
            assert.strictEqual(doc2AfterLocalInserted.passportId, 'foobar');

            c1.database.close();
            c2.database.close();
        });
    });
    describe('multiple pipelines to same destination', () => {
        it('should not deadlock when two pipelines write to the same destination and both handlers read from it', async () => {
            const source1 = await humansCollection.create(0);
            await source1.database.waitForLeadership();
            const source2 = await humansCollection.create(0);
            await source2.database.waitForLeadership();
            const dest = await humansCollection.create(0);

            const pipeline1 = await source1.addPipeline({
                destination: dest,
                handler: async (docs) => {
                    // Reading from the destination inside the handler
                    // triggers awaitBeforeReads on dest, which calls
                    // pipeline2's waitBeforeWriteFn -> pipeline2.awaitIdle()
                    await dest.find().exec();
                    for (const doc of docs) {
                        await dest.insert(schemaObjects.humanData(doc.passportId + '-from-p1'));
                    }
                },
                identifier: 'pipeline-1-' + randomToken(10)
            });

            const pipeline2 = await source2.addPipeline({
                destination: dest,
                handler: async (docs) => {
                    // Same pattern: reading from dest triggers
                    // pipeline1's waitBeforeWriteFn -> pipeline1.awaitIdle()
                    await dest.find().exec();
                    for (const doc of docs) {
                        await dest.insert(schemaObjects.humanData(doc.passportId + '-from-p2'));
                    }
                },
                identifier: 'pipeline-2-' + randomToken(10)
            });

            // Insert into both sources to trigger both pipelines concurrently
            await source1.insert(schemaObjects.humanData('s1-doc'));
            await source2.insert(schemaObjects.humanData('s2-doc'));

            // awaitIdle on both pipelines should NOT deadlock
            const result = await Promise.race([
                Promise.all([pipeline1.awaitIdle(), pipeline2.awaitIdle()]).then(() => 'resolved'),
                promiseWait(10000).then(() => 'timeout')
            ]);

            assert.strictEqual(result, 'resolved', 'awaitIdle() should not deadlock with multiple pipelines to the same destination');

            // Both documents should have been processed into the destination
            const destDocs = await dest.find().exec();
            assert.strictEqual(destDocs.length, 2);

            await pipeline1.close();
            await pipeline2.close();
            await source1.database.close();
            await source2.database.close();
            await dest.database.close();
        });
        it('should run more overlapping handlers than there are flagged function names', async () => {
            const source = await humansCollection.create(0);
            await source.database.waitForLeadership();
            const dest = await humansCollection.create(0);
            const pipelinesAmount = 25;

            const pipelines = await Promise.all(
                new Array(pipelinesAmount).fill(0).map((_v, idx) => source.addPipeline({
                    destination: dest,
                    handler: async (docs) => {
                        /**
                         * The read must be the first call of the handler.
                         * A read is only detected as coming from inside of the handler
                         * when the flagged function is in the stack trace.
                         * Firefox does not add async frames to the stack trace,
                         * so a read after a timeout would wait for the pipeline itself.
                         */
                        await dest.find().exec();
                        await promiseWait(100);
                        for (const doc of docs) {
                            await dest.insert(schemaObjects.humanData(doc.passportId + '-from-p' + idx));
                        }
                    },
                    identifier: 'pipeline-' + idx + '-' + randomToken(10)
                }))
            );

            await source.insert(schemaObjects.humanData('doc'));

            const result = await Promise.race([
                Promise.all(pipelines.map(pipeline => pipeline.awaitIdle())).then(() => 'resolved'),
                promiseWait(10000).then(() => 'timeout')
            ]);
            assert.strictEqual(result, 'resolved');

            const destDocs = await dest.find().exec();
            assert.strictEqual(destDocs.length, pipelinesAmount);

            await Promise.all(pipelines.map(pipeline => pipeline.close()));
            await source.database.close();
            await dest.database.close();
        });
    });
    describe('.remove()', () => {
        it('should remove the data when the database of the destination collection is removed', async () => {
            const source = await humansCollection.create(3);
            const destinationDatabaseName = randomToken(10);
            const createDestination = async () => {
                const database = await createRxDatabase<{ human: RxCollection<HumanDocumentType>; }>({
                    name: destinationDatabaseName,
                    storage: config.storage.getStorage()
                });
                await database.addCollections({
                    human: { schema: schemas.human }
                });
                return database.human;
            };
            const destination = await createDestination();
            const pipeline = await source.addPipeline({
                destination,
                waitForLeadership: false,
                handler: async (docs) => {
                    for (const doc of docs) {
                        await destination.upsert(schemaObjects.humanData(doc.passportId));
                    }
                },
                identifier: randomToken(10)
            });
            await pipeline.awaitIdle();
            assert.strictEqual((await destination.find().exec()).length, 3);

            await destination.database.remove();

            const destinationAfter = await createDestination();
            assert.strictEqual((await destinationAfter.find().exec()).length, 0);

            await destinationAfter.database.remove();
            await source.database.close();
        });
        it('should properly clean up checkpoint when remove() is called while pipeline is processing', async () => {
            const c1 = await humansCollection.create(0);
            await c1.database.waitForLeadership();
            const c2 = await humansCollection.create(0);
            const identifier = randomToken(10);

            const pipeline = await c1.addPipeline({
                destination: c2,
                handler: async (docs) => {
                    // Slow handler to create a window where remove()
                    // is called while processing is still ongoing
                    await promiseWait(50);
                    for (const doc of docs) {
                        await c2.insert(schemaObjects.humanData(doc.passportId));
                    }
                },
                identifier
            });

            // Insert a document which triggers the pipeline handler
            await c1.insert(schemaObjects.humanData('foobar'));

            // Call remove() while the handler is still processing (50ms delay).
            // This should NOT throw and should properly clean up the checkpoint.
            await pipeline.remove();

            // Verify the checkpoint was properly cleaned up by creating
            // a new pipeline with the same identifier.
            // It should process all documents from the beginning.
            const processedIds: string[] = [];
            const pipeline2 = await c1.addPipeline({
                destination: c2,
                handler: (docs) => {
                    for (const doc of docs) {
                        processedIds.push(doc.primary);
                    }
                },
                identifier
            });

            // Insert another document so that awaitIdle() properly waits
            // for the pipeline to process (lastSourceDocTime gets updated).
            await c1.insert(schemaObjects.humanData('after-remove'));
            await pipeline2.awaitIdle();

            // If checkpoint was properly cleaned up, pipeline2 should have
            // processed 'foobar' from the beginning, not just 'after-remove'.
            assert.ok(
                processedIds.includes('foobar'),
                'pipeline2 should have reprocessed foobar after remove()'
            );

            await pipeline2.close();
            await c1.database.close();
            await c2.database.close();
        });
    });
});
