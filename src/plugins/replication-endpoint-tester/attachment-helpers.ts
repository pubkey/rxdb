import {
    blobToBase64String,
    deepEqual
} from '../utils/index.ts';
import type {
    TesterContext
} from './internal-types.ts';
import {
    RECOMMENDATIONS
} from './recommendations.ts';
import {
    fail,
    isNullish,
    isPlainObject,
    json,
    newDocument,
    latestCheckpoint,
    push,
    expectPulled
} from './helpers.ts';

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

export async function createAttachment(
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

export function withAttachments(doc: any, attachments: Record<string, any>): any {
    return Object.assign({}, doc, { _attachments: attachments });
}

/**
 * Pushes a document state like RxDB does it:
 * Only the attachments that have been added or changed contain the data.
 */
export function pushWithAttachments(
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

export async function acceptWithAttachments(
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
export async function expectAttachmentData(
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
export async function insertAndPullAttachments(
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
