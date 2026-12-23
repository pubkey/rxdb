import type {
    Check
} from '../internal-types.ts';
import {
    RECOMMENDATIONS
} from '../recommendations.ts';
import {
    fail,
    isNullish,
    json,
    matches,
    newDocument,
    modified,
    idOf,
    pullOnce,
    pullAll,
    latestCheckpoint,
    insertNew,
    expectPulled,
    checkDocumentFormat
} from '../helpers.ts';
import {
    withoutAttachmentData
} from '../attachment-helpers.ts';

export const BASIC_CHECKS: Check[] = [
    {
        id: 'test-documents-match-schema',
        title: 'Test documents of createDocument() and modifyDocument() match the schema and have unique primary keys',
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
            const otherDoc = newDocument(ctx);
            if (typeof idOf(ctx, doc) !== 'string' || idOf(ctx, doc) === idOf(ctx, otherDoc)) {
                throw fail(
                    'Two calls of createDocument() returned the documents ' + json(doc) + ' and ' + json(otherDoc) + ' which do not have two different primary keys.',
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
            if (atEnd.documents.length >= ctx.batchSize) {
                throw fail(
                    'The pull handler returned a full batch of ' + atEnd.documents.length + ' documents for the latest checkpoint ' + json(ctx.checkpoint) + '. RxDB pulls again after a full batch, so pulling never reaches the end of the data. Sending documents again is allowed, but only in a batch that is not full.',
                    RECOMMENDATIONS.duplicateDocuments
                );
            }
        }
    },
    {
        id: 'push-response-format',
        title: 'Push handler returns an empty array for a new document',
        requires: [],
        run: async (ctx) => {
            await insertNew(ctx);
        }
    },
    {
        id: 'push-insert',
        title: 'An inserted document is returned by the pull handler',
        requires: ['pull'],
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
        requires: ['pull'],
        run: async (ctx) => {
            const checkpoint = await latestCheckpoint(ctx);
            const doc = await insertNew(ctx);
            const pulled = await expectPulled(ctx, checkpoint, doc, 'insert');
            if (!matches(pulled, doc, ctx.ignoreFields)) {
                throw fail(
                    'The document ' + json(doc) + ' was written with the push handler but the pull handler returned ' + json(pulled) + '. RxDB writes the pulled state to the client again, so the clients would store a different document than the one that was written.',
                    RECOMMENDATIONS.roundtrip
                );
            }
        }
    },
];
