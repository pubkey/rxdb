import { newRxError } from '../../rx-error.ts';
import type {
    CRDTDocumentField,
    CRDTEntry,
    CRDTOperation,
    FilledMangoQuery,
    HashFunction,
    JsonSchema,
    RxConflictHandler,
    RxConflictHandlerInput,
    RxDocument,
    RxDocumentData,
    RxJsonSchema,
    RxPlugin,
    CRDTWrite,
    RxRemoveOptions,
    RxBulkRemoveEntry,
    WithDeleted
} from '../../types/index.d.ts';
import {
    clone,
    deepEqual,
    ensureNotFalsy,
    getProperty,
    now,
    objectPathMonad,
    setProperty,
    toArray
} from '../../plugins/utils/index.ts';
import {
    getQueryMatcher,
    META_LWT_UNIX_TIME_MAX,
    overwritable,
    RxCollection,
    RxDocumentWriteData,
    RxError,
    fillObjectDataBeforeInsert,
    normalizeInlineAttachments,
    throwIfIsStorageWriteError
} from '../../index.ts';
import type {
    RxStorageWriteError,
    UpsertOptions
} from '../../index.ts';
import { mingoUpdater } from '../update/mingo-updater.ts';
import { RxDBUpdatePlugin } from '../update/index.ts';
import { addRxPlugin } from '../../plugin.ts';
import { isRxDocument } from '../../rx-document.ts';
import { isWriteAllowed } from '../../rx-collection-helper.ts';
import { modifierFromPublicToInternal } from '../../incremental-write.ts';
import { fillObjectWithDefaults, fillPrimaryKey } from '../../rx-schema-helper.ts';
import { snapshotWriteContext, splitPushContext } from '../../push-context.ts';



function splitCRDTWrite<Doc>(entry: CRDTWrite<Doc>, hasContextSchema: boolean) {
    const entries = toArray(entry).map(input => splitPushContext(input, true));
    return {
        body: entries.map(({ document }) => document),
        pushContext: hasContextSchema ? entries.at(-1)?.pushContext : undefined
    };
}

export async function updateCRDT<RxDocType>(
    this: RxDocument<RxDocType>,
    entry: CRDTWrite<RxDocType>
) {
    entry = overwritable.deepFreezeWhenDevMode(entry) as any;
    const { body, pushContext } = splitCRDTWrite(entry, this.collection.schema.hasPushContext);

    const jsonSchema = this.collection.schema.jsonSchema;
    if (!jsonSchema.crdt) {
        throw newRxError('CRDT1', {
            schema: jsonSchema,
            queryObj: entry
        });
    }
    const crdtOptions = ensureNotFalsy(jsonSchema.crdt);
    const storageToken = await this.collection.database.storageToken;

    return this.incrementalModify(async (docData) => {
        const crdtDocField: CRDTDocumentField<RxDocType> = clone(getProperty(docData as any, crdtOptions.field));
        const operation: CRDTOperation<RxDocType> = {
            body,
            creator: storageToken,
            time: now()
        };

        /**
         * A new write will ALWAYS be an operation in the last
         * array which was non existing before.
         */
        const lastAr: CRDTOperation<RxDocType>[] = [operation];
        crdtDocField.operations.push(lastAr);
        crdtDocField.hash = await hashCRDTOperations(this.collection.database.hashFunction, crdtDocField);

        docData = runOperationOnDocument(
            this.collection.schema.jsonSchema,
            docData,
            operation
        );
        setProperty(docData, crdtOptions.field, crdtDocField);
        return pushContext === undefined ? docData : { ...docData, pushContext };
    }, RX_CRDT_CONTEXT);
}


/**
 * Contains the document data objects of insertCRDT() calls.
 * These already have their CRDT operations,
 * so bulkInsert() must store them as they are.
 */
const INSERT_DATA_WITH_CRDT_OPERATIONS = new WeakSet<object>();

export async function insertCRDT<RxDocType>(
    this: RxCollection<RxDocType>,
    entry: CRDTWrite<RxDocType>
) {
    if (this.schema.hasPushContext) {
        entry = toArray(entry).map(part => snapshotWriteContext(part, true));
    }
    entry = overwritable.deepFreezeWhenDevMode(entry) as any;
    const { body, pushContext } = splitCRDTWrite(entry, this.schema.hasPushContext);

    const jsonSchema = this.schema.jsonSchema;
    if (!jsonSchema.crdt) {
        throw newRxError('CRDT1', {
            schema: jsonSchema,
            queryObj: entry
        });
    }
    const crdtOptions = ensureNotFalsy(jsonSchema.crdt);
    const storageToken = await this.database.storageToken;
    const operation: CRDTOperation<RxDocType> = {
        body,
        creator: storageToken,
        time: now()
    };

    let insertData: RxDocumentWriteData<RxDocType> = {} as any;
    insertData = runOperationOnDocument(
        this.schema.jsonSchema,
        insertData as any,
        operation
    ) as any;

    /**
     * The schema default values and the composite primary key
     * are filled by RxDB and are not part of the given entry.
     * They are added to the operation as additional parts,
     * so that rebuildFromCRDT() (conflict resolution) creates the same
     * document state as the one that is stored.
     */
    const filledData: any = fillObjectWithDefaults(this.schema, Object.assign({}, insertData));
    if (typeof jsonSchema.primaryKey !== 'string') {
        fillPrimaryKey(
            this.schema.primaryPath,
            jsonSchema,
            filledData
        );
    }
    const filledParts: CRDTEntry<RxDocType>[] = [];
    Object.entries(filledData).forEach(([key, value]) => {
        if (
            typeof value !== 'undefined' &&
            typeof (insertData as any)[key] === 'undefined'
        ) {
            const filledPart = {
                ifMatch: {
                    $set: {
                        [key]: value
                    }
                }
            } as CRDTEntry<RxDocType>;
            /**
             * The primary key is the same in all states of a document.
             * Only a default value needs a condition,
             * so that it does not overwrite the value of another operation.
             */
            if (key !== this.schema.primaryPath) {
                filledPart.selector = {
                    [key]: {
                        $exists: false
                    }
                } as any;
            }
            filledParts.push(filledPart);
        }
    });
    if (filledParts.length > 0) {
        insertData = runOperationOnDocument(
            this.schema.jsonSchema,
            insertData as any,
            Object.assign({}, operation, { body: filledParts })
        ) as any;
        operation.body = operation.body.concat(filledParts);
    }

    const crdtDocField: CRDTDocumentField<RxDocType> = {
        operations: [],
        hash: ''
    };
    setProperty(insertData as any, crdtOptions.field, crdtDocField);

    const lastAr: CRDTOperation<RxDocType>[] = [operation];
    crdtDocField.operations.push(lastAr);
    crdtDocField.hash = await hashCRDTOperations(this.database.hashFunction, crdtDocField);
    const input = pushContext === undefined ? insertData : { ...insertData, pushContext };
    INSERT_DATA_WITH_CRDT_OPERATIONS.add(input);

    const result = await this.insert(input).catch(async (err: RxError) => {
        if (err.code === 'CONFLICT') {
            // was a conflict, update document instead of inserting
            const doc = await this.findOne(err.parameters.id).exec(true);
            return doc.updateCRDT(entry);
        } else {
            throw err;
        }
    });
    return result;
}


export function sortOperationComparator<RxDocType>(a: CRDTOperation<RxDocType>, b: CRDTOperation<RxDocType>) {
    if (a.creator === b.creator) {
        return a.time > b.time ? 1 : -1;
    }
    return a.creator > b.creator ? 1 : -1;
}

/**
 * The same creator can have different operations at the same
 * operations index when two instances share one storage token.
 * Therefore an operation is identified by its creator and its time.
 */
function getCRDTOperationId(op: CRDTOperation<any>): string {
    return op.creator + '|' + op.time;
}

function hasSameCRDTOperations(
    a: CRDTDocumentField<any>,
    b: CRDTDocumentField<any>
): boolean {
    return a.operations.length === b.operations.length &&
        a.operations.every((row, index) => {
            const otherRow = b.operations[index];
            return row.length === otherRow.length &&
                row.every((op, opIndex) => getCRDTOperationId(op) === getCRDTOperationId(otherRow[opIndex]));
        });
}


function runOperationOnDocument<RxDocType>(
    schema: RxJsonSchema<RxDocumentData<RxDocType>>,
    docData: WithDeleted<RxDocType>,
    operation: CRDTOperation<RxDocType>
): WithDeleted<RxDocType> {
    const entryParts = operation.body;
    entryParts.forEach(entryPart => {
        let isMatching: boolean;
        if (entryPart.selector) {
            const query: FilledMangoQuery<RxDocType> = {
                selector: ensureNotFalsy(entryPart.selector as any),
                sort: [],
                skip: 0
            };
            const matcher = getQueryMatcher(schema, query);
            isMatching = matcher(docData as any);
        } else {
            isMatching = true;
        }
        if (isMatching) {
            if (entryPart.ifMatch) {
                docData = mingoUpdater<WithDeleted<RxDocType>>(docData, entryPart.ifMatch);
            }
        } else {
            if (entryPart.ifNotMatch) {
                docData = mingoUpdater<WithDeleted<RxDocType>>(docData, entryPart.ifNotMatch);
            }
        }
    });
    return docData;
}

/**
 * Converts the data of a patch into an update operation.
 * A field with the value undefined is removed via $unset
 * because an undefined value does not survive the JSON serialization
 * of the operation, so a replay of the operations
 * would not remove the field.
 */
function patchToCRDTEntry<RxDocType>(patch: Partial<RxDocType>): CRDTEntry<RxDocType> {
    const setMe: Record<string, any> = {};
    const unsetMe: Record<string, any> = {};
    Object.entries(patch).forEach(([key, value]) => {
        if (typeof value === 'undefined') {
            unsetMe[key] = '';
        } else {
            setMe[key] = value;
        }
    });
    const ifMatch: Record<string, any> = {};
    const hasUnset = Object.keys(unsetMe).length > 0;
    if (!hasUnset || Object.keys(setMe).length > 0) {
        ifMatch.$set = setMe;
    }
    if (hasUnset) {
        ifMatch.$unset = unsetMe;
    }
    return { ifMatch };
}

export async function hashCRDTOperations(
    hashFunction: HashFunction,
    crdts: CRDTDocumentField<any>
): Promise<string> {
    const hashObj = crdts.operations.map((operations) => {
        return operations.map(op => op.creator);
    });
    const hash = await hashFunction(JSON.stringify(hashObj));
    return hash;
}

export function getCRDTSchemaPart<RxDocType>(): JsonSchema<CRDTDocumentField<RxDocType>> {
    const operationSchema: JsonSchema<CRDTOperation<RxDocType>> = {
        type: 'object',
        properties: {
            body: {
                type: 'array',
                items: {
                    type: 'object',
                    properties: {
                        selector: {
                            type: 'object'
                        },
                        ifMatch: {
                            type: 'object'
                        },
                        ifNotMatch: {
                            type: 'object'
                        }
                    },
                    additionalProperties: false
                },
                minItems: 1
            },
            creator: {
                type: 'string'
            },
            time: {
                type: 'number',
                minimum: 1,
                maximum: META_LWT_UNIX_TIME_MAX,
                multipleOf: 0.01
            }
        },
        additionalProperties: false,
        required: [
            'body',
            'creator',
            'time'
        ]
    };
    return {
        type: 'object',
        properties: {
            operations: {
                type: 'array',
                items: {
                    type: 'array',
                    items: operationSchema
                }
            },
            hash: {
                type: 'string',
                // set a minLength to not accidentally store an empty string
                minLength: 2
            }
        },
        additionalProperties: false,
        required: ['operations', 'hash']
    };
}


export async function mergeCRDTFields<RxDocType>(
    hashFunction: HashFunction,
    crdtsA: CRDTDocumentField<RxDocType>,
    crdtsB: CRDTDocumentField<RxDocType>
): Promise<CRDTDocumentField<RxDocType>> {

    // the value with most operations must be A to
    // ensure we not miss out rows when iterating over both fields.
    if (crdtsA.operations.length < crdtsB.operations.length) {
        [crdtsA, crdtsB] = [crdtsB, crdtsA];
    }

    const ret: CRDTDocumentField<RxDocType> = {
        operations: [],
        hash: ''
    };
    crdtsA.operations.forEach((row, index) => {
        let mergedOps: CRDTOperation<RxDocType>[] = [];
        const ids = new Set<string>(); // used to deduplicate

        row.forEach(op => {
            ids.add(getCRDTOperationId(op));
            mergedOps.push(op);
        });
        if (crdtsB.operations[index]) {
            crdtsB.operations[index].forEach(op => {
                if (!ids.has(getCRDTOperationId(op))) {
                    mergedOps.push(op);
                }
            });
        }
        mergedOps = mergedOps.sort(sortOperationComparator);
        ret.operations[index] = mergedOps;
    });


    ret.hash = await hashCRDTOperations(hashFunction, ret);
    return ret;
}

export function rebuildFromCRDT<RxDocType>(
    schema: RxJsonSchema<RxDocumentData<RxDocType>>,
    docData: WithDeleted<RxDocType> | RxDocType,
    crdts: CRDTDocumentField<RxDocType>
): WithDeleted<RxDocType> {
    let base: WithDeleted<RxDocType> = {
        _deleted: false
    } as any;
    crdts.operations.forEach(operations => {
        operations.forEach(op => {
            base = runOperationOnDocument(
                schema,
                base,
                op
            );
        });
    });
    /**
     * Set the CRDT field after the operations have run,
     * so that an operation cannot overwrite it.
     */
    setProperty(base, ensureNotFalsy(schema.crdt).field, crdts);
    return base;
}


export function getCRDTConflictHandler<RxDocType>(
    hashFunction: HashFunction,
    schema: RxJsonSchema<RxDocumentData<RxDocType>>
): RxConflictHandler<RxDocType> {
    const crdtOptions = ensureNotFalsy(schema.crdt);
    const crdtField = crdtOptions.field;
    const getCRDTValue = objectPathMonad<WithDeleted<RxDocType> | RxDocType, CRDTDocumentField<RxDocType>>(crdtField);

    const conflictHandler: RxConflictHandler<RxDocType> = {
        isEqual(a, b, ctx) {
            const crdtsA = getCRDTValue(a);
            const crdtsB = getCRDTValue(b);
            return crdtsA.hash === crdtsB.hash && hasSameCRDTOperations(crdtsA, crdtsB);
        },
        async resolve(i) {
            const newDocCrdt = getCRDTValue(i.newDocumentState);
            const masterDocCrdt = getCRDTValue(i.realMasterState);
            const mergedCrdt = await mergeCRDTFields(hashFunction, newDocCrdt, masterDocCrdt);
            const mergedDoc = rebuildFromCRDT(
                schema,
                i.newDocumentState,
                mergedCrdt
            );
            return mergedDoc;
        }
    }
    return conflictHandler;
}


export const RX_CRDT_CONTEXT = 'rx-crdt';

async function removeCRDTDocument(doc: RxDocument, options?: RxRemoveOptions): Promise<RxDocument> {
    const result = await doc.collection.bulkRemove([{ document: doc, pushContext: options?.pushContext }]);
    return result.success[0];
}

export const RxDBcrdtPlugin: RxPlugin = {
    name: 'crdt',
    rxdb: true,
    init() {
        addRxPlugin(RxDBUpdatePlugin);
    },
    prototypes: {
        RxDocument: (proto: any) => {
            proto.updateCRDT = updateCRDT;

            const oldRemove = proto.remove;
            proto.remove = function (this: RxDocument, options?: RxRemoveOptions) {
                if (!this.collection.schema.jsonSchema.crdt) {
                    return oldRemove.call(this, options);
                }
                return removeCRDTDocument(this, options);
            };

            const oldincrementalRemove = proto.incrementalRemove;
            proto.incrementalRemove = function (this: RxDocument, options?: RxRemoveOptions) {
                if (!this.collection.schema.jsonSchema.crdt) {
                    return oldincrementalRemove.call(this, options);
                }
                return removeCRDTDocument(this, options);
            };

            const oldModify = proto.modify;
            proto.modify = function (this: RxDocument, fn: any, context?: string) {
                if (!this.collection.schema.jsonSchema.crdt) {
                    return oldModify.call(this, fn, context);
                }
                return Promise.reject(newRxError('CRDT4', {
                    id: this.primary,
                    args: { method: 'modify' }
                }));
            };

            const oldPatch = proto.patch;
            proto.patch = function (this: RxDocument, patch: any) {
                if (!this.collection.schema.jsonSchema.crdt) {
                    return oldPatch.call(this, patch);
                }
                const { document, pushContext } = splitPushContext(patch, this.collection.schema.hasPushContext);
                return this.updateCRDT({ ...patchToCRDTEntry(document), pushContext });
            };

            const oldincrementalPatch = proto.incrementalPatch;
            proto.incrementalPatch = function (this: RxDocument, patch: any) {
                if (!this.collection.schema.jsonSchema.crdt) {
                    return oldincrementalPatch.call(this, patch);
                }
                const { document, pushContext } = splitPushContext(patch, this.collection.schema.hasPushContext);
                return this.updateCRDT({ ...patchToCRDTEntry(document), pushContext });
            };
            const oldincrementalModify = proto.incrementalModify;
            proto.incrementalModify = function (this: RxDocument, fn: any, context?: string) {
                if (!this.collection.schema.jsonSchema.crdt) {
                    return oldincrementalModify.call(this, fn, context);
                }
                if (context === RX_CRDT_CONTEXT) {
                    return oldincrementalModify.call(this, fn, context);
                } else {
                    return Promise.reject(newRxError('CRDT2', {
                        id: this.primary,
                        args: { context }
                    }));
                }
            };

            const oldUpdate = proto.update;
            proto.update = function (this: RxDocument, updateObj: any) {
                if (!this.collection.schema.jsonSchema.crdt) {
                    return oldUpdate.call(this, updateObj);
                }
                const { document, pushContext } = splitPushContext(updateObj, this.collection.schema.hasPushContext);
                return this.updateCRDT({ ifMatch: document, pushContext });
            };

            const oldIncrementalUpdate = proto.incrementalUpdate;
            proto.incrementalUpdate = function (this: RxDocument, updateObj: any) {
                if (!this.collection.schema.jsonSchema.crdt) {
                    return oldIncrementalUpdate.call(this, updateObj);
                }
                return this.updateCRDT({
                    ifMatch: updateObj
                });
            };
        },
        RxCollection: (proto: any) => {
            proto.insertCRDT = insertCRDT;
        }
    },
    overwritable: {},
    hooks: {
        preCreateRxCollection: {
            after: (data) => {
                if (!data.schema.crdt) {
                    return;
                }
                if (data.conflictHandler) {
                    throw newRxError('CRDT3', {
                        collection: data.name,
                        schema: data.schema
                    });
                }
                data.conflictHandler = getCRDTConflictHandler(
                    data.database.hashFunction,
                    data.schema
                );
            }
        },
        createRxCollection: {
            after: ({ collection }) => {
                if (!collection.schema.jsonSchema.crdt) {
                    return;
                }

                const crdtOptions = ensureNotFalsy(collection.schema.jsonSchema.crdt);
                const crdtField = crdtOptions.field;
                const getCrdt = objectPathMonad<any, CRDTDocumentField<any>>(crdtOptions.field);

                /**
                 * In dev-mode we have to ensure that all document writes
                 * have the correct crdt state so that nothing is missed out
                 * or could accidentally do non-crdt writes to the document.
                 */
                if (overwritable.isDevMode()) {
                    const bulkWriteBefore = collection.storageInstance.bulkWrite.bind(collection.storageInstance);
                    collection.storageInstance.bulkWrite = async function (writes, context) {

                        await Promise.all(
                            writes.map(async (write) => {
                                const newDocState: typeof write.document = clone(write.document);
                                const crdts = getCrdt(newDocState);

                                const rebuild = rebuildFromCRDT(
                                    collection.schema.jsonSchema,
                                    newDocState,
                                    crdts
                                );

                                function docWithoutMeta(doc: any) {
                                    const ret: any = {};
                                    Object.entries(doc).forEach(([k, v]) => {
                                        if (
                                            !k.startsWith('_') &&
                                            typeof v !== 'undefined'
                                        ) {
                                            ret[k] = v;
                                        }
                                    });
                                    return ret;
                                }
                                if (!deepEqual(docWithoutMeta(newDocState), docWithoutMeta(rebuild))) {
                                    throw newRxError('SNH', {
                                        document: newDocState
                                    });
                                }
                                const recalculatedHash = await hashCRDTOperations(collection.database.hashFunction, crdts);
                                if (crdts.hash !== recalculatedHash) {
                                    throw newRxError('SNH', {
                                        document: newDocState,
                                        args: { hash: crdts.hash, recalculatedHash }
                                    });
                                }
                            })
                        );

                        return bulkWriteBefore(writes, context);
                    };
                }


                /**
                 * An insert can overwrite a deleted document.
                 * Its CRDT history is kept and the insert is appended as a new operation
                 * that first removes all fields of the deleted state,
                 * so that a merge with another instance replays the insert after the delete.
                 */
                const appendToHistoryOfDeletedDocuments = async function (docsData: any[]): Promise<any[]> {
                    const primaryPath = collection.schema.primaryPath;
                    const storedDocs = await collection.storageInstance.findDocumentsById(docsData.map(d => d[primaryPath]), true);
                    const deletedDocsById = new Map(storedDocs.filter(d => d._deleted).map(d => [(d as any)[primaryPath], d]));
                    if (deletedDocsById.size === 0) {
                        return docsData;
                    }
                    const unsetMe: Record<string, any> = {};
                    Object.keys(collection.schema.jsonSchema.properties)
                        .filter(key => !key.startsWith('_') && key !== crdtField && key !== primaryPath)
                        .forEach(key => unsetMe[key] = '');
                    const resetPart: CRDTEntry<any> = { ifMatch: { $set: { _deleted: false } as any, $unset: unsetMe } };
                    return Promise.all(docsData.map(async (docData) => {
                        const deletedDoc = deletedDocsById.get(docData[primaryPath]);
                        if (!deletedDoc) {
                            return docData;
                        }
                        const crdtDocField: CRDTDocumentField<any> = clone(getCrdt(deletedDoc));
                        getCrdt(docData).operations.forEach(row => crdtDocField.operations.push(
                            row.map(op => Object.assign({}, op, { body: [resetPart].concat(op.body) }))
                        ));
                        crdtDocField.hash = await hashCRDTOperations(collection.database.hashFunction, crdtDocField);
                        const ret = Object.assign({}, docData);
                        setProperty(ret, crdtField, crdtDocField);
                        return ret;
                    }));
                };

                const hasPushContext = collection.schema.hasPushContext;
                const bulkInsertBefore = collection.bulkInsert.bind(collection);
                collection.bulkInsert = async function (docsData: any[]) {
                    const storageTokenPromise = collection.database.storageToken;
                    const useDocsData = await Promise.all(
                        docsData.map(async (docData) => {
                            if (INSERT_DATA_WITH_CRDT_OPERATIONS.has(docData)) {
                                return docData;
                            }
                            /**
                             * Work on a copy so that the object of the caller
                             * stays untouched and frozen objects can be inserted.
                             */
                            docData = isRxDocument(docData) ? docData.toMutableJSON() : clone(docData);

                            const storageToken = await storageTokenPromise;
                            /**
                             * Fill schema default values before creating CRDT operations,
                             * so that default values are captured in the operations and
                             * will be preserved during rebuildFromCRDT (conflict resolution).
                             */
                            fillObjectWithDefaults(collection.schema, docData);

                            /**
                             * Fill composite primary key before building the CRDT $set body.
                             * When a schema uses a composite primary key, the value of the
                             * primary key field is computed from other fields by RxDB and
                             * is not provided by the user. Without this, the CRDT operation
                             * would miss the primary key field and rebuildFromCRDT (used
                             * during conflict resolution) would produce a document without
                             * the primary key.
                             */
                            if (typeof collection.schema.jsonSchema.primaryKey !== 'string') {
                                fillPrimaryKey(
                                    collection.schema.primaryPath,
                                    collection.schema.jsonSchema,
                                    docData
                                );
                            }

                            const setMe: Partial<RxDocumentData<any>> = {};
                            Object.entries(docData).forEach(([key, value]) => {
                                if (
                                    !key.startsWith('_') &&
                                    key !== crdtField &&
                                    (key !== 'pushContext' || !hasPushContext)
                                ) {
                                    setMe[key] = value;
                                }
                            });

                            const crdtOperations: CRDTDocumentField<any> = {
                                operations: [
                                    [{
                                        creator: storageToken,
                                        body: [{
                                            ifMatch: {
                                                $set: setMe
                                            }
                                        }],
                                        time: now()
                                    }]
                                ],
                                hash: ''
                            };
                            crdtOperations.hash = await hashCRDTOperations(collection.database.hashFunction, crdtOperations);
                            setProperty(docData, crdtOptions.field, crdtOperations);
                            return docData;
                        })
                    );
                    return bulkInsertBefore(await appendToHistoryOfDeletedDocuments(useDocsData));
                };

                /**
                 * An upsert on an existing document must append
                 * an operation to the CRDT history of that document
                 * so that the upsert is not lost when the document
                 * is merged with the state of another instance.
                 * The operation sets all given fields and unsets all other
                 * fields of the schema so that it overwrites the document
                 * the same way on each instance.
                 */
                const upsertExistingDocument = async function (
                    doc: RxDocument<any>,
                    writeData: any,
                    options?: UpsertOptions
                ): Promise<RxDocument<any>> {
                    const { document, pushContext } = splitPushContext(writeData, hasPushContext);
                    const storageToken = await collection.database.storageToken;
                    const setMe: Record<string, any> = {};
                    Object.entries(document).forEach(([key, value]) => {
                        if (
                            !key.startsWith('_') &&
                            key !== crdtField &&
                            typeof value !== 'undefined'
                        ) {
                            setMe[key] = value;
                        }
                    });
                    const unsetMe: Record<string, any> = {};
                    Object.keys(collection.schema.jsonSchema.properties).forEach(key => {
                        if (
                            !key.startsWith('_') &&
                            key !== crdtField &&
                            key !== collection.schema.primaryPath &&
                            !Object.prototype.hasOwnProperty.call(setMe, key)
                        ) {
                            unsetMe[key] = '';
                        }
                    });
                    const ifMatch: Record<string, any> = {
                        $set: setMe
                    };
                    if (Object.keys(unsetMe).length > 0) {
                        ifMatch.$unset = unsetMe;
                    }
                    const modifier = modifierFromPublicToInternal(async (docData: any) => {
                        const crdtDocField: CRDTDocumentField<any> = clone(getCrdt(docData));
                        const operation: CRDTOperation<any> = {
                            body: [{ ifMatch }],
                            creator: storageToken,
                            time: now()
                        };
                        crdtDocField.operations.push([operation]);
                        crdtDocField.hash = await hashCRDTOperations(collection.database.hashFunction, crdtDocField);
                        docData = runOperationOnDocument(
                            collection.schema.jsonSchema,
                            docData,
                            operation
                        );
                        setProperty(docData, crdtField, crdtDocField);
                        return docData;
                    });
                    isWriteAllowed(collection);
                    const result = await collection.incrementalWriteQueue.addWrite(
                        doc._data,
                        async (docData: any) => {
                            const newAttachments = collection.schema.jsonSchema.attachments
                                ? await normalizeInlineAttachments(collection.database.hashFunction, writeData._attachments)
                                : writeData._attachments;
                            const modified = await modifier(docData);
                            modified._attachments = options?.deleteExistingAttachments === true
                                ? newAttachments
                                : Object.assign({}, docData._attachments, newAttachments);
                            return pushContext === undefined ? modified : { ...modified, pushContext };
                        }
                    );
                    return collection._docCache.getCachedRxDocument(result);
                };

                collection.bulkUpsert = async function (docsData: any[], options?: UpsertOptions) {
                    const primaryPath = collection.schema.primaryPath;
                    const writeDataById = new Map<string, any>();
                    const preparedDocs = docsData.map(docData => {
                        const input = snapshotWriteContext(docData, hasPushContext);
                        const useJson: any = fillObjectDataBeforeInsert(collection.schema, input);
                        const primary: string = useJson[primaryPath];
                        if (!primary) {
                            throw newRxError('COL3', {
                                primaryPath: primaryPath as string,
                                data: useJson,
                                schema: collection.schema.jsonSchema
                            });
                        }
                        writeDataById.set(primary, useJson);
                        return useJson;
                    });

                    const updateKnown = !collection.hasHooks('pre', 'insert') && writeDataById.size === preparedDocs.length;
                    const updates: Promise<RxDocument<any>>[] = [];
                    const insertData: any[] = [];
                    preparedDocs.forEach(useJson => {
                        const docDataFromCache = updateKnown && collection._docCache.getLatestDocumentDataIfExists(useJson[primaryPath]);
                        if (docDataFromCache && !docDataFromCache._deleted) {
                            const update = upsertExistingDocument(
                                collection._docCache.getCachedRxDocument(docDataFromCache),
                                useJson,
                                options
                            );
                            update.catch(() => { });
                            updates.push(update);
                        } else {
                            // bulkInsert() mutates its input, so it gets its own copy.
                            insertData.push(Object.assign({}, useJson));
                        }
                    });

                    const insertResult = await collection.bulkInsert(insertData);
                    const success = insertResult.success.concat(await Promise.all(updates));
                    const error: RxStorageWriteError<any>[] = [];
                    await Promise.all(
                        insertResult.error.map(async (err) => {
                            if (err.status !== 409) {
                                error.push(err);
                                return;
                            }
                            const doc = await collection.findOne(err.documentId).exec();
                            if (!doc) {
                                error.push(err);
                                return;
                            }
                            const writeData = writeDataById.get(err.documentId);
                            success.push(await upsertExistingDocument(doc, writeData, options));
                        })
                    );
                    return {
                        success,
                        error
                    };
                };

                collection.incrementalUpsert = async function (json: any, options?: UpsertOptions) {
                    const primary = fillObjectDataBeforeInsert(collection.schema, json)[collection.schema.primaryPath];
                    if (!primary) {
                        throw newRxError('COL4', {
                            data: json
                        });
                    }
                    const result = await collection.bulkUpsert([json], options);
                    throwIfIsStorageWriteError(
                        collection,
                        primary as string,
                        json,
                        result.error[0]
                    );
                    return result.success[0];
                };

                /**
                 * A delete must be stored as CRDT operation,
                 * otherwise it is not contained in the operations
                 * from which the document state is rebuilt on conflicts.
                 */
                collection.bulkRemove = async function (idsOrDocs: RxBulkRemoveEntry<any>[]) {
                    if (idsOrDocs.length === 0) {
                        return {
                            success: [],
                            error: []
                        };
                    }
                    const entries = idsOrDocs.map(entry => {
                        if (typeof entry === 'string') {
                            return { id: entry };
                        }
                        if ('isInstanceOfRxDocument' in entry) {
                            return { id: entry.primary, document: entry };
                        }
                        return 'document' in entry
                            ? { id: entry.document.primary, document: entry.document, pushContext: clone(entry.pushContext) }
                            : { id: entry.id, pushContext: clone(entry.pushContext) };
                    });
                    const ids = entries.filter(entry => !entry.document).map(entry => entry.id);
                    const found = ids.length ? await collection.findByIds(ids).exec() : new Map<string, RxDocument>();
                    const writes = new Map<string, { doc: RxDocument; pushContext?: RxRemoveOptions['pushContext']; }>();
                    entries.forEach(entry => {
                        const doc = entry.document ?? found.get(entry.id);
                        if (doc) {
                            writes.set(entry.id, { doc, pushContext: entry.pushContext });
                        }
                    });
                    const success = await Promise.all(
                        Array.from(writes.values(), async ({ doc, pushContext }) => {
                            await collection._runHooks('pre', 'remove', doc.toMutableJSON(true), doc);
                            const deletedDoc = await doc.updateCRDT({
                                ifMatch: {
                                    $set: {
                                        _deleted: true
                                    }
                                },
                                pushContext
                            });
                            await collection._runHooks('post', 'remove', deletedDoc.toMutableJSON(true), deletedDoc);
                            return deletedDoc;
                        })
                    );
                    return {
                        success,
                        error: []
                    };
                };
            }
        }
    }
};
