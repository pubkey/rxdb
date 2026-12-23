import {
    deepEqual
} from '../../utils/index.ts';
import type {
    Check
} from '../internal-types.ts';
import {
    RECOMMENDATIONS
} from '../recommendations.ts';
import {
    fail,
    skip,
    isNullish,
    isPlainObject,
    json,
    matches,
    newDocument,
    modified,
    deleted,
    idOf,
    findById,
    pullOnce,
    pullAll,
    latestCheckpoint,
    push,
    pushAccepted,
    insertNew,
    manyDocsSetup,
    comparable,
    pushRowByRowOnError
} from '../helpers.ts';

export const PULL_CHECKS: Check[] = [
    {
        id: 'pull-same-push-one-by-one',
        title: 'Two documents of one push are both pulled with a batchSize of 1',
        requires: ['pull'],
        run: async (ctx) => {
            const checkpoint = await latestCheckpoint(ctx);
            const docs = [newDocument(ctx), newDocument(ctx)];
            const result = await push(ctx, docs.map(newDocumentState => ({ newDocumentState })));
            if (result.length > 0) {
                throw fail(
                    'The push handler reported the conflicts ' + json(result) + ' for the insert of 2 new documents.',
                    RECOMMENDATIONS.insertRejected
                );
            }
            const pulled = await pullAll(ctx, checkpoint, 1);
            const missing = docs
                .map(doc => idOf(ctx, doc))
                .filter(id => !findById(ctx, pulled.documents, id));
            if (missing.length > 0) {
                throw fail(
                    '2 documents have been written with one push. When pulling with a batchSize of 1, the documents ' + json(missing) + ' were never returned.',
                    RECOMMENDATIONS.skippedDocuments
                );
            }
        }
    },
    {
        id: 'pull-writes-during-iteration',
        title: 'Writes that happen between two pulls are not skipped',
        requires: ['pull'],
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
            const checkpoint = await latestCheckpoint(ctx);
            await insertNew(ctx);
            const result = await pullOnce(ctx, checkpoint, ctx.batchSize);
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
                    throw fail(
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
            const setup = await manyDocsSetup(ctx);
            const pulledIds = setup.pulled.documents.map(doc => idOf(ctx, doc));
            const missing = setup.ids.filter(id => !pulledIds.includes(id));
            if (missing.length > 0) {
                throw fail(
                    '5 documents have been written with one push. When pulling them with a batchSize of 2, the documents ' + json(missing) + ' were never returned.',
                    RECOMMENDATIONS.skippedDocuments
                );
            }
        }
    },
    {
        id: 'pull-batch-size',
        title: 'Pull handler returns full batches for a batchSize of 2',
        requires: ['pull'],
        run: async (ctx) => {
            const batchSizes = (await manyDocsSetup(ctx)).pulled.batchSizes;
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
        requires: ['pull'],
        run: async (ctx) => {
            if (ctx.batchSize > 1000) {
                throw skip('Not run because the batchSize ' + ctx.batchSize + ' is larger than 1000.');
            }
            const checkpoint = await latestCheckpoint(ctx);
            const docs = new Array(ctx.batchSize + 1).fill(0).map(() => newDocument(ctx));
            for (let i = 0; i < docs.length; i += 50) {
                const rows = docs.slice(i, i + 50).map(newDocumentState => ({ newDocumentState }));
                const result = await pushRowByRowOnError(rows, chunk => push(ctx, chunk));
                if (result.length > 0) {
                    throw fail(
                        'The push handler reported the conflicts ' + json(result) + ' for the insert of new documents.',
                        RECOMMENDATIONS.insertRejected
                    );
                }
            }
            const pulled = await pullAll(ctx, checkpoint, ctx.batchSize);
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
        requires: ['pull'],
        run: async (ctx) => {
            const checkpoint = await latestCheckpoint(ctx);
            const docs = new Array(6).fill(0).map(() => newDocument(ctx));
            const inserted = await push(ctx, docs.map(newDocumentState => ({ newDocumentState })));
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
        }
    },
];
