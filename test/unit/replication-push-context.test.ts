import assert from 'assert';
import { firstValueFrom } from 'rxjs';
import {
    addRxPlugin,
    createRevision,
    createRxDatabase,
    createRxSchema,
    defaultHashSha256,
    now,
    randomToken,
    toTypedRxJsonSchema
} from '../../plugins/core/index.mjs';
import type { ExtractDocumentTypeFromTypedRxJsonSchema, GraphQLSyncPushOptions, RxCollection, RxJsonSchema, RxPushContextOf, RxStoredPushContext } from '../../plugins/core/index.mjs';
import { RxDBAttachmentsPlugin } from '../../plugins/attachments/index.mjs';
import { getCRDTSchemaPart, RxDBcrdtPlugin } from '../../plugins/crdt/index.mjs';
import { RxDBDevModePlugin } from '../../plugins/dev-mode/index.mjs';
import { getRxStorageMemory } from '../../plugins/storage-memory/index.mjs';
import { replicateRxCollection } from '../../plugins/replication/index.mjs';
import { replicateGraphQL } from '../../plugins/replication-graphql/index.mjs';
import { wrappedValidateAjvStorage } from '../../plugins/validate-ajv/index.mjs';
import { RxDBUpdatePlugin } from '../../plugins/update/index.mjs';

type WireDocument = TestDocument & { deleted: boolean; };
type PushRow = { document: WireDocument; assumedMasterState?: WireDocument; pushContext?: RxStoredPushContext; };

const schema = toTypedRxJsonSchema({
    version: 0,
    primaryKey: 'id',
    type: 'object',
    properties: {
        id: { type: 'string', maxLength: 20 },
        value: { type: 'number' }
    },
    required: ['id', 'value'],
    pushContext: {
        type: 'object',
        properties: { priority: { type: 'string', enum: ['high', 'low'] } },
        additionalProperties: false
    }
} as const);
type TestDocument = ExtractDocumentTypeFromTypedRxJsonSchema<typeof schema>;

function deferred() {
    let resolve!: () => void;
    const promise = new Promise<void>(done => {
        resolve = done;
    });
    return { promise, resolve };
}

async function setup(
    respond: (rows: PushRow[], replicationIdentifier: string) => unknown | Promise<unknown>,
    { storage = getRxStorageMemory(), name = randomToken(10), collectionSchema = schema }: {
        storage?: ReturnType<typeof getRxStorageMemory>;
        name?: string;
        collectionSchema?: RxJsonSchema<TestDocument>;
    } = {}
) {
    const database = await createRxDatabase({
        name,
        storage: wrappedValidateAjvStorage({ storage }),
        multiInstance: false
    });
    const { items }: { items: RxCollection<TestDocument>; } = await database.addCollections({ items: { schema: collectionSchema } });
    const replicate = (
        replicationIdentifier: string = 'test',
        pushOptions?: Pick<GraphQLSyncPushOptions<TestDocument>, 'modifier'>
    ) => replicateGraphQL<TestDocument, unknown>({
        collection: items,
        replicationIdentifier,
        url: { http: 'http://localhost:1/graphql' },
        autoStart: false,
        deletedField: 'deleted',
        retryTime: 10,
        fetch: async (request) => {
            assert(request instanceof Request);
            const body = await request.json();
            const rows: PushRow[] = body.variables.rows;
            return new Response(JSON.stringify(await respond(rows, replicationIdentifier)), {
                headers: { 'Content-Type': 'application/json' }
            });
        },
        push: {
            ...pushOptions,
            queryBuilder(rows, pushContextForRow) {
                return {
                    query: 'mutation Push { push }',
                    variables: {
                        rows: rows.map(row => ({
                            document: row.newDocumentState,
                            assumedMasterState: row.assumedMasterState,
                            pushContext: pushContextForRow?.(row)
                        }))
                    }
                };
            }
        }
    });
    return { database, items, replicate };
}

describe('replication push context', () => {
    before(() => addRxPlugin(RxDBDevModePlugin));

    it('validates context per bulk row and keeps it out of the document data', async () => {
        const attempts: PushRow[] = [];
        const { database, items, replicate } = await setup(rows => {
            attempts.push(...rows);
            return { data: { push: [] } };
        });
        try {
            const draft = { id: 'one', value: 1, pushContext: { priority: 'high' } } as const;
            const result = await items.bulkInsert([
                draft,
                // @ts-expect-error The schema disallows this choice.
                { id: 'invalid', value: 1, pushContext: { priority: 'invalid' } },
                { id: 'two', value: 2 }
            ]);
            assert.deepStrictEqual(result.error.map(error => [error.documentId, error.status]), [['invalid', 422]]);
            assert.deepStrictEqual(result.success.map(doc => doc.toJSON()), [
                { id: 'one', value: 1 }, { id: 'two', value: 2 }
            ]);
            const stored = result.success[0].toJSON(true);
            assert.deepStrictEqual(stored._meta.pushContext, {
                data: draft.pushContext,
                sourceRevision: { rev: stored._rev, lwt: stored._meta.lwt }
            });
            assert.deepStrictEqual(draft.pushContext, { priority: 'high' });

            const replication = replicate();
            await replication.start();
            await replication.awaitInSync();
            assert.deepStrictEqual(attempts.map(row => [row.document.id, row.pushContext?.data]), [
                ['one', { priority: 'high' }], ['two', undefined]
            ]);
            assert(attempts.every(row => !('pushContext' in row.document)));
        } finally {
            await database.close();
        }
    });

    it('adds a push context schema without migrating existing documents', async () => {
        const { pushContext, ...withoutContext } = schema;
        const original = createRxSchema(schema, defaultHashSha256);
        assert(original.hasPushContext);
        assert.deepStrictEqual(
            original.jsonSchema.properties._meta.properties?.pushContext.anyOf?.[1].properties?.data,
            pushContext
        );
        assert.strictEqual(await original.hash, await createRxSchema(withoutContext, defaultHashSha256).hash);

        const options = { storage: getRxStorageMemory(), name: randomToken(10) };
        const attempts: PushRow[] = [];
        const respond = (rows: PushRow[]) => {
            attempts.push(...rows);
            return { data: { push: [] } };
        };
        const first = await setup(respond, { ...options, collectionSchema: withoutContext });
        try {
            await first.items.insert({ id: 'existing', value: 1 });
            const replication = first.replicate();
            await replication.start();
            await replication.awaitInSync();
        } finally {
            await first.database.close();
        }

        const second = await setup(respond, options);
        try {
            const existing = await second.items.findOne('existing').exec(true);
            assert.deepStrictEqual(existing.toJSON(), { id: 'existing', value: 1 });
            await existing.patch({ value: 2, pushContext: { priority: 'high' } });
            const replication = second.replicate();
            await replication.start();
            await replication.awaitInSync();
            assert.deepStrictEqual(attempts.map(row => [row.document.value, row.pushContext?.data]), [
                [1, undefined], [2, { priority: 'high' }]
            ]);
            assert.strictEqual(attempts[1].assumedMasterState?.value, 1);
        } finally {
            await second.database.close();
        }
    });

    it('uses inline context in modifier results and update inputs', async () => {
        addRxPlugin(RxDBUpdatePlugin);
        const attempts: PushRow[] = [];
        const { database, items, replicate } = await setup(rows => {
            attempts.push(...rows);
            return { data: { push: [] } };
        });
        try {
            const doc = await items.insert({ id: 'one', value: 1 });
            const replication = replicate();
            await replication.start();
            await replication.awaitInSync();

            const changed = await doc.modify(data => ({ ...data, value: 2, pushContext: { priority: 'high' } }));
            await replication.awaitInSync();
            await changed.incrementalUpdate({ $set: { value: 3 }, pushContext: { priority: 'low' } });
            await replication.awaitInSync();
            await items.findOne('one').incrementalModify(data => ({ ...data, value: 4, pushContext: { priority: 'high' } }));
            await replication.awaitInSync();
            await items.findOne('one').update({ $set: { value: 5 }, pushContext: { priority: 'low' } });
            await replication.awaitInSync();

            assert.deepStrictEqual(attempts.map(row => [row.document.value, row.pushContext?.data]), [
                [1, undefined],
                [2, { priority: 'high' }],
                [3, { priority: 'low' }],
                [4, { priority: 'high' }],
                [5, { priority: 'low' }]
            ]);
        } finally {
            await database.close();
        }
    });

    it('sends context on attachment writes without storing it on attachments', async () => {
        addRxPlugin(RxDBAttachmentsPlugin);
        const attempts: PushRow[] = [];
        const { database, items, replicate } = await setup(rows => {
            attempts.push(...rows);
            return { data: { push: [] } };
        }, { collectionSchema: { ...schema, attachments: {} } });
        try {
            const doc = await items.insert({ id: 'one', value: 1 });
            const replication = replicate();
            await replication.start();
            await replication.awaitInSync();
            const attachment = await doc.putAttachment({
                id: 'note',
                type: 'text/plain',
                data: new Blob(['note'], { type: 'text/plain' }),
                pushContext: { priority: 'high' }
            });
            await replication.awaitInSync();
            await attachment.remove({ pushContext: { priority: 'low' } });
            await replication.awaitInSync();

            assert.deepStrictEqual(attempts.map(row => row.pushContext?.data), [
                undefined, { priority: 'high' }, { priority: 'low' }
            ]);
            assert(!JSON.stringify(attempts[1].document).includes('pushContext'));
        } finally {
            await database.close();
        }
    });

    it('keeps the original context when CRDT writes use insert, upsert or remove', async () => {
        addRxPlugin(RxDBcrdtPlugin);
        const attempts: PushRow[] = [];
        const collectionSchema = {
            ...schema,
            crdt: { field: 'operations' },
            properties: { ...schema.properties, operations: getCRDTSchemaPart<TestDocument>() }
        };
        const { database, items, replicate } = await setup(rows => {
            attempts.push(...rows);
            return { data: { push: [] } };
        }, { collectionSchema });
        try {
            const insertContext: RxPushContextOf<TestDocument> = { priority: 'low' };
            const insert = items.bulkInsert([{ id: 'one', value: 1, pushContext: insertContext }]);
            insertContext.priority = 'high';
            assert.deepStrictEqual((await insert).error, []);
            const replication = replicate();
            await replication.start();
            await replication.awaitInSync();
            const pushContext: RxPushContextOf<TestDocument> = { priority: 'high' };
            const update = items.insertCRDT({ ifMatch: { $set: { id: 'one', value: 2 } }, pushContext });
            pushContext.priority = 'low';
            await update;
            await replication.awaitInSync();

            const upserted = await items.bulkUpsert([{ id: 'one', value: 3, pushContext: { priority: 'low' } }]);
            assert.deepStrictEqual(upserted.error, []);
            await replication.awaitInSync();
            const removed = await items.bulkRemove([{ id: 'one', pushContext: { priority: 'high' } }]);
            assert.strictEqual(removed.success.length, 1);
            await replication.awaitInSync();

            assert.deepStrictEqual(attempts.map(row => [row.document.value, row.document.deleted, row.pushContext?.data]), [
                [1, false, { priority: 'low' }],
                [2, false, { priority: 'high' }],
                [3, false, { priority: 'low' }],
                [3, true, { priority: 'high' }]
            ]);
            assert(attempts.every(row => !JSON.stringify(row.document).includes('pushContext')));
        } finally {
            await database.close();
        }
    });

    it('retries the original snapshot while a newer local write is waiting', async () => {
        const entered = deferred();
        const release = deferred();
        const attempts: PushRow[] = [];
        let failures = 0;
        const { database, items, replicate } = await setup(async rows => {
            attempts.push(...rows);
            if (rows[0].document.value === 2) {
                failures++;
                if (failures === 1) {
                    entered.resolve();
                    await release.promise;
                    throw new TypeError('Network connection lost');
                }
                if (failures === 2) {
                    return { errors: [{ message: 'Temporary push deferral' }] };
                }
            }
            return { data: { push: [] } };
        });
        try {
            const original = await items.insert({ id: 'one', value: 1 });
            const replication = replicate();
            await replication.start();
            await replication.awaitInSync();
            const pushContext: RxPushContextOf<TestDocument> = { priority: 'high' };
            const update = original.incrementalPatch({ value: 2, pushContext });
            pushContext.priority = 'low';
            const updated = await update;
            await entered.promise;
            await updated.incrementalPatch({ value: 3 });
            release.resolve();
            await replication.awaitInSync();

            assert.deepStrictEqual(attempts.map(row => [row.document.value, row.pushContext?.data]), [
                [1, undefined],
                [2, { priority: 'high' }],
                [2, { priority: 'high' }],
                [2, { priority: 'high' }],
                [3, undefined]
            ]);
            assert.deepStrictEqual(attempts[1], attempts[2]);
            assert.deepStrictEqual(attempts[1], attempts[3]);
        } finally {
            release.resolve();
            await database.close();
        }
    });

    it('keeps pushContext for a conflicting row even when the resolved state equals the master', async () => {
        const attempts: PushRow[][] = [];
        const { database, items, replicate } = await setup(rows => {
            attempts.push(rows);
            const conflicts = attempts.length === 1 ? [{ id: 'b', value: 9, deleted: false }] : [];
            return { data: { push: conflicts } };
        });
        try {
            await items.insert({ id: 'b', value: 1 });
            await items.bulkUpsert([
                { id: 'a', value: 2, pushContext: { priority: 'low' } },
                { id: 'b', value: 2, pushContext: { priority: 'high' } }
            ]);
            const replication = replicate();
            await replication.start();
            await replication.awaitInSync();

            assert.strictEqual(attempts.length, 2);
            const first = new Map(attempts[0].map(row => [row.document.id, row.pushContext]));
            assert.deepStrictEqual(first.get('a')?.data, { priority: 'low' });
            assert.deepStrictEqual(first.get('b')?.data, { priority: 'high' });
            assert.deepStrictEqual(attempts[1], [{
                document: { id: 'b', value: 9, deleted: false },
                assumedMasterState: { id: 'b', value: 9, deleted: false },
                pushContext: first.get('b')
            }]);
        } finally {
            await database.close();
        }
    });

    it('pushes pushContext alone to each replication of a collection that declares it', async () => {
        const attempts: PushRow[] = [];
        const { database, items, replicate } = await setup(rows => {
            attempts.push(...rows);
            return { data: { push: [] } };
        });
        try {
            const document = await items.insert({ id: 'one', value: 1 });
            const first = replicate('first');
            const second = replicate('second');
            await first.start();
            await second.start();
            await Promise.all([first.awaitInSync(), second.awaitInSync()]);
            attempts.length = 0;
            await document.incrementalPatch({ pushContext: { priority: 'high' } });
            await Promise.all([first.awaitInSync(), second.awaitInSync()]);

            assert.deepStrictEqual(attempts.map(row => row.pushContext?.data), [
                { priority: 'high' }, { priority: 'high' }
            ]);
            assert.deepStrictEqual(attempts[0].pushContext, attempts[1].pushContext);
        } finally {
            await database.close();
        }
    });

    it('does not store or send pushContext if the collection schema omits it', async () => {
        const withoutContext: RxJsonSchema<TestDocument> = { ...schema };
        delete withoutContext.pushContext;
        const attempts: PushRow[] = [];
        const { database, items, replicate } = await setup(rows => {
            attempts.push(...rows);
            return { data: { push: [] } };
        }, { collectionSchema: withoutContext });
        try {
            await items.insert({ id: 'one', value: 1 });
            const replication = replicate();
            await replication.start();
            await replication.awaitInSync();
            const removed = await items.bulkRemove([{ id: 'one', pushContext: { priority: 'high' } }]);
            await replication.awaitInSync();

            assert.strictEqual(removed.success[0].toJSON(true)._meta.pushContext, undefined);
            assert.deepStrictEqual(attempts.map(row => [row.document.deleted, row.pushContext]), [
                [false, undefined], [true, undefined]
            ]);
        } finally {
            await database.close();
        }
    });

    it('keeps the normal checkpoint in a pull-only replication of a collection with pushContext', async () => {
        const attempts: PushRow[] = [];
        const { database, items, replicate } = await setup(rows => {
            attempts.push(...rows);
            return { data: { push: [] } };
        });
        try {
            const document = await items.insert({ id: 'one', value: 1, pushContext: { priority: 'high' } });
            const pullOnly = replicateRxCollection({
                collection: items,
                replicationIdentifier: 'pull-only',
                autoStart: false,
                pull: {
                    handler() {
                        return Promise.resolve({ documents: [], checkpoint: undefined });
                    }
                }
            });
            await pullOnly.start();
            await pullOnly.awaitInSync();
            const meta = await pullOnly.metaInstance?.findDocumentsById(['up|1', 'one|0'], false);
            assert.deepStrictEqual(meta?.map(row => row.id), ['up|1']);

            const push = replicate();
            await push.start();
            await push.awaitInSync();
            assert.deepStrictEqual(attempts[0]?.pushContext, document.toJSON(true)._meta.pushContext);
        } finally {
            await database.close();
        }
    });

    it('keeps confirmations independent when another replication resolves a conflict', async () => {
        const firstAttempts: PushRow[] = [];
        const secondAttempts: PushRow[] = [];
        const { database, items, replicate } = await setup((rows, replicationIdentifier) => {
            if (replicationIdentifier === 'first') {
                firstAttempts.push(...rows);
                return { data: { push: [] } };
            }
            secondAttempts.push(...rows);
            const conflicts = secondAttempts.length === 1 ? [{ id: 'one', value: 9, deleted: false }] : [];
            return { data: { push: conflicts } };
        });
        try {
            await items.insert({ id: 'one', value: 1, pushContext: { priority: 'high' } });
            const first = replicate('first');
            await first.start();
            await first.awaitInSync();
            const second = replicate('second');
            await second.start();
            await second.awaitInSync();
            await first.awaitInSync();

            assert.deepStrictEqual(firstAttempts.map(row => [row.document.value, row.pushContext?.data]), [
                [1, { priority: 'high' }], [9, undefined]
            ]);
            assert.deepStrictEqual(secondAttempts.map(row => [row.document.value, row.pushContext?.data]), [
                [1, { priority: 'high' }], [9, { priority: 'high' }]
            ]);
            assert.deepStrictEqual(secondAttempts[1].pushContext, firstAttempts[0].pushContext);
        } finally {
            await database.close();
        }
    });

    it('continues sending the same pushContext after pausing a failed push', async () => {
        const entered = deferred();
        const release = deferred();
        const attempts: PushRow[] = [];
        const { database, items, replicate } = await setup(async rows => {
            attempts.push(...rows);
            if (attempts.length === 1) {
                entered.resolve();
                await release.promise;
                return { errors: [{ message: 'Temporary push deferral' }] };
            }
            return { data: { push: [] } };
        });
        try {
            await items.insert({ id: 'one', value: 1, pushContext: { priority: 'high' } });
            const replication = replicate();
            await replication.start();
            await entered.promise;
            await replication.pause();
            release.resolve();
            await replication.awaitInSync();
            assert.strictEqual(attempts.length, 1);

            await replication.start();
            await replication.awaitInSync();
            assert.strictEqual(attempts.length, 2);
            assert.deepStrictEqual(attempts[1], attempts[0]);
            assert.deepStrictEqual(attempts[1].pushContext?.data, { priority: 'high' });
        } finally {
            release.resolve();
            await database.close();
        }
    });

    it('replays unacknowledged pushContext after restarting replication', async () => {
        const attempted = deferred();
        const attempts: PushRow[] = [];
        let accept = false;
        const { database, items, replicate } = await setup(rows => {
            attempts.push(...rows);
            if (!accept) {
                attempted.resolve();
                return { errors: [{ message: 'Temporary push deferral' }] };
            }
            return { data: { push: [] } };
        });
        try {
            await items.insert({ id: 'one', value: 1, pushContext: { priority: 'high' } });
            const first = replicate();
            await first.start();
            await attempted.promise;
            await first.cancel();

            accept = true;
            const second = replicate();
            await second.start();
            await second.awaitInSync();
            assert.deepStrictEqual(attempts.at(-1), attempts[0]);
            assert.deepStrictEqual(attempts[0].pushContext?.data, { priority: 'high' });

            const acceptedCount = attempts.length;
            await second.cancel();
            const third = replicate();
            await third.start();
            await third.awaitInSync();
            assert.strictEqual(attempts.length, acceptedCount);
        } finally {
            await database.close();
        }
    });

    it('replays filtered context and skips accepted context when reopening without the push checkpoint', async () => {
        const storage = getRxStorageMemory();
        const createStorageInstance = storage.createStorageInstance.bind(storage);
        let dropCheckpoint = true;
        let droppedCheckpoint = false;
        let rereadDocument = false;
        storage.createStorageInstance = async params => {
            const instance = await createStorageInstance(params);
            if ('isCheckpoint' in params.schema.properties) {
                const write = instance.bulkWrite.bind(instance);
                instance.bulkWrite = (rows, context) => {
                    if (dropCheckpoint && rows.some(({ document }) => 'isCheckpoint' in document && document.isCheckpoint === '1')) {
                        droppedCheckpoint = true;
                        return Promise.resolve({ error: [] });
                    }
                    return write(rows, context);
                };
            }
            if (params.collectionName === 'items') {
                const query = instance.query.bind(instance);
                instance.query = async prepared => {
                    const result = await query(prepared);
                    rereadDocument ||= !dropCheckpoint && '_meta.lwt' in prepared.query.selector &&
                        result.documents.some(doc => 'id' in doc && doc.id === 'one');
                    return result;
                };
            }
            return instance;
        };

        const attempts: PushRow[] = [];
        const respond = (rows: PushRow[]) => {
            attempts.push(...rows);
            return { data: { push: [] } };
        };
        const options = { storage, name: randomToken(10) };
        const first = await setup(respond, options);
        try {
            await first.items.bulkInsert([
                { id: 'one', value: 1, pushContext: { priority: 'high' } },
                { id: 'two', value: 2, pushContext: { priority: 'low' } }
            ]);
            const replication = first.replicate('test', { modifier: doc => doc.id === 'two' ? null : doc });
            await replication.start();
            await replication.awaitInSync();
            assert(droppedCheckpoint);
            assert.deepStrictEqual(attempts.map(row => row.pushContext?.data), [{ priority: 'high' }]);
        } finally {
            await first.database.close();
        }

        dropCheckpoint = false;
        const second = await setup(respond, options);
        try {
            const replication = second.replicate();
            await replication.start();
            await replication.awaitInSync();
            assert(rereadDocument);
            assert.deepStrictEqual(attempts.map(row => [row.document.id, row.pushContext?.data]), [
                ['one', { priority: 'high' }], ['two', { priority: 'low' }]
            ]);
        } finally {
            await second.database.close();
        }
    });

    it('saves the acknowledgement when another writer has updated the replication state', async () => {
        const storage = getRxStorageMemory();
        const createStorageInstance = storage.createStorageInstance.bind(storage);
        let racedWrite = false;
        let dropCheckpoint = false;
        storage.createStorageInstance = async params => {
            const instance = await createStorageInstance(params);
            if ('isCheckpoint' in params.schema.properties) {
                const write = instance.bulkWrite.bind(instance);
                instance.bulkWrite = async (rows, context) => {
                    if (dropCheckpoint && rows.some(({ document }) => 'isCheckpoint' in document && document.isCheckpoint === '1')) {
                        return { error: [] };
                    }
                    const row = rows.find(({ document }) => document._meta.acknowledgedPushContextRevision);
                    if (!racedWrite && row?.previous) {
                        const previous = row.previous;
                        const concurrent = await write([{
                            previous,
                            document: {
                                ...previous,
                                docData: { id: 'one', value: 9, _deleted: false },
                                _rev: createRevision('concurrent', previous),
                                _meta: { ...previous._meta, lwt: now() }
                            }
                        }], context);
                        assert.deepStrictEqual(concurrent.error, []);
                        const result = await write(rows, context);
                        assert.strictEqual(result.error[0]?.status, 409);
                        racedWrite = true;
                        return result;
                    }
                    return write(rows, context);
                };
            }
            return instance;
        };

        const attempts: PushRow[] = [];
        const { database, items, replicate } = await setup(rows => {
            attempts.push(...rows);
            return { data: { push: [] } };
        }, { storage });
        try {
            const initial = await items.insert({ id: 'one', value: 1 });
            const replication = replicate();
            await replication.start();
            await replication.awaitInSync();

            dropCheckpoint = true;
            await initial.incrementalPatch({ value: 2, pushContext: { priority: 'high' } });
            await replication.awaitInSync();
            assert(racedWrite);
            assert.deepStrictEqual(attempts.at(-1)?.pushContext?.data, { priority: 'high' });
            await replication.cancel();

            attempts.length = 0;
            dropCheckpoint = false;
            const resumed = replicate();
            await resumed.start();
            await resumed.awaitInSync();
            assert.deepStrictEqual(attempts, [{
                assumedMasterState: { id: 'one', value: 9, deleted: false },
                document: { id: 'one', value: 2, deleted: false }
            }]);
        } finally {
            await database.close();
        }
    });

    it('retries a context when saving its acknowledgement fails', async () => {
        const storage = getRxStorageMemory();
        const createStorageInstance = storage.createStorageInstance.bind(storage);
        const writeFailure = new Error('Temporary replication storage failure');
        let failAcknowledgement = true;
        storage.createStorageInstance = async params => {
            const instance = await createStorageInstance(params);
            if ('isCheckpoint' in params.schema.properties) {
                const write = instance.bulkWrite.bind(instance);
                instance.bulkWrite = (rows, context) => {
                    if (failAcknowledgement && rows.some(({ document }) => document._meta.acknowledgedPushContextRevision)) {
                        failAcknowledgement = false;
                        return Promise.reject(writeFailure);
                    }
                    return write(rows, context);
                };
            }
            return instance;
        };

        const attempts: PushRow[] = [];
        const { database, items, replicate } = await setup(rows => {
            attempts.push(...rows);
            return { data: { push: [] } };
        }, { storage });
        try {
            const replication = replicate();
            await replication.start();
            await replication.awaitInSync();
            const failure = firstValueFrom(replication.error$);
            await items.insert({ id: 'one', value: 1, pushContext: { priority: 'high' } });
            assert.strictEqual(await failure, writeFailure);
            await items.insert({ id: 'two', value: 2 });
            await replication.awaitInSync();
            const contextAttempts = attempts.filter(row => row.document.id === 'one');
            assert.strictEqual(contextAttempts.length, 2);
            assert.deepStrictEqual(contextAttempts[1], contextAttempts[0]);
            assert.deepStrictEqual(contextAttempts[1].pushContext?.data, { priority: 'high' });
            assert.strictEqual(attempts.filter(row => row.document.id === 'two').length, 1);
            await replication.cancel();

            attempts.length = 0;
            const resumed = replicate();
            await resumed.start();
            await resumed.awaitInSync();
            assert.deepStrictEqual(attempts, []);
        } finally {
            await database.close();
        }
    });

    it('sends a new context when cleanup allows a recreated document to reuse the revision', async () => {
        const attempts: PushRow[] = [];
        const { database, items, replicate } = await setup(rows => {
            attempts.push(...rows);
            return { data: { push: [] } };
        });
        try {
            const first = await items.incrementalUpsert({ id: 'one', value: 1, pushContext: { priority: 'high' } });
            const replication = replicate();
            await replication.start();
            await replication.awaitInSync();
            await first.incrementalRemove();
            await replication.awaitInSync();
            assert(await items.storageInstance.cleanup(0));

            const recreated = await items.insert({ id: 'one', value: 1, pushContext: { priority: 'low' } });
            await replication.awaitInSync();
            assert.strictEqual(first.revision, recreated.revision);
            assert.notStrictEqual(attempts[0].pushContext?.sourceRevision.lwt, attempts[2].pushContext?.sourceRevision.lwt);
            assert.deepStrictEqual(attempts.map(row => [row.document.value, row.document.deleted, row.pushContext?.data]), [
                [1, false, { priority: 'high' }],
                [1, true, undefined],
                [1, false, { priority: 'low' }]
            ]);
        } finally {
            await database.close();
        }
    });

    it('uses the last local write when RxDB coalesces revisions', async () => {
        const writing = deferred();
        const release = deferred();
        const attempts: PushRow[] = [];
        const { database, items, replicate } = await setup(rows => {
            attempts.push(...rows);
            return { data: { push: [] } };
        });
        try {
            const original = await items.insert({ id: 'one', value: 1 });
            const first = original.incrementalModify(async data => {
                writing.resolve();
                await release.promise;
                return data;
            });
            await writing.promise;
            const annotated = original.incrementalPatch({ value: 2, pushContext: { priority: 'high' } });
            const plain = original.incrementalPatch({ value: 3 });
            release.resolve();
            await Promise.all([first, annotated, plain]);
            const replication = replicate();
            await replication.start();
            await replication.awaitInSync();

            assert.deepStrictEqual(attempts, [{ document: { id: 'one', value: 3, deleted: false } }]);
        } finally {
            release.resolve();
            await database.close();
        }
    });

    it('matches pushContext to the original bulk-remove inputs despite missing rows', async () => {
        const attempts: PushRow[] = [];
        const { database, items, replicate } = await setup(rows => {
            attempts.push(...rows);
            return { data: { push: [] } };
        });
        try {
            await items.bulkInsert([{ id: 'a', value: 1 }, { id: 'b', value: 2 }]);
            const replication = replicate();
            await replication.start();
            await replication.awaitInSync();
            attempts.length = 0;
            await items.bulkRemove([
                { id: 'b', pushContext: { priority: 'high' } },
                'missing',
                { id: 'a', pushContext: { priority: 'low' } }
            ]);
            await replication.awaitInSync();

            assert.strictEqual(attempts.length, 2);
            assert(attempts.every(row => row.document.deleted));
            const [a, b] = attempts.sort((left, right) => left.document.id.localeCompare(right.document.id));
            assert.deepStrictEqual(a.pushContext?.data, { priority: 'low' });
            assert.deepStrictEqual(b.pushContext?.data, { priority: 'high' });
        } finally {
            await database.close();
        }
    });
});
