/// <reference path="../node_modules/@types/mocha/index.d.ts" />
/// <reference path="../node_modules/@types/assert/index.d.ts" />

/* eslint-disable @typescript-eslint/no-unused-vars */
/**
 * this checks if typings work as expected
 */
import * as assert from 'assert';
import * as React from 'react';
import type { Observable } from 'rxjs';
import {
    HumanCompositePrimaryDocType,
    schemas
} from '../plugins/test-utils/index.mjs';
import {
    createRxDatabase,
    RxDatabase,
    RxDatabaseCreator,
    RxCollection,
    RxCollectionCreator,
    RxDocument,
    RxJsonSchema,
    RxError,
    RxAttachment,
    RxPlugin,
    addRxPlugin,
    createBlob,
    removeRxDatabase,
    ReactivityLambda,
    Reactified,
    CouchdbChangesResult,
    CouchBulkDocResultRow,
    RxConflictHandler
} from '../plugins/core/index.mjs';
import { getRxStorageMemory } from '../plugins/storage-memory/index.mjs';
import { getRxStorageDenoKV } from '../plugins/storage-denokv/index.mjs';
import { getRxStorageRemote } from '../plugins/storage-remote/index.mjs';
import { getRxStorageRemoteWebsocket } from '../plugins/storage-remote-websocket/index.mjs';
import { getRxStorageIpcRenderer } from '../plugins/electron/index.mjs';
import { createQueryBuilder } from '../plugins/query-builder/index.mjs';
import { RxDatabaseProvider } from '../plugins/react/index.mjs';
import {
    mountRxDBViewer,
    connectRxDBViewer,
    createLiveDataSource,
    createViewerEventHub,
    attachViewerBridge,
    explainViewerQuery,
    collectViewerStorageStats,
    runViewerCleanup
} from '../plugins/dbviewer/index.mjs';
import type {
    ViewerBridgeTransport,
    ViewerInfo
} from '../plugins/dbviewer/index.mjs';
import type { AngularSignalReactivityLambda } from '../plugins/reactivity-angular/index.mjs';
import type { Signal } from '@angular/core';
import type { RxDBViewerHandle } from '../plugins/dbviewer/index.mjs';

type DefaultDocType = {
    passportId: string;
    age: number;
    oneOptional?: string;
};
type DefaultOrmMethods = {
    foobar(): string;
};

describe('typings.test.ts', function () {

    describe('basic', () => {
        it('should fail on broken code', () => {
            // @ts-expect-error not a string
            const x: string = 1337;
            assert.ok(x);
        });
    });
    describe('database', () => {
        describe('positive', () => {
            it('should create the database and use its methods', async () => {
                const databaseCreator: RxDatabaseCreator = {
                    name: 'mydb',
                    storage: getRxStorageMemory(),
                    multiInstance: false,
                    ignoreDuplicate: false
                };
                const myDb: RxDatabase = await createRxDatabase(databaseCreator);
                await myDb.close();
            });
            it('allow to type-define the collections', () => {
                const db: RxDatabase<{
                    foobar: RxCollection;
                }> = {} as RxDatabase<{
                    foobar: RxCollection;
                }>;
                const col: RxCollection = db.foobar;
            });
            it('a collection-untyped database should allow all collection-getters', () => {
                const db: RxDatabase = {} as RxDatabase;
                const col: RxCollection = db.foobar;
            });
            it('an collection-TYPED database should allow to access methods', () => {
                const db: RxDatabase = {} as RxDatabase;
                const col: RxCollection = db.foobar;
            });
            it('an allow to use a custom extends type', async () => {
                type RxHeroesDatabase = RxDatabase<{
                    hero: RxCollection;
                }>;
                const db: RxHeroesDatabase = await createRxDatabase<{
                    hero: RxCollection;
                }>({
                    name: 'heroes',
                    storage: getRxStorageMemory()
                });
                const col: RxCollection = db.hero;
                await db.close();
            });
            it('should allow a non-string password in removeRxDatabase()', () => {
                const password = {
                    algorithm: 'AES-CTR',
                    password: 'myLongAndStupidPassword'
                };
                const databaseCreator: RxDatabaseCreator = {
                    name: 'mydb',
                    storage: getRxStorageMemory(),
                    password
                };
                const remove = () => removeRxDatabase(
                    databaseCreator.name,
                    databaseCreator.storage,
                    false,
                    password
                );
                assert.ok(remove);
            });
            it('should know the launchDbViewer() method of the dbviewer plugin', () => {
                const db: RxDatabase = {} as RxDatabase;
                const typedDb: RxDatabase<{
                    foobar: RxCollection;
                }> = {} as any;
                const launch = () => {
                    const viewer: RxDBViewerHandle = db.launchDbViewer({ parent: document.body, pageSize: 50 });
                    const viewerOfTypedDb: RxDBViewerHandle = typedDb.launchDbViewer();
                    // @ts-expect-error pageSize must be a number
                    typedDb.launchDbViewer({ pageSize: 'fifty' });
                };
            });
        });
        describe('negative', () => {
            it('should not allow additional parameters', () => {
                const databaseCreator: RxDatabaseCreator = {
                    name: 'mydb',
                    storage: getRxStorageMemory(),
                    multiInstance: false,
                    ignoreDuplicate: false,
                    // @ts-expect-error foo param does not exist
                    foo: 'bar'
                };
                assert.ok(databaseCreator);
            });
            it('an collection-TYPED database should only allow known collection-getters', () => {
                const db: RxDatabase<{
                    foobar: RxCollection;
                }> = {} as any;
                const col: RxCollection = db.foobar;

                // @ts-expect-error foobar2 does not exist
                assert.ok(!db.foobar2);
            });

        });
    });

    describe('schema', () => {
        describe('positive', () => {
            it('should work with DocType = any', () => {
                const schema: RxJsonSchema<any> = schemas.humanMinimal;
                assert.ok(schema);
            });
            it('should allow creating generic schema based on a model', async () => {
                const databaseCreator: RxDatabaseCreator = {
                    name: 'mydb',
                    storage: getRxStorageMemory(),
                    multiInstance: false,
                    ignoreDuplicate: false
                };
                const myDb: RxDatabase = await createRxDatabase(databaseCreator);
                const minimalHuman: RxJsonSchema<DefaultDocType> = schemas.humanMinimal;
                const myCollections = await myDb.addCollections({
                    humans: {
                        schema: minimalHuman,
                    }
                });
                await myDb.close();
            });
            it('should allow \'as const\' composite primary schemas to work', () => {
                const humanCompositePrimaryTyped: RxJsonSchema<HumanCompositePrimaryDocType> = schemas.humanCompositePrimarySchemaLiteral;
            });
        });
        describe('negative', () => {
            it('should not allow wrong properties when passing a model', async () => {
                const databaseCreator: RxDatabaseCreator = {
                    name: 'mydb',
                    storage: getRxStorageMemory(),
                    multiInstance: false,
                    ignoreDuplicate: false
                };
                const myDb: RxDatabase = await createRxDatabase(databaseCreator);

                // @ts-expect-error broken schema
                const minimalHuman: RxJsonSchema<DefaultDocType> = schemas.humanMinimalBroken;
                await myDb.close();
            });

        });
    });

    describe('collection', () => {
        describe('positive', () => {
            it('collection-creation', async () => {
                const myDb: RxDatabase = await createRxDatabase({
                    name: 'mydb',
                    storage: getRxStorageMemory(),
                    multiInstance: false,
                    ignoreDuplicate: false
                });
                const mySchema: RxJsonSchema<any> = schemas.human;
                const cols = await myDb.addCollections({
                    humans: {
                        schema: mySchema,
                        autoMigrate: false,
                    }
                });
                const myCollections: RxCollection<any> = cols.humans;
            });
            it('typed collection should know its static orm methods', async () => {
                const myDb: RxDatabase = await createRxDatabase({
                    name: 'mydb',
                    storage: getRxStorageMemory(),
                    multiInstance: false,
                    ignoreDuplicate: false
                });
                const mySchema: RxJsonSchema<any> = schemas.human;
                type staticMethods = {
                    countAllDocuments: () => Promise<number>;
                };
                const myCollections = await myDb.addCollections({
                    humans: {
                        schema: mySchema,
                        autoMigrate: false,
                        statics: {
                            countAllDocuments: () => Promise.resolve(1)
                        }
                    }
                });
                const myCollection: RxCollection<any, any, staticMethods> = myCollections.humans as any;
                await myCollection.countAllDocuments();
            });
            it('use options', async () => {
                const myDb: RxDatabase = await createRxDatabase({
                    name: 'mydb',
                    storage: getRxStorageMemory(),
                    multiInstance: false,
                    ignoreDuplicate: false,
                    options: {
                        foo1: 'bar1'
                    }
                });
                const mySchema: RxJsonSchema<any> = schemas.human;
                const myCollections = await myDb.addCollections({
                    humans: {
                        schema: mySchema,
                        autoMigrate: false,
                        options: {
                            foo2: 'bar2'
                        }
                    }
                });
                const x: string = myDb.options.foo1;
                const y: string = myCollections.humans.options.foo2;
                myDb.close();
            });
        });
        describe('negative', () => {
            it('should not allow wrong collection-settings', async () => {
                const myDb: RxDatabase = await createRxDatabase({
                    name: 'mydb',
                    storage: getRxStorageMemory(),
                    multiInstance: false,
                    ignoreDuplicate: false
                });
                await myDb.addCollections({
                    humans: {
                        // @ts-expect-error because of wrong schema format
                        schema: {},
                        autoMigrate: false,
                    }
                });
                await myDb.close();
            });
        });
    });
    describe('change-event', () => {
        it('.insert$ .update$ .remove$', async () => {
            const myDb: RxDatabase = await createRxDatabase({
                name: 'mydb',
                storage: getRxStorageMemory(),
                multiInstance: false,
                ignoreDuplicate: false
            });
            type docType = {
                firstName: string;
                lastName: string;
            };
            const mySchema: RxJsonSchema<any> = schemas.human;
            const myCollections = await myDb.addCollections({
                humans: {
                    schema: mySchema,
                    autoMigrate: false,
                }
            });

            const names: string[] = [];
            const revs: string[] = [];
            const sub1 = myCollections.humans.insert$.subscribe(cE => {
                names.push(cE.documentData.firstName);
                revs.push(cE.documentData._rev);
            });
        });
    });
    describe('document', () => {
        it('should know the fields of the document', async () => {
            const myDb: any = {};
            type DocType = {
                age: number;
                firstName: string;
                lastName: string;
                passportId: string;
            };
            const myCollections = await myDb.addCollections({
                humans: {
                    schema: {},
                    autoMigrate: false,
                }
            });

            const result = await myCollections.humans.findOne().exec();
            if (result === null) throw new Error('got no document');
            const oneDoc: RxDocument<DocType> = result;
            const id: string = oneDoc.passportId;
            const prim: string = oneDoc.primary;

            const otherResult = await myCollections.humans.findOne().exec();
            if (otherResult === null) throw new Error('got no other document');
            const otherDoc: RxDocument<DocType> = otherResult;
            const id2 = otherDoc.passportId;
        });
        it('should know the age$ observables', () => {
            type DocType = {
                age: number;
                nes: {
                    ted: string;
                };
            };
            const oneDoc: RxDocument<DocType> = {} as any;

            // top level
            const observable = oneDoc.age$;
            observable.subscribe();
        });
        it('should know the observable getters of optional fields', () => {
            type DocType = {
                id: string;
                name: string;
                note?: string;
            };
            const oneDoc: RxDocument<DocType> = {} as any;

            oneDoc.note$.subscribe();
            const observable: Observable<string | undefined> = oneDoc.note$;

            // @ts-expect-error the observable emits undefined while the field is not set
            const observableWrong: Observable<string> = oneDoc.note$;
        });
        it('should keep the observable getter of a readonly field readonly', () => {
            type DocType = {
                id: string;
                readonly createdAt: number;
                readonly note?: string;
            };
            const oneDoc: RxDocument<DocType> = {} as any;
            const anyObservable: Observable<any> = {} as any;

            // @ts-expect-error the getter of a readonly field is readonly
            oneDoc.createdAt$ = anyObservable;
            // @ts-expect-error the getter of an optional readonly field is readonly
            oneDoc.note$ = anyObservable;
        });
        it('should know the observable getters of a union document type', () => {
            type DocType = {
                id: string;
                kind: 'a';
                note?: string;
            } | {
                id: string;
                kind: 'b';
                note?: number;
            };
            const oneDoc: RxDocument<DocType> = {} as any;

            const kindObservable: Observable<'a'> | Observable<'b'> = oneDoc.kind$;
            const noteObservable: Observable<string | undefined> | Observable<number | undefined> = oneDoc.note$;
        });
        it('should know the type of a known field when the document type has an index signature', () => {
            type DocType = {
                id: string;
                [k: string]: string | number | undefined;
            };
            const oneDoc: RxDocument<DocType> = {} as any;

            const idObservable: Observable<string> = oneDoc.id$;
            const otherObservable: Observable<string | number | undefined> = oneDoc.other$;
        });
        it('should know the populate getters with the underscore suffix', async () => {
            type DocType = {
                id: string;
                name: string;
                parent?: string;
                subtasks?: string[];
            };
            const oneDoc: RxDocument<DocType> = {} as any;

            const parentPromise: Promise<any> = oneDoc.parent_;
            const parent = await oneDoc.parent_;
            const parentName: string = parent.name;

            const subtasks = await oneDoc.subtasks_;
            const subtaskNames: string[] = subtasks.map((subtask: RxDocument<DocType>) => subtask.name);

            // @ts-expect-error there is no populate getter for a field that is not in the document type
            const notThere = oneDoc.notThere_;
        });
        it('.putAttachment()', async () => {
            const myDb: any = {};

            type DocType = {
                age: number;
                firstName: string;
                lastName: string;
                passportId: string;
            };

            const myCollections = await myDb.addCollections({
                humans: {
                    schema: {},
                    autoMigrate: false,
                }
            });

            const result = await myCollections.humans.findOne().exec(true);
            const oneDoc: RxDocument<DocType> = result;
            const attachment: RxAttachment<DocType> = await oneDoc.putAttachment({
                id: 'cat.txt',
                data: createBlob('foo bar', 'text/plain'),
                type: 'text/plain'
            });
        });
        it('should accept inline attachments on insert and upsert', async () => {
            type DocType = {
                passportId: string;
                age: number;
            };
            const myCollection: RxCollection<DocType> = {} as any;
            const _attachments = [
                {
                    id: 'cat.txt',
                    type: 'text/plain',
                    data: createBlob('foo bar', 'text/plain')
                }
            ];

            const insertedDoc: RxDocument<DocType> = await myCollection.insert({
                passportId: 'foobar',
                age: 1,
                _attachments
            });
            await myCollection.bulkInsert([{
                passportId: 'foobar',
                age: 1,
                _attachments
            }]);
            await myCollection.upsert({
                passportId: 'foobar',
                age: 1,
                _attachments
            });
            await myCollection.bulkUpsert([{
                passportId: 'foobar',
                age: 1,
                _attachments
            }]);
            await myCollection.incrementalUpsert({
                passportId: 'foobar',
                age: 1,
                _attachments
            });

            // documents without attachments must still be accepted
            const plainData: DocType = { passportId: 'foobar', age: 1 };
            await myCollection.insert(plainData);
            await myCollection.bulkInsert([plainData]);

            await myCollection.insert({
                passportId: 'foobar',
                age: 1,
                // @ts-expect-error unknown fields are still not allowed
                unknownField: 'foobar'
            });
            await myCollection.insert({
                passportId: 'foobar',
                age: 1,
                // @ts-expect-error inline attachments must be an array of { id, type, data }
                _attachments: [{ id: 'cat.txt' }]
            });
        });
        it('should not declare members that do not exist at runtime', async () => {
            type DocType = {
                passportId: string;
                age: number;
            };
            const myCollection: RxCollection<DocType> = {} as any;
            const oneDoc: RxDocument<DocType> = {} as any;
            const attachment: RxAttachment<DocType> = {} as any;

            // @ts-expect-error set() does not exist on a RxDocument
            oneDoc.set('age', 2);
            // @ts-expect-error save() does not exist on a RxDocument
            await oneDoc.save();
            // @ts-expect-error rev does not exist on a RxAttachment
            const rev = attachment.rev;
            // @ts-expect-error $emit() does not exist on a RxDocument
            oneDoc.$emit({} as any);
            const localDoc = await myCollection.insertLocal('foobar', { foo: 'bar' });
            // @ts-expect-error $emit() does not exist on a RxLocalDocument
            localDoc.$emit({} as any);

            const insertPromise: Promise<RxDocument<DocType>> = myCollection.insertCRDT({
                ifMatch: {
                    $set: {
                        passportId: 'foobar',
                        age: 1
                    }
                }
            });
        });
        it('.toJSON() should have _rev', async () => {
            const myDb: any = {};

            type DocType = {
                age: number;
                firstName: string;
                lastName: string;
                passportId: string;
            };

            const myCollections = await myDb.addCollections({
                humans: {
                    schema: {},
                    autoMigrate: false,
                }
            });

            const result = await myCollections.humans.findOne().exec(true);
            const rev: string = result.toJSON(true)._rev;
        });
        it('.toJSON(false) should not have _rev', async () => {
            const myDb: any = {};

            type DocType = {
                age: number;
                firstName: string;
                lastName: string;
                passportId: string;
            };

            const myCollections = await myDb.addCollections({
                humans: {
                    schema: {},
                    autoMigrate: false,
                }
            });
            const collection: RxCollection<{}> = myCollections.humans;

            const result = await collection.findOne().exec(true);

            // @ts-expect-error must not have _rev
            const rev: string = result.toJSON(false)._rev;
        });
        it('.incrementalModify()', async () => {
            const myDb: any = {};
            type DocType = {
                age: number;
                firstName: string;
                lastName: string;
                passportId: string;
            };

            const myCollections = await myDb.addCollections({
                humans: {
                    schema: {},
                    autoMigrate: false,
                }
            });
            const collection: RxCollection<DocType> = myCollections.humans;
            const doc = await collection.findOne().exec(true);
            await doc.incrementalModify(docData => {
                const newData = {
                    age: 23,
                    firstName: 'bar',
                    lastName: 'steve',
                    passportId: 'lolol'
                };
                return newData;
            });
        });
    });
    describe('reactivity', () => {
        type MyCustomReactivity<T> = Set<T>;
        type DocType = {
            age: number;
            firstName: string;
            lastName: string;
            passportId: string;
        };
        /**
         * @link https://github.com/pubkey/rxdb/pull/6189
         */
        it('#6189 should know the type of the custom reactivity object', () => {
            type DbCollections = {
                smth: RxCollection<DocType, unknown, unknown, unknown, MyCustomReactivity<unknown>>;
            };
            type Db = RxDatabase<DbCollections, unknown, unknown, MyCustomReactivity<unknown>>;
            const db: Db = {} as any;
            const data: MyCustomReactivity<any> = db.smth.find().$$;

            // @ts-expect-error should be invalid because MyCustomReactivity is not a number
            const dataWrong: number = db.smth.find().$$;
        });
        it('should correctly type reactivity with ReactivityLambda HKT pattern', () => {
            /**
             * Define a ReactivityLambda that maps T to Set<T>.
             * This demonstrates the HKT pattern for custom reactivity.
             */
            interface SetReactivityLambda extends ReactivityLambda {
                readonly _result: Set<this['_data']>;
            }
            type DbCollections = {
                smth: RxCollection<DocType, unknown, unknown, unknown, SetReactivityLambda>;
            };
            type Db = RxDatabase<DbCollections, unknown, unknown, SetReactivityLambda>;
            const db: Db = {} as any;

            // RxQuery.$$ should return Set<...> not a bare type
            const querySignal = db.smth.find().$$;

            // @ts-expect-error query.$$ should not be assignable to number
            const querySignalWrong: number = db.smth.find().$$;
        });
        it('should correctly type document property $$ with ReactivityLambda', () => {
            interface SetReactivityLambda extends ReactivityLambda {
                readonly _result: Set<this['_data']>;
            }
            type DbCollections = {
                smth: RxCollection<DocType, unknown, unknown, unknown, SetReactivityLambda>;
            };
            type Db = RxDatabase<DbCollections, unknown, unknown, SetReactivityLambda>;
            const db: Db = {} as any;
            const doc: RxDocument<DocType, unknown, SetReactivityLambda> = {} as any;

            // doc.age$$ should be Set<number>
            const ageSignal: Set<number> = doc.age$$;

            // doc.firstName$$ should be Set<string>
            const nameSignal: Set<string> = doc.firstName$$;

            // @ts-expect-error age$$ should not be assignable to Set<string>
            const ageWrong: Set<string> = doc.age$$;
        });
        it('should correctly type document.$$ and deleted$$ with ReactivityLambda', () => {
            interface SetReactivityLambda extends ReactivityLambda {
                readonly _result: Set<this['_data']>;
            }
            const doc: RxDocument<DocType, unknown, SetReactivityLambda> = {} as any;

            // doc.$$ should be Set<RxDocument<DocType>>
            const docSignal: Set<RxDocument<DocType, unknown, SetReactivityLambda>> = doc.$$;

            // doc.deleted$$ should be Set<boolean>
            const deletedSignal: Set<boolean> = doc.deleted$$;

            // @ts-expect-error deleted$$ should not be assignable to Set<string>
            const deletedWrong: Set<string> = doc.deleted$$;
        });
        it('Reactified should return the type unchanged for non-lambda reactivity (backwards compat)', () => {
            // When Reactivity is not a ReactivityLambda, Reactified returns it as-is
            type Result = Reactified<MyCustomReactivity<unknown>, number>;
            const data: Result = {} as MyCustomReactivity<unknown>;

            // @ts-expect-error should not be assignable to number
            const wrong: number = {} as Result;
        });
        it('should correctly type get$$ with ReactivityLambda', () => {
            interface SetReactivityLambda extends ReactivityLambda {
                readonly _result: Set<this['_data']>;
            }
            const doc: RxDocument<DocType, unknown, SetReactivityLambda> = {} as any;

            // doc.get$$() should return Set<any>
            const signal: Set<any> = doc.get$$('age');

            // @ts-expect-error get$$ should not be assignable to number
            const wrong: number = doc.get$$('age');
        });

        /**
         * @link https://github.com/pubkey/rxdb/issues/8311
         * Documents returned from find/findOne/findByIds must propagate
         * the Reactivity generic so that doc.$$ and field$$ are correctly typed.
         */
        it('#8311 findOne().exec() should propagate Reactivity to the returned document', async () => {
            interface SetReactivityLambda extends ReactivityLambda {
                readonly _result: Set<this['_data']>;
            }
            type DbCollections = {
                smth: RxCollection<DocType, unknown, unknown, unknown, SetReactivityLambda>;
            };
            type Db = RxDatabase<DbCollections, unknown, unknown, SetReactivityLambda>;
            const db: Db = {} as any;

            const doc = await db.smth.findOne().exec(true);

            // doc.age$$ should be Set<number>
            const ageSignal: Set<number> = doc.age$$;

            // doc.$$ should be Set<RxDocument<...>>
            const docSignal: Set<RxDocument<DocType, unknown, SetReactivityLambda>> = doc.$$;

            // @ts-expect-error age$$ should not be assignable to number
            const ageWrong: number = doc.age$$;
        });
        it('#8311 find().exec() should propagate Reactivity to the returned documents', async () => {
            interface SetReactivityLambda extends ReactivityLambda {
                readonly _result: Set<this['_data']>;
            }
            type DbCollections = {
                smth: RxCollection<DocType, unknown, unknown, unknown, SetReactivityLambda>;
            };
            type Db = RxDatabase<DbCollections, unknown, unknown, SetReactivityLambda>;
            const db: Db = {} as any;

            const docs = await db.smth.find().exec();
            const doc = docs[0];

            // doc.age$$ should be Set<number>
            const ageSignal: Set<number> = doc.age$$;

            // @ts-expect-error age$$ should not be assignable to number
            const ageWrong: number = doc.age$$;
        });
        it('#8311 findByIds().exec() should propagate Reactivity to the returned documents', async () => {
            interface SetReactivityLambda extends ReactivityLambda {
                readonly _result: Set<this['_data']>;
            }
            type DbCollections = {
                smth: RxCollection<DocType, unknown, unknown, unknown, SetReactivityLambda>;
            };
            type Db = RxDatabase<DbCollections, unknown, unknown, SetReactivityLambda>;
            const db: Db = {} as any;

            const docsMap = await db.smth.findByIds(['id1']).exec();
            const doc = docsMap.get('id1') as NonNullable<typeof docsMap extends Map<string, infer V> ? V : never>;

            // doc.age$$ should be Set<number>
            const ageSignal: Set<number> = doc.age$$;

            // @ts-expect-error age$$ should not be assignable to number
            const ageWrong: number = doc.age$$;
        });
        it('#8311 query chaining should preserve Reactivity', () => {
            interface SetReactivityLambda extends ReactivityLambda {
                readonly _result: Set<this['_data']>;
            }
            type DbCollections = {
                smth: RxCollection<DocType, unknown, unknown, unknown, SetReactivityLambda>;
            };
            type Db = RxDatabase<DbCollections, unknown, unknown, SetReactivityLambda>;
            const db: Db = {} as any;

            // Chaining where/sort/skip/limit should still have Set<...> for $$
            const querySignal: Set<RxDocument<DocType, unknown, SetReactivityLambda>[]> = db.smth.find().where({ age: { $gt: 10 } }).sort({ age: 'asc' }).skip(0).limit(10).$$;

            // @ts-expect-error should not be assignable to number
            const queryWrong: number = db.smth.find().where({ age: { $gt: 10 } }).$$;
        });
        it('RxDocument.collection should propagate Reactivity', () => {
            interface SetReactivityLambda extends ReactivityLambda {
                readonly _result: Set<this['_data']>;
            }
            const doc: RxDocument<DocType, unknown, SetReactivityLambda> = {} as any;

            // doc.collection.find().$$ should be Set<RxDocument<DocType, unknown, SetReactivityLambda>[]>
            // because doc.collection must carry the same Reactivity as the document.
            const querySignal: Set<RxDocument<DocType, unknown, SetReactivityLambda>[]> = doc.collection.find().$$;

            // doc.collection.findOne().$$ should be Set<RxDocument<DocType, unknown, SetReactivityLambda> | null>
            const findOneSignal: Set<RxDocument<DocType, unknown, SetReactivityLambda> | null> = doc.collection.findOne().$$;

            // @ts-expect-error should not be assignable to number
            const queryWrong: number = doc.collection.find().$$;
        });
        /**
         * @link https://github.com/pubkey/rxdb/issues/8488
         * Verify that AngularSignalReactivityLambda produces Signal<T> with the
         * correct inner type for $$, field$$, deleted$$, count().$$ etc.
         * This tests the real Angular integration pattern.
         */
        it('#8488 AngularSignalReactivityLambda should produce properly typed Signals', async () => {
            type DbCollections = {
                hero: RxCollection<DocType, unknown, unknown, unknown, AngularSignalReactivityLambda>;
            };
            type Db = RxDatabase<DbCollections, unknown, unknown, AngularSignalReactivityLambda>;
            const db: Db = {} as any;

            // collection.find().$$ must be Signal<RxDocument<DocType, ...>[]>
            const heroesSignal: Signal<RxDocument<DocType, unknown, AngularSignalReactivityLambda>[]> = db.hero.find().$$;

            // collection.findOne().$$ must be Signal<RxDocument<DocType, ...> | null>
            const firstHeroSignal: Signal<RxDocument<DocType, unknown, AngularSignalReactivityLambda> | null> = db.hero.findOne().$$;

            // collection.count().$$ must be Signal<number>
            const countSignal: Signal<number> = db.hero.count().$$;

            // doc.$$ must be Signal<RxDocument<DocType, ...>>
            const doc = await db.hero.findOne().exec(true);
            const docSignal: Signal<RxDocument<DocType, unknown, AngularSignalReactivityLambda>> = doc.$$;

            // doc.deleted$$ must be Signal<boolean>
            const deletedSignal: Signal<boolean> = doc.deleted$$;

            // doc.age$$ must be Signal<number>
            const ageSignal: Signal<number> = doc.age$$;

            // doc.firstName$$ must be Signal<string>
            const nameSignal: Signal<string> = doc.firstName$$;

            // @ts-expect-error age$$ must not be assignable to Signal<string>
            const ageWrong: Signal<string> = doc.age$$;

            // @ts-expect-error count().$$ must not be assignable to Signal<string>
            const countWrong: Signal<string> = db.hero.count().$$;
        });
        it('RxState.get$$() should return the reactified type', async () => {
            const db: RxDatabase<{}, unknown, unknown, AngularSignalReactivityLambda> = {} as any;
            const myState = await db.addState<{ myField: number; }>();

            const fieldSignal: Signal<number> = myState.myField$$;
            const getSignal: Signal<number> = myState.get$$('myField');
            const rootSignal: Signal<{ myField: number; }> = myState.get$$();

            // @ts-expect-error get$$() must not be assignable to number
            const getWrong: number = myState.get$$('myField');
        });
    });
});
describe('local documents', () => {
    it('should allow to type input data', async () => {
        const myDb: RxDatabase = {} as any;
        const typedLocalDoc = await myDb.getLocal<{ foo: string; }>('foobar');

        // @ts-expect-error does not have 'bar'
        const typedLocalDocInsert = await myDb.insertLocal<{ foo: string; }>('foobar', { bar: 'foo' });

        if (!typedLocalDoc) {
            throw new Error('local doc missing');
        }
    });
    it('should allow to type the return data', async () => {
        const myDb: RxDatabase = {} as any;
        const typedLocalDoc = await myDb.getLocal<{ foo: string; }>('foobar');
        const typedLocalDocUpsert = await myDb.upsertLocal<{ foo: string; }>('foobar', { foo: 'bar' });

        if (!typedLocalDoc) {
            throw new Error('local doc missing');
        }

        const x: string = typedLocalDoc.get('data').foo;
        const x2: string = typedLocalDocUpsert.get('data').foo;
    });
    it('should propagate the Reactivity of the parent to the local document', async () => {
        interface SetReactivityLambda extends ReactivityLambda {
            readonly _result: Set<this['_data']>;
        }
        const myDb: RxDatabase<{}, any, any, SetReactivityLambda> = {} as any;
        const myCollection: RxCollection<DefaultDocType, {}, {}, {}, SetReactivityLambda> = {} as any;

        const dbLocalDoc = await myDb.insertLocal<{ foo: string; }>('foobar', { foo: 'bar' });
        const deletedSignal: Set<boolean> = dbLocalDoc.deleted$$;
        const fieldSignal: Set<any> = dbLocalDoc.get$$('data.foo');
        const docSignalSize: number = dbLocalDoc.$$.size;
        // @ts-expect-error deleted$$ should not be assignable to number
        const wrong: number = dbLocalDoc.deleted$$;

        const upsertedLocalDoc = await myDb.upsertLocal<{ foo: string; }>('foobar', { foo: 'bar' });
        const upsertedSignal: Set<boolean> = upsertedLocalDoc.deleted$$;

        const collectionLocalDoc = await myCollection.getLocal<{ foo: string; }>('foobar');
        if (collectionLocalDoc) {
            const collectionSignal: Set<boolean> = collectionLocalDoc.deleted$$;
        }
        myCollection.getLocal$<{ foo: string; }>('foobar').subscribe(localDoc => {
            if (localDoc) {
                const emittedSignal: Set<boolean> = localDoc.deleted$$;
            }
        });
    });
    it('should allow to access different property', async () => {
        const myDb: RxDatabase = {} as any;
        const typedLocalDoc = await myDb.getLocal<{ foo: string; }>('foobar');
        if (typedLocalDoc) {
            // @ts-expect-error must not have 'bar'
            const x: string = typedLocalDoc._data.bar;
        }
    });
});
describe('other', () => {
    describe('orm', () => {
        it('should correctly recognize orm-methods', async () => {
            const myDb: any = {};

            const myCollections = await myDb.addCollections({
                humans: {
                    schema: {},
                    methods: {
                        foobar() {
                            return 'foobar';
                        }
                    }
                }
            });
            const myCollection: RxCollection<DefaultDocType, DefaultOrmMethods, {}> = myCollections.humans;

            // via insert
            const doc = await myCollection.insert({
                passportId: 'asdf',
                age: 10
            });
            const x: string = doc.foobar();

            // via query findOne()
            const doc2 = await myCollection.findOne('asdf').exec(true);
            const x2: string = doc.foobar();
        });
        it('should accept RxDocument instances as input of the insert and upsert methods', async () => {
            const myDb: any = {};
            const myCollections = await myDb.addCollections({
                humans: {
                    schema: {}
                }
            });
            const myCollection: RxCollection<DefaultDocType, DefaultOrmMethods, {}> = myCollections.humans;
            const plainCollection: RxCollection<DefaultDocType> = myCollections.humans;
            const doc = await myCollection.findOne('asdf').exec(true);
            const plainDoc = await plainCollection.findOne('asdf').exec(true);
            const plainData: DefaultDocType = {
                passportId: 'asdf',
                age: 10
            };

            const inserted: RxDocument<DefaultDocType, DefaultOrmMethods> = await myCollection.insert(plainDoc);
            const insertedPlain: RxDocument<DefaultDocType> = await plainCollection.insert(doc);
            await plainCollection.insertIfNotExists(doc);
            await plainCollection.bulkInsert([doc, plainDoc, plainData]);
            await plainCollection.bulkUpsert([doc, plainDoc, plainData, { passportId: 'asdf' }]);
            await plainCollection.upsert(doc);
            await myCollection.upsert(plainDoc);
            await plainCollection.incrementalUpsert(doc);
            await myCollection.incrementalUpsert(plainDoc);

            const otherTypeDoc: RxDocument<{ foo: string; }> = myDb.otherDoc;
            // @ts-expect-error a document of another document type is not allowed
            await plainCollection.insert(otherTypeDoc);
            // @ts-expect-error a string is not allowed
            await plainCollection.bulkInsert(['asdf']);
        });
    });
    describe('hooks', () => {
        it('should know the types', async () => {
            const myDb: any = {};
            const myCollections = await myDb.addCollections({
                humans: {
                    schema: {}
                }
            });
            const myCollection: RxCollection<DefaultDocType, DefaultOrmMethods> = myCollections.humans;
            let myNumber: number;
            let myString: string;
            myCollection.postInsert((data, doc) => {
                myNumber = doc.age;
                myNumber = data.age;
                myString = doc.foobar();
                return Promise.resolve();
            }, true);
        });
        it('preInsert must only have the data as parameter', async () => {
            const myDb: any = {};
            const myCollections = await myDb.addCollections({
                humans: {
                    schema: {}
                }
            });
            const myCollection: RxCollection<DefaultDocType, DefaultOrmMethods> = myCollections.humans;
            let myNumber: number;
            myCollection.preInsert((data) => {
                myNumber = data.age;
            }, false);
            myCollection.preInsert(function (data) {
                myNumber = data.age;
            }, true);
            // @ts-expect-error preInsert hooks are called with the data only
            myCollection.preInsert((data, instance) => {
                myNumber = data.age;
                return instance;
            }, false);
        });
        describe('query', () => {
            it('should know the where-fields', async () => {
                const myDb: any = {};

                type DocType = {
                    age: number;
                    firstName: string;
                    lastName: string;
                    passportId: string;
                    nestedObject: {
                        foo: string;
                        bar: number;
                    };
                };

                const myCollections = await myDb.addCollections({
                    humans: {
                        schema: {},
                        autoMigrate: false,
                    }
                });
                const myCollection: RxCollection<DocType> = myCollections.humans;

                const query = myCollection.findOne().where('nestedObject.foo').eq('foobar');
            });
            it('should know the operator methods of the query-builder plugin', () => {
                type DocType = {
                    passportId: string;
                    firstName: string;
                    tags: string[];
                };
                const myCollection: RxCollection<DocType> = {} as any;

                const sizeQuery = myCollection.find().where('tags').size(2);
                const resultPromise: Promise<RxDocument<DocType>[]> = sizeQuery.exec();
                const builder = createQueryBuilder<DocType>().where('tags').size(2);
                const regexQuery = myCollection.find().where('firstName').regex({ $regex: '^foo' });

                // @ts-expect-error the RxQuery has no all() method
                myCollection.find().where('tags').all(['foo']);
                // @ts-expect-error the query builder has no all() method
                createQueryBuilder<DocType>().where('tags').all(['foo']);
            });
            it('should know the documented call forms of the standalone query builder', () => {
                type DocType = {
                    passportId: string;
                    firstName: string;
                    age?: number;
                    tags: string[];
                };
                const builder = createQueryBuilder<DocType>()
                    .find()
                    .where('age').exists(true)
                    .where('age').exists(false)
                    .where('tags').elemMatch({ $regex: '^foo' })
                    .where('tags').elemMatch(elem => {
                        elem.where({ firstName: 'foo' });
                        elem.where('age').gte(5);
                    })
                    .where({ age: { $not: { $gt: 5 } } });
            });
            describe('rx-error', () => {
                it('should know the parameters of the error', async () => {
                    const myDb: any = {};
                    const myCollections = await myDb.addCollections({
                        humans: {
                            schema: {},
                            autoMigrate: false,
                        }
                    });

                    try {
                        await myCollections.humans.insert({ age: 4 });
                    } catch (err) {
                        if ((err as any).rxdb) {
                            assert.ok((err as RxError).parameters.errors);
                        } else {
                            // handle regular Error class
                        }
                    }
                });
            });
            describe('addRxPlugin', () => {
                it('should be a valid RxPlugin', () => {
                    const myPlugin: RxPlugin = {
                        name: 'my-plugin',
                        rxdb: true,
                        prototypes: {
                            RxDocument: () => { }
                        }
                    };
                    addRxPlugin(myPlugin);
                });
            });
            describe('couchdb types', () => {
                it('should accept the revisions of a CouchDB changes response', () => {
                    const changesResult: CouchdbChangesResult = {
                        results: [
                            {
                                id: 'todo1',
                                seq: 1,
                                changes: [
                                    { rev: '1-967a00dff5e02add41819138abb3284d' }
                                ]
                            }
                        ],
                        last_seq: 1
                    };
                    const rev: string = changesResult.results[0].changes[0].rev;
                    assert.ok(rev.startsWith('1-'));
                });
                it('should accept the error names of a CouchDB bulk docs response', () => {
                    const row: CouchBulkDocResultRow = {
                        ok: false,
                        id: 'todo1',
                        rev: '1-967a00dff5e02add41819138abb3284d',
                        error: 'forbidden',
                        reason: 'not allowed'
                    };
                    assert.strictEqual(row.error === 'conflict', false);
                });
            });
            describe('denokv storage', () => {
                it('should accept the DenoKV storage in createRxDatabase()', () => {
                    const createDatabase = () => createRxDatabase({
                        name: 'mydb',
                        storage: getRxStorageDenoKV()
                    });
                    assert.ok(createDatabase);
                });
                it('should not require consistencyLevel in the DenoKV settings', () => {
                    const storage = getRxStorageDenoKV({
                        openKvPath: './foobar'
                    });
                    assert.ok(storage);
                });
            });
            describe('conflict handler', () => {
                type ConflictDocType = {
                    id: string;
                    name: string;
                    priority: number;
                };
                it('should allow resolve() to return the document state without a Promise', () => {
                    const conflictHandler: RxConflictHandler<ConflictDocType> = {
                        isEqual: (a, b) => a.name === b.name && a.priority === b.priority,
                        resolve: (input) => input.realMasterState
                    };
                    assert.ok(conflictHandler);
                });
                it('should allow resolve() to return a Promise', () => {
                    const conflictHandler: RxConflictHandler<ConflictDocType> = {
                        isEqual: (a, b) => a.name === b.name && a.priority === b.priority,
                        resolve: (input) => Promise.resolve({
                            ...input.realMasterState,
                            priority: Math.max(input.newDocumentState.priority, input.realMasterState.priority)
                        })
                    };
                    assert.ok(conflictHandler);
                });
            });
            describe('remote storage', () => {
                it('should not require the mode setting', () => {
                    const createStorages = () => {
                        getRxStorageRemote({
                            identifier: 'my-id',
                            messageChannelCreator: () => Promise.reject(new Error('not called'))
                        });
                        getRxStorageRemoteWebsocket({
                            url: 'ws://example.com:8080'
                        });
                        getRxStorageIpcRenderer({
                            key: 'main-storage',
                            ipcRenderer: {}
                        });
                        getRxStorageRemoteWebsocket({
                            url: 'ws://example.com:8080',
                            mode: 'database'
                        });
                        getRxStorageIpcRenderer({
                            key: 'main-storage',
                            ipcRenderer: {},
                            mode: 'one'
                        });
                    };
                    assert.ok(createStorages);
                });
                it('should not allow an unknown mode', () => {
                    const createStorages = () => {
                        getRxStorageRemoteWebsocket({
                            url: 'ws://example.com:8080',
                            // @ts-expect-error
                            mode: 'foobar'
                        });
                        getRxStorageIpcRenderer({
                            key: 'main-storage',
                            ipcRenderer: {},
                            // @ts-expect-error
                            mode: 'foobar'
                        });
                    };
                    assert.ok(createStorages);
                });
            });
            describe('issues', () => {
                /**
                 * @link https://github.com/pubkey/rxdb/issues/8517
                 */
                it('#8517 RxDatabaseProvider should accept databases with typed collections that have no string index signature', () => {
                    type LocalCollections = {
                        projects: RxCollection;
                        entities: RxCollection;
                        connections: RxCollection;
                        wikiPages: RxCollection;
                        timelineEvents: RxCollection;
                        eventEffects: RxCollection;
                    };
                    const db: RxDatabase<LocalCollections> = {} as any;

                    const providerElement = React.createElement(RxDatabaseProvider, {
                        database: db,
                        children: null
                    });

                    assert.ok(providerElement);
                });
                it('via gitter at 2018 Mai 22 19:20', () => {
                    const db: RxDatabase = {} as RxDatabase;
                    const heroSchema = {
                        version: 0,
                        type: 'object',
                        primaryKey: 'id',
                        properties: {
                            id: {
                                type: 'string'
                            }
                        },
                        required: ['color']
                    };
                    const colCreator: RxCollectionCreator = {
                        schema: heroSchema
                    };
                });
                it('nested selector type not working', () => {
                    type DocType = {
                        id?: string;
                        timestamp: number;
                        meta: {
                            user: string;
                        };
                    };
                    type RxCollectionIssue = RxCollection<DocType>;
                    const collection: RxCollectionIssue = {} as any;
                    const query = collection.find({
                        selector: {
                            'meta.user': 'foobar',
                            id: {
                                $exists: true
                            },
                            timestamp: {
                                $exists: true,
                                $gt: 1000
                            }
                        },
                        limit: 10,
                        sort: [
                            { id: 'asc' },
                            { timestamp: 'asc' }
                        ]
                    });
                });
            });
        });
    });
    describe('dbviewer plugin', () => {
        type TodoDocType = {
            id: string;
            name: string;
        };
        type TodoDatabase = RxDatabase<{
            todos: RxCollection<TodoDocType>;
        }>;
        it('should accept a database with typed collections', () => {
            const myDatabase: TodoDatabase = {} as any;
            mountRxDBViewer({ database: myDatabase });
            connectRxDBViewer({ database: myDatabase });
            const source = createLiveDataSource(myDatabase);
            const hub = createViewerEventHub(myDatabase);
            attachViewerBridge({
                database: myDatabase,
                source,
                hub,
                info: {} as ViewerInfo,
                transport: {} as ViewerBridgeTransport
            });
            explainViewerQuery(myDatabase, 'todos', {});
            collectViewerStorageStats(myDatabase);
            runViewerCleanup(myDatabase);
        });
        it('should accept a database without typed collections', () => {
            const myDatabase: RxDatabase = {} as any;
            mountRxDBViewer({ database: myDatabase });
            connectRxDBViewer({ database: myDatabase });
        });
        it('should not accept something that is not a database', () => {
            const myDatabase: TodoDatabase = {} as any;
            // @ts-expect-error a string is not a database
            mountRxDBViewer({ database: 'myDatabase' });
            // @ts-expect-error a collection is not a database
            mountRxDBViewer({ database: myDatabase.todos });
            // @ts-expect-error a string is not a database
            connectRxDBViewer({ database: 'myDatabase' });
            // @ts-expect-error a collection is not a database
            connectRxDBViewer({ database: myDatabase.todos });
            // @ts-expect-error a string is not a database
            createLiveDataSource('myDatabase');
            // @ts-expect-error a collection is not a database
            createLiveDataSource(myDatabase.todos);
            // @ts-expect-error a plain object is not a database
            createViewerEventHub({ foo: 'bar' });
            // @ts-expect-error a collection is not a database
            collectViewerStorageStats(myDatabase.todos);
            // @ts-expect-error an element is not a database
            runViewerCleanup(document.body);
        });
        it('should accept the result of document.getElementById() as parent', () => {
            const myDatabase: RxDatabase = {} as any;
            mountRxDBViewer({
                database: myDatabase,
                parent: document.getElementById('viewer-panel')
            });
            mountRxDBViewer({
                database: myDatabase,
                parent: document.body
            });
            mountRxDBViewer({
                database: myDatabase,
                // @ts-expect-error a selector string is not an element
                parent: '#viewer-panel'
            });
        });
    });
});
