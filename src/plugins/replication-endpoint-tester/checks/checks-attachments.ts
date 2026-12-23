import type {
    Check
} from '../internal-types.ts';
import {
    RECOMMENDATIONS
} from '../recommendations.ts';
import {
    fail,
    newDocument,
    modified,
    deleted,
    idOf,
    findById,
    pullAll,
    latestCheckpoint,
    insertNew,
    expectPulled,
    expectUnchanged,
    expectConflict,
    observeStream,
    streamEventWith
} from '../helpers.ts';
import {
    withoutAttachmentData,
    createAttachment,
    withAttachments,
    pushWithAttachments,
    acceptWithAttachments,
    expectAttachmentData,
    insertAndPullAttachments
} from '../attachment-helpers.ts';

export const ATTACHMENT_CHECKS: Check[] = [
    {
        id: 'attachment-insert',
        title: 'An inserted attachment is returned by the pull handler with its data',
        requires: ['attachments', 'pull'],
        run: async (ctx) => {
            await insertAndPullAttachments(ctx, {
                'a.txt': await createAttachment(ctx, 'first attachment')
            });
        }
    },
    {
        id: 'attachment-multiple',
        title: 'Multiple attachments of one document are stored with their own type',
        requires: ['attachments', 'pull'],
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
        requires: ['attachments', 'pull'],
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
        requires: ['attachments', 'pull'],
        run: async (ctx) => {
            await insertAndPullAttachments(ctx, {
                'empty.txt': await createAttachment(ctx, '')
            });
        }
    },
    {
        id: 'attachment-keep-on-update',
        title: 'An unchanged attachment keeps its data when the document is updated',
        requires: ['attachments', 'pull'],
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
        requires: ['attachments', 'pull'],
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
        requires: ['attachments', 'pull'],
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
        requires: ['attachments', 'pull'],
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
        requires: ['attachments', 'pull'],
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
        requires: ['attachments', 'pull'],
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
        requires: ['attachments', 'pull'],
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
        requires: ['attachments'],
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
        requires: ['attachments'],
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
        requires: ['attachments', 'stream'],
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
];
