/**
 * Runs a suite of checks against the push handler, the pull handler
 * and the pull stream of a replication endpoint.
 * The checks only call the handlers, so no RxDatabase is required.
 */
import {
    deepEqual,
    promiseWait,
    randomToken
} from '../utils/index.ts';
import type {
    ReplicationEndpointTestReport,
    ReplicationEndpointTestResult,
    ReplicationEndpointTestStatus,
    ReplicationEndpointTesterOptions
} from './types.ts';

export * from './types.ts';

type Requirement = 'pull' | 'push' | 'stream';

/**
 * Thrown inside of a check to end it with a 'failed' or 'warning' status.
 */
type CheckProblem = {
    isCheckProblem: true;
    status: 'failed' | 'warning';
    message: string;
    recommendation: string;
};

type PullResult = {
    documents: any[];
    checkpoint: any;
};

type PullAllResult = PullResult & {
    batchSizes: number[];
};

type TesterContext = {
    options: ReplicationEndpointTesterOptions<any, any>;
    primaryPath: string;
    deletedField: string;
    batchSize: number;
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
    roundtrip: 'Return the documents from the pull handler with exactly the fields that have been pushed. Strip server-only fields like updatedAt before sending the documents to the client, or add these fields to the schema and handle them in the conflict detection.',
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
    handlerThrew: 'The handler must not throw or reject for a valid request. Check the server logs for the cause of the error.'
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
function matches(actual: any, expected: any): boolean {
    return isPlainObject(actual) && Object.keys(expected)
        .every(key => deepEqual(actual[key], expected[key]));
}

function newDocument(ctx: TesterContext): any {
    const id = ctx.idPrefix + '-' + (ctx.idCounter++);
    const doc = Object.assign({}, ctx.options.createDocument(id));
    doc[ctx.deletedField] = false;
    return doc;
}
function modified(ctx: TesterContext, doc: any): any {
    const ret = Object.assign({}, ctx.options.modifyDocument(doc));
    ret[ctx.deletedField] = false;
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
    rows.forEach(row => {
        const id = idOf(ctx, row.newDocumentState);
        if (!findById(ctx, result, id)) {
            ctx.written.set(id, row.newDocumentState);
        }
    });
    if (ctx.options.waitAfterPush) {
        await promiseWait(ctx.options.waitAfterPush);
    }
    return result;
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
    const result = await push(ctx, [row]);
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
            'The ' + what + ' of the document "' + id + '" was accepted by the push handler, but the pull handler did not return the document when pulling from the checkpoint ' + json(checkpoint) + ' that was created before the write.',
            recommendation
        );
    }
    const compare = expected[ctx.deletedField] ? { [ctx.deletedField]: true } : expected;
    if (!matches(doc, compare)) {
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
    if (doc && !matches(doc, master)) {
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
    if (!matches(conflict, master)) {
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
function manyDocsSetup(ctx: TesterContext) {
    if (!ctx.manyDocsSetup) {
        ctx.manyDocsSetup = (async () => {
            const checkpoint = await latestCheckpoint(ctx);
            const docs = new Array(5).fill(0).map(() => newDocument(ctx));
            const result = await push(ctx, docs.map(newDocumentState => ({ newDocumentState })));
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


const CHECKS: Check[] = [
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
        requires: ['push', 'pull'],
        run: async (ctx) => {
            const checkpoint = await latestCheckpoint(ctx);
            const doc = await insertNew(ctx);
            const pulled = await expectPulled(ctx, checkpoint, doc, 'insert');
            if (!deepEqual(pulled, doc)) {
                throw warn(
                    'The document ' + json(doc) + ' was pushed but the pull handler returned ' + json(pulled) + '. RxDB writes the pulled state to the client again, and additional fields fail the schema validation when the schema does not know them.',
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
            if (result.length !== 1 || !matches(result[0], master)) {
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
        requires: ['push'],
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
                { assumedMasterState: doc, newDocumentState: update }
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
                if (result.length > 0 && (result.length > 1 || !matches(result[0], master))) {
                    throw fail(
                        'The push handler returned ' + json(result) + ' when the row ' + json(row) + ' was pushed a second time, but the server state is ' + json(master) + '.',
                        RECOMMENDATIONS.retry
                    );
                }
            }
        }
    },
    {
        id: 'push-concurrent-update',
        title: 'Two concurrent updates of the same document cause one conflict',
        requires: ['push'],
        run: async (ctx) => {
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
                    'Two clients updated the same document at the same time with the same assumedMasterState and the push handler accepted ' + accepted + ' of the 2 writes. Exactly 1 write must be accepted and the other one must get a conflict.',
                    RECOMMENDATIONS.race
                );
            }
            const winner = results[0].length === 0 ? updateA : updateB;
            await expectPulled(ctx, checkpoint, winner, 'accepted one of two concurrent updates', RECOMMENDATIONS.race);
        }
    },
    {
        id: 'push-concurrent-insert',
        title: 'Two concurrent inserts of the same document cause one conflict',
        requires: ['push'],
        run: async (ctx) => {
            const checkpoint = await latestCheckpoint(ctx);
            const insertA = newDocument(ctx);
            const insertB = modified(ctx, insertA);
            const results = await Promise.all([insertA, insertB].map(newDocumentState => push(ctx, [{
                newDocumentState
            }])));
            const accepted = results.filter(result => result.length === 0).length;
            if (accepted !== 1) {
                throw fail(
                    'Two clients inserted a document with the same primary key at the same time and the push handler accepted ' + accepted + ' of the 2 writes. Exactly 1 write must be accepted and the other one must get a conflict.',
                    RECOMMENDATIONS.raceInsert
                );
            }
            const winner = results[0].length === 0 ? insertA : insertB;
            await expectPulled(ctx, checkpoint, winner, 'accepted one of two concurrent inserts', RECOMMENDATIONS.raceInsert);
        }
    },
    {
        id: 'pull-no-skipped-documents',
        title: 'Documents that are written at the same time are all pulled with a small batch size',
        requires: ['push', 'pull'],
        run: async (ctx) => {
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
        requires: ['push', 'pull'],
        run: async (ctx) => {
            const batchSizes = (await manyDocsSetup(ctx)).pulled.batchSizes;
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
        id: 'stream-emits-writes',
        title: 'Pull stream emits written documents',
        requires: ['stream', 'push'],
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
        id: 'stream-emits-deletes',
        title: 'Pull stream emits deleted documents',
        requires: ['stream', 'push'],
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
        requires: ['stream', 'push'],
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
    }
];

/**
 * Flags all test documents as deleted
 * because the replication protocol has no way to remove them completely.
 */
async function cleanup(ctx: TesterContext) {
    const rows: any[] = [];
    ctx.written.forEach(doc => {
        if (!doc[ctx.deletedField]) {
            rows.push({
                assumedMasterState: doc,
                newDocumentState: deleted(ctx, doc)
            });
        }
    });
    if (rows.length > 0) {
        await ctx.options.push!.handler(rows);
    }
}

export async function testReplicationEndpoint<RxDocType, CheckpointType = any>(
    options: ReplicationEndpointTesterOptions<RxDocType, CheckpointType>
): Promise<ReplicationEndpointTestReport> {
    const ctx: TesterContext = {
        options,
        primaryPath: options.primaryPath,
        deletedField: options.deletedField ?? '_deleted',
        batchSize: (options.pull && options.pull.batchSize) || 100,
        checkpoint: undefined,
        written: new Map(),
        idPrefix: 'rxdb-endpoint-test-' + randomToken(10),
        idCounter: 0
    };
    const available: Record<Requirement, boolean> = {
        pull: !!options.pull,
        push: !!options.push,
        stream: !!(options.pull && options.pull.stream$)
    };
    const results: ReplicationEndpointTestResult[] = [];
    for (const check of CHECKS) {
        const result: ReplicationEndpointTestResult = {
            id: check.id,
            title: check.title,
            status: 'passed'
        };
        results.push(result);
        const missing = check.requires.filter(requirement => !available[requirement]);
        if (missing.length > 0) {
            result.status = 'skipped';
            result.message = 'Not run because the options contain no ' + missing.map(m => m === 'stream' ? 'pull.stream$' : m + '.handler').join(' and no ') + '.';
            continue;
        }
        try {
            await check.run(ctx);
        } catch (err: any) {
            if (err && err.isCheckProblem) {
                result.status = (err as CheckProblem).status;
                result.message = (err as CheckProblem).message;
                result.recommendation = (err as CheckProblem).recommendation;
            } else {
                result.status = 'failed';
                result.message = 'A handler threw an error: ' + (err && err.message ? err.message : json(err));
                result.recommendation = RECOMMENDATIONS.handlerThrew;
            }
        }
    }
    if (options.push && options.cleanup !== false) {
        await cleanup(ctx).catch(() => { });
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
