import type {
    BulkWriteRow,
    RxError,
    RxTypeError
} from '../../types/index.d.ts';
import { errorToPlainJson, setOwnProperty } from '../../plugins/utils/index.ts';
import type {
    MessageFromRemote,
    MessageToRemote
} from './storage-remote-types.ts';

export function createErrorAnswer(
    msg: MessageToRemote,
    error: Error | TypeError | RxError | RxTypeError
): MessageFromRemote {
    return {
        connectionId: msg.connectionId,
        answerTo: msg.requestId,
        method: msg.method,
        error: errorToPlainJson(error)
    };
}

export function createAnswer(
    msg: MessageToRemote,
    ret: any
): MessageFromRemote {
    return {
        connectionId: msg.connectionId,
        answerTo: msg.requestId,
        method: msg.method,
        return: ret
    };
}

export function getAttachmentDigests(row: BulkWriteRow<any>): { [attachmentId: string]: string; } {
    const ret: { [attachmentId: string]: string; } = {};
    Object.entries(row.document._attachments || {}).forEach(([attachmentId, attachment]) => {
        setOwnProperty(ret, attachmentId, (attachment as any).digest);
    });
    return ret;
}
