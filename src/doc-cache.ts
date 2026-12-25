import type {
    RxDocument,
    RxDocumentData,
    RxStorageChangeEvent,
    WeakRef,
    FinalizationRegistry
} from './types/index.d.ts';
import {
    getFromMapOrThrow,
    getHeightOfRevision,
    overwriteGetterForCaching,
    requestIdlePromiseNoQueue
} from './plugins/utils/index.ts';
import {
    overwritable
} from './overwritable.ts';
import type { Observable, Subscription } from 'rxjs';

/**
 * Because we have to create many cache items,
 * we use an array instead of an object with properties
 * for better performance and less memory usage.
 * @link https://stackoverflow.com/questions/17295056/array-vs-object-efficiency-in-javascript
 */
declare type CacheItem<RxDocType, OrmMethods> = [
    /**
     * Store the different document states of time
     * based on their revision.
     * We store WeakRefs so that we can later clean up
     * document states that are no longer needed.
     *
     * Notice that we can not only rely on the revision
     * because when cleanup is used, two document states can end up with
     * the same revision but different _meta.lwt.
     * Therefore on each lookup the _meta.lwt of the cached RxDocument
     * is compared with the _meta.lwt of the requested document state,
     * and the other states are stored in the third element of the CacheItem.
     * @performance The _meta.lwt is not part of the Map key
     * because converting the float lwt to a string is slow.
     */
    Map<string, WeakRef<RxDocument<RxDocType, OrmMethods>>>,

    /**
     * Store the latest known document state.
     * As long as any state of the document is in the cache,
     * we observe the changestream and update the latestDoc accordingly.
     * This makes it easier to optimize performance on other parts
     * because for each known document we can always get the current state
     * in the storage.
     * Also it makes it possible to call RxDocument.latest() in a non-async way
     * to retrieve the latest document state or to observe$ some property.
     *
     * To not prevent the whole cacheItem from being garbage collected,
     * we store only the document data here, but not the RxDocument.
     */
    RxDocumentData<RxDocType>,

    /**
     * Document states that have the same revision as the state
     * in the first Map but a different _meta.lwt.
     * Stored by [revision|_meta.lwt].
     * Only created when such a state exists, which is rare.
     */
    Map<string, WeakRef<RxDocument<RxDocType, OrmMethods>>>?
];


/**
 * @link https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/FinalizationRegistry
 */
declare type FinalizationRegistryValue = {
    docCacheRef: WeakRef<DocumentCache<any, any>>;
    docId: string;
    rev: string;
    lwt: number;
};

/**
 * One FinalizationRegistry for all DocumentCache instances.
 * When a FinalizationRegistry with pending cleanup callbacks is garbage collected
 * before the callbacks have run, V8 (Node.js 22 and 24) no longer runs the cleanup
 * callbacks of any FinalizationRegistry in the process.
 * This registry is never garbage collected, so that cannot happen when a DocumentCache
 * is garbage collected. The DocumentCache is referenced weakly
 * so that it can still be garbage collected.
 *
 * Some JavaScript runtimes like QuickJS,
 * so not have a FinalizationRegistry or WeakRef.
 * Therefore we need a workaround which might waste a lot of memory,
 * but at least works.
 */
const DOCUMENT_CACHE_REGISTRY: FinalizationRegistry<FinalizationRegistryValue> | undefined = typeof FinalizationRegistry === 'function' ?
    new FinalizationRegistry<FinalizationRegistryValue>(docMeta => {
        const docCache = docMeta.docCacheRef.deref();
        if (docCache) {
            docCache.onDocumentCollected(docMeta);
        }
    }) as any :
    undefined;

/**
 * The DocumentCache stores RxDocument objects
 * by their primary key and revision.
 * This is useful on client side applications where
 * it is not known how much memory can be used, so
 * we de-duplicate RxDocument states to save memory.
 * To not fill up the memory with old document states, the DocumentCache
 * only contains weak references to the RxDocuments themself.
 * @link https://caniuse.com/?search=weakref
 */
export class DocumentCache<RxDocType, OrmMethods> {
    public readonly cacheItemByDocId = new Map<string, CacheItem<RxDocType, OrmMethods>>();

    /**
     * Process stuff lazy to not block the CPU
     * on critical paths.
     */
    public readonly tasks = new Set<Function>();

    public readonly registry?: FinalizationRegistry<FinalizationRegistryValue> = DOCUMENT_CACHE_REGISTRY;
    public readonly docCacheRef?: WeakRef<DocumentCache<RxDocType, OrmMethods>> = DOCUMENT_CACHE_REGISTRY ?
        new WeakRef(this) :
        undefined;

    /**
     * Subscription to the changes$ stream.
     * Must be unsubscribed by the owner of the cache
     * when the cache is no longer used.
     */
    public readonly changesSub: Subscription;

    public readonly onChangeEvents: (events: RxStorageChangeEvent<RxDocType>[]) => void;

    constructor(
        public readonly primaryPath: string,
        public readonly changes$: Observable<RxStorageChangeEvent<RxDocType>[]>,
        /**
         * A method that can create a RxDocument by the given document data.
         */
        public documentCreator: (docData: RxDocumentData<RxDocType>) => RxDocument<RxDocType, OrmMethods>
    ) {
        this.onChangeEvents = (events: RxStorageChangeEvent<RxDocType>[]) => {
            this.tasks.add(() => {
                const cacheItemByDocId = this.cacheItemByDocId;
                for (let index = 0; index < events.length; index++) {
                    const event = events[index];
                    const cacheItem = cacheItemByDocId.get(event.documentId);
                    if (cacheItem) {
                        const documentData = event.documentData;
                        /**
                         * In multiInstance mode the changeStream merges events
                         * from the own writes together with the events from other
                         * instances that arrive over the BroadcastChannel.
                         * These events can arrive out of order, so an older document
                         * state might be received after a newer one was already processed.
                         * We must not downgrade the cached latest document state in that case,
                         * otherwise two instances can end up with diverging "latest" states
                         * that never converge.
                         * @link https://github.com/pubkey/rxdb/issues/8609
                         */
                        const currentLatest = cacheItem[1];
                        if (
                            !currentLatest ||
                            isNewerDocumentState(documentData, currentLatest)
                        ) {
                            cacheItem[1] = documentData;
                        }
                    }
                }
            });
            if (this.tasks.size <= 1) {
                requestIdlePromiseNoQueue().then(() => {
                    this.processTasks();
                });
            }
        };
        this.changesSub = changes$.subscribe(this.onChangeEvents);
    }

    public processTasks() {
        if (this.tasks.size === 0) {
            return;
        }
        this.tasks.forEach(task => task());
        this.tasks.clear();
    }

    /**
     * Called when a cached RxDocument has been garbage collected.
     */
    public onDocumentCollected(docMeta: FinalizationRegistryValue) {
        const docId = docMeta.docId;
        const cacheItem = this.cacheItemByDocId.get(docId);
        if (cacheItem) {
            const byRev = cacheItem[0];
            const weakRef = byRev.get(docMeta.rev);
            /**
             * Only remove entries whose RxDocument is garbage collected.
             * An entry might already have been replaced by another document state
             * which must not be removed.
             */
            if (weakRef && !weakRef.deref()) {
                byRev.delete(docMeta.rev);
            }
            const byRevAndLwt = cacheItem[2];
            if (byRevAndLwt) {
                const key = revAndLwtKey(docMeta.rev, docMeta.lwt);
                const otherWeakRef = byRevAndLwt.get(key);
                if (otherWeakRef && !otherWeakRef.deref()) {
                    byRevAndLwt.delete(key);
                }
                if (byRevAndLwt.size === 0) {
                    cacheItem[2] = undefined;
                }
            }
            if (byRev.size === 0 && !cacheItem[2]) {
                /**
                 * No state of the document is cached anymore,
                 * so we can clean up.
                 */
                this.cacheItemByDocId.delete(docId);
            }
        }
    }

    /**
     * Get the RxDocument from the cache
     * and create a new one if not exits before.
     * @overwrites itself with the actual function
     * because this is @performance relevant.
     * It is called on each document row for each write and read.
     */
    get getCachedRxDocuments(): (docsData: RxDocumentData<RxDocType>[]) => RxDocument<RxDocType, OrmMethods>[] {
        const fn = getCachedRxDocumentMonad(this);
        return overwriteGetterForCaching(
            this,
            'getCachedRxDocuments',
            fn
        );
    }

    get getCachedRxDocument(): (docData: RxDocumentData<RxDocType>) => RxDocument<RxDocType, OrmMethods> {
        const fn = getCachedRxDocumentSingle(this);
        return overwriteGetterForCaching(
            this,
            'getCachedRxDocument',
            fn
        );
    }

    /**
     * Throws if not exists
     */
    public getLatestDocumentData(docId: string): RxDocumentData<RxDocType> {
        this.processTasks();
        const cacheItem = getFromMapOrThrow(this.cacheItemByDocId, docId);
        return cacheItem[1];
    }

    public getLatestDocumentDataIfExists(docId: string): RxDocumentData<RxDocType> | undefined {
        this.processTasks();
        const cacheItem = this.cacheItemByDocId.get(docId);
        if (cacheItem) {
            return cacheItem[1];
        }
    }
}

/**
 * Determines if the given document state has to overwrite
 * the currently cached latest state of that document.
 */
export function isNewerDocumentState<RxDocType>(
    checkState: RxDocumentData<RxDocType>,
    currentLatest: RxDocumentData<RxDocType>
): boolean {
    /**
     * When the cleanup has purged the tombstone of a deleted document,
     * a write to the same primary key starts a new revision chain at height 1.
     * That state has a lower revision height than the cached tombstone
     * while still being the newer state, so here we compare by the write time
     * instead of by the revision.
     */
    if (
        currentLatest._deleted &&
        !checkState._deleted &&
        checkState._meta.lwt > currentLatest._meta.lwt
    ) {
        return true;
    }
    return !isOlderDocumentState(checkState._rev, currentLatest._rev);
}

/**
 * Determines if the document state of checkRev is older than the one of currentRev.
 * Compares by revision height first and falls back to a deterministic
 * comparison of the full revision string so that all instances agree
 * on the same winner when the heights are equal.
 * Equal revisions are not considered older so that the cached reference
 * still gets refreshed, which keeps the previous behavior intact.
 */
function isOlderDocumentState(checkRev: string, currentRev: string): boolean {
    if (checkRev === currentRev) {
        return false;
    }
    const checkHeight = getHeightOfRevision(checkRev);
    const currentHeight = getHeightOfRevision(currentRev);
    if (checkHeight !== currentHeight) {
        return checkHeight < currentHeight;
    }
    return checkRev < currentRev;
}

function revAndLwtKey(rev: string, lwt: number): string {
    return rev + '|' + lwt;
}

/**
 * Returns the cached RxDocument of a document state
 * that has the same revision as the one in the revision Map
 * but a different _meta.lwt.
 */
function getFromOtherStates<RxDocType, OrmMethods>(
    cacheItem: CacheItem<RxDocType, OrmMethods>,
    rev: string,
    lwt: number
): RxDocument<RxDocType, OrmMethods> | undefined {
    const byRevAndLwt = cacheItem[2];
    if (!byRevAndLwt) {
        return undefined;
    }
    const weakRef = byRevAndLwt.get(revAndLwtKey(rev, lwt));
    return weakRef ? weakRef.deref() : undefined;
}

function addToCacheItem<RxDocType, OrmMethods>(
    cacheItem: CacheItem<RxDocType, OrmMethods>,
    rev: string,
    lwt: number,
    rxDocument: RxDocument<RxDocType, OrmMethods>
) {
    const byRev = cacheItem[0];
    const existingWeakRef = byRev.get(rev);
    const existing = existingWeakRef ? existingWeakRef.deref() : undefined;
    if (existing && existing._data._meta.lwt !== lwt) {
        /**
         * Another state with the same revision is still in use,
         * so it must not be replaced.
         */
        let byRevAndLwt = cacheItem[2];
        if (!byRevAndLwt) {
            byRevAndLwt = new Map();
            cacheItem[2] = byRevAndLwt;
        }
        byRevAndLwt.set(revAndLwtKey(rev, lwt), createWeakRefWithFallback(rxDocument));
    } else {
        byRev.set(rev, createWeakRefWithFallback(rxDocument));
    }
}

/**
 * @hotPath Dedicated single-document function that avoids array allocations.
 * Used by getCachedRxDocument which is called from many call sites.
 */
function getCachedRxDocumentSingle<RxDocType, OrmMethods>(
    docCache: DocumentCache<RxDocType, OrmMethods>
): (docData: RxDocumentData<RxDocType>) => RxDocument<RxDocType, OrmMethods> {
    const primaryPath = docCache.primaryPath;
    const cacheItemByDocId = docCache.cacheItemByDocId;
    const registry = docCache.registry;
    const docCacheRef = docCache.docCacheRef as WeakRef<DocumentCache<any, any>>;
    const deepFreezeWhenDevMode = overwritable.deepFreezeWhenDevMode;
    const documentCreator = docCache.documentCreator;

    return (docData: RxDocumentData<RxDocType>): RxDocument<RxDocType, OrmMethods> => {
        const docId: string = (docData as any)[primaryPath];
        const rev = docData._rev;
        const lwt = docData._meta.lwt;

        const cacheItem = cacheItemByDocId.get(docId);
        if (!cacheItem) {
            docData = deepFreezeWhenDevMode(docData) as any;
            const newDoc = documentCreator(docData) as RxDocument<RxDocType, OrmMethods>;
            const newByRev = new Map<string, WeakRef<RxDocument<RxDocType, OrmMethods>>>();
            newByRev.set(rev, createWeakRefWithFallback(newDoc));
            cacheItemByDocId.set(docId, [newByRev, docData]);
            if (registry) {
                docCache.tasks.add(() => {
                    registry.register(newDoc, {
                        docCacheRef,
                        docId: newDoc.primary,
                        rev,
                        lwt
                    });
                });
                if (docCache.tasks.size <= 1) {
                    requestIdlePromiseNoQueue().then(() => {
                        docCache.processTasks();
                    });
                }
            }
            return newDoc;
        }

        const cachedRxDocumentWeakRef = cacheItem[0].get(rev);
        let cachedRxDocument = cachedRxDocumentWeakRef ? cachedRxDocumentWeakRef.deref() : undefined;
        if (
            (!cachedRxDocument || cachedRxDocument._data._meta.lwt !== lwt) &&
            !(cachedRxDocument = getFromOtherStates(cacheItem, rev, lwt))
        ) {
            docData = deepFreezeWhenDevMode(docData) as any;
            cachedRxDocument = documentCreator(docData) as RxDocument<RxDocType, OrmMethods>;
            addToCacheItem(cacheItem, rev, lwt, cachedRxDocument);
            if (registry) {
                const registeredDoc = cachedRxDocument;
                docCache.tasks.add(() => {
                    registry.register(registeredDoc, {
                        docCacheRef,
                        docId: registeredDoc.primary,
                        rev,
                        lwt
                    });
                });
                if (docCache.tasks.size <= 1) {
                    requestIdlePromiseNoQueue().then(() => {
                        docCache.processTasks();
                    });
                }
            }
        }
        return cachedRxDocument;
    };
}


/**
 * This function is called very very often.
 * @hotPath This is one of the most important methods for performance.
 * It is used in many places to transform the raw document data into RxDocuments.
 */
function getCachedRxDocumentMonad<RxDocType, OrmMethods>(
    docCache: DocumentCache<RxDocType, OrmMethods>
): (docsData: RxDocumentData<RxDocType>[]) => RxDocument<RxDocType, OrmMethods>[] {
    const primaryPath = docCache.primaryPath;
    const cacheItemByDocId = docCache.cacheItemByDocId;
    const registry = docCache.registry;
    const docCacheRef = docCache.docCacheRef as WeakRef<DocumentCache<any, any>>;
    const deepFreezeWhenDevMode = overwritable.deepFreezeWhenDevMode;
    const documentCreator = docCache.documentCreator;
    const fn: (docsData: RxDocumentData<RxDocType>[]) => RxDocument<RxDocType, OrmMethods>[] = (docsData: RxDocumentData<RxDocType>[]) => {
        const ret: RxDocument<RxDocType, OrmMethods>[] = new Array(docsData.length);
        let registryTasks: { doc: RxDocument<RxDocType, OrmMethods>; rev: string; lwt: number; }[] | undefined;
        for (let index = 0; index < docsData.length; index++) {
            let docData = docsData[index];
            const docId: string = (docData as any)[primaryPath];

            const rev = docData._rev;
            const lwt = docData._meta.lwt;

            const cacheItem = cacheItemByDocId.get(docId);
            if (!cacheItem) {
                /**
                 * New document - no need for WeakRef lookup.
                 * Create cache item directly.
                 */
                docData = deepFreezeWhenDevMode(docData) as any;
                const cachedRxDocument = documentCreator(docData) as RxDocument<RxDocType, OrmMethods>;
                const byRev = new Map<string, WeakRef<RxDocument<RxDocType, OrmMethods>>>();
                byRev.set(rev, createWeakRefWithFallback(cachedRxDocument));
                cacheItemByDocId.set(docId, [byRev, docData]);
                ret[index] = cachedRxDocument;
                if (registry) {
                    if (!registryTasks) {
                        registryTasks = [];
                    }
                    registryTasks.push({ doc: cachedRxDocument, rev, lwt });
                }
            } else {
                const cachedRxDocumentWeakRef = cacheItem[0].get(rev);
                let cachedRxDocument = cachedRxDocumentWeakRef ? cachedRxDocumentWeakRef.deref() : undefined;
                if (
                    (!cachedRxDocument || cachedRxDocument._data._meta.lwt !== lwt) &&
                    !(cachedRxDocument = getFromOtherStates(cacheItem, rev, lwt))
                ) {
                    docData = deepFreezeWhenDevMode(docData) as any;
                    cachedRxDocument = documentCreator(docData) as RxDocument<RxDocType, OrmMethods>;
                    addToCacheItem(cacheItem, rev, lwt, cachedRxDocument);
                    if (registry) {
                        if (!registryTasks) {
                            registryTasks = [];
                        }
                        registryTasks.push({ doc: cachedRxDocument, rev, lwt });
                    }
                }
                ret[index] = cachedRxDocument;
            }
        }
        if (registryTasks && registry) {
            /**
             * Calling registry.register() has shown to have
             * really bad performance. So we add the cached documents
             * lazily.
             */
            const tasks = registryTasks;
            docCache.tasks.add(() => {
                for (let index = 0; index < tasks.length; index++) {
                    const task = tasks[index];
                    registry.register(task.doc, {
                        docCacheRef,
                        docId: task.doc.primary,
                        rev: task.rev,
                        lwt: task.lwt
                    });
                }
            });
            if (docCache.tasks.size <= 1) {
                requestIdlePromiseNoQueue().then(() => {
                    docCache.processTasks();
                });
            }
        }
        return ret;
    };
    return fn;
}

export function mapDocumentsDataToCacheDocs<RxDocType, OrmMethods>(
    docCache: DocumentCache<RxDocType, OrmMethods>,
    docsData: RxDocumentData<RxDocType>[]
) {
    const getCachedRxDocuments = docCache.getCachedRxDocuments;
    return getCachedRxDocuments(docsData);
}

/**
 * Fallback for JavaScript runtimes that do not support WeakRef.
 * The fallback will keep the items in cache forever,
 * but at least works.
 */
const HAS_WEAK_REF = typeof WeakRef === 'function';
const createWeakRefWithFallback = HAS_WEAK_REF ? createWeakRef : createWeakRefFallback;
function createWeakRef<T extends object>(obj: T): WeakRef<T> {
    return new WeakRef(obj) as any;
}
function createWeakRefFallback<T extends object>(obj: T): WeakRef<T> {
    return {
        deref() {
            return obj;
        }
    } as any;
}
