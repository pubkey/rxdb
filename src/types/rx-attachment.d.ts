import type {
    RxDocument,
    RxRemoveOptions
} from './rx-document.d.ts';

declare type Buffer = any;

export type RxAttachmentCreator = {
    id: string;
    /**
     * Content type like 'plain/text'
     */
    type: string;
    /**
     * The data of the attachment.
     */
    data: Blob;
};

/**
 * Document data for insert and upsert calls
 * with optional inline attachments.
 */
export type WithInlineAttachments<RxDocType> = RxDocType | (RxDocType & {
    _attachments?: RxAttachmentCreator[];
});

export type RxAttachmentCreatorBase64 = {
    id: string;
    /**
     * Content type like 'plain/text'
     */
    type: string;
    /**
     * The data of the attachment as base64.
     */
    data: string;

    // must be set manually
    length: number;
};

export declare class RxAttachment<RxDocumentType, OrmMethods = {}, Reactivity = unknown> {
    readonly doc: RxDocument<RxDocumentType, OrmMethods, Reactivity>;
    readonly id: string;
    readonly type: string;
    readonly length: number;
    readonly digest: string;

    remove(options?: RxRemoveOptions): Promise<void>;
    getData(): Promise<Blob>;
    getDataBase64(): Promise<string>;
    getStringData(): Promise<string>;
}
