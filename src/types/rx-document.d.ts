import {
    Observable
} from 'rxjs';

import type {
    RxCollection,
} from './rx-collection.d.ts';
import type {
    RxAttachment,
    RxAttachmentCreator,
    RxAttachmentCreatorBase64
} from './rx-attachment.d.ts';
import type { RxDocumentData, WithDeleted } from './rx-storage.d.ts';
import type { DeepReadonly, MaybePromise, PlainJsonValue, PlainSimpleJsonObject } from './util.d.ts';
import type { UpdateQuery } from './plugins/update.d.ts';
import type { CRDTWrite } from './plugins/crdt.d.ts';
import type { Reactified } from './plugins/reactivity.d.ts';



export type RxDocument<RxDocumentType = {}, OrmMethods = {}, Reactivity = unknown> = RxDocumentBase<
    RxDocumentType,
    OrmMethods,
    Reactivity
> & RxDocumentType & OrmMethods & ExtendObservables<RxDocumentType> & ExtendReactivity<RxDocumentType, Reactivity> & ExtendPopulate<RxDocumentType>;


/**
 * Extend the base properties by the property$ fields
 * so it knows that RxDocument.age also has RxDocument.age$ which is
 * an observable.
 * TODO how to do this for the nested fields?
 */
type ExtendObservables<RxDocumentType> = ObservableGetters<RxDocumentType> & RequiredObservableGetters<RxDocumentType>;

type ObservableGetters<RxDocumentType> = {
    [P in keyof RxDocumentType as `${string & P}$`]: Observable<RxDocumentType[P]>;
};

type RequiredObservableGetters<RxDocumentType> = {
    readonly [P in keyof RxDocumentType & string as `${P}$`]: {};
};

type ExtendReactivity<RxDocumentType, Reactivity> = {
    [P in keyof RxDocumentType as `${string & P}$$`]: Reactified<Reactivity, RxDocumentType[P]>;
};

/**
 * RxDocument.parent_ resolves with the same value as RxDocument.populate('parent').
 * The schema is not known to the document type, so each top level field
 * gets the getter. At runtime it throws on a field that has no ref.
 */
type ExtendPopulate<RxDocumentType> = {
    [P in keyof RxDocumentType & string as `${P}_`]: Promise<any>;
};

/**
 * The public facing modify update function.
 * It only gets the document parts as input, that
 * are mutateable by the user.
 */
export type ModifyFunction<RxDocumentType> = (
    doc: WithDeleted<RxDocumentType>
) => MaybePromise<RxWriteInput<RxDocumentType | WithDeleted<RxDocumentType>, RxDocumentType>>;

declare const RX_PUSH_CONTEXT_TYPE: unique symbol;
export type RxDocumentWithPushContext<Doc, Context> = Doc & { readonly [RX_PUSH_CONTEXT_TYPE]?: Context; };

export type RxPushContextOf<Doc> = typeof RX_PUSH_CONTEXT_TYPE extends keyof Doc
    ? Extract<NonNullable<Doc[typeof RX_PUSH_CONTEXT_TYPE]>, PlainSimpleJsonObject>
    : PlainSimpleJsonObject;

export type RxWriteInput<Doc, Source = Doc> = Doc & ('pushContext' extends keyof Doc ? {} : {
    pushContext?: RxPushContextOf<Source>;
});

export type RxRemoveOptions<Doc = {}> = {
    pushContext?: RxPushContextOf<Doc>;
};

export type RxBulkRemoveEntry<Doc, OrmMethods = {}, Reactivity = unknown> =
    | string
    | RxDocument<Doc, OrmMethods, Reactivity>
    | ({ id: string; } | { document: RxDocument<Doc, OrmMethods, Reactivity>; }) & RxRemoveOptions<Doc>;

export type RxPushContextRevision = {
    rev: string;
    lwt: number;
};

export type RxStoredPushContext = {
    data: PlainSimpleJsonObject;
    sourceRevision: RxPushContextRevision;
};

/**
 * Meta data that is attached to each document by RxDB.
 */
export type RxDocumentMeta = {
    /**
     * Last write time.
     * Unix epoch in milliseconds.
     */
    lwt: number;
    pushContext?: RxStoredPushContext | false;
    acknowledgedPushContextRevision?: RxPushContextRevision;

    /**
     * The replication plugins "tags" the origin
     * of writes to later know if a write came from
     * the replication or was done locally.
     */
    o?: {
        hash: string;
        _rev: number;
    };

    /**
     * Any other value can be attached to the _meta data.
     * Mostly done by plugins to mark documents.
     */
    [k: string]: PlainJsonValue | undefined;


};

export declare interface RxDocumentBase<RxDocType, OrmMethods = {}, Reactivity = unknown> {
    isInstanceOfRxDocument: true;
    collection: RxCollection<RxDocType, OrmMethods, {}, {}, Reactivity>;
    readonly deleted: boolean;

    readonly $: Observable<RxDocument<RxDocType, OrmMethods, Reactivity>>;
    readonly $$: Reactified<Reactivity, RxDocument<RxDocType, OrmMethods, Reactivity>>;
    readonly deleted$: Observable<boolean>;
    readonly deleted$$: Reactified<Reactivity, boolean>;

    readonly primary: string;
    readonly allAttachments$: Observable<RxAttachment<RxDocType, OrmMethods, Reactivity>[]>;

    // internal things
    _data: RxDocumentData<RxDocType>;
    primaryPath: string;
    revision: string;
    /**
     * Used to de-duplicate the enriched property objects
     * of the document. Lazily initialized on first property access.
     */
    _propertyCache: Map<string, any> | undefined;
    _saveData(newData: any, oldData: RxDocumentData<RxDocType>): Promise<RxDocument<RxDocType, OrmMethods, Reactivity>>;
    // /internal things

    // Returns the latest state of the document
    getLatest(): RxDocument<RxDocType, OrmMethods, Reactivity>;


    get$(path: string): Observable<any>;
    get$$(path: string): Reactified<Reactivity, any>;
    get(objPath: string): DeepReadonly<any>;
    populate(objPath: string): Promise<RxDocument<RxDocType, OrmMethods, Reactivity> | any | null>;

    /**
     * mutate the document with a function
     */
    modify(mutationFunction: ModifyFunction<RxDocType>, context?: string): Promise<RxDocument<RxDocType, OrmMethods, Reactivity>>;
    incrementalModify(mutationFunction: ModifyFunction<RxDocType>, context?: string): Promise<RxDocument<RxDocType, OrmMethods, Reactivity>>;

    /**
     * patches the given properties
     */
    patch(patch: RxWriteInput<Partial<RxDocType>, RxDocType>): Promise<RxDocument<RxDocType, OrmMethods, Reactivity>>;
    incrementalPatch(patch: RxWriteInput<Partial<RxDocType>, RxDocType>): Promise<RxDocument<RxDocType, OrmMethods, Reactivity>>;

    update(updateObj: RxWriteInput<UpdateQuery<RxDocType>, RxDocType>): Promise<RxDocument<RxDocType, OrmMethods, Reactivity>>;
    incrementalUpdate(updateObj: RxWriteInput<UpdateQuery<RxDocType>, RxDocType>): Promise<RxDocument<RxDocType, OrmMethods, Reactivity>>;

    updateCRDT(updateObj: CRDTWrite<RxDocType>): Promise<RxDocument<RxDocType, OrmMethods, Reactivity>>;

    remove(options?: RxRemoveOptions<RxDocType>): Promise<RxDocument<RxDocType, OrmMethods, Reactivity>>;
    incrementalRemove(options?: RxRemoveOptions<RxDocType>): Promise<RxDocument<RxDocType, OrmMethods, Reactivity>>;

    // attachments
    putAttachment(
        creator: RxWriteInput<RxAttachmentCreator, RxDocType>
    ): Promise<RxAttachment<RxDocType, OrmMethods, Reactivity>>;
    putAttachmentBase64(
        creator: RxWriteInput<RxAttachmentCreatorBase64, RxDocType>
    ): Promise<RxAttachment<RxDocType, OrmMethods, Reactivity>>;
    putAttachments(
        creators: RxWriteInput<RxAttachmentCreator, RxDocType>[]
    ): Promise<RxAttachment<RxDocType, OrmMethods, Reactivity>[]>;
    getAttachment(id: string): RxAttachment<RxDocType, OrmMethods, Reactivity> | null;
    allAttachments(): RxAttachment<RxDocType, OrmMethods, Reactivity>[];

    toJSON(withRevAndAttachments: true): DeepReadonly<RxDocumentData<RxDocType>>;
    toJSON(withRevAndAttachments?: false): DeepReadonly<RxDocType>;

    toMutableJSON(withRevAndAttachments: true): RxDocumentData<RxDocType>;
    toMutableJSON(withRevAndAttachments?: false): RxDocType;

    close(): void;
}
