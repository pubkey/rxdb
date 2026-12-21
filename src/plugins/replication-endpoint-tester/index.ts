/**
 * Runs a suite of checks against the push handler, the pull handler
 * and the pull stream of a replication endpoint.
 * The checks only call the handlers, so no RxDatabase is required.
 */
import { concatMap } from 'rxjs';
import {
    blobToBase64String,
    clone,
    deepEqual,
    defaultHashSha256,
    promiseWait,
    randomToken
} from '../utils/index.ts';
import type { HashFunction } from '../../types/index.d.ts';
import type { RxReplicationState } from '../replication/index.ts';
import { newRxError } from '../../rx-error.ts';
import {
    fillWithDefaultSettings,
    getPrimaryFieldOfPrimaryKey
} from '../../rx-schema-helper.ts';
import { getAjv } from '../validate-ajv/index.ts';
import type {
    ReplicationEndpointTestReport,
    ReplicationEndpointTestResult,
    ReplicationEndpointTestStatus,
    ReplicationEndpointTesterOptions
} from './types.ts';

export * from './types.ts';

/**
 * 'write' is given when the endpoint has a push handler
 * or the writeDocuments option, so that test documents can be written.
 */
type Requirement = 'pull' | 'push' | 'write' | 'stream' | 'attachments';

/**
 * A race condition on the server does not show on each run,
 * so the concurrency checks are repeated to not pass by chance.
 */
const CONCURRENCY_RUNS = 4;
function runLabel(run: number): string {
    return ' in run ' + run + ' of ' + CONCURRENCY_RUNS;
}

/**
 * Thrown inside of a check to end it with a 'failed' or 'warning' status.
 */
type CheckProblem = {
    isCheckProblem: true;
    status: 'failed' | 'warning' | 'skipped';
    message: string;
    recommendation?: string;
};

type PullResult = {
    documents: any[];
    checkpoint: any;
};

type PullAllResult = PullResult & {
    batchSizes: number[];
};

type SchemaViolation = {
    source: string;
    doc: any;
    errors: string[];
};

type TesterContext = {
    options: ReplicationEndpointTesterOptions<any, any>;
    /**
     * Returns the schema errors of a document
     * or an empty array when the document matches the schema.
     */
    validate: (doc: any) => string[];
    /**
     * Documents from the endpoint that do not match the schema.
     * They are collected during all checks and reported by the
     * documents-match-schema check, so that a single wrong field
     * does not make all other checks fail.
     */
    schemaViolations: SchemaViolation[];
    /**
     * Ids of documents that are written with an invalid state on purpose
     * and are therefore not checked against the schema.
     */
    skipSchemaIds: Set<string>;
    primaryPath: string;
    deletedField: string;
    batchSize: number;
    attachments: boolean;
    hashFunction: HashFunction;
    ignoreFields: string[];
    /**
     * Latest checkpoint that is known to the tester,
     * so that it does not have to pull the whole server state in each check.
     */
    checkpoint: any;
    /**
     * Last state of each test document that was accepted by the push handler.
     */
    written: Map<string, any>;
    idPrefix: string;
    idCounter: number;
    manyDocsSetup?: Promise<{ ids: string[]; pulled: PullAllResult; }>;
    existingDataSample?: Promise<ExistingDataSample>;
};

type Check = {
    id: string;
    title: string;
    requires: Requirement[];
    run: (ctx: TesterContext) => Promise<void>;
};

const MAX_PULL_ITERATIONS = 10000;

const RECOMMENDATIONS = {
    pullFormat: 'Return an object like { documents: [...], checkpoint: {...} } from the pull handler. "documents" must be an array, also when there are no new documents.',
    documentFormat: 'Each pulled document must be a plain object that contains the primary key as a string and the deleted field as a boolean. Set the deleted field to false for documents that are not deleted.',
    checkpointMissing: 'Return the checkpoint together with the documents. Build it from the last document of the returned batch, for example { id: lastDoc.id, updatedAt: lastDoc.updatedAt }.',
    checkpointStuck: 'The checkpoint must move forward with each batch. Build it from the last document of the batch and only return documents that are sorted after the given checkpoint.',
    sortOrder: 'Sort the documents by a deterministic order that contains a unique field, for example ORDER BY updatedAt ASC, id ASC. Without a unique tie-breaker the order of documents with the same updatedAt value can change between requests.',
    skippedDocuments: 'Put the primary key into the checkpoint in addition to the updatedAt value, sort by both fields and query with: updatedAt > checkpoint.updatedAt OR (updatedAt = checkpoint.updatedAt AND id > checkpoint.id). A query that only uses updatedAt > checkpoint.updatedAt skips documents that have been written at the same time.',
    duplicateDocuments: 'Only return documents that are sorted after the checkpoint. A query with updatedAt >= checkpoint.updatedAt returns the same documents again. Use: updatedAt > checkpoint.updatedAt OR (updatedAt = checkpoint.updatedAt AND id > checkpoint.id).',
    batchSizeLimit: 'Use the batchSize argument of the pull handler as the limit of the query, so that not more documents are returned than requested.',
    batchNotFull: 'Only return fewer documents than batchSize when there are no more documents after the checkpoint. RxDB stops pulling as soon as a batch is smaller than the batchSize, so the remaining documents would not be replicated.',
    writeNotPulled: 'Each write must change the value that the checkpoint is built from. Set the updatedAt field (or a sequence number) on the server for each insert, update and delete, never take it from the client, and make sure the pull handler returns all documents that are sorted after the given checkpoint.',
    roundtrip: 'Return the documents from the pull handler with exactly the fields that have been pushed. Strip server-only fields like updatedAt before sending the documents to the client, or add these fields to the schema, ignore them in the conflict detection and list them in the serverFields option of the tester.',
    pushFormat: 'Return an array from the push handler. It must contain the current server state of each conflicting document and it must be empty when there are no conflicts.',
    insertRejected: 'When a row has no assumedMasterState and the document does not exist on the server, insert the newDocumentState and do not report a conflict.',
    falseConflict: 'Only report a conflict when the assumedMasterState is different from the current server state. Compare the document fields that the client knows and ignore server-only fields like updatedAt.',
    keyOrder: 'Do not compare the documents by their JSON string. Use a deep equal comparison that does not depend on the order of the object keys, or compare a revision or updatedAt field.',
    conflictNotDetected: 'Before writing a row, read the current server state of the document and compare it with row.assumedMasterState. When they are different, do NOT write and put the current server state into the returned array.',
    insertConflictNotDetected: 'When a row has no assumedMasterState, the client assumes that the document does not exist on the server. When it does exist, do NOT overwrite it and return the current server state as conflict. Use an insert instead of an upsert.',
    conflictWrongState: 'Return the current server state of the conflicting document, not the newDocumentState or the assumedMasterState of the pushed row. The client needs the server state to resolve the conflict.',
    conflictOverwritten: 'Do NOT write the newDocumentState of a row that has a conflict. The server state must stay unchanged until the client has resolved the conflict and pushed again.',
    mixedBatch: 'Handle each row of a push on its own. Write the rows without a conflict and return only the server states of the conflicting rows.',
    softDelete: 'Do not remove deleted documents from the server. Keep them with the deleted field set to true and update their updatedAt value, so that the pull handler returns them and other clients can delete their local copy.',
    reinsert: 'A deleted document can be written again. When the assumedMasterState matches the deleted server state, overwrite it with the newDocumentState.',
    retry: 'RxDB sends a push again when the response of the first request got lost. Do not throw when the same row arrives twice. Either return an empty array or return the current server state as conflict.',
    race: 'Make the conflict detection and the write atomic. Run the read, the comparison and the write in one transaction with a row lock, or use a conditional write like UPDATE ... WHERE id = ? AND updatedAt = ?, and report a conflict when no row was changed.',
    raceInsert: 'Make the insert atomic. Use a unique constraint on the primary key and return the current server state as conflict when the insert fails because the document already exists.',
    streamNoEvent: 'Emit an object like { documents: [...], checkpoint: {...} } on pull.stream$ for each write that happens on the server, including deletes and writes of other clients. Emit "RESYNC" when events might have been missed.',
    streamFormat: 'Each event of pull.stream$ must either be the string "RESYNC" or an object like { documents: [...], checkpoint: {...} } where the checkpoint has the same format as the one of the pull handler.',
    streamCheckpoint: 'The checkpoint of a stream event must have the same format as the checkpoint of the pull handler and must point to the last document of the event, because RxDB continues pulling from it.',
    attachmentStore: 'Store the attachments of the pushed documents. The newDocumentState contains them in the _attachments field as { [attachmentId]: { digest, length, type, data } } and the pull handler must return them in the same format.',
    attachmentNoData: 'Return the data of all attachments with each pulled document, because the server does not know which attachments a client already has. The data field must be a Blob. When the server sends base64 strings, convert them in the handler with createBlobFromBase64(base64, type).',
    attachmentMeta: 'Store the digest, length and type of each attachment as they have been pushed and return them unchanged. Do not calculate an own digest on the server, RxDB compares the digest to detect changed attachments.',
    attachmentCorrupt: 'Transfer and store the attachment data as binary data or as a base64 string. Do not convert it to a UTF-8 string, which changes all bytes that are not valid text.',
    attachmentKeep: 'An attachment that has no data field in the newDocumentState has not been changed, it has the same digest as in the assumedMasterState. Keep the stored data of that attachment and only overwrite the attachments that come with data.',
    attachmentFalseConflict: 'Compare the attachments in the conflict detection only by their digest, length and type. The data field is only set on attachments that have been added or changed and must be ignored in the comparison.',
    attachmentRemove: 'An attachment that is missing in the _attachments of the newDocumentState has been removed. Replace the stored attachment list with the pushed one instead of merging both, and delete the data of the removed attachments.',
    attachmentConflictNotDetected: 'Include the _attachments in the conflict detection. When the digest of an attachment in the assumedMasterState is different from the server state, or an attachment exists only on one side, report a conflict.',
    attachmentConflictData: 'The documents that the push handler returns as conflicts must contain the data of all attachments, like the documents of the pull handler. The client writes the conflicting server state to its local storage and needs the attachment data for that.',
    attachmentShared: 'Store the attachment data per document, or count the references when the data is stored once per digest. Removing an attachment from one document must not remove the data that another document with the same attachment content still uses.',
    attachmentLarge: 'Raise the size limit of the request and response body on the server and on the proxies in front of it. For example express.json() rejects bodies over 100kb by default. A base64 encoded attachment is about 33% bigger than its binary data.',
    attachmentStream: 'The documents of the pull stream events must contain the _attachments with the data of all attachments, like the documents of the pull handler. When that is too expensive, emit "RESYNC" instead so that the client runs the pull handler.',
    deletedConflict: 'A deleted document is still a server state. Run the same conflict detection for it as for other documents and return the deleted document as conflict when the assumedMasterState does not match.',
    manyDocuments: 'Do not use a fixed limit for the number of rows in one push. Write all rows of the push, or set push.batchSize in the replication to the limit of the server.',
    specialIds: 'Encode all values that are sent in a URL with encodeURIComponent(), including the fields of the checkpoint, and use parameterized queries on the server. A primary key can contain any character that the schema allows.',
    assumedFromPull: 'RxDB uses the document that it has pulled as assumedMasterState of the next push. When the pull handler returns fields that the server sets by itself, like updatedAt, these fields are part of the assumedMasterState. Either strip them in the pull handler or ignore them in the conflict detection.',
    conflictUsable: 'The client resolves a conflict and pushes again with the returned conflict document as assumedMasterState. Return the server state in the same format in which the conflict detection compares it, without additional or missing fields.',
    insertDeleted: 'A document that was inserted and deleted on the client before the first push is pushed as deleted document without assumedMasterState. Store it as deleted document and return an empty array.',
    multipleConflicts: 'Return the server state of each conflicting row of the push, not only of the first one.',
    iterationWrites: 'Use a checkpoint that points to a position in the sort order, like updatedAt plus primary key, and move a document to the end of that order on each write. Do not use an offset or a page number as checkpoint, because writes that happen between two pulls shift the positions.',
    checkpointJson: 'The checkpoint must be plain JSON data like strings, numbers, booleans, arrays and plain objects. RxDB stores the checkpoint as JSON. Convert values like Date objects to strings or numbers.',
    documentJson: 'Return the documents as plain JSON data. Convert Date objects to strings or numbers and leave out fields with the value undefined.',
    attachmentSameId: 'Store the attachment data per document and attachment id. The same attachment id can be used in many documents with different data.',
    schemaViolation: 'Return the documents in the format of the schema. Do not add fields that are not defined in the schema, like server-only timestamps, and return each field with the type of the schema. Either strip server-only fields in the handler before the documents are returned, or add them to the schema.',
    testDocumentSchema: 'The createDocument() and modifyDocument() options must return documents that match the schema, because a client can only push documents that are valid. Fix these functions or the schema that is passed to the tester.',
    unknownField: 'Validate each pushed document against the schema on the server and reject documents with fields that are not defined in the schema. Otherwise a single client with a wrong or outdated schema can write data that the other clients fail to store. For example use a JSON Schema validator like ajv with additionalProperties: false, a $jsonSchema validator in MongoDB, a validate_doc_update function in CouchDB, or security rules in Firestore.',
    wrongType: 'Validate the type of each field of the pushed documents on the server, for example with a JSON Schema validator like ajv. A field with an unexpected type can break other clients, and an object in place of a string can be used for NoSQL operator injection like { "$ne": null }.',
    serverFieldsOverwritten: 'Set the server-only fields like updatedAt on the server for each write and ignore the values that the client sends. A client that sends an updatedAt value in the future moves its document to the end of the sort order of the pull handler, so the checkpoints of other clients jump over all documents that are written later.',
    longPrimaryKey: 'Validate the length of the primary key on the server against the maxLength of the schema. RxDB cannot store a document with a longer primary key, so the pull of all other clients fails on that document.',
    removedField: 'Replace the whole stored document with the newDocumentState instead of merging the pushed fields into the stored document. A partial update like $set in MongoDB, update() in Firestore or a PATCH request to PostgREST keeps the fields that the client has removed, so other clients pull the old value and the next push of this client gets a conflict.',
    latestState: 'Return the latest state of each document. When the backend stores a log of changes, return only the newest entry of each document, and apply the limit of the query after documents are filtered out, so that each batch except the last one contains batchSize documents.',
    unknownDocument: 'When the assumedMasterState of a row belongs to a document that does not exist on the server, write the newDocumentState like an insert. This happens when the server has purged or lost the document. Do not throw, because RxDB sends the same push again and again.',
    streamShape: 'Build the documents of the stream events with the same code as the documents of the pull handler, with the same fields, the same filters and the same format. Do not emit the raw rows of the database change feed.',
    streamRejected: 'Only emit documents on pull.stream$ that have been written. Run the conflict detection first and emit the written documents afterwards, never the newDocumentState of a row that got a conflict. Do not emit events without documents.',
    handlerThrew: 'The handler must not throw or reject for a valid request. Check the server logs for the cause of the error.',
    cleanupFailed: 'The tester deletes its test documents after each check by pushing them with the deleted flag and the last known state as assumedMasterState. Ensure that the push handler accepts deletes and returns the current server state as conflict when the assumedMasterState is outdated.'
};

function problem(
    status: 'failed' | 'warning',
    message: string,
    recommendation: string
): CheckProblem {
    return {
        isCheckProblem: true,
        status,
        message,
        recommendation
    };
}
/**
 * Thrown inside of a check when the schema or the options
 * contain nothing that the check can test.
 */
function skip(message: string): CheckProblem {
    return {
        isCheckProblem: true,
        status: 'skipped',
        message
    };
}
function fail(message: string, recommendation: string) {
    return problem('failed', message, recommendation);
}
function warn(message: string, recommendation: string) {
    return problem('warning', message, recommendation);
}

function isNullish(value: any): boolean {
    return value === null || typeof value === 'undefined';
}
function isPlainObject(value: any): boolean {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}
function json(value: any): string {
    const str = JSON.stringify(value);
    return str && str.length > 300 ? str.slice(0, 300) + '...' : str + '';
}

/**
 * Returns true when all fields of the expected document
 * have the same value in the actual document.
 * Additional fields of the actual document are ignored
 * because many servers add their own fields.
 */
function matches(actual: any, expected: any, ignoreFields: string[]): boolean {
    return isPlainObject(actual) && Object.keys(expected)
        .filter(key => !ignoreFields.includes(key))
        .every(key => key === '_attachments' ?
            deepEqual(attachmentStubs(actual), attachmentStubs(expected)) :
            deepEqual(actual[key], expected[key])
        );
}

/**
 * Returns the meta data of the attachments of a document without the binary data.
 * A missing _attachments field is handled like a document without attachments.
 */
function attachmentStubs(doc: any): Record<string, any> {
    const ret: Record<string, any> = {};
    const attachments = isPlainObject(doc) && isPlainObject(doc._attachments) ? doc._attachments : {};
    Object.keys(attachments).sort().forEach(id => {
        const attachment = attachments[id] || {};
        ret[id] = {
            digest: attachment.digest,
            length: attachment.length,
            type: attachment.type
        };
    });
    return ret;
}

/**
 * Returns the document in the format of an assumedMasterState,
 * where the attachments have no data.
 */
function withoutAttachmentData(doc: any): any {
    if (!isPlainObject(doc) || !doc._attachments) {
        return doc;
    }
    return Object.assign({}, doc, { _attachments: attachmentStubs(doc) });
}

async function createAttachment(
    ctx: TesterContext,
    content: string | Uint8Array,
    type: string = 'text/plain'
) {
    const data = new Blob([content as any], { type });
    return {
        digest: await ctx.hashFunction(data),
        length: data.size,
        type,
        data
    };
}

function withAttachments(doc: any, attachments: Record<string, any>): any {
    return Object.assign({}, doc, { _attachments: attachments });
}

/**
 * Pushes a document state like RxDB does it:
 * Only the attachments that have been added or changed contain the data.
 */
function pushWithAttachments(
    ctx: TesterContext,
    newState: any,
    assumedState?: any
): Promise<any[]> {
    const assumedStubs = assumedState && !assumedState[ctx.deletedField] ? attachmentStubs(assumedState) : {};
    const attachments: Record<string, any> = {};
    const newStubs = attachmentStubs(newState);
    Object.keys(newStubs).forEach(id => {
        const isUnchanged = assumedStubs[id] && assumedStubs[id].digest === newStubs[id].digest;
        attachments[id] = isUnchanged || newState[ctx.deletedField] ? newStubs[id] : newState._attachments[id];
    });
    const row: any = {
        newDocumentState: withAttachments(newState, attachments)
    };
    if (assumedState) {
        row.assumedMasterState = withoutAttachmentData(assumedState);
    }
    return push(ctx, [row]);
}

async function acceptWithAttachments(
    ctx: TesterContext,
    newState: any,
    assumedState: any,
    what: string,
    recommendation: string
): Promise<void> {
    const result = await pushWithAttachments(ctx, newState, assumedState);
    if (result.length > 0) {
        throw fail(
            'The push handler reported the conflict ' + json(result) + ' for the ' + what + ' although the assumedMasterState is equal to the state that was written before.',
            recommendation
        );
    }
}

/**
 * Ensures that a document from the endpoint contains exactly
 * the expected attachments together with their binary data.
 */
async function expectAttachmentData(
    actual: any,
    expected: any,
    source: string,
    noDataRecommendation: string = RECOMMENDATIONS.attachmentNoData,
    wrongDataRecommendation: string = RECOMMENDATIONS.attachmentCorrupt
): Promise<void> {
    const actualAttachments = isPlainObject(actual._attachments) ? actual._attachments : {};
    const expectedStubs = attachmentStubs(expected);
    const notRemoved = Object.keys(actualAttachments).filter(id => !expectedStubs[id]);
    if (notRemoved.length > 0) {
        throw fail(
            'The ' + source + ' returned a document with the attachments ' + json(notRemoved) + ' which are not part of the pushed state.',
            RECOMMENDATIONS.attachmentRemove
        );
    }
    for (const id of Object.keys(expectedStubs)) {
        const attachment = actualAttachments[id];
        if (!isPlainObject(attachment)) {
            throw fail(
                'The ' + source + ' returned a document without the attachment "' + id + '". Returned attachments: ' + json(attachmentStubs(actual)),
                RECOMMENDATIONS.attachmentStore
            );
        }
        if (!deepEqual(attachmentStubs(actual)[id], expectedStubs[id])) {
            throw fail(
                'The ' + source + ' returned the attachment "' + id + '" with the meta data ' + json(attachmentStubs(actual)[id]) + ' but ' + json(expectedStubs[id]) + ' was pushed.',
                RECOMMENDATIONS.attachmentMeta
            );
        }
        if (typeof Blob === 'undefined' || !(attachment.data instanceof Blob)) {
            throw fail(
                'The ' + source + ' returned the attachment "' + id + '" with ' + (isNullish(attachment.data) ? 'no data' : 'data of the type ' + typeof attachment.data + ' instead of a Blob') + '.',
                noDataRecommendation
            );
        }
        const [actualData, expectedData] = await Promise.all([
            blobToBase64String(attachment.data),
            blobToBase64String(expected._attachments[id].data)
        ]);
        if (actualData !== expectedData) {
            throw fail(
                'The ' + source + ' returned the attachment "' + id + '" with ' + attachment.data.size + ' bytes of data that are not equal to the ' + expectedStubs[id].length + ' bytes that have been pushed.',
                wrongDataRecommendation
            );
        }
    }
}

/**
 * Inserts a document with attachments and ensures
 * that the pull handler returns it with the same attachment data.
 */
async function insertAndPullAttachments(
    ctx: TesterContext,
    attachments: Record<string, any>
): Promise<any> {
    const checkpoint = await latestCheckpoint(ctx);
    const doc = withAttachments(newDocument(ctx), attachments);
    await acceptWithAttachments(ctx, doc, undefined, 'insert of a document with attachments', RECOMMENDATIONS.insertRejected);
    const pulled = await expectPulled(ctx, checkpoint, doc, 'insert of a document with attachments', RECOMMENDATIONS.attachmentStore);
    await expectAttachmentData(pulled, doc, 'pull handler');
    return doc;
}

function newDocument(ctx: TesterContext, idSuffix: string = ''): any {
    const id = ctx.idPrefix + '-' + (ctx.idCounter++) + idSuffix;
    const doc = Object.assign({}, ctx.options.createDocument(id));
    doc[ctx.deletedField] = false;
    if (ctx.attachments) {
        doc._attachments = {};
    }
    return doc;
}
function modified(ctx: TesterContext, doc: any): any {
    const ret = Object.assign({}, ctx.options.modifyDocument(doc));
    ret[ctx.deletedField] = false;
    if (doc._attachments) {
        ret._attachments = doc._attachments;
    }
    return ret;
}
function deleted(ctx: TesterContext, doc: any): any {
    const ret = Object.assign({}, doc);
    ret[ctx.deletedField] = true;
    return ret;
}
function idOf(ctx: TesterContext, doc: any): string {
    return doc[ctx.primaryPath];
}
function findById(ctx: TesterContext, docs: any[], id: string): any {
    let found: any;
    docs.forEach(doc => {
        if (isPlainObject(doc) && idOf(ctx, doc) === id) {
            found = doc;
        }
    });
    return found;
}


/**
 * Builds a validator for documents in the format that the endpoint sends and receives.
 * These documents contain the deleted field and the attachments,
 * but not the _rev and the _meta field of the local storage.
 */
function createSchemaValidator(ctx: { options: ReplicationEndpointTesterOptions<any, any>; deletedField: string; }) {
    const schema: any = fillWithDefaultSettings(ctx.options.schema);
    schema.properties = Object.assign({}, schema.properties);
    delete schema.properties._rev;
    delete schema.properties._meta;
    schema.required = (schema.required as string[])
        .filter(field => !['_rev', '_meta', '_attachments'].includes(field));
    const validator = getAjv().compile(schema);
    return (doc: any): string[] => {
        if (!isPlainObject(doc)) {
            return ['must be an object'];
        }
        const useDoc = Object.assign({}, doc);
        if (ctx.deletedField !== '_deleted') {
            useDoc._deleted = useDoc[ctx.deletedField];
            delete useDoc[ctx.deletedField];
        }
        if (validator(useDoc)) {
            return [];
        }
        return (validator.errors || []).map(error => {
            const path = error.instancePath ? error.instancePath : '/';
            const params: any = error.params;
            const extra = params && params.additionalProperty ? ' "' + params.additionalProperty + '"' : '';
            return path + ' ' + error.message + extra;
        });
    };
}

/**
 * Remembers the documents that came from the endpoint and do not match the schema.
 */
function recordSchemaViolations(ctx: TesterContext, source: string, documents: any[]) {
    documents.forEach(doc => {
        if (isPlainObject(doc) && ctx.skipSchemaIds.has(idOf(ctx, doc))) {
            return;
        }
        const errors = ctx.validate(doc);
        if (errors.length > 0) {
            ctx.schemaViolations.push({ source, doc, errors });
        }
    });
}

async function pullOnce(
    ctx: TesterContext,
    checkpoint: any,
    batchSize: number
): Promise<PullResult> {
    const result: any = await ctx.options.pull!.handler(checkpoint, batchSize);
    if (!isPlainObject(result) || !Array.isArray(result.documents)) {
        throw fail(
            'The pull handler returned ' + json(result) + ' for the checkpoint ' + json(checkpoint) + '.',
            RECOMMENDATIONS.pullFormat
        );
    }
    recordSchemaViolations(ctx, 'pull handler', result.documents);
    return result;
}

/**
 * Pulls until the endpoint returns no more documents.
 */
async function pullAll(
    ctx: TesterContext,
    checkpoint: any,
    batchSize: number = ctx.batchSize
): Promise<PullAllResult> {
    const documents: any[] = [];
    const batchSizes: number[] = [];
    let iterations = 0;
    while (true) {
        const result = await pullOnce(ctx, checkpoint, batchSize);
        if (result.documents.length === 0) {
            break;
        }
        if (isNullish(result.checkpoint)) {
            throw fail(
                'The pull handler returned ' + result.documents.length + ' documents but no checkpoint.',
                RECOMMENDATIONS.checkpointMissing
            );
        }
        if (deepEqual(result.checkpoint, checkpoint)) {
            throw fail(
                'The pull handler returned documents together with the same checkpoint ' + json(checkpoint) + ' that it was called with. RxDB would pull the same documents in an endless loop.',
                RECOMMENDATIONS.checkpointStuck
            );
        }
        iterations++;
        if (iterations > MAX_PULL_ITERATIONS) {
            throw fail(
                'Pulling did not end after ' + MAX_PULL_ITERATIONS + ' batches.',
                RECOMMENDATIONS.checkpointStuck
            );
        }
        checkpoint = result.checkpoint;
        batchSizes.push(result.documents.length);
        result.documents.forEach(doc => documents.push(doc));
    }
    return {
        documents,
        checkpoint,
        batchSizes
    };
}

/**
 * Returns a checkpoint that points to the end of the current server state.
 */
async function latestCheckpoint(ctx: TesterContext): Promise<any> {
    if (ctx.options.pull) {
        ctx.checkpoint = (await pullAll(ctx, ctx.checkpoint)).checkpoint;
    }
    return ctx.checkpoint;
}

async function push(ctx: TesterContext, rows: any[]): Promise<any[]> {
    const result: any = await ctx.options.push!.handler(rows);
    if (!Array.isArray(result)) {
        throw fail(
            'The push handler returned ' + json(result) + ' instead of an array.',
            RECOMMENDATIONS.pushFormat
        );
    }
    recordSchemaViolations(ctx, 'push handler conflicts', result);
    rows.forEach(row => {
        const id = idOf(ctx, row.newDocumentState);
        if (!findById(ctx, result, id)) {
            ctx.written.set(id, withoutAttachmentData(row.newDocumentState));
        }
    });
    if (ctx.options.waitAfterPush) {
        await promiseWait(ctx.options.waitAfterPush);
    }
    return result;
}

/**
 * Writes the rows with the push handler and returns its conflicts.
 * Without a push handler the newDocumentState of each row
 * is written with the writeDocuments option, which has no conflicts.
 */
async function write(ctx: TesterContext, rows: any[]): Promise<any[]> {
    if (ctx.options.push) {
        return push(ctx, rows);
    }
    await ctx.options.writeDocuments!(rows.map(row => row.newDocumentState));
    rows.forEach(row => ctx.written.set(idOf(ctx, row.newDocumentState), withoutAttachmentData(row.newDocumentState)));
    if (ctx.options.waitAfterPush) {
        await promiseWait(ctx.options.waitAfterPush);
    }
    return [];
}

/**
 * Writes a state that must be accepted by the endpoint.
 */
async function pushAccepted(
    ctx: TesterContext,
    newDocumentState: any,
    assumedMasterState?: any
): Promise<void> {
    const row: any = { newDocumentState };
    if (assumedMasterState) {
        row.assumedMasterState = assumedMasterState;
    }
    const result = await write(ctx, [row]);
    if (result.length > 0) {
        throw assumedMasterState ? fail(
            'The push handler reported the conflict ' + json(result) + ' although the assumedMasterState ' + json(assumedMasterState) + ' is equal to the state that was written before.',
            RECOMMENDATIONS.falseConflict
        ) : fail(
            'The push handler reported the conflict ' + json(result) + ' for the insert of a new document with the primary key "' + idOf(ctx, newDocumentState) + '".',
            RECOMMENDATIONS.insertRejected
        );
    }
}

async function insertNew(ctx: TesterContext): Promise<any> {
    const doc = newDocument(ctx);
    await pushAccepted(ctx, doc);
    return doc;
}

/**
 * Ensures that the pull handler returns the expected state
 * when pulling from a checkpoint that was created before the write.
 */
async function expectPulled(
    ctx: TesterContext,
    checkpoint: any,
    expected: any,
    what: string,
    recommendation: string = RECOMMENDATIONS.writeNotPulled
): Promise<any> {
    if (!ctx.options.pull) {
        return;
    }
    const pulled = await pullAll(ctx, checkpoint);
    const id = idOf(ctx, expected);
    const doc = findById(ctx, pulled.documents, id);
    if (!doc) {
        throw fail(
            'The ' + what + ' of the document "' + id + '" was accepted by the ' + writerName(ctx) + ', but the pull handler did not return the document when pulling from the checkpoint ' + json(checkpoint) + ' that was created before the write.',
            recommendation
        );
    }
    /**
     * The attachments are compared by expectAttachmentData()
     * which reports what exactly is wrong with them.
     */
    const compare = expected[ctx.deletedField] ?
        { [ctx.deletedField]: true } :
        Object.assign({}, expected);
    delete compare._attachments;
    if (!matches(doc, compare, ctx.ignoreFields)) {
        throw fail(
            'After the ' + what + ' the pull handler returned ' + json(doc) + ' but the pushed state is ' + json(expected) + '.',
            recommendation
        );
    }
    return doc;
}

/**
 * Ensures that a rejected write has not changed the server state.
 */
async function expectUnchanged(
    ctx: TesterContext,
    checkpoint: any,
    master: any
): Promise<void> {
    if (!ctx.options.pull) {
        return;
    }
    const pulled = await pullAll(ctx, checkpoint);
    const doc = findById(ctx, pulled.documents, idOf(ctx, master));
    if (doc && !matches(doc, master, ctx.ignoreFields)) {
        throw fail(
            'The push handler reported a conflict but the server state was changed anyway. Expected ' + json(master) + ' but pulled ' + json(doc) + '.',
            RECOMMENDATIONS.conflictOverwritten
        );
    }
}

function expectConflict(
    ctx: TesterContext,
    result: any[],
    master: any,
    row: any,
    notDetectedRecommendation: string
) {
    const id = idOf(ctx, master);
    if (result.length === 0) {
        throw fail(
            'The push handler accepted a write with ' + (row.assumedMasterState ? 'the outdated assumedMasterState ' + json(row.assumedMasterState) : 'no assumedMasterState') + ' although the server state is ' + json(master) + '. The server state was overwritten and the change of another client is lost.',
            notDetectedRecommendation
        );
    }
    const conflict = findById(ctx, result, id);
    if (!conflict || result.length > 1) {
        throw fail(
            'The push handler returned ' + json(result) + ' but it must return exactly the server state of the conflicting document "' + id + '".',
            RECOMMENDATIONS.pushFormat
        );
    }
    if (!matches(conflict, master, ctx.ignoreFields)) {
        throw fail(
            'The push handler returned ' + json(conflict) + ' as conflict, but the server state is ' + json(master) + '.',
            RECOMMENDATIONS.conflictWrongState
        );
    }
}

function checkDocumentFormat(ctx: TesterContext, documents: any[]) {
    documents.forEach(doc => {
        if (
            !isPlainObject(doc) ||
            typeof idOf(ctx, doc) !== 'string' ||
            typeof doc[ctx.deletedField] !== 'boolean'
        ) {
            throw fail(
                'The pull handler returned the document ' + json(doc) + ' which must have a string in the field "' + ctx.primaryPath + '" and a boolean in the field "' + ctx.deletedField + '".',
                RECOMMENDATIONS.documentFormat
            );
        }
    });
}

/**
 * Writes multiple documents with a single push
 * so that they likely get the same updatedAt value on the server,
 * then pulls them with a small batch size.
 */
function canWrite(ctx: TesterContext): boolean {
    return !!(ctx.options.push || ctx.options.writeDocuments);
}

function writerName(ctx: TesterContext): string {
    return ctx.options.push ? 'push handler' : 'writeDocuments() function';
}

const EXISTING_DATA_BATCHES = 10;
const EXISTING_DATA_MIN_DOCUMENTS = 3;

type ExistingDataSample = {
    /**
     * Documents of up to EXISTING_DATA_BATCHES pulls with a batchSize of 2.
     */
    small: any[];
    batchSizes: number[];
    /**
     * True when the pulls with a batchSize of 2 have reached the end of the data.
     */
    complete: boolean;
    /**
     * Documents of one pull with the batchSize of the options.
     */
    large: any[];
};

/**
 * Reads the first documents of the server twice, in batches of 2 and in one batch with the batchSize of the options.
 * It is used when the tester cannot write test documents,
 * like for a pull-only endpoint without the writeDocuments option.
 */
function existingDataSample(ctx: TesterContext): Promise<ExistingDataSample> {
    if (!ctx.existingDataSample) {
        ctx.existingDataSample = (async () => {
            const small: any[] = [];
            const batchSizes: number[] = [];
            let complete = false;
            let checkpoint: any = undefined;
            for (let i = 0; i < EXISTING_DATA_BATCHES; i++) {
                const result = await pullOnce(ctx, checkpoint, 2);
                if (result.documents.length === 0) {
                    complete = true;
                    break;
                }
                batchSizes.push(result.documents.length);
                result.documents.forEach(doc => small.push(doc));
                if (deepEqual(result.checkpoint, checkpoint)) {
                    /**
                     * A checkpoint that does not move is reported by pull-iteration-ends.
                     */
                    break;
                }
                checkpoint = result.checkpoint;
            }
            const large = await pullOnce(ctx, undefined, ctx.batchSize);
            if (large.documents.length < EXISTING_DATA_MIN_DOCUMENTS) {
                throw skip(
                    'Not run because the server has fewer than ' + EXISTING_DATA_MIN_DOCUMENTS + ' documents and the options contain no push.handler or writeDocuments to write test documents.'
                );
            }
            return { small, batchSizes, complete, large: large.documents };
        })();
    }
    return ctx.existingDataSample;
}

function manyDocsSetup(ctx: TesterContext) {
    if (!ctx.manyDocsSetup) {
        ctx.manyDocsSetup = (async () => {
            const checkpoint = await latestCheckpoint(ctx);
            const docs = new Array(5).fill(0).map(() => newDocument(ctx));
            const result = await write(ctx, docs.map(newDocumentState => ({ newDocumentState })));
            if (result.length > 0) {
                throw fail(
                    'The push handler reported the conflicts ' + json(result) + ' for the insert of 5 new documents.',
                    RECOMMENDATIONS.insertRejected
                );
            }
            return {
                ids: docs.map(doc => idOf(ctx, doc)),
                pulled: await pullAll(ctx, checkpoint, 2)
            };
        })();
    }
    return ctx.manyDocsSetup;
}

/**
 * Subscribes to the pull stream, runs the action
 * and waits until an event matches or the timeout is reached.
 */
async function observeStream(
    ctx: TesterContext,
    action: () => Promise<any>,
    isDone: (event: any) => boolean
): Promise<any[]> {
    const events: any[] = [];
    const sub = ctx.options.pull!.stream$!.subscribe(event => events.push(event));
    try {
        await promiseWait(ctx.options.streamWarmup ?? 200);
        await action();
        const endTime = Date.now() + (ctx.options.streamTimeout ?? 3000);
        while (!events.some(isDone) && Date.now() < endTime) {
            await promiseWait(20);
        }
    } finally {
        sub.unsubscribe();
    }
    events.forEach(event => {
        if (
            event !== 'RESYNC' &&
            (!isPlainObject(event) || !Array.isArray(event.documents) || isNullish(event.checkpoint))
        ) {
            throw fail(
                'The pull stream emitted ' + json(event) + '.',
                RECOMMENDATIONS.streamFormat
            );
        }
        if (event !== 'RESYNC') {
            recordSchemaViolations(ctx, 'pull stream', event.documents);
        }
    });
    return events;
}

function streamEventWith(ctx: TesterContext, id: string, isDeleted: boolean) {
    return (event: any) => {
        if (event === 'RESYNC') {
            return true;
        }
        const doc = isPlainObject(event) && Array.isArray(event.documents) ?
            findById(ctx, event.documents, id) :
            undefined;
        return !!doc && doc[ctx.deletedField] === isDeleted;
    };
}


/**
 * Returns a value with a different type than the given JSON schema type,
 * or undefined when the type cannot be changed in a way that a validator detects.
 */
function wrongValueForType(type: any): any {
    switch (type) {
        case 'string':
            return 12345;
        case 'number':
        case 'integer':
            return 'not-a-number';
        case 'boolean':
            return 'true';
        case 'array':
            return 'not-an-array';
        case 'object':
            return 'not-an-object';
        default:
            return undefined;
    }
}

/**
 * Finds a top-level field of the schema
 * whose value can be replaced with a value of another type.
 */
function findWrongTypeField(ctx: TesterContext): { field: string; type: string; value: any; } | undefined {
    const properties: any = ctx.options.schema.properties || {};
    let ret: { field: string; type: string; value: any; } | undefined;
    Object.entries<any>(properties).forEach(([field, property]) => {
        if (
            ret ||
            field === ctx.primaryPath ||
            field === ctx.deletedField ||
            field.startsWith('_') ||
            !property ||
            typeof property.type !== 'string'
        ) {
            return;
        }
        const value = wrongValueForType(property.type);
        if (typeof value !== 'undefined') {
            ret = { field, type: property.type, value };
        }
    });
    return ret;
}

/**
 * Pushes a document that the server must not write.
 * Returns true when the server accepted it.
 */
async function pushIsAccepted(ctx: TesterContext, doc: any): Promise<boolean> {
    ctx.skipSchemaIds.add(idOf(ctx, doc));
    let result: any[];
    try {
        result = await push(ctx, [{ newDocumentState: doc }]);
    } catch (err: any) {
        if (err && err.isCheckProblem) {
            throw err;
        }
        return false;
    }
    return result.length === 0;
}

/**
 * Finds a top-level field that is not required by the schema
 * and that is set in the documents of createDocument().
 */
function findOptionalField(ctx: TesterContext, doc: any): string | undefined {
    const properties: any = ctx.options.schema.properties || {};
    const required: string[] = (ctx.options.schema.required as string[]) || [];
    return Object.keys(properties).find(field =>
        field !== ctx.primaryPath &&
        field !== ctx.deletedField &&
        !field.startsWith('_') &&
        !required.includes(field) &&
        !ctx.ignoreFields.includes(field) &&
        typeof doc[field] !== 'undefined'
    );
}

/**
 * Returns the document without the server-only fields and the attachments,
 * so that two states of the same document can be compared.
 */
function comparable(ctx: TesterContext, doc: any): any {
    const ret = Object.assign({}, doc);
    ctx.ignoreFields.forEach(field => delete ret[field]);
    delete ret._attachments;
    return ret;
}

function errorMessage(err: any): string {
    return err && err.message ? err.message : json(err);
}

const CHECKS: Check[] = [
    {
        id: 'test-documents-match-schema',
        title: 'Test documents of createDocument() and modifyDocument() match the schema',
        requires: [],
        run: (ctx) => {
            const doc = newDocument(ctx);
            const docErrors = ctx.validate(withoutAttachmentData(doc));
            if (docErrors.length > 0) {
                throw fail(
                    'The document ' + json(doc) + ' of createDocument() does not match the schema: ' + docErrors.join(', ') + '.',
                    RECOMMENDATIONS.testDocumentSchema
                );
            }
            const changed = modified(ctx, doc);
            const changedErrors = ctx.validate(changed);
            if (changedErrors.length > 0) {
                throw fail(
                    'The document ' + json(changed) + ' of modifyDocument() does not match the schema: ' + changedErrors.join(', ') + '.',
                    RECOMMENDATIONS.testDocumentSchema
                );
            }
            return Promise.resolve();
        }
    },
    {
        id: 'pull-response-format',
        title: 'Pull handler returns documents and a checkpoint',
        requires: ['pull'],
        run: async (ctx) => {
            const result = await pullOnce(ctx, undefined, ctx.batchSize);
            if (result.documents.length > 0 && isNullish(result.checkpoint)) {
                throw fail(
                    'The pull handler returned ' + result.documents.length + ' documents but no checkpoint.',
                    RECOMMENDATIONS.checkpointMissing
                );
            }
            checkDocumentFormat(ctx, result.documents);
        }
    },
    {
        id: 'pull-iteration-ends',
        title: 'Pulling from the first checkpoint reaches the end of the data',
        requires: ['pull'],
        run: async (ctx) => {
            ctx.checkpoint = (await pullAll(ctx, undefined)).checkpoint;
            const atEnd = await pullOnce(ctx, ctx.checkpoint, ctx.batchSize);
            if (atEnd.documents.length > 0) {
                throw fail(
                    'The pull handler returned ' + atEnd.documents.length + ' documents for the latest checkpoint ' + json(ctx.checkpoint) + ' although an empty result was returned for the same checkpoint before.',
                    RECOMMENDATIONS.duplicateDocuments
                );
            }
        }
    },
    {
        id: 'pull-deterministic',
        title: 'Pulling twice with the same checkpoint returns the same documents',
        requires: ['pull'],
        run: async (ctx) => {
            const first = await pullOnce(ctx, undefined, ctx.batchSize);
            const second = await pullOnce(ctx, undefined, ctx.batchSize);
            const firstIds = first.documents.map(doc => idOf(ctx, doc));
            const secondIds = second.documents.map(doc => idOf(ctx, doc));
            if (!deepEqual(firstIds, secondIds)) {
                throw fail(
                    'Two pulls with the same checkpoint returned different documents or a different order: ' + json(firstIds) + ' and ' + json(secondIds) + '.',
                    RECOMMENDATIONS.sortOrder
                );
            }
        }
    },
    {
        id: 'push-response-format',
        title: 'Push handler returns an empty array for a new document',
        requires: ['push'],
        run: async (ctx) => {
            await insertNew(ctx);
        }
    },
    {
        id: 'push-insert',
        title: 'An inserted document is returned by the pull handler',
        requires: ['push', 'pull'],
        run: async (ctx) => {
            const checkpoint = await latestCheckpoint(ctx);
            const doc = await insertNew(ctx);
            const pulled = await expectPulled(ctx, checkpoint, doc, 'insert');
            checkDocumentFormat(ctx, [pulled]);
        }
    },
    {
        id: 'pull-returns-pushed-state',
        title: 'A pulled document is equal to the pushed document',
        requires: ['write', 'pull'],
        run: async (ctx) => {
            const checkpoint = await latestCheckpoint(ctx);
            const doc = await insertNew(ctx);
            const pulled = await expectPulled(ctx, checkpoint, doc, 'insert');
            if (!matches(pulled, doc, ctx.ignoreFields) || !matches(doc, pulled, ctx.ignoreFields)) {
                throw warn(
                    'The document ' + json(doc) + ' was written with the ' + writerName(ctx) + ' but the pull handler returned ' + json(pulled) + '. RxDB writes the pulled state to the client again, and additional fields fail the schema validation when the schema does not know them.',
                    RECOMMENDATIONS.roundtrip
                );
            }
        }
    },
    {
        id: 'push-update',
        title: 'An update with the correct assumedMasterState is written',
        requires: ['push'],
        run: async (ctx) => {
            const doc = await insertNew(ctx);
            const checkpoint = await latestCheckpoint(ctx);
            const update = modified(ctx, doc);
            await pushAccepted(ctx, update, doc);
            await expectPulled(ctx, checkpoint, update, 'update');
        }
    },
    {
        id: 'push-update-assumed-from-pull',
        title: 'A pulled document can be used as assumedMasterState',
        requires: ['push', 'pull'],
        run: async (ctx) => {
            const checkpoint = await latestCheckpoint(ctx);
            const doc = await insertNew(ctx);
            const pulled = withoutAttachmentData(await expectPulled(ctx, checkpoint, doc, 'insert'));
            const result = await push(ctx, [{
                assumedMasterState: pulled,
                newDocumentState: modified(ctx, pulled)
            }]);
            if (result.length > 0) {
                throw fail(
                    'The push handler reported a conflict although the assumedMasterState ' + json(pulled) + ' is exactly the document that the pull handler returned before.',
                    RECOMMENDATIONS.assumedFromPull
                );
            }
        }
    },
    {
        id: 'push-update-key-order',
        title: 'The conflict detection does not depend on the order of the object keys',
        requires: ['push'],
        run: async (ctx) => {
            const doc = await insertNew(ctx);
            const reversed: any = {};
            Object.keys(doc).reverse().forEach(key => reversed[key] = doc[key]);
            const row = {
                assumedMasterState: reversed,
                newDocumentState: modified(ctx, doc)
            };
            const result = await push(ctx, [row]);
            if (result.length > 0) {
                throw fail(
                    'The push handler reported a conflict because the assumedMasterState ' + json(reversed) + ' has a different key order than the server state ' + json(doc) + '.',
                    RECOMMENDATIONS.keyOrder
                );
            }
        }
    },
    {
        id: 'push-conflict-update',
        title: 'An update with an outdated assumedMasterState returns the server state as conflict',
        requires: ['push'],
        run: async (ctx) => {
            const doc = await insertNew(ctx);
            const master = modified(ctx, doc);
            await pushAccepted(ctx, master, doc);
            const checkpoint = await latestCheckpoint(ctx);
            const row = {
                assumedMasterState: doc,
                newDocumentState: modified(ctx, master)
            };
            const result = await push(ctx, [row]);
            expectConflict(ctx, result, master, row, RECOMMENDATIONS.conflictNotDetected);
            await expectUnchanged(ctx, checkpoint, master);
        }
    },
    {
        id: 'push-conflict-insert',
        title: 'An insert of a document that already exists returns the server state as conflict',
        requires: ['push'],
        run: async (ctx) => {
            const master = await insertNew(ctx);
            const checkpoint = await latestCheckpoint(ctx);
            const row = {
                newDocumentState: modified(ctx, master)
            };
            const result = await push(ctx, [row]);
            expectConflict(ctx, result, master, row, RECOMMENDATIONS.insertConflictNotDetected);
            await expectUnchanged(ctx, checkpoint, master);
        }
    },
    {
        id: 'push-update-after-conflict',
        title: 'A returned conflict document can be used as assumedMasterState',
        requires: ['push'],
        run: async (ctx) => {
            const doc = await insertNew(ctx);
            const master = modified(ctx, doc);
            await pushAccepted(ctx, master, doc);
            const conflicts = await push(ctx, [{
                assumedMasterState: doc,
                newDocumentState: modified(ctx, master)
            }]);
            if (conflicts.length !== 1 || !isPlainObject(conflicts[0])) {
                // reported by push-conflict-update
                return;
            }
            const conflict = withoutAttachmentData(conflicts[0]);
            const result = await push(ctx, [{
                assumedMasterState: conflict,
                newDocumentState: modified(ctx, modified(ctx, conflict))
            }]);
            if (result.length > 0) {
                throw fail(
                    'The push handler returned the conflict ' + json(conflict) + '. When the client pushed again with exactly that document as assumedMasterState, the push handler reported a conflict again. The client can never resolve this conflict.',
                    RECOMMENDATIONS.conflictUsable
                );
            }
        }
    },
    {
        id: 'push-multiple-conflicts',
        title: 'A push with multiple conflicting rows returns all conflicts',
        requires: ['push'],
        run: async (ctx) => {
            const rows: any[] = [];
            const masters: any[] = [];
            for (let i = 0; i < 3; i++) {
                const doc = await insertNew(ctx);
                const master = modified(ctx, doc);
                await pushAccepted(ctx, master, doc);
                masters.push(master);
                rows.push({
                    assumedMasterState: doc,
                    newDocumentState: modified(ctx, master)
                });
            }
            const result = await push(ctx, rows);
            const missing = masters.filter(master => !matches(findById(ctx, result, idOf(ctx, master)), master, ctx.ignoreFields));
            if (missing.length > 0 || result.length !== masters.length) {
                throw fail(
                    'A push with 3 conflicting rows returned ' + result.length + ' documents: ' + json(result) + '. It must return the server state of each of the 3 documents.',
                    RECOMMENDATIONS.multipleConflicts
                );
            }
        }
    },
    {
        id: 'push-insert-deleted',
        title: 'A document that was deleted before its first push is accepted',
        requires: ['push'],
        run: async (ctx) => {
            const doc = deleted(ctx, newDocument(ctx));
            let result: any[];
            try {
                result = await push(ctx, [{ newDocumentState: doc }]);
            } catch (err: any) {
                if (err && err.isCheckProblem) {
                    throw err;
                }
                throw fail(
                    'The push handler threw for the deleted document ' + json(doc) + ' without assumedMasterState: ' + (err && err.message ? err.message : json(err)),
                    RECOMMENDATIONS.insertDeleted
                );
            }
            if (result.length > 0) {
                throw fail(
                    'The push handler reported the conflict ' + json(result) + ' for the deleted document ' + json(doc) + ' that does not exist on the server.',
                    RECOMMENDATIONS.insertDeleted
                );
            }
        }
    },
    {
        id: 'push-mixed-batch',
        title: 'A push with conflicting and non-conflicting rows only returns the conflicts',
        requires: ['push'],
        run: async (ctx) => {
            const doc = await insertNew(ctx);
            const master = modified(ctx, doc);
            await pushAccepted(ctx, master, doc);
            const checkpoint = await latestCheckpoint(ctx);
            const other = newDocument(ctx);
            const result = await push(ctx, [
                {
                    assumedMasterState: doc,
                    newDocumentState: modified(ctx, master)
                },
                {
                    newDocumentState: other
                }
            ]);
            if (result.length !== 1 || !matches(result[0], master, ctx.ignoreFields)) {
                throw fail(
                    'A push with one conflicting row and one new document returned ' + json(result) + ' but it must return only the server state ' + json(master) + ' of the conflicting document.',
                    RECOMMENDATIONS.mixedBatch
                );
            }
            await expectPulled(ctx, checkpoint, other, 'insert in a push that also contains a conflict', RECOMMENDATIONS.mixedBatch);
        }
    },
    {
        id: 'push-delete',
        title: 'A deleted document is returned by the pull handler with the deleted flag',
        requires: ['push', 'pull'],
        run: async (ctx) => {
            const doc = await insertNew(ctx);
            const checkpoint = await latestCheckpoint(ctx);
            const deletedDoc = deleted(ctx, doc);
            await pushAccepted(ctx, deletedDoc, doc);
            await expectPulled(ctx, checkpoint, deletedDoc, 'delete', RECOMMENDATIONS.softDelete);
        }
    },
    {
        id: 'push-conflict-delete',
        title: 'A delete with an outdated assumedMasterState returns the server state as conflict',
        requires: ['push'],
        run: async (ctx) => {
            const doc = await insertNew(ctx);
            const master = modified(ctx, doc);
            await pushAccepted(ctx, master, doc);
            const checkpoint = await latestCheckpoint(ctx);
            const row = {
                assumedMasterState: doc,
                newDocumentState: deleted(ctx, doc)
            };
            const result = await push(ctx, [row]);
            expectConflict(ctx, result, master, row, RECOMMENDATIONS.conflictNotDetected);
            await expectUnchanged(ctx, checkpoint, master);
        }
    },
    {
        id: 'push-conflict-deleted',
        title: 'A write with an outdated assumedMasterState on a deleted document returns the deleted state as conflict',
        requires: ['push'],
        run: async (ctx) => {
            const doc = await insertNew(ctx);
            const master = deleted(ctx, doc);
            await pushAccepted(ctx, master, doc);
            const checkpoint = await latestCheckpoint(ctx);
            const result = await push(ctx, [{ assumedMasterState: doc, newDocumentState: modified(ctx, doc) }]);
            if (result.length !== 1 || idOf(ctx, result[0]) !== idOf(ctx, doc) || result[0][ctx.deletedField] !== true) {
                throw fail(
                    'Another client has deleted the document "' + idOf(ctx, doc) + '". The push handler returned ' + json(result) + ' for a write with the outdated assumedMasterState ' + json(doc) + ', but it must return the deleted server state as conflict.',
                    RECOMMENDATIONS.deletedConflict
                );
            }
            await expectUnchanged(ctx, checkpoint, { [ctx.primaryPath]: idOf(ctx, doc), [ctx.deletedField]: true });
        }
    },
    {
        id: 'push-conflict-deleted-insert',
        title: 'An insert of a document that is deleted on the server returns the deleted state as conflict',
        requires: ['push'],
        run: async (ctx) => {
            const doc = await insertNew(ctx);
            const master = deleted(ctx, doc);
            await pushAccepted(ctx, master, doc);
            const checkpoint = await latestCheckpoint(ctx);
            const result = await push(ctx, [{ newDocumentState: modified(ctx, doc) }]);
            if (result.length !== 1 || idOf(ctx, result[0]) !== idOf(ctx, doc) || result[0][ctx.deletedField] !== true) {
                throw fail(
                    'Another client has deleted the document "' + idOf(ctx, doc) + '". The push handler returned ' + json(result) + ' for a write with no assumedMasterState, but it must return the deleted server state as conflict.',
                    RECOMMENDATIONS.deletedConflict
                );
            }
            await expectUnchanged(ctx, checkpoint, { [ctx.primaryPath]: idOf(ctx, doc), [ctx.deletedField]: true });
        }
    },
    {
        id: 'push-insert-after-delete',
        title: 'A deleted document can be written again',
        requires: ['push'],
        run: async (ctx) => {
            const doc = await insertNew(ctx);
            const deletedDoc = deleted(ctx, doc);
            await pushAccepted(ctx, deletedDoc, doc);
            const checkpoint = await latestCheckpoint(ctx);
            const restored = modified(ctx, doc);
            const result = await push(ctx, [{
                assumedMasterState: deletedDoc,
                newDocumentState: restored
            }]);
            if (result.length > 0) {
                throw fail(
                    'The push handler reported the conflict ' + json(result) + ' when a deleted document was written again with the deleted state as assumedMasterState.',
                    RECOMMENDATIONS.reinsert
                );
            }
            await expectPulled(ctx, checkpoint, restored, 'write of a deleted document', RECOMMENDATIONS.reinsert);
        }
    },
    {
        id: 'push-retry',
        title: 'Pushing the same row a second time does not fail',
        requires: ['push'],
        run: async (ctx) => {
            const doc = newDocument(ctx);
            const update = modified(ctx, doc);
            const rows = [
                { newDocumentState: doc },
                { assumedMasterState: doc, newDocumentState: update },
                { assumedMasterState: update, newDocumentState: deleted(ctx, update) }
            ];
            for (const row of rows) {
                const master = row.newDocumentState;
                await pushAccepted(ctx, master, row.assumedMasterState);
                let result: any[];
                try {
                    result = await push(ctx, [row]);
                } catch (err: any) {
                    if (err && err.isCheckProblem) {
                        throw err;
                    }
                    throw fail(
                        'The push handler threw when the row ' + json(row) + ' was pushed a second time: ' + (err && err.message ? err.message : json(err)),
                        RECOMMENDATIONS.retry
                    );
                }
                if (result.length > 0 && (result.length > 1 || !matches(result[0], master, ctx.ignoreFields))) {
                    throw fail(
                        'The push handler returned ' + json(result) + ' when the row ' + json(row) + ' was pushed a second time, but the server state is ' + json(master) + '.',
                        RECOMMENDATIONS.retry
                    );
                }
            }
        }
    },
    {
        id: 'push-update-removes-field',
        title: 'An update that removes an optional field removes it on the server',
        requires: ['push', 'pull'],
        run: async (ctx) => {
            const doc = newDocument(ctx);
            const field = findOptionalField(ctx, doc);
            if (!field) {
                throw skip('Not run because the documents of createDocument() contain no field that is optional in the schema.');
            }
            await pushAccepted(ctx, doc);
            const checkpoint = ctx.options.pull ? await latestCheckpoint(ctx) : undefined;
            const update = modified(ctx, doc);
            delete update[field];
            await pushAccepted(ctx, update, doc);
            if (!ctx.options.pull) {
                return;
            }
            const pulled = await expectPulled(ctx, checkpoint, update, 'update that removed the field "' + field + '"');
            if (typeof pulled[field] !== 'undefined') {
                const message = 'The field "' + field + '" was removed with an update but the pull handler still returned it with the value ' + json(pulled[field]) + '.';
                throw pulled[field] === null ?
                    warn(message + ' RxDB stores null as a value, so the document is different on the clients.', RECOMMENDATIONS.removedField) :
                    fail(message, RECOMMENDATIONS.removedField);
            }
            const next = modified(ctx, update);
            delete next[field];
            const result = await push(ctx, [{
                assumedMasterState: update,
                newDocumentState: next
            }]);
            if (result.length > 0) {
                throw fail(
                    'After the field "' + field + '" was removed, the push handler reported the conflict ' + json(result) + ' for the next update with the assumedMasterState ' + json(update) + '.',
                    RECOMMENDATIONS.removedField
                );
            }
        }
    },
    {
        id: 'push-special-character-ids-update',
        title: 'Updates, conflicts and deletes work with special characters in the primary key',
        requires: ['push'],
        run: async (ctx) => {
            const docs = [
                newDocument(ctx, ' &?=#/%+'),
                newDocument(ctx, ' "\'\\<>'),
                newDocument(ctx, ' \u00e4\u20ac\u{1F600}')
            ];
            try {
                const inserted = await push(ctx, docs.map(newDocumentState => ({ newDocumentState })));
                if (inserted.length > 0) {
                    throw skip('Not run because the insert of these primary keys failed, which is reported by pull-special-character-ids.');
                }
            } catch (err: any) {
                if (err && err.isCheckProblem) {
                    throw err;
                }
                throw skip('Not run because the insert of these primary keys failed, which is reported by pull-special-character-ids.');
            }
            const checkpoint = ctx.options.pull ? await latestCheckpoint(ctx) : undefined;
            for (const doc of docs) {
                const id = idOf(ctx, doc);
                try {
                    const update = modified(ctx, doc);
                    await pushAccepted(ctx, update, doc);
                    const row = { assumedMasterState: doc, newDocumentState: modified(ctx, update) };
                    expectConflict(ctx, await push(ctx, [row]), update, row, RECOMMENDATIONS.specialIds);
                    await pushAccepted(ctx, deleted(ctx, update), update);
                    await expectPulled(ctx, checkpoint, deleted(ctx, update), 'delete', RECOMMENDATIONS.specialIds);
                } catch (err: any) {
                    if (err && err.isCheckProblem) {
                        throw fail('Primary key ' + json(id) + ': ' + err.message, RECOMMENDATIONS.specialIds);
                    }
                    throw fail(
                        'The insert of the document ' + json(id) + ' worked, but a handler threw on the update, the conflict or the delete of it: ' + errorMessage(err),
                        RECOMMENDATIONS.specialIds
                    );
                }
            }
        }
    },
    {
        id: 'push-update-unknown-document',
        title: 'An update of a document that does not exist on the server is written',
        requires: ['push'],
        run: async (ctx) => {
            const doc = newDocument(ctx);
            const checkpoint = ctx.options.pull ? await latestCheckpoint(ctx) : undefined;
            const update = modified(ctx, doc);
            let result: any[];
            try {
                result = await push(ctx, [{ assumedMasterState: doc, newDocumentState: update }]);
            } catch (err: any) {
                if (err && err.isCheckProblem) {
                    throw err;
                }
                throw fail(
                    'The push handler threw for a row whose assumedMasterState belongs to the document "' + idOf(ctx, doc) + '" that does not exist on the server: ' + errorMessage(err),
                    RECOMMENDATIONS.unknownDocument
                );
            }
            if (result.length > 0) {
                throw warn(
                    'The push handler returned ' + json(result) + ' for a row whose assumedMasterState belongs to the document "' + idOf(ctx, doc) + '" that does not exist on the server. The server has no state that the client could use to resolve this conflict.',
                    RECOMMENDATIONS.unknownDocument
                );
            }
            await expectPulled(ctx, checkpoint, update, 'update of a document that did not exist on the server', RECOMMENDATIONS.unknownDocument);
        }
    },
    {
        id: 'push-concurrent-update',
        title: 'Two concurrent updates of the same document cause one conflict',
        requires: ['push'],
        run: async (ctx) => {
            for (let run = 1; run <= CONCURRENCY_RUNS; run++) {
                const doc = await insertNew(ctx);
                const checkpoint = await latestCheckpoint(ctx);
                const updateA = modified(ctx, doc);
                const updateB = modified(ctx, updateA);
                const results = await Promise.all([updateA, updateB].map(newDocumentState => push(ctx, [{
                    assumedMasterState: doc,
                    newDocumentState
                }])));
                const accepted = results.filter(result => result.length === 0).length;
                if (accepted !== 1) {
                    throw fail(
                        'Two clients updated the same document at the same time with the same assumedMasterState and the push handler accepted ' + accepted + ' of the 2 writes' + runLabel(run) + '. Exactly 1 write must be accepted and the other one must get a conflict.',
                        RECOMMENDATIONS.race
                    );
                }
                const winner = results[0].length === 0 ? updateA : updateB;
                await expectPulled(ctx, checkpoint, winner, 'accepted one of two concurrent updates', RECOMMENDATIONS.race);
            }
        }
    },
    {
        id: 'push-concurrent-insert',
        title: 'Two concurrent inserts of the same document cause one conflict',
        requires: ['push'],
        run: async (ctx) => {
            for (let run = 1; run <= CONCURRENCY_RUNS; run++) {
                const checkpoint = await latestCheckpoint(ctx);
                const insertA = newDocument(ctx);
                const insertB = modified(ctx, insertA);
                const results = await Promise.all([insertA, insertB].map(newDocumentState => push(ctx, [{
                    newDocumentState
                }])));
                const accepted = results.filter(result => result.length === 0).length;
                if (accepted !== 1) {
                    throw fail(
                        'Two clients inserted a document with the same primary key at the same time and the push handler accepted ' + accepted + ' of the 2 writes' + runLabel(run) + '. Exactly 1 write must be accepted and the other one must get a conflict.',
                        RECOMMENDATIONS.raceInsert
                    );
                }
                const winner = results[0].length === 0 ? insertA : insertB;
                await expectPulled(ctx, checkpoint, winner, 'accepted one of two concurrent inserts', RECOMMENDATIONS.raceInsert);
            }
        }
    },
    {
        id: 'push-many-documents',
        title: 'A push with 50 documents writes all of them',
        requires: ['push', 'pull'],
        run: async (ctx) => {
            const checkpoint = await latestCheckpoint(ctx);
            const docs = new Array(50).fill(0).map(() => newDocument(ctx));
            const result = await push(ctx, docs.map(newDocumentState => ({ newDocumentState })));
            if (result.length > 0) {
                throw fail(
                    'The push handler reported ' + result.length + ' conflicts for a push with 50 new documents.',
                    RECOMMENDATIONS.manyDocuments
                );
            }
            if (!ctx.options.pull) {
                return;
            }
            const pulled = await pullAll(ctx, checkpoint);
            const missing = docs.filter(doc => !findById(ctx, pulled.documents, idOf(ctx, doc)));
            if (missing.length > 0) {
                throw fail(
                    'A push with 50 new documents was accepted but ' + missing.length + ' of them are not returned by the pull handler.',
                    RECOMMENDATIONS.manyDocuments
                );
            }
        }
    },
    {
        id: 'pull-special-character-ids',
        title: 'Primary keys with special characters work in documents and checkpoints',
        requires: ['write', 'pull'],
        run: async (ctx) => {
            const checkpoint = await latestCheckpoint(ctx);
            const docs = [
                newDocument(ctx, ' &?=#/%+'),
                newDocument(ctx, ' "\'\\<>'),
                newDocument(ctx, ' \u00e4\u20ac\u{1F600}'),
                newDocument(ctx)
            ];
            let result: any[];
            try {
                result = await write(ctx, docs.map(newDocumentState => ({ newDocumentState })));
            } catch (err: any) {
                if (err && err.isCheckProblem) {
                    throw err;
                }
                throw warn(
                    'The ' + writerName(ctx) + ' threw for documents with the primary keys ' + json(docs.map(doc => idOf(ctx, doc))) + ': ' + (err && err.message ? err.message : json(err)) + ' This is only a problem when the schema allows these characters in the primary key.',
                    RECOMMENDATIONS.specialIds
                );
            }
            if (result.length > 0) {
                throw warn(
                    'The push handler reported the conflicts ' + json(result) + ' for the insert of documents with special characters in the primary key.',
                    RECOMMENDATIONS.specialIds
                );
            }
            let pulledIds: string[];
            try {
                pulledIds = (await pullAll(ctx, checkpoint, 1)).documents.map(doc => idOf(ctx, doc));
            } catch (err: any) {
                throw fail(
                    'Pulling with a batchSize of 1 failed after documents with the primary keys ' + json(docs.map(doc => idOf(ctx, doc))) + ' have been written, so that these primary keys are part of the checkpoint: ' + (err && err.message ? err.message : json(err)),
                    RECOMMENDATIONS.specialIds
                );
            }
            const missing = docs.map(doc => idOf(ctx, doc)).filter(id => !pulledIds.includes(id));
            if (missing.length > 0) {
                throw fail(
                    'Documents with special characters in the primary key have been written. When pulling them with a batchSize of 1, the documents ' + json(missing) + ' were not returned.',
                    RECOMMENDATIONS.specialIds
                );
            }
        }
    },
    {
        id: 'pull-writes-during-iteration',
        title: 'Writes that happen between two pulls are not skipped',
        requires: ['write', 'pull'],
        run: async (ctx) => {
            const checkpoint = await latestCheckpoint(ctx);
            const first = await insertNew(ctx);
            const second = await insertNew(ctx);
            const third = await insertNew(ctx);
            const firstBatch = await pullOnce(ctx, checkpoint, 1);
            if (firstBatch.documents.length !== 1 || isNullish(firstBatch.checkpoint)) {
                // reported by pull-batch-size
                return;
            }
            const update = modified(ctx, first);
            await pushAccepted(ctx, update, first);
            const fourth = await insertNew(ctx);
            const documents = firstBatch.documents.concat(
                (await pullAll(ctx, firstBatch.checkpoint, 1)).documents
            );
            const missing = [second, third, fourth, update]
                .filter(doc => !matches(findById(ctx, documents, idOf(ctx, doc)), doc, ctx.ignoreFields))
                .map(doc => idOf(ctx, doc));
            if (missing.length > 0) {
                throw fail(
                    '3 documents have been inserted and the first batch was pulled with a batchSize of 1. Then the first document was updated and a 4th document was inserted. When the pulling continued from the checkpoint of the first batch, the latest state of the documents ' + json(missing) + ' was not returned.',
                    RECOMMENDATIONS.iterationWrites
                );
            }
        }
    },
    {
        id: 'pull-json-serializable',
        title: 'Checkpoints and documents are plain JSON data',
        requires: ['pull'],
        run: async (ctx) => {
            let result: PullResult;
            if (canWrite(ctx)) {
                const checkpoint = await latestCheckpoint(ctx);
                await insertNew(ctx);
                result = await pullOnce(ctx, checkpoint, ctx.batchSize);
            } else {
                result = await pullOnce(ctx, undefined, ctx.batchSize);
                if (result.documents.length === 0) {
                    throw skip('Not run because the server has no documents and the options contain no push.handler or writeDocuments to write test documents.');
                }
            }
            if (!deepEqual(JSON.parse(JSON.stringify(result.checkpoint)), result.checkpoint)) {
                throw fail(
                    'The pull handler returned a checkpoint that is not equal to itself after it was stored as JSON: ' + json(result.checkpoint),
                    RECOMMENDATIONS.checkpointJson
                );
            }
            result.documents.forEach(doc => {
                const withoutAttachments = Object.assign({}, doc);
                delete withoutAttachments._attachments;
                if (!deepEqual(JSON.parse(JSON.stringify(withoutAttachments)), withoutAttachments)) {
                    throw warn(
                        'The pull handler returned a document that is not equal to itself after it was stored as JSON: ' + json(withoutAttachments),
                        RECOMMENDATIONS.documentJson
                    );
                }
            });
        }
    },
    {
        id: 'pull-no-skipped-documents',
        title: 'Documents that are written at the same time are all pulled with a small batch size',
        requires: ['pull'],
        run: async (ctx) => {
            if (!canWrite(ctx)) {
                const sample = await existingDataSample(ctx);
                const smallIds = sample.small.map(doc => idOf(ctx, doc));
                const uniqueSmallIds = Array.from(new Set(smallIds));
                const expectedIds = sample.large
                    .slice(0, sample.complete ? sample.large.length : uniqueSmallIds.length)
                    .map(doc => idOf(ctx, doc));
                const missingIds = expectedIds.filter(id => !smallIds.includes(id));
                if (missingIds.length > 0) {
                    throw fail(
                        'The documents ' + json(missingIds) + ' are returned when pulling with a batchSize of ' + ctx.batchSize + ', but not when pulling the same documents with a batchSize of 2.',
                        RECOMMENDATIONS.skippedDocuments
                    );
                }
                if (uniqueSmallIds.length < smallIds.length) {
                    throw warn(
                        'When pulling with a batchSize of 2, the documents ' + json(uniqueSmallIds.filter(id => smallIds.filter(other => other === id).length > 1)) + ' were returned more than once.',
                        RECOMMENDATIONS.duplicateDocuments
                    );
                }
                return;
            }
            const setup = await manyDocsSetup(ctx);
            const pulledIds = setup.pulled.documents.map(doc => idOf(ctx, doc));
            const missing = setup.ids.filter(id => !pulledIds.includes(id));
            if (missing.length > 0) {
                throw fail(
                    '5 documents have been written with one push. When pulling them with a batchSize of 2, the documents ' + json(missing) + ' were never returned.',
                    RECOMMENDATIONS.skippedDocuments
                );
            }
            const duplicates = setup.ids.filter(id => pulledIds.filter(pulledId => pulledId === id).length > 1);
            if (duplicates.length > 0) {
                throw warn(
                    '5 documents have been written with one push. When pulling them with a batchSize of 2, the documents ' + json(duplicates) + ' were returned more than once.',
                    RECOMMENDATIONS.duplicateDocuments
                );
            }
        }
    },
    {
        id: 'pull-batch-size',
        title: 'Pull handler respects the batchSize',
        requires: ['pull'],
        run: async (ctx) => {
            let batchSizes: number[];
            if (canWrite(ctx)) {
                batchSizes = (await manyDocsSetup(ctx)).pulled.batchSizes;
            } else {
                const sample = await existingDataSample(ctx);
                /**
                 * When the end of the data was not reached,
                 * all batches must be full, so a later batch of 2 is added to the check.
                 */
                batchSizes = sample.complete ? sample.batchSizes : sample.batchSizes.concat([2]);
            }
            const tooBig = batchSizes.find(size => size > 2);
            if (tooBig) {
                throw warn(
                    'The pull handler returned ' + tooBig + ' documents when it was called with a batchSize of 2.',
                    RECOMMENDATIONS.batchSizeLimit
                );
            }
            if (batchSizes.slice(0, -1).some(size => size < 2)) {
                throw fail(
                    'The pull handler was called with a batchSize of 2 and returned batches with the sizes ' + json(batchSizes) + '. A batch that is not the last one contains fewer documents than the batchSize.',
                    RECOMMENDATIONS.batchNotFull
                );
            }
        }
    },
    {
        id: 'pull-batch-size-large',
        title: 'Pull handler returns full batches with the configured batchSize',
        requires: ['write', 'pull'],
        run: async (ctx) => {
            if (ctx.batchSize > 1000) {
                throw skip('Not run because the batchSize ' + ctx.batchSize + ' is larger than 1000.');
            }
            const checkpoint = await latestCheckpoint(ctx);
            const docs = new Array(ctx.batchSize + 1).fill(0).map(() => newDocument(ctx));
            for (let i = 0; i < docs.length; i += 50) {
                const result = await write(ctx, docs.slice(i, i + 50).map(newDocumentState => ({ newDocumentState })));
                if (result.length > 0) {
                    throw fail(
                        'The push handler reported the conflicts ' + json(result) + ' for the insert of new documents.',
                        RECOMMENDATIONS.insertRejected
                    );
                }
            }
            const pulled = await pullAll(ctx, checkpoint, ctx.batchSize);
            const tooBig = pulled.batchSizes.find(size => size > ctx.batchSize);
            if (tooBig) {
                throw warn(
                    'The pull handler returned ' + tooBig + ' documents when it was called with a batchSize of ' + ctx.batchSize + '.',
                    RECOMMENDATIONS.batchSizeLimit
                );
            }
            if (pulled.batchSizes.slice(0, -1).some(size => size < ctx.batchSize)) {
                throw fail(
                    'After ' + docs.length + ' documents have been written, the pull handler was called with a batchSize of ' + ctx.batchSize + ' and returned batches with the sizes ' + json(pulled.batchSizes) + '. RxDB stops pulling at the first batch that is smaller than the batchSize. A server that limits the number of returned documents below the requested batchSize causes this.',
                    RECOMMENDATIONS.batchNotFull
                );
            }
            const missing = docs.filter(doc => !findById(ctx, pulled.documents, idOf(ctx, doc)));
            if (missing.length > 0) {
                throw fail(
                    missing.length + ' of ' + docs.length + ' written documents were not returned by the pull handler with a batchSize of ' + ctx.batchSize + '.',
                    RECOMMENDATIONS.writeNotPulled
                );
            }
        }
    },
    {
        id: 'pull-full-batches-with-updates-and-deletes',
        title: 'Batches are full and contain the latest state after updates and deletes',
        requires: ['write', 'pull'],
        run: async (ctx) => {
            const checkpoint = await latestCheckpoint(ctx);
            const docs = new Array(6).fill(0).map(() => newDocument(ctx));
            const inserted = await write(ctx, docs.map(newDocumentState => ({ newDocumentState })));
            if (inserted.length > 0) {
                throw fail(
                    'The push handler reported the conflicts ' + json(inserted) + ' for the insert of 6 new documents.',
                    RECOMMENDATIONS.insertRejected
                );
            }
            const expected = docs.slice();
            const firstUpdate = modified(ctx, docs[0]);
            await pushAccepted(ctx, firstUpdate, docs[0]);
            expected[0] = modified(ctx, firstUpdate);
            await pushAccepted(ctx, expected[0], firstUpdate);
            for (const i of [1, 2]) {
                expected[i] = deleted(ctx, docs[i]);
                await pushAccepted(ctx, expected[i], docs[i]);
            }
            const pulled = await pullAll(ctx, checkpoint, 2);
            if (pulled.batchSizes.slice(0, -1).some(size => size < 2)) {
                throw fail(
                    '6 documents have been inserted, one of them was updated twice and two were deleted. Pulling them with a batchSize of 2 returned batches with the sizes ' + json(pulled.batchSizes) + '. A batch that is not the last one contains fewer documents than the batchSize, so RxDB stops pulling there.',
                    RECOMMENDATIONS.latestState
                );
            }
            expected.forEach(doc => {
                const id = idOf(ctx, doc);
                const states = pulled.documents.filter(d => isPlainObject(d) && idOf(ctx, d) === id);
                const last = states[states.length - 1];
                if (!last) {
                    throw fail(
                        'The document "' + id + '" was not returned when pulling with a batchSize of 2 after updates and deletes.',
                        RECOMMENDATIONS.latestState
                    );
                }
                const compare = doc[ctx.deletedField] ? { [ctx.deletedField]: true } : comparable(ctx, doc);
                if (!matches(last, compare, ctx.ignoreFields)) {
                    throw fail(
                        'The latest pulled state of the document "' + id + '" is ' + json(last) + ' but the latest written state is ' + json(doc) + '.',
                        RECOMMENDATIONS.latestState
                    );
                }
            });
            const ids = pulled.documents.map(doc => idOf(ctx, doc));
            const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
            if (duplicates.length > 0) {
                throw warn(
                    'The pull handler returned the documents ' + json(duplicates) + ' more than once when pulling with a batchSize of 2 after updates and deletes.',
                    RECOMMENDATIONS.latestState
                );
            }
        }
    },
    {
        id: 'stream-emits-writes',
        title: 'Pull stream emits written documents',
        requires: ['stream', 'write'],
        run: async (ctx) => {
            const doc = newDocument(ctx);
            const isDone = streamEventWith(ctx, idOf(ctx, doc), false);
            const events = await observeStream(ctx, () => pushAccepted(ctx, doc), isDone);
            if (!events.some(isDone)) {
                throw fail(
                    'The document "' + idOf(ctx, doc) + '" was written but the pull stream did not emit it within ' + (ctx.options.streamTimeout ?? 3000) + ' milliseconds. Emitted events: ' + json(events),
                    RECOMMENDATIONS.streamNoEvent
                );
            }
        }
    },
    {
        id: 'stream-emits-updates',
        title: 'Pull stream emits updated documents with their new state',
        requires: ['stream', 'write'],
        run: async (ctx) => {
            const doc = await insertNew(ctx);
            const update = modified(ctx, doc);
            const isDone = (event: any) => event === 'RESYNC' || (
                isPlainObject(event) &&
                Array.isArray(event.documents) &&
                matches(findById(ctx, event.documents, idOf(ctx, doc)), update, ctx.ignoreFields)
            );
            const events = await observeStream(ctx, () => pushAccepted(ctx, update, doc), isDone);
            if (!events.some(isDone)) {
                throw fail(
                    'The document "' + idOf(ctx, doc) + '" was updated to ' + json(update) + ' but the pull stream did not emit that state within ' + (ctx.options.streamTimeout ?? 3000) + ' milliseconds. Emitted events: ' + json(events),
                    RECOMMENDATIONS.streamNoEvent
                );
            }
        }
    },
    {
        id: 'stream-emits-deletes',
        title: 'Pull stream emits deleted documents',
        requires: ['stream', 'write'],
        run: async (ctx) => {
            const doc = await insertNew(ctx);
            const isDone = streamEventWith(ctx, idOf(ctx, doc), true);
            const events = await observeStream(ctx, () => pushAccepted(ctx, deleted(ctx, doc), doc), isDone);
            if (!events.some(isDone)) {
                throw fail(
                    'The document "' + idOf(ctx, doc) + '" was deleted but the pull stream did not emit it with the deleted flag within ' + (ctx.options.streamTimeout ?? 3000) + ' milliseconds. Emitted events: ' + json(events),
                    RECOMMENDATIONS.streamNoEvent
                );
            }
        }
    },
    {
        id: 'stream-checkpoint',
        title: 'The checkpoint of a stream event can be used in the pull handler',
        requires: ['stream', 'write'],
        run: async (ctx) => {
            const doc = newDocument(ctx);
            const isDone = streamEventWith(ctx, idOf(ctx, doc), false);
            const events = await observeStream(ctx, () => pushAccepted(ctx, doc), isDone);
            const event = events.find(ev => ev !== 'RESYNC' && isDone(ev));
            if (!event) {
                return;
            }
            const later = await insertNew(ctx);
            let pulled: PullAllResult;
            try {
                pulled = await pullAll(ctx, event.checkpoint);
            } catch (err: any) {
                if (err && err.isCheckProblem) {
                    throw err;
                }
                throw fail(
                    'The pull handler threw when it was called with the checkpoint ' + json(event.checkpoint) + ' of a stream event: ' + (err && err.message ? err.message : json(err)),
                    RECOMMENDATIONS.streamCheckpoint
                );
            }
            if (!findById(ctx, pulled.documents, idOf(ctx, later))) {
                throw fail(
                    'A document that was written after a stream event was not returned when pulling from the checkpoint ' + json(event.checkpoint) + ' of that stream event.',
                    RECOMMENDATIONS.streamCheckpoint
                );
            }
        }
    },
    {
        id: 'stream-documents-match-pull',
        title: 'Pull stream emits documents in the same format as the pull handler',
        requires: ['stream', 'write', 'pull'],
        run: async (ctx) => {
            const checkpoint = await latestCheckpoint(ctx);
            const doc = newDocument(ctx);
            const id = idOf(ctx, doc);
            const isDone = streamEventWith(ctx, id, false);
            const events = await observeStream(ctx, () => pushAccepted(ctx, doc), isDone);
            let streamDoc: any;
            events.forEach(event => {
                if (event !== 'RESYNC') {
                    streamDoc = findById(ctx, event.documents, id) || streamDoc;
                }
            });
            if (!streamDoc) {
                // reported by stream-emits-writes
                return;
            }
            const pulledDoc = findById(ctx, (await pullAll(ctx, checkpoint)).documents, id);
            if (!pulledDoc) {
                return;
            }
            if (!deepEqual(comparable(ctx, streamDoc), comparable(ctx, pulledDoc))) {
                throw fail(
                    'For the same write the pull stream emitted ' + json(streamDoc) + ' but the pull handler returned ' + json(pulledDoc) + '.',
                    RECOMMENDATIONS.streamShape
                );
            }
        }
    },
    {
        id: 'stream-no-rejected-writes',
        title: 'Pull stream does not emit writes that got a conflict',
        requires: ['stream', 'push'],
        run: async (ctx) => {
            const doc = await insertNew(ctx);
            const update = modified(ctx, doc);
            await pushAccepted(ctx, update, doc);
            const rejected = modified(ctx, update);
            let conflicts: any[] = [];
            const events = await observeStream(
                ctx,
                async () => {
                    conflicts = await push(ctx, [{ assumedMasterState: doc, newDocumentState: rejected }]);
                },
                () => false
            );
            if (conflicts.length === 0) {
                // reported by push-conflict-update
                return;
            }
            const id = idOf(ctx, doc);
            events.forEach(event => {
                if (event === 'RESYNC') {
                    return;
                }
                const emitted = findById(ctx, event.documents, id);
                if (
                    emitted &&
                    matches(emitted, comparable(ctx, rejected), ctx.ignoreFields) &&
                    !matches(emitted, comparable(ctx, update), ctx.ignoreFields)
                ) {
                    throw fail(
                        'The push handler reported a conflict for the state ' + json(rejected) + ' but the pull stream emitted that state anyway. Other clients would store a state that the server has rejected.',
                        RECOMMENDATIONS.streamRejected
                    );
                }
                if (event.documents.length === 0) {
                    throw warn(
                        'The pull stream emitted the event ' + json(event) + ' without documents after a push that only had a conflict. RxDB continues pulling from the checkpoint of that event.',
                        RECOMMENDATIONS.streamRejected
                    );
                }
            });
        }
    },
    {
        id: 'attachment-insert',
        title: 'An inserted attachment is returned by the pull handler with its data',
        requires: ['attachments', 'push', 'pull'],
        run: async (ctx) => {
            await insertAndPullAttachments(ctx, {
                'a.txt': await createAttachment(ctx, 'first attachment')
            });
        }
    },
    {
        id: 'attachment-multiple',
        title: 'Multiple attachments of one document are stored with their own type',
        requires: ['attachments', 'push', 'pull'],
        run: async (ctx) => {
            await insertAndPullAttachments(ctx, {
                'a.txt': await createAttachment(ctx, 'first attachment'),
                'b.json': await createAttachment(ctx, '{"second": "attachment"}', 'application/json'),
                'folder/c d.txt': await createAttachment(ctx, 'attachment id with slash and space')
            });
        }
    },
    {
        id: 'attachment-binary',
        title: 'Binary attachment data is returned without changed bytes',
        requires: ['attachments', 'push', 'pull'],
        run: async (ctx) => {
            const bytes = new Uint8Array(256).map((_v, i) => i);
            await insertAndPullAttachments(ctx, {
                'binary.bin': await createAttachment(ctx, bytes, 'application/octet-stream')
            });
        }
    },
    {
        id: 'attachment-empty',
        title: 'An attachment with zero bytes is stored',
        requires: ['attachments', 'push', 'pull'],
        run: async (ctx) => {
            await insertAndPullAttachments(ctx, {
                'empty.txt': await createAttachment(ctx, '')
            });
        }
    },
    {
        id: 'attachment-large',
        title: 'An attachment with 1 MB of data is stored',
        requires: ['attachments', 'push', 'pull'],
        run: async (ctx) => {
            const bytes = new Uint8Array(1024 * 1024).map((_v, i) => (i * 31 + (i >> 8)) % 256);
            try {
                await insertAndPullAttachments(ctx, {
                    'large.bin': await createAttachment(ctx, bytes, 'application/octet-stream')
                });
            } catch (err: any) {
                throw warn(
                    'A document with a 1 MB attachment could not be replicated: ' + (err && err.message ? err.message : json(err)),
                    RECOMMENDATIONS.attachmentLarge
                );
            }
        }
    },
    {
        id: 'attachment-keep-on-update',
        title: 'An unchanged attachment keeps its data when the document is updated',
        requires: ['attachments', 'push', 'pull'],
        run: async (ctx) => {
            const doc = await insertAndPullAttachments(ctx, {
                'a.txt': await createAttachment(ctx, 'first attachment')
            });
            const checkpoint = await latestCheckpoint(ctx);
            const update = modified(ctx, doc);
            await acceptWithAttachments(ctx, update, doc, 'update of a document with an unchanged attachment', RECOMMENDATIONS.attachmentFalseConflict);
            const pulled = await expectPulled(ctx, checkpoint, update, 'update of a document with an unchanged attachment', RECOMMENDATIONS.attachmentKeep);
            await expectAttachmentData(pulled, update, 'pull handler', RECOMMENDATIONS.attachmentKeep);
        }
    },
    {
        id: 'attachment-add',
        title: 'An attachment can be added to a document that already has one',
        requires: ['attachments', 'push', 'pull'],
        run: async (ctx) => {
            const doc = await insertAndPullAttachments(ctx, {
                'a.txt': await createAttachment(ctx, 'first attachment')
            });
            const checkpoint = await latestCheckpoint(ctx);
            const update = withAttachments(doc, Object.assign({}, doc._attachments, {
                'b.txt': await createAttachment(ctx, 'second attachment')
            }));
            await acceptWithAttachments(ctx, update, doc, 'add of a second attachment', RECOMMENDATIONS.attachmentFalseConflict);
            const pulled = await expectPulled(ctx, checkpoint, update, 'add of a second attachment', RECOMMENDATIONS.attachmentStore);
            await expectAttachmentData(pulled, update, 'pull handler', RECOMMENDATIONS.attachmentKeep);
        }
    },
    {
        id: 'attachment-replace',
        title: 'The data of an attachment can be replaced',
        requires: ['attachments', 'push', 'pull'],
        run: async (ctx) => {
            const doc = await insertAndPullAttachments(ctx, {
                'a.txt': await createAttachment(ctx, 'first attachment'),
                'b.txt': await createAttachment(ctx, 'second attachment')
            });
            const checkpoint = await latestCheckpoint(ctx);
            const update = withAttachments(doc, Object.assign({}, doc._attachments, {
                'a.txt': await createAttachment(ctx, 'replaced data of the first attachment')
            }));
            await acceptWithAttachments(ctx, update, doc, 'replacement of an attachment', RECOMMENDATIONS.attachmentFalseConflict);
            const pulled = await expectPulled(ctx, checkpoint, update, 'replacement of an attachment', RECOMMENDATIONS.attachmentStore);
            await expectAttachmentData(pulled, update, 'pull handler', RECOMMENDATIONS.attachmentKeep);
        }
    },
    {
        id: 'attachment-remove',
        title: 'A removed attachment is no longer returned by the pull handler',
        requires: ['attachments', 'push', 'pull'],
        run: async (ctx) => {
            const doc = await insertAndPullAttachments(ctx, {
                'a.txt': await createAttachment(ctx, 'first attachment'),
                'b.txt': await createAttachment(ctx, 'second attachment')
            });
            const checkpoint = await latestCheckpoint(ctx);
            const update = withAttachments(doc, { 'b.txt': doc._attachments['b.txt'] });
            await acceptWithAttachments(ctx, update, doc, 'removal of an attachment', RECOMMENDATIONS.attachmentFalseConflict);
            const pulled = await expectPulled(ctx, checkpoint, update, 'removal of an attachment', RECOMMENDATIONS.attachmentRemove);
            await expectAttachmentData(pulled, update, 'pull handler', RECOMMENDATIONS.attachmentKeep);
        }
    },
    {
        id: 'attachment-after-delete',
        title: 'A document that is written again after its deletion has no old attachments',
        requires: ['attachments', 'push', 'pull'],
        run: async (ctx) => {
            const doc = await insertAndPullAttachments(ctx, {
                'a.txt': await createAttachment(ctx, 'first attachment')
            });
            const deletedDoc = deleted(ctx, doc);
            await acceptWithAttachments(ctx, deletedDoc, doc, 'delete of a document with an attachment', RECOMMENDATIONS.attachmentFalseConflict);
            const checkpoint = await latestCheckpoint(ctx);
            const restored = withAttachments(modified(ctx, doc), {
                'new.txt': await createAttachment(ctx, 'attachment of the restored document')
            });
            await acceptWithAttachments(ctx, restored, deletedDoc, 'write of a deleted document', RECOMMENDATIONS.reinsert);
            const pulled = await expectPulled(ctx, checkpoint, restored, 'write of a deleted document', RECOMMENDATIONS.attachmentRemove);
            await expectAttachmentData(pulled, restored, 'pull handler');
        }
    },
    {
        id: 'attachment-shared-data',
        title: 'Two documents with the same attachment data do not affect each other',
        requires: ['attachments', 'push', 'pull'],
        run: async (ctx) => {
            const checkpoint = await latestCheckpoint(ctx);
            const attachments = {
                'same.txt': await createAttachment(ctx, 'same data in two documents')
            };
            const keep = await insertAndPullAttachments(ctx, attachments);
            const other = await insertAndPullAttachments(ctx, attachments);
            const otherWithout = withAttachments(other, {});
            await acceptWithAttachments(ctx, otherWithout, other, 'removal of an attachment', RECOMMENDATIONS.attachmentFalseConflict);
            await acceptWithAttachments(ctx, deleted(ctx, otherWithout), otherWithout, 'delete of a document', RECOMMENDATIONS.falseConflict);
            const pulled = findById(ctx, (await pullAll(ctx, checkpoint)).documents, idOf(ctx, keep));
            if (!pulled) {
                throw fail(
                    'The document "' + idOf(ctx, keep) + '" was no longer returned by the pull handler after another document was deleted.',
                    RECOMMENDATIONS.writeNotPulled
                );
            }
            await expectAttachmentData(pulled, keep, 'pull handler', RECOMMENDATIONS.attachmentShared, RECOMMENDATIONS.attachmentShared);
        }
    },
    {
        id: 'attachment-same-id',
        title: 'Two documents can have an attachment with the same id and different data',
        requires: ['attachments', 'push', 'pull'],
        run: async (ctx) => {
            const checkpoint = await latestCheckpoint(ctx);
            const first = await insertAndPullAttachments(ctx, {
                'file.txt': await createAttachment(ctx, 'attachment of the first document')
            });
            await insertAndPullAttachments(ctx, {
                'file.txt': await createAttachment(ctx, 'attachment of the second document')
            });
            const pulled = findById(ctx, (await pullAll(ctx, checkpoint)).documents, idOf(ctx, first));
            if (!pulled) {
                throw fail(
                    'The document "' + idOf(ctx, first) + '" was not returned by the pull handler.',
                    RECOMMENDATIONS.writeNotPulled
                );
            }
            await expectAttachmentData(pulled, first, 'pull handler', RECOMMENDATIONS.attachmentSameId, RECOMMENDATIONS.attachmentSameId);
        }
    },
    {
        id: 'attachment-conflict-added',
        title: 'An attachment that was added on the server causes a conflict',
        requires: ['attachments', 'push'],
        run: async (ctx) => {
            const doc = await insertNew(ctx);
            const master = withAttachments(doc, {
                'a.txt': await createAttachment(ctx, 'attachment of the first client')
            });
            await acceptWithAttachments(ctx, master, doc, 'add of an attachment', RECOMMENDATIONS.attachmentFalseConflict);
            const checkpoint = await latestCheckpoint(ctx);
            const update = withAttachments(doc, {
                'b.txt': await createAttachment(ctx, 'attachment of the second client')
            });
            const result = await pushWithAttachments(ctx, update, doc);
            if (result.length === 0) {
                throw fail(
                    'One client added an attachment to a document. A second client that did not know about it added another attachment with an assumedMasterState without attachments, and the push handler accepted the write. The attachment of the first client is lost.',
                    RECOMMENDATIONS.attachmentConflictNotDetected
                );
            }
            expectConflict(ctx, result, master, { assumedMasterState: withoutAttachmentData(doc) }, RECOMMENDATIONS.attachmentConflictNotDetected);
            await expectAttachmentData(result[0], master, 'push handler as conflict', RECOMMENDATIONS.attachmentConflictData);
            await expectUnchanged(ctx, checkpoint, master);
        }
    },
    {
        id: 'attachment-conflict',
        title: 'A changed attachment on the server causes a conflict',
        requires: ['attachments', 'push'],
        run: async (ctx) => {
            const doc = withAttachments(newDocument(ctx), {
                'a.txt': await createAttachment(ctx, 'first attachment')
            });
            await acceptWithAttachments(ctx, doc, undefined, 'insert of a document with attachments', RECOMMENDATIONS.insertRejected);
            const master = withAttachments(doc, {
                'a.txt': await createAttachment(ctx, 'attachment data of the first client')
            });
            await acceptWithAttachments(ctx, master, doc, 'replacement of an attachment', RECOMMENDATIONS.attachmentFalseConflict);
            const checkpoint = await latestCheckpoint(ctx);
            const update = withAttachments(doc, {
                'a.txt': await createAttachment(ctx, 'attachment data of the second client')
            });
            const result = await pushWithAttachments(ctx, update, doc);
            if (result.length === 0) {
                throw fail(
                    'Two clients replaced the data of the same attachment while the other document fields stayed equal. The push handler accepted the second write although its assumedMasterState contains an outdated attachment digest. The attachment of the first client is lost.',
                    RECOMMENDATIONS.attachmentConflictNotDetected
                );
            }
            expectConflict(ctx, result, master, { assumedMasterState: withoutAttachmentData(doc) }, RECOMMENDATIONS.attachmentConflictNotDetected);
            await expectAttachmentData(result[0], master, 'push handler as conflict', RECOMMENDATIONS.attachmentConflictData);
            await expectUnchanged(ctx, checkpoint, master);
        }
    },
    {
        id: 'attachment-stream',
        title: 'Pull stream emits documents with their attachment data',
        requires: ['attachments', 'stream', 'push'],
        run: async (ctx) => {
            const doc = withAttachments(newDocument(ctx), {
                'a.txt': await createAttachment(ctx, 'first attachment')
            });
            const isDone = streamEventWith(ctx, idOf(ctx, doc), false);
            const events = await observeStream(
                ctx,
                () => acceptWithAttachments(ctx, doc, undefined, 'insert of a document with attachments', RECOMMENDATIONS.insertRejected),
                isDone
            );
            const event = events.find(ev => ev !== 'RESYNC' && isDone(ev));
            if (event) {
                await expectAttachmentData(findById(ctx, event.documents, idOf(ctx, doc)), doc, 'pull stream', RECOMMENDATIONS.attachmentStream);
            }
        }
    },
    {
        id: 'push-reject-unknown-field',
        title: 'Push handler rejects a document with a field that is not in the schema',
        requires: ['push'],
        run: async (ctx) => {
            const doc = newDocument(ctx);
            const field = 'rxdbEndpointTest' + randomToken(8);
            doc[field] = 'not-in-schema';
            ctx.skipSchemaIds.add(idOf(ctx, doc));
            let result: any[];
            try {
                result = await push(ctx, [{ newDocumentState: doc }]);
            } catch (err: any) {
                if (err && err.isCheckProblem) {
                    throw err;
                }
                return;
            }
            if (result.length === 0) {
                throw fail(
                    'The push handler accepted the document ' + json(doc) + ' which has the field "' + field + '" that is not defined in the schema.',
                    RECOMMENDATIONS.unknownField
                );
            }
        }
    },
    {
        id: 'push-reject-wrong-type',
        title: 'Push handler rejects a document with a field of the wrong type',
        requires: ['push'],
        run: async (ctx) => {
            const wrong = findWrongTypeField(ctx);
            if (!wrong) {
                throw skip('Not run because the schema has no top-level field with a single type of string, number, integer, boolean, array or object.');
            }
            const doc = newDocument(ctx);
            doc[wrong.field] = wrong.value;
            if (await pushIsAccepted(ctx, doc)) {
                throw fail(
                    'The push handler accepted the document ' + json(doc) + ' where the field "' + wrong.field + '" has the value ' + json(wrong.value) + ' although the schema defines the type "' + wrong.type + '".',
                    RECOMMENDATIONS.wrongType
                );
            }
        }
    },
    {
        id: 'push-reject-long-primary-key',
        title: 'Push handler rejects a primary key that is longer than the maxLength of the schema',
        requires: ['push'],
        run: async (ctx) => {
            const properties: any = ctx.options.schema.properties || {};
            const primaryProperty = properties[ctx.primaryPath];
            const maxLength = primaryProperty ? primaryProperty.maxLength : undefined;
            if (typeof maxLength !== 'number') {
                throw skip('Not run because the primary key has no maxLength in the schema.');
            }
            const baseLength = (ctx.idPrefix + '-' + ctx.idCounter + '-').length;
            const doc = newDocument(ctx, '-' + 'x'.repeat(Math.max(1, maxLength + 1 - baseLength)));
            if (await pushIsAccepted(ctx, doc)) {
                throw fail(
                    'The push handler accepted a document with a primary key of ' + idOf(ctx, doc).length + ' characters although the schema has a maxLength of ' + maxLength + '.',
                    RECOMMENDATIONS.longPrimaryKey
                );
            }
        }
    },
    {
        id: 'push-overwrites-server-fields',
        title: 'Server-only fields that the client sends are overwritten by the server',
        requires: ['push', 'pull'],
        run: async (ctx) => {
            if (ctx.ignoreFields.length === 0) {
                throw skip('Not run because the serverFields option is empty.');
            }
            const properties: any = ctx.options.schema.properties || {};
            const checkpoint = await latestCheckpoint(ctx);
            const doc = newDocument(ctx);
            const clientValues: any = {};
            ctx.ignoreFields.forEach(field => {
                const property = properties[field];
                const isNumber = property && (property.type === 'number' || property.type === 'integer');
                clientValues[field] = isNumber ?
                    (typeof property.maximum === 'number' ? property.maximum : 8640000000000000) :
                    '9999-12-31T23:59:59.999Z';
                doc[field] = clientValues[field];
            });
            if (!(await pushIsAccepted(ctx, doc))) {
                return;
            }
            const pulled = findById(ctx, (await pullAll(ctx, checkpoint)).documents, idOf(ctx, doc));
            if (!pulled) {
                return;
            }
            const kept = ctx.ignoreFields.filter(field => deepEqual(pulled[field], clientValues[field]));
            if (kept.length > 0) {
                throw fail(
                    'The server stored the values ' + json(kept.map(field => field + '=' + json(clientValues[field]))) + ' that the client has sent for the server-only fields.',
                    RECOMMENDATIONS.serverFieldsOverwritten
                );
            }
        }
    },
    {
        id: 'documents-match-schema',
        title: 'Documents from the pull handler, the pull stream and the push conflicts match the schema',
        requires: [],
        run: (ctx) => {
            if (ctx.schemaViolations.length > 0) {
                const first = ctx.schemaViolations[0];
                const sources = Array.from(new Set(ctx.schemaViolations.map(v => v.source)));
                throw fail(
                    ctx.schemaViolations.length + ' documents from the ' + sources.join(', ') +
                    ' do not match the schema. The first one is ' + json(first.doc) +
                    ' from the ' + first.source + ' with the errors: ' + first.errors.join(', ') + '.',
                    RECOMMENDATIONS.schemaViolation
                );
            }
            return Promise.resolve();
        }
    }
];

/**
 * Flags the test documents that were written during a check as deleted,
 * because the replication protocol has no way to remove them completely.
 * When the push handler returns a conflict, because the server state
 * differs from the last written state, the delete is sent again
 * with the conflict as assumedMasterState.
 * Returns the ids of the documents that could not be deleted.
 */
async function cleanup(ctx: TesterContext): Promise<string[]> {
    let rows: any[] = [];
    ctx.written.forEach(doc => {
        if (!doc[ctx.deletedField]) {
            rows.push({
                assumedMasterState: doc,
                newDocumentState: deleted(ctx, doc)
            });
        }
    });
    ctx.written.clear();
    ctx.manyDocsSetup = undefined;
    if (rows.length === 0) {
        return [];
    }
    if (!ctx.options.push) {
        await ctx.options.writeDocuments!(rows.map(row => row.newDocumentState));
        return [];
    }
    for (let attempt = 0; attempt < 2 && rows.length > 0; attempt++) {
        const conflicts: any[] = await ctx.options.push.handler(rows);
        rows = conflicts
            .filter(conflict => isPlainObject(conflict) && !conflict[ctx.deletedField])
            .map(conflict => {
                const state = withoutAttachmentData(conflict);
                return {
                    assumedMasterState: state,
                    newDocumentState: deleted(ctx, state)
                };
            });
    }
    return rows.map(row => idOf(ctx, row.newDocumentState));
}

/**
 * When a pull.modifier or a push.modifier is given,
 * the handlers are wrapped like the replication does it,
 * so that the checks run on documents in the format of the collection.
 * The deletedField is swapped to _deleted before the pull.modifier runs
 * and back after the push.modifier has run.
 */
function applyModifiers(
    options: ReplicationEndpointTesterOptions<any, any>
): ReplicationEndpointTesterOptions<any, any> {
    const pullModifier = options.pull && options.pull.modifier;
    const pushModifier = options.push && options.push.modifier;
    if (!pullModifier && !pushModifier) {
        return options;
    }
    const deletedField = options.deletedField ?? '_deleted';
    const swapField = (doc: any, from: string, to: string) => {
        if (from === to) {
            return doc;
        }
        const ret = Object.assign({}, doc);
        ret[to] = !!ret[from];
        delete ret[from];
        return ret;
    };
    const toCollectionFormat = (docs: any[]) => Promise.all(
        docs.map(async (doc) => {
            const useDoc = swapField(doc, deletedField, '_deleted');
            return pullModifier ? await pullModifier(useDoc) : useDoc;
        })
    );
    const toMasterFormat = async (doc: any) => {
        const useDoc = pushModifier ? await pushModifier(clone(doc)) : doc;
        return useDoc === null ? null : swapField(useDoc, '_deleted', deletedField);
    };
    const pull = options.pull;
    const push = options.push;
    const writeDocuments = options.writeDocuments;
    return Object.assign({}, options, {
        deletedField: '_deleted',
        writeDocuments: writeDocuments ? (docs: any[]) => writeDocuments(
            docs.map(doc => swapField(doc, '_deleted', deletedField))
        ) : undefined,
        pull: pull ? {
            batchSize: pull.batchSize,
            handler: async (checkpoint: any, batchSize: number) => {
                const result = await pull.handler(checkpoint, batchSize);
                return {
                    checkpoint: result.checkpoint,
                    documents: await toCollectionFormat(result.documents)
                };
            },
            stream$: pull.stream$ ? pull.stream$.pipe(
                concatMap(async (event) => event === 'RESYNC' ? event : {
                    checkpoint: event.checkpoint,
                    documents: await toCollectionFormat(event.documents)
                })
            ) : undefined
        } : undefined,
        push: push ? {
            handler: async (rows: any[]) => {
                const useRows: any[] = [];
                for (const row of rows) {
                    const newDocumentState = await toMasterFormat(row.newDocumentState);
                    if (newDocumentState === null) {
                        continue;
                    }
                    useRows.push({
                        newDocumentState,
                        assumedMasterState: row.assumedMasterState
                            ? await toMasterFormat(row.assumedMasterState)
                            : undefined
                    });
                }
                if (useRows.length === 0) {
                    return [];
                }
                return toCollectionFormat(await push.handler(useRows));
            }
        } : undefined
    });
}

export async function testReplicationEndpoint<RxDocType, CheckpointType>(
    /**
     * NoInfer ensures that the document type and the checkpoint type
     * are given as generics and are not inferred from the options.
     */
    givenOptions: NoInfer<ReplicationEndpointTesterOptions<RxDocType, CheckpointType>>
): Promise<ReplicationEndpointTestReport> {
    const options = applyModifiers(givenOptions);
    const deletedField = options.deletedField ?? '_deleted';
    const ctx: TesterContext = {
        options,
        validate: createSchemaValidator({ options, deletedField }),
        schemaViolations: [],
        skipSchemaIds: new Set(),
        primaryPath: getPrimaryFieldOfPrimaryKey(options.schema.primaryKey) as string,
        deletedField,
        batchSize: (options.pull && options.pull.batchSize) || 100,
        attachments: !!options.attachments,
        ignoreFields: options.serverFields || [],
        hashFunction: options.hashFunction || defaultHashSha256,
        checkpoint: undefined,
        written: new Map(),
        idPrefix: 'rxdb-endpoint-test-' + randomToken(10),
        idCounter: 0
    };
    const available: Record<Requirement, boolean> = {
        pull: !!options.pull,
        push: !!options.push,
        write: !!(options.push || options.writeDocuments),
        stream: !!(options.pull && options.pull.stream$),
        attachments: !!options.attachments
    };
    if (options.skipChecks) {
        const unknownIds = options.skipChecks.filter(id => !CHECKS.some(check => check.id === id));
        if (unknownIds.length > 0) {
            throw newRxError('RET2', {
                ids: unknownIds
            });
        }
    }
    const results: ReplicationEndpointTestResult[] = [];
    for (const check of CHECKS) {
        const result: ReplicationEndpointTestResult = {
            id: check.id,
            title: check.title,
            status: 'passed'
        };
        results.push(result);
        if (options.skipChecks && options.skipChecks.includes(check.id)) {
            result.status = 'skipped';
            result.message = 'Not run because the check is listed in the skipChecks option.';
            continue;
        }
        const missing = check.requires.filter(requirement => !available[requirement]);
        if (missing.length > 0) {
            result.status = 'skipped';
            const labels: Record<Requirement, string> = {
                pull: 'pull.handler',
                push: 'push.handler',
                write: 'push.handler or writeDocuments',
                stream: 'pull.stream$',
                attachments: 'attachments: true'
            };
            result.message = 'Not run because the options contain no ' + missing.map(m => labels[m]).join(' and no ') + '.';
            continue;
        }
        try {
            await check.run(ctx);
        } catch (err: any) {
            if (err && err.isCheckProblem) {
                result.status = (err as CheckProblem).status;
                result.message = (err as CheckProblem).message;
                if ((err as CheckProblem).recommendation) {
                    result.recommendation = (err as CheckProblem).recommendation;
                }
            } else {
                result.status = 'failed';
                result.message = 'A handler threw an error: ' + (err && err.message ? err.message : json(err));
                result.recommendation = RECOMMENDATIONS.handlerThrew;
            }
        }
        let cleanupProblem: string | undefined;
        try {
            const remainingIds = await cleanup(ctx);
            if (remainingIds.length > 0) {
                cleanupProblem = 'The push handler returned conflicts for the deletes of the test documents ' + json(remainingIds) + '.';
            }
        } catch (err: any) {
            cleanupProblem = 'A handler threw an error: ' + (err && err.message ? err.message : json(err));
        }
        if (cleanupProblem && result.status === 'passed') {
            result.status = 'warning';
            result.message = 'The test documents of this check could not be flagged as deleted after the check. ' + cleanupProblem;
            result.recommendation = RECOMMENDATIONS.cleanupFailed;
        }
    }

    const counts: Record<ReplicationEndpointTestStatus, number> = {
        passed: 0,
        failed: 0,
        warning: 0,
        skipped: 0
    };
    results.forEach(result => counts[result.status]++);
    return {
        ok: counts.failed === 0,
        results,
        counts
    };
}

const STATUS_LABELS: Record<ReplicationEndpointTestStatus, string> = {
    passed: 'PASSED ',
    failed: 'FAILED ',
    warning: 'WARNING',
    skipped: 'SKIPPED'
};

/**
 * Formats the report as a text that can be logged to the console.
 */
export function replicationEndpointTestReportToString(
    report: ReplicationEndpointTestReport
): string {
    const lines: string[] = [];
    report.results.forEach(result => {
        lines.push(STATUS_LABELS[result.status] + ' ' + result.id + ': ' + result.title);
        if (result.message) {
            lines.push('    Problem: ' + result.message);
        }
        if (result.recommendation) {
            lines.push('    Fix: ' + result.recommendation);
        }
    });
    lines.push('');
    lines.push(
        report.counts.passed + ' passed, ' +
        report.counts.failed + ' failed, ' +
        report.counts.warning + ' warnings, ' +
        report.counts.skipped + ' skipped'
    );
    return lines.join('\n');
}


/**
 * Runs the replication endpoint tester against the handlers
 * of a replication state and throws when the endpoint
 * does not follow the replication protocol.
 * The schema, the batchSize, the modifiers and the deletedField
 * are taken from the replication state, so the handlers get
 * the documents in the format of the backend.
 */
export async function ensureReplicationEndpointIsValid<RxDocType>(
    replicationState: RxReplicationState<RxDocType, any>,
    options: Pick<ReplicationEndpointTesterOptions<RxDocType>, 'createDocument' | 'modifyDocument'> &
        Partial<ReplicationEndpointTesterOptions<RxDocType>>
): Promise<ReplicationEndpointTestReport> {
    const pull = replicationState.pull;
    const push = replicationState.push;
    const report = await testReplicationEndpoint<any, any>({
        schema: replicationState.collection.schema.jsonSchema,
        deletedField: replicationState.deletedField,
        pull: pull ? {
            batchSize: pull.batchSize,
            handler: pull.handler,
            stream$: pull.stream$,
            modifier: pull.modifier
        } : undefined,
        push: push ? {
            handler: push.handler,
            modifier: push.modifier
        } : undefined,
        ...options
    });
    if (!report.ok) {
        throw newRxError('RET1', {
            errorText: replicationEndpointTestReportToString(report)
        });
    }
    return report;
}
