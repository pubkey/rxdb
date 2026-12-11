/**
 * this tests the reactive behaviour of RxDocument
 */

import assert from 'assert';
import AsyncTestUtil from 'async-test-util';

import config from './config.ts';
import {
    schemaObjects,
    schemas,
    humansCollection,
    HumanDocumentType
} from '../../plugins/test-utils/index.mjs';
import {
    createRxDatabase,
    randomToken,
    promiseWait,
    ensureNotFalsy
} from '../../plugins/core/index.mjs';

import {
    first,
} from 'rxjs/operators';
import type {
    RxChangeEvent,
    RxCollection
} from '../../plugins/core/index.mjs';
import { firstValueFrom } from 'rxjs';

describe('reactive-document.test.js', () => {
    describe('.save()', () => {
        describe('positive', () => {
            it('should fire on save', async () => {
                const c = await humansCollection.create(1);
                const doc = await c.findOne().exec(true);

                const oldName = doc.firstName;
                const newName = randomToken(8);

                const emittedCollection: RxChangeEvent<HumanDocumentType>[] = [];
                const colSub = c.$.subscribe(cE => {
                    emittedCollection.push(cE);
                });

                await doc.incrementalPatch({ firstName: newName });
                await AsyncTestUtil.waitUntil(() => {
                    const count = emittedCollection.length;
                    if (count > 1) {
                        throw new Error('too many events');
                    } else {
                        return emittedCollection.length === 1;
                    }
                });
                const docDataAfter = await doc.$.pipe(first()).toPromise();
                const changeEvent: any = emittedCollection[0];
                assert.strictEqual(changeEvent.documentData.firstName, newName);
                assert.strictEqual(changeEvent.previousDocumentData.firstName, oldName);


                assert.strictEqual(ensureNotFalsy(docDataAfter).passportId, doc.primary);
                assert.strictEqual(ensureNotFalsy(docDataAfter).passportId, doc.primary);
                colSub.unsubscribe();
                await c.database.close();
            });
            it('should observe a single field', async () => {
                const c = await humansCollection.create();
                const doc: any = await c.findOne().exec();
                const valueObj = {
                    v: doc.get('firstName')
                };
                const sub = doc.get$('firstName').subscribe((newVal: any) => {
                    valueObj.v = newVal;
                });
                const setName = randomToken(10);
                await doc.incrementalPatch({ firstName: setName });
                await promiseWait(5);
                assert.strictEqual(valueObj.v, setName);
                sub.unsubscribe();
                await c.database.close();
            });
            it('should observe a nested field', async () => {
                const c = await humansCollection.createNested();
                const doc = await c.findOne().exec(true);
                const valueObj = {
                    v: doc.get('mainSkill.name')
                };
                const sub = doc.get$('mainSkill.name').subscribe((newVal: any) => {
                    valueObj.v = newVal;
                });
                const setName = randomToken(10);
                await doc.incrementalPatch({
                    mainSkill: {
                        name: setName,
                        level: 10
                    }
                });
                await promiseWait(5);
                assert.strictEqual(valueObj.v, setName);
                sub.unsubscribe();
                await c.database.close();
            });
            it('get equal values when subscribing again later', async () => {
                const c = await humansCollection.create(1);
                const doc: any = await c.findOne().exec();
                let v1;
                const sub = doc.get$('firstName').subscribe((newVal: any) => v1 = newVal);
                await promiseWait(5);

                await doc.incrementalPatch({ firstName: 'foobar' });

                let v2;
                doc.get$('firstName').subscribe((newVal: any) => v2 = newVal);

                assert.strictEqual(v1, v2);
                assert.strictEqual(v1, 'foobar');
                sub.unsubscribe();
                await c.database.close();
            });
        });
        describe('negative', () => {
            it('cannot observe non-existent field', async () => {
                const c = await humansCollection.create();
                const doc: any = await c.findOne().exec();
                await AsyncTestUtil.assertThrows(
                    () => doc.get$('foobar').subscribe((newVal: any) => newVal),
                    'RxError',
                    'observe'
                );
                await c.database.close();
            });
        });
    });
    describe('.deleted$', () => {
        describe('positive', () => {
            it('deleted$ is true, on delete', async () => {
                const c = await humansCollection.create();
                const doc: any = await c.findOne().exec();
                let deleted = null;
                const sub = doc.deleted$.subscribe((v: any) => deleted = v);
                await promiseWait(5);
                assert.deepStrictEqual(deleted, false);
                await doc.remove();
                await promiseWait(5);
                assert.deepStrictEqual(deleted, true);
                sub.unsubscribe();
                await c.database.close();
            });
        });
        describe('negative', () => { });
        it('should not emit when deleted state has not changed', async () => {
            const c = await humansCollection.create(1);
            const doc = await c.findOne().exec(true);

            const emittedValues: boolean[] = [];
            const sub = doc.deleted$.subscribe((val: boolean) => {
                emittedValues.push(val);
            });

            // Wait for initial emission
            await promiseWait(50);
            assert.strictEqual(emittedValues.length, 1);
            assert.strictEqual(emittedValues[0], false);

            // Update the document without deleting it
            await doc.incrementalPatch({ firstName: 'changed1' });
            await promiseWait(50);

            // deleted$ should not emit again since deleted state is still false
            assert.strictEqual(
                emittedValues.length,
                1,
                'deleted$ should not emit when deleted state has not changed, but got ' + JSON.stringify(emittedValues)
            );

            // Update again
            await doc.incrementalPatch({ firstName: 'changed2' });
            await promiseWait(50);

            // Still should not have emitted
            assert.strictEqual(
                emittedValues.length,
                1,
                'deleted$ should still not have emitted after second update, but got ' + JSON.stringify(emittedValues)
            );

            // Now actually delete the document
            await doc.getLatest().remove();
            await promiseWait(50);

            // Now it should have emitted true
            assert.strictEqual(emittedValues.length, 2);
            assert.strictEqual(emittedValues[1], true);

            sub.unsubscribe();
            await c.database.close();
        });
    });
    describe('.$', () => {
        it('should emit a RxDocument, not only the document data', async () => {
            const c = await humansCollection.create(1);
            const doc = await c.findOne().exec(true);

            const firstEmitPromise = firstValueFrom(doc.$);
            doc.incrementalPatch({ age: 100 });

            const emitted = await firstEmitPromise;
            assert.ok(emitted.$);
            await c.database.close();
        });
    });
    describe('.get$()', () => {
        describe('positive', () => {
            it('should emit undefined for a missing free-form key that ends with $ or _', async () => {
                const db = await createRxDatabase<{ todos: RxCollection<{ id: string; meta: any; }>; }>({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                });
                const cols = await db.addCollections({
                    todos: {
                        schema: {
                            version: 0,
                            primaryKey: 'id',
                            type: 'object',
                            properties: {
                                id: {
                                    type: 'string',
                                    maxLength: 100
                                },
                                meta: {
                                    type: 'object'
                                }
                            },
                            required: ['id', 'meta']
                        }
                    }
                });
                const doc = await cols.todos.insert({
                    id: 'todo1',
                    meta: {}
                });
                const emitted: any[] = [];
                const errors: any[] = [];
                const sub1 = doc.get$('meta.price$').subscribe((v: any) => emitted.push(v));
                const sub2 = doc.get$('meta.user_').subscribe({
                    next: () => { },
                    error: (err: any) => errors.push(err)
                });
                await doc.incrementalPatch({ meta: { price$: 3 } });
                await doc.incrementalPatch({ meta: {} });
                await AsyncTestUtil.waitUntil(() => emitted.length === 3);

                assert.deepStrictEqual(emitted, [undefined, 3, undefined]);
                assert.deepStrictEqual(errors, []);

                sub1.unsubscribe();
                sub2.unsubscribe();
                await db.close();
            });
            it('should observe a field of an object without defined properties', async () => {
                const db = await createRxDatabase<{ todos: RxCollection<{ id: string; meta: any; }>; }>({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                });
                const cols = await db.addCollections({
                    todos: {
                        schema: {
                            version: 0,
                            primaryKey: 'id',
                            type: 'object',
                            properties: {
                                id: {
                                    type: 'string',
                                    maxLength: 100
                                },
                                meta: {
                                    type: 'object'
                                }
                            },
                            required: ['id', 'meta']
                        }
                    }
                });
                const doc = await cols.todos.insert({
                    id: 'todo1',
                    meta: {
                        author: 'alice',
                        nested: {
                            count: 1
                        },
                        owner: {
                            name: {
                                first: 'Alice'
                            }
                        }
                    }
                });

                assert.strictEqual(await firstValueFrom(doc.get$('meta.author')), 'alice');
                assert.strictEqual(await firstValueFrom(doc.meta.author$), 'alice');
                assert.strictEqual(await firstValueFrom(doc.meta.nested.count$), 1);
                assert.strictEqual(await firstValueFrom(doc.get$('meta.owner.name.first')), 'Alice');
                assert.strictEqual(await firstValueFrom(doc.meta.owner.name.first$), 'Alice');

                const emitted: number[] = [];
                const sub = doc.meta.nested.count$.subscribe((v: number) => emitted.push(v));
                await doc.incrementalPatch({
                    meta: {
                        author: 'alice',
                        nested: {
                            count: 2
                        },
                        owner: {
                            name: {
                                first: 'Alice'
                            }
                        }
                    }
                });
                await AsyncTestUtil.waitUntil(() => emitted.length === 2);
                assert.deepStrictEqual(emitted, [1, 2]);

                sub.unsubscribe();
                await db.close();
            });
            it('should observe a field of an object that matches its patternProperties', async () => {
                const db = await createRxDatabase<{ todos: RxCollection<{ id: string; meta: any; }>; }>({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                });
                const cols = await db.addCollections({
                    todos: {
                        schema: {
                            version: 0,
                            primaryKey: 'id',
                            type: 'object',
                            properties: {
                                id: {
                                    type: 'string',
                                    maxLength: 100
                                },
                                meta: {
                                    type: 'object',
                                    properties: {
                                        author: {
                                            type: 'string'
                                        }
                                    },
                                    patternProperties: {
                                        '^x[a-z]+$': {
                                            type: 'object',
                                            properties: {
                                                count: {
                                                    type: 'number'
                                                }
                                            }
                                        }
                                    },
                                    additionalProperties: false
                                }
                            },
                            required: ['id', 'meta']
                        }
                    }
                });
                const doc = await cols.todos.insert({
                    id: 'todo1',
                    meta: {
                        author: 'alice',
                        xfoo: {
                            count: 1
                        }
                    }
                });

                assert.strictEqual(await firstValueFrom(doc.get$('meta.author')), 'alice');
                assert.deepStrictEqual(await firstValueFrom(doc.get$('meta.xfoo')), { count: 1 });
                assert.strictEqual(await firstValueFrom(doc.get$('meta.xfoo.count')), 1);
                assert.strictEqual(await firstValueFrom(doc.meta.xfoo.count$), 1);

                await AsyncTestUtil.assertThrows(
                    () => doc.get$('meta.xfoo.cuont'),
                    'RxError',
                    'DOC4'
                );
                await AsyncTestUtil.assertThrows(
                    () => doc.get$('meta.yfoo'),
                    'RxError',
                    'DOC4'
                );

                await db.close();
            });
            it('should observe a field of an object that is defined inside of anyOf, oneOf or allOf', async () => {
                const db = await createRxDatabase<{ todos: RxCollection<{ id: string; assignee: any; reviewer: any; owner: any; }>; }>({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                });
                const personSchema = {
                    type: 'object',
                    properties: {
                        name: {
                            type: 'string'
                        }
                    }
                } as const;
                const cols = await db.addCollections({
                    todos: {
                        schema: {
                            version: 0,
                            primaryKey: 'id',
                            type: 'object',
                            properties: {
                                id: {
                                    type: 'string',
                                    maxLength: 100
                                },
                                assignee: {
                                    anyOf: [
                                        personSchema,
                                        {
                                            type: 'string'
                                        }
                                    ]
                                },
                                reviewer: {
                                    oneOf: [
                                        personSchema,
                                        {
                                            type: 'string'
                                        }
                                    ]
                                },
                                owner: {
                                    allOf: [
                                        personSchema
                                    ]
                                }
                            },
                            required: ['id']
                        }
                    }
                });
                const doc = await cols.todos.insert({
                    id: 'todo1',
                    assignee: {
                        name: 'Alice'
                    },
                    reviewer: {
                        name: 'Bob'
                    },
                    owner: {
                        name: 'Carol'
                    }
                });

                assert.strictEqual(await firstValueFrom(doc.get$('assignee.name')), 'Alice');
                assert.strictEqual(await firstValueFrom(doc.get$('reviewer.name')), 'Bob');
                assert.strictEqual(await firstValueFrom(doc.get$('owner.name')), 'Carol');

                await AsyncTestUtil.assertThrows(
                    () => doc.get$('assignee.nmae'),
                    'RxError',
                    'DOC4'
                );

                await db.close();
            });
            it('should observe a field inside of a nested object field named item', async () => {
                const db = await createRxDatabase<{ orders: RxCollection<{ id: string; order: { item: { name: string; }; }; }>; }>({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                });
                const cols = await db.addCollections({
                    orders: {
                        schema: {
                            version: 0,
                            primaryKey: 'id',
                            type: 'object',
                            properties: {
                                id: {
                                    type: 'string',
                                    maxLength: 100
                                },
                                order: {
                                    type: 'object',
                                    properties: {
                                        item: {
                                            type: 'object',
                                            properties: {
                                                name: {
                                                    type: 'string'
                                                }
                                            }
                                        }
                                    }
                                }
                            },
                            required: ['id', 'order']
                        }
                    }
                });
                const doc = await cols.orders.insert({
                    id: 'order1',
                    order: {
                        item: {
                            name: 'book'
                        }
                    }
                });

                assert.strictEqual(await firstValueFrom(doc.get$('order.item.name')), 'book');
                assert.strictEqual(await firstValueFrom((doc.order.item as any).name$), 'book');

                await db.close();
            });
        });
        describe('negative', () => {
            it('primary cannot be observed', async () => {
                const c = await humansCollection.createPrimary();
                const doc = await c.findOne().exec(true);
                await AsyncTestUtil.assertThrows(
                    () => doc.get$('passportId'),
                    'RxError',
                    'primary path'
                );
                await c.database.close();
            });
            it('final fields cannot be observed', async () => {
                const db = await createRxDatabase({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                });
                const cols = await db.addCollections({
                    humans: {
                        schema: schemas.humanFinal
                    }
                });
                const col = cols.humans;
                const docData = schemaObjects.humanData();
                await col.insert(docData);
                const doc = await col.findOne().exec();
                await AsyncTestUtil.assertThrows(
                    () => doc.get$('age'),
                    'RxError',
                    'final fields'
                );
                await db.close();
            });
            it('nested fields that are not in the schema cannot be observed', async () => {
                const c = await humansCollection.createNested(1);
                const doc = await c.findOne().exec(true);
                await AsyncTestUtil.assertThrows(
                    () => doc.get$('mainSkill.nameTypo'),
                    'RxError',
                    'DOC4'
                );
                await c.database.close();
            });
            it('fields inside of array items cannot be observed', async () => {
                const db = await createRxDatabase<{ todos: RxCollection<{ id: string; subtasks: { name: string; }[]; }>; }>({
                    name: randomToken(10),
                    storage: config.storage.getStorage(),
                });
                const cols = await db.addCollections({
                    todos: {
                        schema: {
                            version: 0,
                            primaryKey: 'id',
                            type: 'object',
                            properties: {
                                id: {
                                    type: 'string',
                                    maxLength: 100
                                },
                                subtasks: {
                                    type: 'array',
                                    items: {
                                        type: 'object',
                                        properties: {
                                            name: {
                                                type: 'string'
                                            }
                                        }
                                    }
                                }
                            },
                            required: ['id', 'subtasks']
                        }
                    }
                });
                const doc = await cols.todos.insert({
                    id: 'todo1',
                    subtasks: [{ name: 'a' }]
                });
                await AsyncTestUtil.assertThrows(
                    () => doc.get$('subtasks.item.name'),
                    'RxError',
                    'DOC1'
                );
                await AsyncTestUtil.assertThrows(
                    () => doc.get$('subtasks.0.name'),
                    'RxError',
                    'DOC1'
                );
                await db.close();
            });
        });
    });
    describe('issues', () => {
        it('#4546 - should return the same valueObj for the same objPath', async () => {
            const c = await humansCollection.createNested();
            const doc = await c.findOne().exec(true);

            // Call get function multiple times with the same objPath
            const firstValueObject = doc.mainSkill;
            const valueObjects: typeof firstValueObject[] = [];
            valueObjects.push(doc.get('mainSkill'));
            valueObjects.push(doc.get('mainSkill'));
            valueObjects.push(doc.get('mainSkill'));

            // also check subscription values
            valueObjects.push(await firstValueFrom(doc.get$('mainSkill')));
            valueObjects.push(await firstValueFrom(doc.get$('mainSkill')));



            // Ensure that all returned valueObjs are the same object using Object.is comparison
            valueObjects.forEach(obj => {
                assert.equal(Object.is(firstValueObject, obj), true);
            });

            await c.database.close();
        });
        it('get$() on nested object path should not emit when unrelated field changes', async () => {
            const c = await humansCollection.createNested();
            const doc = await c.findOne().exec(true);

            const emitted: any[] = [];
            const sub = doc.get$('mainSkill').subscribe((val: any) => {
                emitted.push(val);
            });

            // Wait for initial emission
            await AsyncTestUtil.waitUntil(() => emitted.length === 1);
            assert.strictEqual(emitted.length, 1);

            // Update an unrelated field (firstName), not mainSkill
            await doc.incrementalPatch({ firstName: randomToken(8) });
            await promiseWait(100);

            // get$('mainSkill') should NOT have emitted again because mainSkill didn't change
            assert.strictEqual(
                emitted.length,
                1,
                'get$() on a nested object path should not re-emit when an unrelated field changes. ' +
                'Got ' + emitted.length + ' emissions but expected 1. ' +
                'The distinctUntilChanged() uses === which fails for object values across revisions.'
            );

            sub.unsubscribe();
            await c.database.close();
        });
        it('get$() on a nested object with fields named toString and valueOf should emit the changes', async () => {
            type DocType = {
                id: string;
                firstName: string;
                nested: {
                    toString: string;
                    valueOf: number;
                };
            };
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });
            const cols = await db.addCollections<{ docs: RxCollection<DocType>; }>({
                docs: {
                    schema: {
                        version: 0,
                        primaryKey: 'id',
                        type: 'object',
                        properties: {
                            id: {
                                type: 'string',
                                maxLength: 100
                            },
                            firstName: {
                                type: 'string'
                            },
                            nested: {
                                type: 'object',
                                properties: {
                                    toString: {
                                        type: 'string'
                                    },
                                    valueOf: {
                                        type: 'number'
                                    }
                                }
                            }
                        },
                        required: ['id', 'firstName', 'nested']
                    }
                }
            });
            const doc = await cols.docs.insert({
                id: 'foobar',
                firstName: 'alice',
                nested: {
                    toString: 'a',
                    valueOf: 1
                }
            });

            const emitted: DocType['nested'][] = [];
            const errors: unknown[] = [];
            const sub = doc.get$('nested').subscribe({
                next: (val: DocType['nested']) => emitted.push(val),
                error: (err: unknown) => errors.push(err)
            });
            await AsyncTestUtil.waitUntil(() => emitted.length === 1);

            await doc.incrementalPatch({ nested: { toString: 'b', valueOf: 1 } });
            await doc.incrementalPatch({ firstName: 'bob' });
            await doc.incrementalPatch({ nested: { toString: 'b', valueOf: 2 } });
            await promiseWait(100);

            assert.deepStrictEqual(errors, []);
            assert.deepStrictEqual(emitted, [
                { toString: 'a', valueOf: 1 },
                { toString: 'b', valueOf: 1 },
                { toString: 'b', valueOf: 2 }
            ]);

            sub.unsubscribe();
            await db.close();
        });
    });
});
