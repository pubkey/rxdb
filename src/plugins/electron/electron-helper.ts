import { clone } from '../utils/index.ts';

export const IPC_RENDERER_KEY_PREFIX = 'rxdb-ipc-renderer-storage';
export const IPC_RENDERER_TO_MAIN = 'rxdb-renderer-to-main';

/**
 * The electron IPC cannot transfer Blob objects, so the attachment data
 * is sent as ArrayBuffer and converted back to a Blob on the other side.
 * These message parts carry Blob data:
 * - bulkWrite request: document._attachments[id].data
 * - bulkWrite response: error[].writeRow.document._attachments[id].data
 * - getAttachmentData response: msg.return
 */
function getAttachmentsOfMessage(msg: any): any[] {
    if (msg.method !== 'bulkWrite') {
        return [];
    }
    let rows: any[] = [];
    if (Array.isArray(msg.params) && Array.isArray(msg.params[0])) {
        rows = msg.params[0];
    } else if (msg.return && Array.isArray(msg.return.error)) {
        rows = msg.return.error.map((error: any) => error.writeRow);
    }
    const ret: any[] = [];
    rows.forEach(row => {
        if (row && row.document && row.document._attachments) {
            ret.push(...Object.values(row.document._attachments));
        }
    });
    return ret;
}

function isArrayBuffer(value: any): value is ArrayBuffer {
    return Object.prototype.toString.call(value) === '[object ArrayBuffer]';
}

/**
 * Returns the message itself when it contains no Blob,
 * so that these messages are sent without an async tick.
 */
export function blobsToArrayBuffersForIpc<T>(msg: T): T | Promise<T> {
    const anyMsg: any = msg;
    const returnsBlob = anyMsg.method === 'getAttachmentData' && anyMsg.return instanceof Blob;
    const hasBlob = returnsBlob || getAttachmentsOfMessage(anyMsg).some(attachment => attachment.data instanceof Blob);
    if (!hasBlob) {
        return msg;
    }
    return (async () => {
        const cloned: any = clone(anyMsg);
        await Promise.all(
            getAttachmentsOfMessage(cloned)
                .filter(attachment => attachment.data instanceof Blob)
                .map(async (attachment) => {
                    attachment.data = await attachment.data.arrayBuffer();
                })
        );
        if (returnsBlob) {
            cloned.return = await cloned.return.arrayBuffer();
        }
        return cloned;
    })();
}

export function arrayBuffersToBlobsFromIpc<T>(msg: T): T {
    const anyMsg: any = msg;
    getAttachmentsOfMessage(anyMsg).forEach(attachment => {
        if (isArrayBuffer(attachment.data)) {
            attachment.data = new Blob([attachment.data], { type: attachment.type || '' });
        }
    });
    if (anyMsg.method === 'getAttachmentData' && isArrayBuffer(anyMsg.return)) {
        anyMsg.return = new Blob([anyMsg.return]);
    }
    return msg;
}
