import {
    deepEqual
} from '../../utils/index.ts';
import type {
    PullAllResult,
    Check
} from '../internal-types.ts';
import {
    RECOMMENDATIONS
} from '../recommendations.ts';
import {
    fail,
    isPlainObject,
    json,
    matches,
    newDocument,
    modified,
    deleted,
    idOf,
    findById,
    pullAll,
    latestCheckpoint,
    push,
    pushAccepted,
    insertNew,
    observeStream,
    streamEventWith,
    comparable
} from '../helpers.ts';

export const STREAM_CHECKS: Check[] = [
    {
        id: 'stream-emits-writes',
        title: 'Pull stream emits written documents',
        requires: ['stream'],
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
        requires: ['stream'],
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
        requires: ['stream'],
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
        requires: ['stream'],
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
        requires: ['stream', 'pull'],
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
        requires: ['stream'],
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
            });
        }
    },
];
