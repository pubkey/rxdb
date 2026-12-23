import {
    deepEqual,
    promiseWait
} from '../utils/index.ts';
import {
    fillWithDefaultSettings
} from '../../rx-schema-helper.ts';
import {
    getAjv
} from '../validate-ajv/index.ts';
import type {
    ReplicationEndpointTesterOptions
} from './types.ts';
import type {
    CheckProblem,
    PullResult,
    PullAllResult,
    TesterContext
} from './internal-types.ts';
import {
    RECOMMENDATIONS
} from './recommendations.ts';

/**
 * A race condition on the server does not show on each run,
 * so the concurrency checks are repeated to not pass by chance.
 */
export const CONCURRENCY_RUNS = 4;
export function runLabel(run: number): string {
    return ' in run ' + run + ' of ' + CONCURRENCY_RUNS;
}

export const MAX_PULL_ITERATIONS = 10000;

export function fail(message: string, recommendation: string): CheckProblem {
    return {
        isCheckProblem: true,
        status: 'failed',
        message,
        recommendation
    };
}
/**
 * Thrown inside of a check when the schema or the options
 * contain nothing that the check can test.
 */
export function skip(message: string): CheckProblem {
    return {
        isCheckProblem: true,
        status: 'skipped',
        message
    };
}

export function isNullish(value: any): boolean {
    return value === null || typeof value === 'undefined';
}
export function isPlainObject(value: any): boolean {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}
export function json(value: any): string {
    const str = JSON.stringify(value);
    return str && str.length > 300 ? str.slice(0, 300) + '...' : str + '';
}

/**
 * Returns true when all fields of the expected document
 * have the same value in the actual document.
 * Additional fields of the actual document are ignored
 * because many servers add their own fields.
 */
export function matches(actual: any, expected: any, ignoreFields: string[]): boolean {
    return isPlainObject(actual) && Object.keys(expected)
        .filter(key => !ignoreFields.includes(key))
        .every(key => key === '_attachments' ?
            deepEqual(attachmentStubs(actual), attachmentStubs(expected)) :
            deepEqual(actual[key], expected[key])
        );
}

/**
 * Returns a new document of createDocument().
 * When a primary key is given, it replaces the primary key of that document.
 */
export function newDocument(ctx: TesterContext, primaryKey?: string): any {
    const doc = Object.assign({}, ctx.options.createDocument());
    if (typeof primaryKey === 'string') {
        doc[ctx.primaryPath] = primaryKey;
    }
    doc[ctx.deletedField] = false;
    if (ctx.attachments) {
        doc._attachments = {};
    }
    return doc;
}
/**
 * Returns a new primary key that is only used by the check
 * which tests a primary key with a too long value.
 */
export function newTestId(ctx: TesterContext): string {
    return ctx.idPrefix + '-' + (ctx.idCounter++);
}
export function modified(ctx: TesterContext, doc: any): any {
    const ret = Object.assign({}, ctx.options.modifyDocument(doc));
    ret[ctx.deletedField] = false;
    if (doc._attachments) {
        ret._attachments = doc._attachments;
    }
    return ret;
}
export function deleted(ctx: TesterContext, doc: any): any {
    const ret = Object.assign({}, doc);
    ret[ctx.deletedField] = true;
    return ret;
}
export function idOf(ctx: TesterContext, doc: any): string {
    return doc[ctx.primaryPath];
}
export function findById(ctx: TesterContext, docs: any[], id: string): any {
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
export function createSchemaValidator(ctx: { options: ReplicationEndpointTesterOptions<any, any>; deletedField: string; }) {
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
export function recordSchemaViolations(ctx: TesterContext, source: string, documents: any[]) {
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

export async function pullOnce(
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
export async function pullAll(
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
            /**
             * RxDB stops pulling at the first batch that is not full,
             * so a server may send documents again with the same checkpoint,
             * for example when it holds back the checkpoint for recent writes.
             * Only a full batch would make RxDB pull the same documents in an endless loop.
             */
            if (result.documents.length < batchSize) {
                const hasNewState = result.documents.some(doc => !documents.some(pulled => deepEqual(pulled, doc)));
                if (hasNewState) {
                    batchSizes.push(result.documents.length);
                    result.documents.forEach(doc => documents.push(doc));
                }
                break;
            }
            throw fail(
                'The pull handler returned a full batch of ' + result.documents.length + ' documents together with the same checkpoint ' + json(checkpoint) + ' that it was called with. RxDB would pull the same documents in an endless loop.',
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
export async function latestCheckpoint(ctx: TesterContext): Promise<any> {
    if (ctx.options.pull) {
        ctx.checkpoint = (await pullAll(ctx, ctx.checkpoint)).checkpoint;
    }
    return ctx.checkpoint;
}

export async function push(ctx: TesterContext, rows: any[]): Promise<any[]> {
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
 * Writes a state that must be accepted by the endpoint.
 */
export async function pushAccepted(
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

export async function insertNew(ctx: TesterContext): Promise<any> {
    const doc = newDocument(ctx);
    await pushAccepted(ctx, doc);
    return doc;
}

/**
 * Ensures that the pull handler returns the expected state
 * when pulling from a checkpoint that was created before the write.
 */
export async function expectPulled(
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
export async function expectUnchanged(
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

export function expectConflict(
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

export function checkDocumentFormat(ctx: TesterContext, documents: any[]) {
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
export function manyDocsSetup(ctx: TesterContext) {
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
export async function observeStream(
    ctx: TesterContext,
    action: () => Promise<any>,
    isDone: (event: any) => boolean
): Promise<any[]> {
    if (!ctx.stream) {
        const allEvents: any[] = [];
        ctx.stream = {
            subscription: ctx.options.pull!.stream$!.subscribe(event => allEvents.push(event)),
            events: allEvents
        };
        await promiseWait(ctx.options.streamWarmup ?? 200);
    }
    const stream = ctx.stream;
    const start = stream.events.length;
    await action();
    const endTime = Date.now() + (ctx.options.streamTimeout ?? 3000);
    while (!stream.events.slice(start).some(isDone) && Date.now() < endTime) {
        await promiseWait(20);
    }
    const events = stream.events.slice(start);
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

export function streamEventWith(ctx: TesterContext, id: string, isDeleted: boolean) {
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
export function wrongValueForType(type: any): any {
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
export function findWrongTypeField(ctx: TesterContext): { field: string; type: string; value: any; } | undefined {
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
export async function pushIsAccepted(ctx: TesterContext, doc: any): Promise<boolean> {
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
export function findOptionalField(ctx: TesterContext, doc: any): string | undefined {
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
export function comparable(ctx: TesterContext, doc: any): any {
    const ret = Object.assign({}, doc);
    ctx.ignoreFields.forEach(field => delete ret[field]);
    delete ret._attachments;
    return ret;
}

export function errorMessage(err: any): string {
    return err && err.message ? err.message : json(err);
}

/**
 * A server can have a limit for the number of rows in one push.
 * When a push with many rows throws, the rows are pushed one by one.
 */
export async function pushRowByRowOnError(
    rows: any[],
    handler: (rows: any[]) => Promise<any[]>
): Promise<any[]> {
    try {
        return await handler(rows);
    } catch (err: any) {
        if ((err && err.isCheckProblem) || rows.length < 2) {
            throw err;
        }
        const conflicts: any[] = [];
        for (const row of rows) {
            conflicts.push(...await handler([row]));
        }
        return conflicts;
    }
}

/**
 * Flags the test documents that were written during a check as deleted
 * because the replication protocol has no way to remove them completely.
 * When the push handler returns a conflict, because the server state
 * differs from the last written state, the delete is sent again
 * with the conflict as assumedMasterState.
 * Returns the ids of the documents that could not be deleted.
 */
export async function cleanup(ctx: TesterContext): Promise<string[]> {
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
    for (let attempt = 0; attempt < 2 && rows.length > 0; attempt++) {
        const conflicts: any[] = await pushRowByRowOnError(rows, chunk => ctx.options.push.handler(chunk));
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
 * Returns the meta data of the attachments of a document without the binary data.
 * A missing _attachments field is handled like a document without attachments.
 */
export function attachmentStubs(doc: any): Record<string, any> {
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
export function withoutAttachmentData(doc: any): any {
    if (!isPlainObject(doc) || !doc._attachments) {
        return doc;
    }
    return Object.assign({}, doc, { _attachments: attachmentStubs(doc) });
}
