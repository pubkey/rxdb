import type {
    PlainSimpleJsonObject,
    RxDocumentData,
    RxDocumentMeta,
    RxJsonSchema,
    RxPushContextRevision
} from './types/index.d.ts';
import { clone } from './plugins/utils/index.ts';

export function getSchemaWithoutPushContext<Doc>(schema: RxJsonSchema<RxDocumentData<Doc>>): RxJsonSchema<RxDocumentData<Doc>> {
    if (!schema.properties._meta?.properties?.pushContext) {
        return schema;
    }
    const documentSchema = clone(schema);
    delete documentSchema.properties._meta.properties?.pushContext;
    return documentSchema;
}

export function splitPushContext<Doc>(input: Doc, hasContextSchema: boolean): {
    document: Doc;
    pushContext?: PlainSimpleJsonObject;
} {
    if (hasContextSchema && Object.prototype.hasOwnProperty.call(input, 'pushContext')) {
        const { pushContext, ...document } = input as Doc & { pushContext?: PlainSimpleJsonObject; };
        return { document: document as Doc, pushContext: clone(pushContext) };
    }
    return { document: input };
}

export function snapshotWriteContext<Doc>(input: Doc, hasContextSchema: boolean): Doc {
    const data = input as Doc & { pushContext?: PlainSimpleJsonObject; };
    return hasContextSchema && data.pushContext !== undefined
        ? { ...data, pushContext: clone(data.pushContext) }
        : input;
}

export function movePushContextToMeta(
    input: { _meta?: RxDocumentMeta; },
    hasContextSchema: boolean
): void {
    const data = input as typeof input & { pushContext?: PlainSimpleJsonObject; };
    const pushContext = hasContextSchema ? data.pushContext : undefined;
    if (hasContextSchema) {
        delete data.pushContext;
    }
    if (pushContext !== undefined || data._meta?.pushContext) {
        data._meta = { lwt: 0, ...data._meta };
        setPushContextInMeta(data._meta, clone(pushContext));
    }
}

export function setPushContextInMeta(meta: RxDocumentMeta, data?: PlainSimpleJsonObject): void {
    if (data === undefined) {
        if (meta.pushContext) {
            meta.pushContext = false;
        }
    } else {
        meta.pushContext = { data, sourceRevision: { rev: '', lwt: 0 } };
    }
}

export function stampPushContextRevision(meta: RxDocumentMeta, rev: string): void {
    const pushContext = meta.pushContext;
    if (pushContext && !pushContext.sourceRevision.rev) {
        meta.pushContext = { data: pushContext.data, sourceRevision: { rev, lwt: meta.lwt } };
    }
}

export function isSamePushContextRevision(
    left: RxPushContextRevision,
    right?: RxPushContextRevision
): boolean {
    return !!right && left.rev === right.rev && left.lwt === right.lwt;
}
