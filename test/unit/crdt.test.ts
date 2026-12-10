import assert from 'assert';
import AsyncTestUtil, { clone, waitUntil } from 'async-test-util';

import { wrappedValidateAjvStorage } from '../../plugins/validate-ajv/index.mjs';
import {
    schemaObjects,
    schemas,
    HumanDocumentType,
    ensureReplicationHasNoErrors
} from '../../plugins/test-utils/index.mjs';
import {
    createRxDatabase,
    randomToken,
    addRxPlugin,
    RxJsonSchema,
    ensureNotFalsy,
    RxCollection,
    RxDocument,
    RxError,
    CRDTDocumentField,
    fillWithDefaultSettings,
    defaultHashSha256,
    RxConflictHandlerOutput,
    rxStorageInstanceToReplicationHandler,
    RxReplicationWriteToMasterRow,
    defaultConflictHandler,
    RxConflictHandler,
    createBlob
} from '../../plugins/core/index.mjs';



import {
    getCRDTSchemaPart,
    RxDBcrdtPlugin,
    getCRDTConflictHandler
} from '../../plugins/crdt/index.mjs';
import { RxDBUpdatePlugin } from '../../plugins/update/index.mjs';
addRxPlugin(RxDBUpdatePlugin);
addRxPlugin(RxDBcrdtPlugin);
import config from './config.ts';
import { replicateRxCollection } from '../../plugins/replication/index.mjs';
import { ReplicationPullHandler, ReplicationPushHandler } from '../../plugins/core/index.mjs';

describe('crdt.test.ts', () => {
    type WithCRDTs<RxDocType> = RxDocType & {
        crdts?: CRDTDocumentField<RxDocType>;
    };
    function enableCRDTinSchema<RxDocType>(schema: RxJsonSchema<RxDocType>): RxJsonSchema<WithCRDTs<RxDocType>> {
        const ret: RxJsonSchema<WithCRDTs<RxDocType>> = clone(schema);
        ret.crdt = {
            field: 'crdts'
        };
        ret.properties.crdts = getCRDTSchemaPart();
        return ret;
    }


    async function getCRDTCollection<RxDocType = HumanDocumentType>(
        schema: RxJsonSchema<RxDocType> = schemas.human as any
    ): Promise<RxCollection<WithCRDTs<RxDocType>>> {
        const useSchema = enableCRDTinSchema(schema);
        const db = await createRxDatabase({
            name: randomToken(10),
            /**
             * Use the validator in tests to ensure we do not write
             * broken data.
             */
            storage: wrappedValidateAjvStorage({
                storage: config.storage.getStorage(),
            }),
            multiInstance: false
        });
        await db.addCollections({
            docs: {
                schema: useSchema
            }
        });

        return db.docs;
    }

    describe('collection creation', () => {
        it('should throw if the wrong conflict handler is set', async () => {
            const useSchema = enableCRDTinSchema(schemas.human as any);
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                multiInstance: false
            });
            await AsyncTestUtil.assertThrows(
                () => db.addCollections({
                    docs: {
                        schema: useSchema,
                        conflictHandler: ((() => { }) as any)
                    }
                }),
                'RxError',
                'CRDT3'
            );
            db.close();
        });
        it('should automatically set the CRDT conflict handler', async () => {
            const collection = await getCRDTCollection();
            assert.ok(collection.conflictHandler !== defaultConflictHandler);
            collection.database.close();
        });
    });


    describe('.insert()', () => {
        it('should insert a document and initialize the crdt state', async () => {
            const collection = await getCRDTCollection();
            const writeData = schemaObjects.humanData();
            const doc = await collection.insert(writeData);
            assert.ok(doc);
            const docData = doc.toJSON(true);
            assert.ok(docData.crdts);
            const firstOp = docData.crdts.operations[0][0];
            assert.ok(firstOp);
            assert.strictEqual(firstOp.body[0].ifMatch?.$set?.passportId, writeData.passportId);

            collection.database.close();
        });
        it('should insert document via bulkInsert', async () => {
            const collection = await getCRDTCollection();
            const writeData = schemaObjects.humanData();
            await collection.bulkInsert([writeData]);
            const doc = await collection.findOne().exec(true);
            assert.ok(doc);
            const docData = doc.toJSON(true);
            assert.ok(docData.crdts);
            const firstOp = docData.crdts.operations[0][0];
            assert.ok(firstOp);
            assert.strictEqual(firstOp.body[0].ifMatch?.$set?.passportId, writeData.passportId);

            collection.database.close();
        });
        it('should insert an RxDocument instance of another collection with a new crdt state', async () => {
            const collection = await getCRDTCollection();
            const otherCollection = await getCRDTCollection();
            const sourceDoc = await collection.insert(schemaObjects.humanData());
            await sourceDoc.updateCRDT({
                ifMatch: {
                    $set: {
                        age: 99
                    }
                }
            });
            const latest = sourceDoc.getLatest();

            const copy = await otherCollection.insert(latest);
            const docData = copy.toJSON(true);
            assert.strictEqual(docData.age, 99);
            const crdts = ensureNotFalsy(docData.crdts);
            assert.strictEqual(crdts.operations.length, 1);
            const firstOp = crdts.operations[0][0];
            assert.strictEqual(firstOp.creator, await otherCollection.database.storageToken);
            assert.strictEqual(firstOp.body[0].ifMatch?.$set?.passportId, latest.passportId);
            assert.strictEqual(firstOp.body[0].ifMatch?.$set?.age, 99);

            collection.database.close();
            otherCollection.database.close();
        });
        it('should not mutate the given document data and accept frozen data', async () => {
            const collection = await getCRDTCollection();

            const writeData = schemaObjects.humanData();
            const writeDataBefore = clone(writeData);
            await collection.insert(writeData);
            assert.deepStrictEqual(writeData, writeDataBefore);

            const bulkWriteData = schemaObjects.humanData();
            const bulkWriteDataBefore = clone(bulkWriteData);
            await collection.bulkInsert([bulkWriteData]);
            assert.deepStrictEqual(bulkWriteData, bulkWriteDataBefore);

            const frozenData = Object.freeze(schemaObjects.humanData());
            const doc = await collection.insert(frozenData);
            const docData = doc.toJSON(true);
            assert.strictEqual(docData.passportId, frozenData.passportId);
            assert.ok(docData.crdts);
            assert.strictEqual(
                docData.crdts.operations[0][0].body[0].ifMatch?.$set?.passportId,
                frozenData.passportId
            );

            collection.database.close();
        });
    });
    describe('.insertCRDT()', () => {
        it('should insert the document', async () => {
            const collection = await getCRDTCollection();
            const writeData = schemaObjects.humanData();

            const doc1 = await collection.insertCRDT({
                ifMatch: {
                    $set: writeData
                }
            });
            const doc2 = await collection.insertCRDT({
                ifMatch: {
                    $set: Object.assign({}, writeData, { firstName: 'foobar' })
                }
            });
            assert.ok(doc1 !== doc2);
            assert.strictEqual(doc2.getLatest().firstName, 'foobar');

            collection.database.close();
        });
        /**
         * @link https://github.com/pubkey/rxdb/pull/5423
         */
        it('should insert the document with undefined argument', async () => {

            let useSchema = clone(schemas.human);
            useSchema.properties.optional_value = {
                type: 'string'
            };
            useSchema = enableCRDTinSchema(useSchema);
            const db = await createRxDatabase({
                name: randomToken(10),
                /**
                 * Use the validator in tests to ensure we do not write
                 * broken data.
                 */
                storage: wrappedValidateAjvStorage({
                    storage: config.storage.getStorage(),
                }),
                multiInstance: false
            });
            await db.addCollections({
                docs: {
                    schema: useSchema
                }
            });
            const collection = db.docs;

            const writeData = schemaObjects.humanData('insert-me');
            (writeData as any).optional_value = undefined;
            const doc1 = await collection.insert(writeData);
            assert.strictEqual(doc1.getLatest().optional_value, undefined);

            collection.database.close();
        });
        it('should update the document that another instance inserted after a query of this instance', async () => {
            if (!config.storage.hasMultiInstance) {
                return;
            }
            const name = randomToken(10);
            const createDb = async () => {
                const db = await createRxDatabase<{ docs: RxCollection<WithCRDTs<HumanDocumentType>>; }>({
                    name,
                    storage: config.storage.getStorage(),
                    multiInstance: true,
                    ignoreDuplicate: true
                });
                await db.addCollections({
                    docs: {
                        schema: enableCRDTinSchema(schemas.human)
                    }
                });
                return db;
            };
            const dbA = await createDb();
            const dbB = await createDb();
            const writeData = schemaObjects.humanData('foobar', 1);

            assert.strictEqual(await dbB.docs.findOne(writeData.passportId).exec(), null);
            await dbA.docs.insertCRDT({
                ifMatch: {
                    $set: writeData
                }
            });

            const doc = await dbB.docs.insertCRDT({
                ifMatch: {
                    $set: Object.assign({}, writeData, { firstName: 'changed' })
                }
            });
            assert.strictEqual(doc.getLatest().firstName, 'changed');
            await waitUntil(async () => {
                const found = await dbA.docs.findOne(writeData.passportId).exec(true);
                return found.firstName === 'changed';
            });

            await dbA.close();
            await dbB.close();
        });
        it('should respect the if-else logic', async () => {
            const collection = await getCRDTCollection();
            const writeData = schemaObjects.humanData('foobar', 1);

            const doc1 = await collection.insert(writeData);
            const doc2 = await collection.insertCRDT({
                selector: {
                    passportId: {
                        $exists: true
                    }
                },
                ifMatch: {
                    $inc: {
                        age: 1
                    }
                },
                ifNotMatch: {
                    $set: writeData
                }
            });
            assert.ok(doc1 !== doc2);
            assert.strictEqual(doc2.getLatest().age, 2);

            collection.database.close();
        });
        it('should merge the conditional insert of two clients', async () => {
            const clientACollection = await getCRDTCollection();
            const clientBCollection = await getCRDTCollection();
            const writeData = schemaObjects.humanData('foobar', 1);

            const [docA, docB] = await Promise.all(
                [clientACollection, clientBCollection].map(collection => collection.insertCRDT({
                    selector: {
                        age: {
                            $gte: 1
                        }
                    },
                    ifMatch: {
                        $inc: {
                            age: 1
                        }
                    },
                    ifNotMatch: {
                        $set: writeData
                    }
                }))
            );
            assert.strictEqual(docA.age, 1);
            assert.strictEqual(docB.age, 1);

            const resolved = await clientACollection.conflictHandler.resolve({
                newDocumentState: docA.toMutableJSON(true),
                realMasterState: docB.toMutableJSON(true)
            }, 'crdt-conditional-insert');

            // one client has set the document data, the other one incremented the age
            assert.strictEqual(resolved.age, 2);
            assert.strictEqual(resolved.firstName, writeData.firstName);

            clientACollection.database.close();
            clientBCollection.database.close();
        });
        it('should keep the default values on a conditional insert', async () => {
            type DocType = {
                passportId: string;
                firstName: string;
                score?: number;
            };
            const schemaWithDefault: RxJsonSchema<DocType> = {
                version: 0,
                primaryKey: 'passportId',
                type: 'object',
                properties: {
                    passportId: { type: 'string', maxLength: 100 },
                    firstName: { type: 'string', maxLength: 100 },
                    score: { type: 'integer', minimum: 0, maximum: 1000, default: 5 }
                },
                required: ['firstName', 'passportId']
            };
            const clientACollection = await getCRDTCollection<DocType>(schemaWithDefault);
            const clientBCollection = await getCRDTCollection<DocType>(schemaWithDefault);

            const [docA, docB] = await Promise.all(
                [clientACollection, clientBCollection].map(collection => collection.insertCRDT({
                    selector: {
                        firstName: 'Alice'
                    },
                    ifMatch: {
                        $inc: {
                            score: 1
                        }
                    },
                    ifNotMatch: {
                        $set: {
                            passportId: 'foobar',
                            firstName: 'Alice'
                        }
                    }
                }))
            );
            assert.strictEqual(docA.score, 5);
            assert.strictEqual(docB.score, 5);

            const resolved = await clientACollection.conflictHandler.resolve({
                newDocumentState: docA.toMutableJSON(true),
                realMasterState: docB.toMutableJSON(true)
            }, 'crdt-conditional-insert-defaults');
            assert.strictEqual(resolved.score, 6);
            assert.strictEqual(resolved.firstName, 'Alice');

            clientACollection.database.close();
            clientBCollection.database.close();
        });
        it('should set the composite primary key without a condition on the primary key', async () => {
            type DocType = {
                id?: string;
                firstName: string;
                lastName: string;
                age?: number;
            };
            const schemaWithCompositePrimary: RxJsonSchema<DocType> = {
                version: 0,
                primaryKey: {
                    key: 'id',
                    fields: ['firstName', 'lastName'],
                    separator: '|'
                },
                type: 'object',
                properties: {
                    id: { type: 'string', maxLength: 100 },
                    firstName: { type: 'string', maxLength: 40 },
                    lastName: { type: 'string', maxLength: 40 },
                    age: { type: 'integer', minimum: 0, maximum: 150 }
                },
                required: ['id', 'firstName', 'lastName']
            };
            const clientACollection = await getCRDTCollection<DocType>(schemaWithCompositePrimary);
            const clientBCollection = await getCRDTCollection<DocType>(schemaWithCompositePrimary);

            const [docA, docB] = await Promise.all(
                [clientACollection, clientBCollection].map(collection => collection.insertCRDT({
                    selector: {
                        age: {
                            $gte: 1
                        }
                    },
                    ifMatch: {
                        $inc: {
                            age: 1
                        }
                    },
                    ifNotMatch: {
                        $set: {
                            firstName: 'Alice',
                            lastName: 'Wilson',
                            age: 1
                        }
                    }
                }))
            );
            assert.strictEqual(docA.primary, 'Alice|Wilson');
            const operations = ensureNotFalsy(docA.toJSON().crdts).operations.flat();
            operations.forEach(operation => operation.body.forEach(entry => {
                assert.strictEqual(Object.keys(entry.selector ? entry.selector : {}).includes('id'), false);
            }));

            const resolved = await clientACollection.conflictHandler.resolve({
                newDocumentState: docA.toMutableJSON(true),
                realMasterState: docB.toMutableJSON(true)
            }, 'crdt-conditional-insert-composite-primary');
            assert.strictEqual(resolved.id, 'Alice|Wilson');
            assert.strictEqual(resolved.age, 2);

            clientACollection.database.close();
            clientBCollection.database.close();
        });
    });
    describe('.remove()', () => {
        it('should delete the document via .remove', async () => {
            const collection = await getCRDTCollection();
            const doc = await collection.insert(schemaObjects.humanData('foobar', 1));
            await doc.remove();

            const docsAfter = await collection.find().exec();
            assert.deepStrictEqual(docsAfter.map(d => d.toJSON(true)), []);

            const secondOp = ensureNotFalsy(doc.getLatest().toJSON()).crdts?.operations[1][0];
            assert.ok(secondOp);
            assert.strictEqual(secondOp.body[0].ifMatch?.$set?._deleted, true);

            collection.database.close();
        });
        it('should run the preRemove and postRemove hooks on remove() and incrementalRemove()', async () => {
            const collection = await getCRDTCollection();
            const calls: string[] = [];
            collection.preRemove((data) => {
                calls.push('pre:' + data.passportId);
            }, false);
            collection.postRemove((data) => {
                calls.push('post:' + data.passportId);
            }, false);
            const docA = await collection.insert(schemaObjects.humanData('a', 1));
            const docB = await collection.insert(schemaObjects.humanData('b', 1));

            await docA.remove();
            await docB.incrementalRemove();

            assert.deepStrictEqual(calls, [
                'pre:a',
                'post:a',
                'pre:b',
                'post:b'
            ]);
            assert.strictEqual(docA.getLatest().deleted, true);
            assert.strictEqual(docB.getLatest().deleted, true);

            collection.database.close();
        });
    });

    describe('.incrementalPatch()', () => {
        it('should update the document', async () => {
            const collection = await getCRDTCollection();
            const doc = await collection.insert(schemaObjects.humanData('foobar', 1));
            await doc.incrementalPatch({
                age: 10
            });
            assert.strictEqual(
                doc.getLatest().age,
                10
            );

            const secondOp = ensureNotFalsy(doc.getLatest().toJSON()).crdts?.operations[1][0];
            assert.ok(secondOp);
            assert.strictEqual(secondOp.body[0].ifMatch?.$set?.age, 10);

            collection.database.close();
        });
    });

    /**
     * For some method it is no longer allowed to
     * call them because it might break the document state
     * when the operations are not CRDTs.
     */
    describe('disallowed methods', () => {
        it('should throw on incrementalModify', async () => {
            const collection = await getCRDTCollection();
            const doc = await collection.insert(schemaObjects.humanData('foobar', 1));

            await AsyncTestUtil.assertThrows(
                () => doc.incrementalModify(d => d),
                'RxError',
                'CRDT2'
            );

            collection.database.close();
        });
        it('should throw on modify', async () => {
            const collection = await getCRDTCollection();
            const doc = await collection.insert(schemaObjects.humanData('foobar', 1));

            await AsyncTestUtil.assertThrows(
                () => doc.modify(d => d),
                'RxError',
                'CRDT4'
            );

            collection.database.close();
        });
        it('should return a rejected promise instead of throwing synchronously', async () => {
            const collection = await getCRDTCollection();
            const doc = await collection.insert(schemaObjects.humanData('foobar', 1));

            const promises = [
                doc.modify(d => d),
                doc.incrementalModify(d => d)
            ];
            const errorCodes = await Promise.all(
                promises.map(promise => promise.then(
                    () => 'resolved',
                    (err: RxError) => err.code
                ))
            );
            assert.deepStrictEqual(errorCodes, ['CRDT4', 'CRDT2']);

            collection.database.close();
        });
    });

    describe('redirected methods', () => {
        it('should redirect patch through updateCRDT', async () => {
            const collection = await getCRDTCollection();
            const doc = await collection.insert(schemaObjects.humanData('foobar', 1));

            await doc.patch({ age: 50 });
            const latest = doc.getLatest();
            assert.strictEqual(latest.age, 50);

            const crdts = latest.toJSON().crdts;
            assert.ok(crdts);
            assert.ok(crdts.operations.length > 1);

            collection.database.close();
        });
        it('should redirect incrementalUpdate through updateCRDT', async () => {
            const collection = await getCRDTCollection();
            const doc = await collection.insert(schemaObjects.humanData('foobar', 1));

            const updatedDoc = await doc.incrementalUpdate({
                $inc: {
                    age: 1
                }
            });
            assert.strictEqual(updatedDoc.age, 2);

            const crdts = ensureNotFalsy(updatedDoc.toJSON().crdts);
            assert.strictEqual(crdts.operations.length, 2);
            assert.deepStrictEqual(crdts.operations[1][0].body[0].ifMatch, {
                $inc: {
                    age: 1
                }
            });

            collection.database.close();
        });
        it('patch() and incrementalPatch() with an undefined value must store an operation that removes the field', async () => {
            type DocType = {
                id: string;
                name: string;
                note?: string;
                assignee?: {
                    name: string;
                    email?: string;
                };
            };
            const schema: RxJsonSchema<DocType> = {
                version: 0,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    },
                    name: {
                        type: 'string'
                    },
                    note: {
                        type: 'string'
                    },
                    assignee: {
                        type: 'object',
                        properties: {
                            name: {
                                type: 'string'
                            },
                            email: {
                                type: 'string'
                            }
                        },
                        required: ['name']
                    }
                },
                required: ['id', 'name']
            };
            const collection = await getCRDTCollection<DocType>(schema);
            const conflictHandler: RxConflictHandler<WithCRDTs<DocType>> = collection.conflictHandler;

            /**
             * Replays the operations of the document
             * like they arrive on another instance after
             * they have been sent as JSON.
             */
            async function replayFromJson(doc: RxDocument<WithCRDTs<DocType>>) {
                const state = JSON.parse(JSON.stringify(doc.toJSON(true)));
                const resolved = await conflictHandler.resolve({
                    newDocumentState: state,
                    realMasterState: state
                }, 'crdt-test');
                return resolved;
            }

            const methods = ['patch', 'incrementalPatch'] as const;
            for (const method of methods) {
                let doc = await collection.insert({
                    id: method,
                    name: 'Learn RxDB',
                    note: 'remove me',
                    assignee: {
                        name: 'Alice',
                        email: 'alice@example.com'
                    }
                });

                doc = await doc[method]({ note: undefined });
                assert.strictEqual(doc.note, undefined);
                assert.strictEqual(Object.prototype.hasOwnProperty.call(doc.toJSON(), 'note'), false);
                let replayed = await replayFromJson(doc);
                assert.strictEqual(Object.prototype.hasOwnProperty.call(replayed, 'note'), false);
                assert.strictEqual(replayed.name, 'Learn RxDB');

                // undefined together with other values
                doc = await doc[method]({ note: 'again' });
                doc = await doc[method]({ name: 'Learn CRDTs', note: undefined });
                assert.strictEqual(doc.name, 'Learn CRDTs');
                replayed = await replayFromJson(doc);
                assert.strictEqual(Object.prototype.hasOwnProperty.call(replayed, 'note'), false);
                assert.strictEqual(replayed.name, 'Learn CRDTs');

                // nested undefined value
                doc = await doc[method]({
                    assignee: {
                        name: 'Bob',
                        email: undefined
                    }
                });
                replayed = await replayFromJson(doc);
                assert.deepStrictEqual(replayed.assignee, { name: 'Bob' });
                assert.deepStrictEqual(
                    JSON.parse(JSON.stringify(doc.toJSON().assignee)),
                    { name: 'Bob' }
                );

                // the document must still be writable
                doc = await doc[method]({ note: 'new note' });
                assert.strictEqual(doc.note, 'new note');
            }

            collection.database.close();
        });
        it('should redirect incrementalRemove through updateCRDT', async () => {
            const collection = await getCRDTCollection();
            const doc = await collection.insert(schemaObjects.humanData('foobar', 1));

            await doc.incrementalRemove();
            const latest = doc.getLatest();
            assert.strictEqual(latest.deleted, true);

            collection.database.close();
        });
        it('should redirect update through updateCRDT', async () => {
            const collection = await getCRDTCollection();
            const doc = await collection.insert(schemaObjects.humanData('foobar', 1));

            await doc.update({ $set: { age: 99 } });
            const latest = doc.getLatest();
            assert.strictEqual(latest.age, 99);

            const crdts = latest.toJSON().crdts;
            assert.ok(crdts);
            assert.ok(crdts.operations.length > 1);

            collection.database.close();
        });
    });

    describe('upsert methods', () => {
        it('should remove the fields that are not part of the upserted data', async () => {
            const collection = await getCRDTCollection<{ id: string; name?: string; note?: string; }>({
                version: 0,
                primaryKey: 'id',
                type: 'object',
                properties: {
                    id: {
                        type: 'string',
                        maxLength: 100
                    },
                    name: {
                        type: 'string'
                    },
                    note: {
                        type: 'string'
                    }
                },
                required: ['id']
            });
            await collection.insert({ id: 'foobar', name: 'alice', note: 'first' });
            const doc = await collection.upsert({ id: 'foobar', name: 'bob' });
            assert.strictEqual(doc.name, 'bob');
            assert.strictEqual(doc.note, undefined);
            assert.strictEqual(doc.toJSON().crdts?.operations.length, 2);

            const inserted = await collection.upsert({ id: 'foobar2', name: 'carol' });
            assert.strictEqual(inserted.name, 'carol');
            assert.strictEqual(inserted.toJSON().crdts?.operations.length, 1);

            collection.database.close();
        });
        it('incrementalUpsert() and upsert() should run in call order with the incremental writes of the RxDocument', async () => {
            const collection = await getCRDTCollection();
            const docData = schemaObjects.humanData('foobar', 1);
            const doc = await collection.insert(docData);

            await Promise.all([
                collection.incrementalUpsert(Object.assign({}, docData, { firstName: 'upsert', lastName: 'upsert' })),
                doc.incrementalPatch({ lastName: 'patch' })
            ]);
            let latest = await collection.findOne('foobar').exec(true);
            assert.strictEqual(latest.firstName, 'upsert');
            assert.strictEqual(latest.lastName, 'patch');

            await Promise.all([
                collection.upsert(Object.assign({}, docData, { firstName: 'upsert2', lastName: 'upsert2' })),
                latest.incrementalPatch({ lastName: 'patch2' })
            ]);
            latest = await collection.findOne('foobar').exec(true);
            assert.strictEqual(latest.firstName, 'upsert2');
            assert.strictEqual(latest.lastName, 'patch2');

            collection.database.close();
        });
        (['upsert', 'incrementalUpsert', 'bulkUpsert'] as const).forEach(method => {
            it(method + '() should add the inline attachments to an existing document', async () => {
                if (!config.storage.hasAttachments) {
                    return;
                }
                const schema: RxJsonSchema<HumanDocumentType> = clone(schemas.human);
                schema.attachments = {};
                const collection = await getCRDTCollection(schema);
                const docData = schemaObjects.humanData();
                await collection.insert(Object.assign({}, docData, {
                    _attachments: [{
                        id: 'first.txt',
                        type: 'text/plain',
                        data: createBlob('first', 'text/plain')
                    }]
                }));

                const upsertData = Object.assign({}, docData, {
                    age: 99,
                    _attachments: [{
                        id: 'second.txt',
                        type: 'text/plain',
                        data: createBlob('second', 'text/plain')
                    }]
                });
                let doc: RxDocument<WithCRDTs<HumanDocumentType>>;
                if (method === 'bulkUpsert') {
                    const result = await collection.bulkUpsert([upsertData]);
                    assert.deepStrictEqual(result.error, []);
                    doc = result.success[0];
                } else {
                    doc = await collection[method](upsertData);
                }
                assert.strictEqual(doc.age, 99);
                assert.deepStrictEqual(doc.allAttachments().map(a => a.id).sort(), ['first.txt', 'second.txt']);
                const text = await ensureNotFalsy(doc.getAttachment('second.txt')).getStringData();
                assert.strictEqual(text, 'second');

                const docFromQuery = await collection.findOne(docData.passportId).exec(true);
                assert.deepStrictEqual(docFromQuery.allAttachments().map(a => a.id).sort(), ['first.txt', 'second.txt']);

                collection.database.close();
            });
            it(method + '() should remove the other attachments with deleteExistingAttachments', async () => {
                if (!config.storage.hasAttachments) {
                    return;
                }
                const schema: RxJsonSchema<HumanDocumentType> = clone(schemas.human);
                schema.attachments = {};
                const collection = await getCRDTCollection(schema);
                const docData = schemaObjects.humanData();
                await collection.insert(Object.assign({}, docData, {
                    _attachments: [{
                        id: 'first.txt',
                        type: 'text/plain',
                        data: createBlob('first', 'text/plain')
                    }]
                }));

                const upsertData = Object.assign({}, docData, {
                    _attachments: [{
                        id: 'second.txt',
                        type: 'text/plain',
                        data: createBlob('second', 'text/plain')
                    }]
                });
                const options = { deleteExistingAttachments: true };
                let doc: RxDocument<WithCRDTs<HumanDocumentType>>;
                if (method === 'bulkUpsert') {
                    doc = (await collection.bulkUpsert([upsertData], options)).success[0];
                } else {
                    doc = await collection[method](upsertData, options);
                }
                assert.deepStrictEqual(doc.allAttachments().map(a => a.id), ['second.txt']);
                collection.database.close();
            });
        });
    });
    describe('.updateCRDT()', () => {
        return; // TODO
        it('should update the document via CRDT', async () => {
            const collection = await getCRDTCollection();
            const doc = await collection.insert(schemaObjects.humanData('foobar', 1));
            await doc.updateCRDT({
                ifMatch: {
                    $inc: {
                        age: 1
                    }
                }
            });
            assert.strictEqual(
                doc.age,
                2
            );

            const secondOp = ensureNotFalsy(doc.toJSON()).crdts?.operations[1][0];
            assert.ok(secondOp);
            assert.strictEqual(secondOp.body[0].ifMatch?.$inc?.age, 1);

            collection.database.close();
        });
        it('should delete the document via CRDT', async () => {
            const collection = await getCRDTCollection();
            const doc = await collection.insert(schemaObjects.humanData('foobar', 1));
            await doc.updateCRDT({
                ifMatch: {
                    $set: {
                        _deleted: true
                    }
                }
            });

            const docsAfter = await collection.find().exec();
            assert.deepStrictEqual(docsAfter.map(d => d.toJSON(true)), []);

            const secondOp = ensureNotFalsy(doc.toJSON()).crdts?.operations[1][0];
            assert.ok(secondOp);
            assert.strictEqual(secondOp.body[0].ifMatch?.$set?._deleted, true);

            collection.database.close();
        });
    });

    describe('conflict handling', () => {
        const schema = enableCRDTinSchema(fillWithDefaultSettings(schemas.human));
        let conflictHandler: RxConflictHandler<any>;
        describe('init', () => {
            it('init', () => {
                conflictHandler = getCRDTConflictHandler<WithCRDTs<HumanDocumentType>>(
                    defaultHashSha256,
                    schema
                );
            });
        });
        describe('.getCRDTConflictHandler()', () => {
            it('should merge 2 inserts correctly', async () => {
                const writeData = schemaObjects.humanData();
                async function getDoc() {
                    const c = await getCRDTCollection();
                    const doc = await c.insert(writeData);
                    return doc;
                }
                const doc1 = await getDoc();
                const doc2 = await getDoc();

                const mustBeEqual = await conflictHandler.isEqual(
                    doc1.toMutableJSON(true),
                    doc1.toMutableJSON(true)
                    , 'text-crdt'
                );
                assert.strictEqual(mustBeEqual, true);

                const resolved: RxConflictHandlerOutput<any> = await conflictHandler.resolve({
                    newDocumentState: doc1.toMutableJSON(true),
                    realMasterState: doc2.toMutableJSON(true)
                }, 'text-crdt');
                const crdtData: CRDTDocumentField<any> = (resolved as any).crdts;
                assert.strictEqual(crdtData.operations[0].length, 2);

                doc1.collection.database.close();
                doc2.collection.database.close();
            });
            it('should preserve schema default values during conflict resolution', async () => {
                /**
                 * When a schema has default values and a document is inserted
                 * without providing those fields, the default values must be
                 * included in the CRDT operations. Otherwise, rebuildFromCRDT
                 * (used during conflict resolution) will lose the default values.
                 */
                type DocType = {
                    passportId: string;
                    firstName: string;
                    lastName: string;
                    age: number;
                    score?: number;
                };
                const schemaWithDefault: RxJsonSchema<DocType> = {
                    version: 0,
                    primaryKey: 'passportId',
                    type: 'object',
                    properties: {
                        passportId: { type: 'string', maxLength: 100 },
                        firstName: { type: 'string', maxLength: 100 },
                        lastName: { type: 'string' },
                        age: { type: 'integer', minimum: 0, maximum: 150 },
                        score: { type: 'integer', minimum: 0, maximum: 1000, default: 0 }
                    },
                    required: ['firstName', 'lastName', 'passportId', 'age']
                };

                // Insert on two separate databases (simulating two clients)
                async function getDocFromNewDb() {
                    const c = await getCRDTCollection<DocType>(schemaWithDefault);
                    const doc = await c.insert({
                        passportId: 'foobar',
                        firstName: 'Alice',
                        lastName: 'Smith',
                        age: 25
                        // score is NOT provided, should use default: 0
                    });
                    return doc;
                }
                const doc1 = await getDocFromNewDb();
                const doc2 = await getDocFromNewDb();

                // Both should have score=0 from the default
                assert.strictEqual(doc1.getLatest().score, 0);
                assert.strictEqual(doc2.getLatest().score, 0);

                // Resolve a conflict between the two versions
                const schemaFilled = enableCRDTinSchema(fillWithDefaultSettings(schemaWithDefault));
                const handler = getCRDTConflictHandler<WithCRDTs<DocType>>(
                    defaultHashSha256,
                    schemaFilled
                );

                const resolved = await handler.resolve({
                    newDocumentState: doc1.toMutableJSON(true) as any,
                    realMasterState: doc2.toMutableJSON(true) as any
                }, 'test-defaults');

                // After conflict resolution, the default value must be preserved
                assert.strictEqual((resolved as any).score, 0,
                    'Default value "score" was lost during conflict resolution rebuild');

                doc1.collection.database.close();
                doc2.collection.database.close();
            });
            it('should preserve the composite primary key during conflict resolution', async () => {
                /**
                 * When a schema uses a composite primary key, the value of the
                 * primary key field is computed from the other fields by RxDB
                 * and is not provided by the user during insert.
                 * The CRDT operation must include the computed primary key,
                 * otherwise rebuildFromCRDT (used during conflict resolution)
                 * will produce a document with a missing primary key field.
                 */
                type CompositeDocType = {
                    id: string;
                    firstName: string;
                    lastName: string;
                    age: number;
                };
                const compositeSchema: RxJsonSchema<CompositeDocType> = {
                    version: 0,
                    primaryKey: {
                        key: 'id',
                        fields: ['firstName', 'age'],
                        separator: '|'
                    },
                    type: 'object',
                    properties: {
                        id: { type: 'string', maxLength: 100 },
                        firstName: { type: 'string', maxLength: 100 },
                        lastName: { type: 'string' },
                        age: { type: 'integer', minimum: 0, maximum: 150 }
                    },
                    required: ['id', 'firstName', 'lastName', 'age']
                };

                async function getDocFromNewDb() {
                    const c = await getCRDTCollection<CompositeDocType>(compositeSchema);
                    const doc = await c.insert({
                        firstName: 'Alice',
                        lastName: 'Smith',
                        age: 25
                        // id is NOT provided, must be auto-computed by RxDB
                    } as CompositeDocType);
                    return doc;
                }
                const doc1 = await getDocFromNewDb();
                const doc2 = await getDocFromNewDb();

                // Both must have the auto-computed composite primary key
                assert.strictEqual(doc1.getLatest().id, 'Alice|25');
                assert.strictEqual(doc2.getLatest().id, 'Alice|25');

                // Resolve a conflict between the two versions.
                const schemaFilled = enableCRDTinSchema(fillWithDefaultSettings(compositeSchema));
                const handler = getCRDTConflictHandler<WithCRDTs<CompositeDocType>>(
                    defaultHashSha256,
                    schemaFilled
                );

                const resolved = await handler.resolve({
                    newDocumentState: doc1.toMutableJSON(true) as any,
                    realMasterState: doc2.toMutableJSON(true) as any
                }, 'test-composite-primary');

                // After conflict resolution, the composite primary key must be preserved.
                assert.strictEqual((resolved as any).id, 'Alice|25',
                    'Composite primary key "id" was lost during conflict resolution rebuild');

                doc1.collection.database.close();
                doc2.collection.database.close();
            });
        });
        describe('conflicts during replication', () => {
            if (!config.storage.hasReplication) {
                return;
            }
            const REPLICATION_IDENTIFIER_TEST = 'replication-crdt-tests';
            type TestDocType = WithCRDTs<HumanDocumentType>;
            type CheckpointType = any;
            function getPullHandler(
                remoteCollection: RxCollection<TestDocType>
            ): ReplicationPullHandler<TestDocType, CheckpointType> {
                const helper = rxStorageInstanceToReplicationHandler(
                    remoteCollection.storageInstance,
                    remoteCollection.database.conflictHandler as any,
                    remoteCollection.database.token
                );
                const handler: ReplicationPullHandler<TestDocType, CheckpointType> = async (
                    latestPullCheckpoint: CheckpointType | null,
                    batchSize: number
                ) => {
                    const result = await helper.masterChangesSince(latestPullCheckpoint, batchSize);
                    return result;
                };
                return handler;
            }
            function getPushHandler(
                remoteCollection: RxCollection<TestDocType>
            ): ReplicationPushHandler<TestDocType> {
                const helper = rxStorageInstanceToReplicationHandler(
                    remoteCollection.storageInstance,
                    remoteCollection.conflictHandler,
                    remoteCollection.database.token
                );
                const handler: ReplicationPushHandler<TestDocType> = async (
                    rows: RxReplicationWriteToMasterRow<TestDocType>[]
                ) => {
                    const result = await helper.masterWrite(rows);
                    return result;
                };
                return handler;
            }
            async function replicateOnce(
                clientCollection: RxCollection<TestDocType>,
                serverCollection: RxCollection<TestDocType>
            ) {
                const pullHandler = getPullHandler(serverCollection);
                const pushHandler = getPushHandler(serverCollection);
                const replicationState = replicateRxCollection({
                    collection: clientCollection,
                    replicationIdentifier: REPLICATION_IDENTIFIER_TEST,
                    live: false,
                    pull: {
                        batchSize: 10,
                        async handler(lastPulledCheckpoint, batchSize) {
                            const ret = await pullHandler(lastPulledCheckpoint, batchSize);
                            return ret;
                        }
                    },
                    push: {
                        batchSize: 10,
                        async handler(docs) {
                            const ret = await pushHandler(docs);
                            return ret;
                        }
                    }
                });
                ensureReplicationHasNoErrors(replicationState);

                await replicationState.awaitInSync();
                await replicationState.cancel();
            }
            [
                'insert',
                'insertCRDT',
                'upsert',
                'incrementalUpsert'
            ].forEach(method => {
                it('a re-insert of a deleted document via ' + method + '() must survive a merge with a concurrent change', async () => {
                    const clientACollection = await getCRDTCollection();
                    const clientBCollection = await getCRDTCollection();
                    const serverCollection = await getCRDTCollection();

                    const writeData = schemaObjects.humanData('foobar', 0);
                    await clientACollection.insert(writeData);
                    await replicateOnce(clientACollection, serverCollection);
                    await replicateOnce(clientBCollection, serverCollection);

                    const docA = await clientACollection.findOne().exec(true);
                    await docA.remove();
                    const docB = await clientBCollection.findOne().exec(true);
                    await docB.updateCRDT({ ifMatch: { $inc: { age: 1 } } });
                    await replicateOnce(clientACollection, serverCollection);
                    await replicateOnce(clientBCollection, serverCollection);

                    const reinsertData = Object.assign({}, writeData, { lastName: 'reinserted' });
                    if (method === 'insertCRDT') {
                        await clientACollection.insertCRDT({ ifMatch: { $set: reinsertData } });
                    } else {
                        await (clientACollection as any)[method](reinsertData);
                    }
                    await replicateOnce(clientACollection, serverCollection);
                    await replicateOnce(clientBCollection, serverCollection);

                    for (const collection of [clientACollection, clientBCollection, serverCollection]) {
                        const docsAfter = await collection.find().exec();
                        assert.deepStrictEqual(docsAfter.map(d => d.lastName), ['reinserted']);
                        assert.strictEqual(docsAfter[0].age, 0);
                    }

                    await clientACollection.database.close();
                    await clientBCollection.database.close();
                    await serverCollection.database.close();
                });
            });
            it('should merge the +1 increments', async () => {
                const clientACollection = await getCRDTCollection();
                const clientBCollection = await getCRDTCollection();
                const serverCollection = await getCRDTCollection();

                // first replicate the document once
                const writeData = schemaObjects.humanData('foobar', 0);
                await clientACollection.insert(writeData);
                await replicateOnce(clientACollection, serverCollection);

                await replicateOnce(clientBCollection, serverCollection);

                const docA = await clientACollection.findOne().exec(true);
                const docB = await clientBCollection.findOne().exec(true);
                assert.ok(docB);


                // update on both sides while 'offline'
                await Promise.all(
                    [docA, docB].map(doc => doc.updateCRDT({
                        ifMatch: {
                            $inc: {
                                age: 1
                            }
                        }
                    }))
                );

                assert.strictEqual(docA.getLatest().age, 1);
                assert.strictEqual(docB.getLatest().age, 1);

                await replicateOnce(clientACollection, serverCollection);
                await replicateOnce(clientBCollection, serverCollection);
                await replicateOnce(clientACollection, serverCollection);

                assert.strictEqual(docA.getLatest().age, 2);
                assert.strictEqual(docB.getLatest().age, 2);

                // must have both $inc operations
                assert.strictEqual(docA.getLatest().toJSON().crdts?.operations[1].length, 2);
                assert.strictEqual(docB.getLatest().toJSON().crdts?.operations[1].length, 2);

                clientACollection.database.close();
                clientBCollection.database.close();
                serverCollection.database.close();
            });
            (['upsert', 'bulkUpsert', 'incrementalUpsert'] as const).forEach(method => {
                it('should not lose the ' + method + '() on an existing document when it is merged with an update of another client', async () => {
                    const clientACollection = await getCRDTCollection();
                    const clientBCollection = await getCRDTCollection();
                    const serverCollection = await getCRDTCollection();

                    const writeData = schemaObjects.humanData('foobar', 0);
                    await clientACollection.insert(writeData);
                    await replicateOnce(clientACollection, serverCollection);
                    await replicateOnce(clientBCollection, serverCollection);

                    const docB = await clientBCollection.findOne().exec(true);

                    // write on both sides while 'offline'
                    const upsertData = Object.assign({}, writeData, { lastName: 'upserted' });
                    if (method === 'bulkUpsert') {
                        const result = await clientACollection.bulkUpsert([upsertData]);
                        assert.deepStrictEqual(result.error, []);
                        assert.strictEqual(result.success[0].lastName, 'upserted');
                    } else {
                        const upsertedDoc = await clientACollection[method](upsertData);
                        assert.strictEqual(upsertedDoc.lastName, 'upserted');
                    }
                    await docB.updateCRDT({
                        ifMatch: {
                            $set: {
                                firstName: 'updated'
                            }
                        }
                    });

                    await replicateOnce(clientACollection, serverCollection);
                    await replicateOnce(clientBCollection, serverCollection);
                    await replicateOnce(clientACollection, serverCollection);

                    const docA = await clientACollection.findOne().exec(true);
                    [docA, docB.getLatest()].forEach(doc => {
                        assert.strictEqual(doc.lastName, 'upserted');
                        assert.strictEqual(doc.toJSON().crdts?.operations.length, 2);
                        assert.strictEqual(doc.toJSON().crdts?.operations[1].length, 2);
                    });
                    /**
                     * Both operations are in the same row and run sorted by their creator.
                     * The upsert sets all fields, so the firstName depends on that order,
                     * but both clients must end up with the same state.
                     */
                    assert.deepStrictEqual(docA.toJSON(), docB.getLatest().toJSON());

                    clientACollection.database.close();
                    clientBCollection.database.close();
                    serverCollection.database.close();
                });
            });
            it('should keep the document deleted when it was removed via bulkRemove() or RxQuery.remove()', async () => {
                const removeMethods: ((collection: RxCollection<TestDocType>) => Promise<any>)[] = [
                    collection => collection.bulkRemove(['foobar']),
                    collection => collection.find().remove()
                ];
                for (const removeMethod of removeMethods) {
                    const clientACollection = await getCRDTCollection();
                    const clientBCollection = await getCRDTCollection();
                    const serverCollection = await getCRDTCollection();

                    await clientACollection.insert(schemaObjects.humanData('foobar', 0));
                    await replicateOnce(clientACollection, serverCollection);
                    await replicateOnce(clientBCollection, serverCollection);

                    // delete on A and update on B while 'offline'
                    await removeMethod(clientACollection);
                    const docB = await clientBCollection.findOne().exec(true);
                    await docB.updateCRDT({
                        ifMatch: {
                            $inc: {
                                age: 1
                            }
                        }
                    });

                    await replicateOnce(clientACollection, serverCollection);
                    await replicateOnce(clientBCollection, serverCollection);
                    await replicateOnce(clientACollection, serverCollection);

                    for (const collection of [clientACollection, clientBCollection, serverCollection]) {
                        const docsAfter = await collection.find().exec();
                        assert.deepStrictEqual(docsAfter.map(d => d.primary), []);
                    }

                    clientACollection.database.close();
                    clientBCollection.database.close();
                    serverCollection.database.close();
                }
            });
            it('should merge the operations of two collections of the same database', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: wrappedValidateAjvStorage({
                        storage: config.storage.getStorage(),
                    }),
                    multiInstance: false
                });
                const useSchema = enableCRDTinSchema<HumanDocumentType>(schemas.human);
                const collections = await db.addCollections<{
                    fork: RxCollection<TestDocType>;
                    master: RxCollection<TestDocType>;
                }>({
                    fork: { schema: useSchema },
                    master: { schema: useSchema }
                });
                const forkCollection = collections.fork;
                const masterCollection = collections.master;

                await forkCollection.insert(schemaObjects.humanData('foobar', 0));
                await replicateOnce(forkCollection, masterCollection);

                const forkDoc = await forkCollection.findOne().exec(true);
                const masterDoc = await masterCollection.findOne().exec(true);
                await forkDoc.updateCRDT({ ifMatch: { $inc: { age: 1 } } });
                await masterDoc.updateCRDT({ ifMatch: { $inc: { age: 10 } } });

                await replicateOnce(forkCollection, masterCollection);

                assert.strictEqual(forkDoc.getLatest().age, 11);
                assert.strictEqual(masterDoc.getLatest().age, 11);
                assert.strictEqual(forkDoc.getLatest().toJSON().crdts?.operations[1].length, 2);
                assert.deepStrictEqual(
                    forkDoc.getLatest().toJSON().crdts,
                    masterDoc.getLatest().toJSON().crdts
                );

                await db.close();
            });
        });
    });
});
