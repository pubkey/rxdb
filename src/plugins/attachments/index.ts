import {
    distinctUntilChanged,
    map
} from 'rxjs';

import {
    blobToBase64String,
    blobToString,
    createBlobFromBase64,
    deepEqual,
    clone,
    flatClone,
    hasOwnProperty,
    setOwnProperty
} from '../../plugins/utils/index.ts';
import type {
    RxDocument,
    RxPlugin,
    RxDocumentWriteData,
    RxAttachmentData,
    RxDocumentData,
    RxAttachmentCreator,
    RxAttachmentWriteData,
    RxCollection,
    RxAttachmentCreatorBase64,
    RxRemoveOptions,
    RxPushContextOf,
    RxWriteInput
} from '../../types/index.d.ts';
import {
    assignMethodsToAttachment,
    ensureSchemaSupportsAttachments
} from './attachments-utils.ts';
import { isWriteAllowed } from '../../rx-collection-helper.ts';



/**
 * an RxAttachment is basically just the attachment-stub
 * wrapped so that you can access the attachment-data
 */
export class RxAttachment {
    public doc: RxDocument;
    public id: string;
    public type: string;
    public length: number;
    public digest: string;
    constructor({
        doc,
        id,
        type,
        length,
        digest
    }: any) {
        this.doc = doc;
        this.id = id;
        this.type = type;
        this.length = length;
        this.digest = digest;

        assignMethodsToAttachment(this);
    }

    remove(options?: RxRemoveOptions): Promise<void> {
        isWriteAllowed(this.doc.collection);
        const pushContext = this.doc.collection.schema.hasPushContext ? clone(options?.pushContext) : undefined;
        return this.doc.collection.incrementalWriteQueue.addWrite(
            this.doc._data,
            docWriteData => {
                delete docWriteData._attachments[this.id];
                return pushContext === undefined ? docWriteData : { ...docWriteData, pushContext };
            }
        ).then(() => { });
    }

    /**
     * returns the data for the attachment
     */
    async getData(): Promise<Blob> {
        const blob = await this.doc.collection.storageInstance.getAttachmentData(
            this.doc.primary,
            this.id,
            this.digest
        );
        // Some storage layers return blobs without the original MIME type.
        // Ensure the returned Blob has the attachment's MIME type.
        if (blob && blob.type !== this.type) {
            return blob.slice(0, blob.size, this.type);
        }
        return blob;
    }

    async getStringData(): Promise<string> {
        const data = await this.getData();
        const asString = await blobToString(data);
        return asString;
    }

    async getDataBase64(): Promise<string> {
        const blob = await this.getData();
        return blobToBase64String(blob);
    }
}

export function fromStorageInstanceResult<RxDocType>(
    id: string,
    attachmentData: RxAttachmentData,
    rxDocument: RxDocument<RxDocType>
) {
    return new RxAttachment({
        doc: rxDocument,
        id,
        type: attachmentData.type,
        length: attachmentData.length,
        digest: attachmentData.digest
    });
}

async function _putAttachmentsImpl<RxDocType>(
    doc: RxDocument<RxDocType>,
    attachments: RxWriteInput<RxAttachmentCreator, RxDocType>[]
): Promise<RxAttachment[]> {
    ensureSchemaSupportsAttachments(doc);
    isWriteAllowed(doc.collection);

    if (attachments.length === 0) {
        return [];
    }

    const pushContext = doc.collection.schema.hasPushContext ? clone(attachments.at(-1)?.pushContext) : undefined;
    const prepared = await Promise.all(
        attachments.map(async (att) => ({
            id: att.id,
            type: att.type,
            data: att.data,
            digest: await doc.collection.database.hashFunction(att.data)
        }))
    );

    const writeResult = await doc.collection.incrementalWriteQueue.addWrite(
        doc._data,
        (docWriteData: RxDocumentWriteData<RxDocType>) => {
            docWriteData = flatClone(docWriteData);
            docWriteData._attachments = flatClone(docWriteData._attachments);
            for (const att of prepared) {
                setOwnProperty(docWriteData._attachments, att.id, {
                    length: att.data.size,
                    type: att.type,
                    data: att.data,
                    digest: att.digest
                });
            }
            return pushContext === undefined ? docWriteData : { ...docWriteData, pushContext };
        }
    );

    const newDocument = doc.collection._docCache.getCachedRxDocument(writeResult);
    /**
     * The write result is the document state after the whole batch of incremental writes.
     * A later write of the same batch can have removed the attachment,
     * so the written attachment data is used when the result does not contain it.
     */
    return prepared.map((att) => fromStorageInstanceResult(
        att.id,
        writeResult._attachments[att.id] || {
            length: att.data.size,
            type: att.type,
            digest: att.digest
        },
        newDocument
    ));
}

export async function putAttachment<RxDocType>(
    this: RxDocument<RxDocType>,
    attachmentData: RxWriteInput<RxAttachmentCreator, RxDocType>
): Promise<RxAttachment> {
    const results = await _putAttachmentsImpl(this, [attachmentData]);
    return results[0];
}

export async function putAttachmentBase64<RxDocType>(
    this: RxDocument<RxDocType>,
    attachmentData: RxWriteInput<RxAttachmentCreatorBase64, RxDocType>
) {
    ensureSchemaSupportsAttachments(this);
    const pushContext = clone<RxPushContextOf<RxDocType> | undefined>(attachmentData.pushContext);
    const blob = await createBlobFromBase64(attachmentData.data, attachmentData.type);
    return this.putAttachment({
        id: attachmentData.id,
        type: attachmentData.type,
        data: blob,
        pushContext
    });
}

/**
 * Write multiple attachments in a single atomic operation.
 */
export function putAttachments<RxDocType>(
    this: RxDocument<RxDocType>,
    attachments: RxWriteInput<RxAttachmentCreator, RxDocType>[]
): Promise<RxAttachment[]> {
    return _putAttachmentsImpl(this, attachments);
}

/**
 * get an attachment of the document by its id
 */
export function getAttachment(
    this: RxDocument,
    id: string
): RxAttachment | null {
    ensureSchemaSupportsAttachments(this);
    const docData: any = this._data;
    /**
     * Only own properties are attachments,
     * an id like 'toString' must not resolve to a member of Object.prototype.
     */
    if (
        !hasOwnProperty(docData._attachments, id) ||
        !docData._attachments[id]
    ) {
        return null;
    }

    const attachmentData = docData._attachments[id];
    const attachment = fromStorageInstanceResult(
        id,
        attachmentData,
        this
    );
    return attachment;
}

/**
 * returns all attachments of the document
 */
export function allAttachments(
    this: RxDocument
): RxAttachment[] {
    ensureSchemaSupportsAttachments(this);
    const docData: any = this._data;
    return Object.keys(docData._attachments)
        .map(id => {
            return fromStorageInstanceResult(
                id,
                docData._attachments[id],
                this
            );
        });
}

export async function preMigrateDocument<RxDocType>(
    data: {
        docData: RxDocumentData<RxDocType>;
        oldCollection: RxCollection<RxDocType>;
    }
): Promise<void> {
    const attachments = data.docData._attachments;
    if (attachments) {
        const newAttachments: { [attachmentId: string]: RxAttachmentWriteData; } = {};
        await Promise.all(
            Object.keys(attachments).map(async (attachmentId) => {
                const attachment: RxAttachmentData = attachments[attachmentId];
                const docPrimary: string = (data.docData as any)[data.oldCollection.schema.primaryPath];
                const rawAttachmentBlob = await data.oldCollection.storageInstance.getAttachmentData(
                    docPrimary,
                    attachmentId,
                    attachment.digest
                );
                const digest = await data.oldCollection.database.hashFunction(rawAttachmentBlob);
                setOwnProperty(newAttachments, attachmentId, {
                    length: rawAttachmentBlob.size,
                    type: attachment.type,
                    data: rawAttachmentBlob,
                    digest
                });
            })
        );

        /**
         * Hooks mutate the input
         * instead of returning stuff
         */
        (data.docData as RxDocumentWriteData<RxDocType>)._attachments = newAttachments;
    }
}

export const RxDBAttachmentsPlugin: RxPlugin = {
    name: 'attachments',
    rxdb: true,
    prototypes: {
        RxDocument: (proto: any) => {
            proto.putAttachment = putAttachment;
            proto.putAttachments = putAttachments;
            proto.putAttachmentBase64 = putAttachmentBase64;
            proto.getAttachment = getAttachment;
            proto.allAttachments = allAttachments;
            Object.defineProperty(proto, 'allAttachments$', {
                get: function allAttachments$(this: RxDocument) {
                    return this.$
                        .pipe(
                            /**
                             * Only emit when the set of attachments has actually changed.
                             * Without this filter, any unrelated document revision
                             * (e.g. a field update) would cause a new emission, which is
                             * both wasteful and surprising for consumers that only care
                             * about attachment changes.
                             * The attachment meta data (digest, length, type) is compared
                             * together with the ids so that replacing the content of an
                             * existing attachment emits the new RxAttachment.
                             */
                            distinctUntilChanged((prev: RxDocument, curr: RxDocument) => deepEqual(
                                prev._data._attachments,
                                curr._data._attachments
                            )),
                            map((rxDocument: RxDocument) => {
                                return Object.entries(
                                    rxDocument.toJSON(true)._attachments
                                ).map(([id, attachmentData]: [string, any]) => {
                                    return fromStorageInstanceResult(
                                        id,
                                        attachmentData,
                                        rxDocument
                                    );
                                });
                            })
                        );
                }
            });
        }
    },
    overwritable: {},
    hooks: {
        preMigrateDocument: {
            after: preMigrateDocument
        }
    }
};


export * from './attachments-utils.ts';
