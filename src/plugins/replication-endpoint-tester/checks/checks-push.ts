import type {
    Check
} from '../internal-types.ts';
import {
    RECOMMENDATIONS
} from '../recommendations.ts';
import {
    CONCURRENCY_RUNS,
    runLabel,
    fail,
    skip,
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
    expectPulled,
    expectUnchanged,
    expectConflict,
    findOptionalField,
    errorMessage
} from '../helpers.ts';
import {
    withoutAttachmentData
} from '../attachment-helpers.ts';

export const PUSH_CHECKS: Check[] = [
    {
        id: 'push-update',
        title: 'An update with the correct assumedMasterState is written',
        requires: [],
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
        requires: ['pull'],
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
        requires: [],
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
        requires: [],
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
        requires: [],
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
        requires: [],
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
        requires: [],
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
        requires: [],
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
        requires: [],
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
        requires: ['pull'],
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
        requires: [],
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
        requires: [],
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
        requires: [],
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
        requires: [],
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
        requires: [],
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
        requires: ['pull'],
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
            if (typeof pulled[field] !== 'undefined' && pulled[field] !== null) {
                throw fail(
                    'The field "' + field + '" was removed with an update but the pull handler still returned it with the value ' + json(pulled[field]) + '.',
                    RECOMMENDATIONS.removedField
                );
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
        id: 'push-update-unknown-document',
        title: 'An update of a document that does not exist on the server is written',
        requires: [],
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
                throw fail(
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
        requires: [],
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
        requires: [],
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
        requires: ['pull'],
        run: async (ctx) => {
            const checkpoint = await latestCheckpoint(ctx);
            const docs = new Array(50).fill(0).map(() => newDocument(ctx));
            let result: any[];
            try {
                result = await push(ctx, docs.map(newDocumentState => ({ newDocumentState })));
            } catch (err: any) {
                if (err && err.isCheckProblem) {
                    throw err;
                }
                throw skip('Not run because the push handler threw for a push with 50 documents. This is fine when the push.batchSize of the replication is below the limit of the server: ' + errorMessage(err));
            }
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
];
