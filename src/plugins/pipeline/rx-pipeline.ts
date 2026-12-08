import {
    BehaviorSubject,
    Subject,
    Subscription,
    filter,
    firstValueFrom,
    race
} from 'rxjs';
import type {
    EventBulk,
    InternalStoreDocType,
    RxChangeEventBulk,
    RxCollection,
    RxDocument,
    RxDocumentData,
    RxStorageChangeEvent
} from '../../types';
import type {
    CheckpointDocData,
    RxPipelineHandler,
    RxPipelineOptions
} from './types';
import {
    PROMISE_RESOLVE_VOID,
    clone,
    createRevision,
    ensureNotFalsy,
    getFromMapOrCreate,
    lastOfArray,
    nameFunction,
    now,
    promiseWait
} from '../utils/index.ts';
import { getChangedDocumentsSince } from '../../rx-storage-helper.ts';
import { mapDocumentsDataToCacheDocs } from '../../doc-cache.ts';
import { INTERNAL_CONTEXT_PIPELINE_CHECKPOINT, getPrimaryKeyOfInternalDocument } from '../../rx-database-internal-store.ts';
import { FLAGGED_FUNCTIONS, PIPELINE_FN_PREFIX, blockFlaggedFunctionKey, releaseFlaggedFunctionKey } from './flagged-functions.ts';
import { getFullStack, stackKeepsFlaggedFunctionAfterAwait } from './handler-detection.ts';

const CHECKPOINT_IDS_WITH_ON_REMOVE = new WeakMap<RxCollection<any>, Set<string>>();

function removeFromArray<T>(ar: T[], item: T) {
    const index = ar.indexOf(item);
    if (index !== -1) {
        ar.splice(index, 1);
    }
}

export class RxPipeline<RxDocType> {
    processQueue = PROMISE_RESOLVE_VOID;
    subs: Subscription[] = [];
    stopped: boolean = false;

    toRun = 1;
    checkpointId: string;

    lastSourceDocTime = new BehaviorSubject(-1);
    lastProcessedDocTime = new BehaviorSubject(0);
    somethingChanged = new Subject();

    /**
     * Is false until it is known that the source collection
     * contains no documents that are newer than the stored checkpoint.
     * Source documents that have been written before the pipeline
     * was created, emit no event to this instance, so the storage
     * must be asked for them.
     */
    initialStateKnown = false;
    changeCount = 0;


    waitBeforeWriteFn = async () => {
        /**
         * If the pipeline is in an errored state, do not block reads on the
         * destination collection. The error is surfaced via pipeline.awaitIdle()
         * and should not poison unrelated reads on the destination collection.
         */
        if (this.error) {
            return;
        }
        const stack = getFullStack();
        if (stack && (
            stack.includes(PIPELINE_FN_PREFIX)
        )) {
        } else if (
            /**
             * Where the stack cannot tell if a read comes from inside of the handler,
             * a read of the handler would wait for its own pipeline forever.
             * Only in such environments, all reads pass while the handler
             * is running on this instance.
             */
            this.handlerRunning &&
            !(await stackKeepsFlaggedFunctionAfterAwait())
        ) {
        } else {
            await this.awaitIdle();
        }
    }

    /**
     * True while the handler is processing a batch on this instance.
     */
    handlerRunning = false;

    /**
     * The handler of the pipeline must never throw.
     * If it did anyway, the pipeline will be stuck and always
     * throw the previous error on all operations.
     */
    error: any;

    private readonly closeFn = () => this.close();
    private readonly destinationCloseFn = async () => {
        await this.stop();
        removeFromArray(this.source.onClose, this.closeFn);
    };

    constructor(
        public readonly identifier: string,
        public readonly source: RxCollection<RxDocType>,
        public readonly destination: RxCollection<any>,
        public readonly handler: RxPipelineHandler<RxDocType>,
        public readonly batchSize = 100
    ) {
        this.checkpointId = 'rx-pipeline-' + identifier;
        this.subs.push(
            this.somethingChanged.subscribe(() => this.changeCount = this.changeCount + 1)
        );
        this.source.onClose.push(this.closeFn);
        /**
         * The checkpoint belongs to the derived data in the destination.
         * When that data is removed, a pipeline with the same identifier
         * must process all source documents again.
         * On database.remove() the checkpoint is removed together with the closed internal store.
         */
        const checkpointIds = getFromMapOrCreate(
            CHECKPOINT_IDS_WITH_ON_REMOVE,
            destination,
            () => new Set<string>()
        );
        if (!checkpointIds.has(this.checkpointId)) {
            checkpointIds.add(this.checkpointId);
            const checkpointId = this.checkpointId;
            destination.onRemove.push(() => destination.database.closed ? undefined : removeCheckpointDoc(destination, checkpointId));
        }
        this.destination.onClose.push(this.destinationCloseFn);
        this.destination.awaitBeforeReads.add(this.waitBeforeWriteFn);
        this.subs.push(
            this.source.eventBulks$.pipe(
                filter((bulk: RxChangeEventBulk<RxDocType>) => !this.stopped && !bulk.isLocal)
            ).subscribe((bulk: RxChangeEventBulk<RxDocType>) => {
                this.lastSourceDocTime.next(bulk.events[0].documentData._meta.lwt);
                this.somethingChanged.next({});
            })
        );
        this.subs.push(
            this.destination.database.internalStore
                .changeStream()
                .subscribe((eventBulk: EventBulk<RxStorageChangeEvent<InternalStoreDocType>, any>) => {
                    const events = eventBulk.events;
                    for (let index = 0; index < events.length; index++) {
                        const event = events[index];
                        if (
                            event.documentData.context === INTERNAL_CONTEXT_PIPELINE_CHECKPOINT &&
                            event.documentData.key === this.checkpointId
                        ) {
                            this.lastProcessedDocTime.next(event.documentData.data.lastDocTime);
                            this.somethingChanged.next({});
                        }
                    }
                })
        );
    }

    trigger() {
        /**
         * Do not stack up too many
         * so that fast writes to the source collection
         * do not block anything too long.
         */
        if (this.toRun > 2) {
            return;
        }
        this.toRun = this.toRun + 1;

        this.processQueue = this.processQueue.then(async () => {
            this.toRun = this.toRun - 1;

            let done = false;
            let lastReturnedDocTime = 0;
            while (
                !done &&
                !this.stopped &&
                !this.destination.closed &&
                !this.source.closed &&
                !this.error
            ) {
                const checkpointDoc = await getCheckpointDoc(this);
                const checkpoint = checkpointDoc ? checkpointDoc.data.checkpoint : undefined;
                /**
                 * Read before the iteration, so that all changes
                 * up to this time are known to be covered by the iteration.
                 */
                const sourceDocTime = this.lastSourceDocTime.getValue();
                const docsSinceResult = await getChangedDocumentsSince(
                    this.source.storageInstance,
                    this.batchSize,
                    checkpoint
                );

                let lastTime = checkpointDoc ? checkpointDoc.data.lastDocTime : 0;
                if (docsSinceResult.documents.length > 0) {
                    const rxDocuments = mapDocumentsDataToCacheDocs(this.source._docCache, docsSinceResult.documents);
                    const _this = this;



                    // const o: any = {};
                    // eval(`
                    //     async function ${this.secretFunctionName}(docs){ const x = await _this.handler(docs); return x; }
                    //     o.${this.secretFunctionName} = ${this.secretFunctionName};
                    // `);
                    // await o[this.secretFunctionName](rxDocuments);

                    const fnKey = blockFlaggedFunctionKey();
                    this.handlerRunning = true;
                    try {
                        await FLAGGED_FUNCTIONS[fnKey](() => _this.handler(rxDocuments));
                    } catch (err: any) {
                        this.error = err;
                    } finally {
                        this.handlerRunning = false;
                        releaseFlaggedFunctionKey(fnKey);
                    }

                    if (this.error) {
                        return;
                    }

                    lastReturnedDocTime = ensureNotFalsy(lastOfArray(docsSinceResult.documents))._meta.lwt;
                }
                /**
                 * When the iteration has reached the end of the source changes,
                 * all changes up to sourceDocTime are processed. A change whose
                 * document was purged by the cleanup is never returned,
                 * so the time of the last returned document is not sufficient.
                 */
                if (docsSinceResult.documents.length < this.batchSize) {
                    lastTime = Math.max(lastTime, lastReturnedDocTime, sourceDocTime);
                }
                if (!this.destination.closed) {
                    await setCheckpointDoc(this, { checkpoint: docsSinceResult.checkpoint, lastDocTime: lastTime }, checkpointDoc);
                }
                if (docsSinceResult.documents.length < this.batchSize) {
                    done = true;
                }
            }
        }).catch(err => {
            this.error = err;
        });
    }

    async awaitIdle() {
        if (this.error) {
            throw this.error;
        }
        let done = false;
        while (!done) {
            await this.processQueue;
            if (this.error) {
                throw this.error;
            }
            if (this.stopped) {
                /**
                 * A stopped pipeline never processes the remaining documents.
                 */
                done = true;
            } else if (this.lastProcessedDocTime.getValue() < this.lastSourceDocTime.getValue()) {
                await firstValueFrom(this.somethingChanged);
            } else if (
                this.initialStateKnown ||
                this.source.closed ||
                this.destination.closed
            ) {
                done = true;
            } else {
                const changeCountBefore = this.changeCount;
                const hasUnprocessed = await hasUnprocessedDocuments(this);
                if (this.changeCount !== changeCountBefore) {
                    /**
                     * The pipeline state has changed while the storage was asked,
                     * so the result might be outdated and must be fetched again.
                     */
                } else if (hasUnprocessed) {
                    await firstValueFrom(this.somethingChanged);
                } else {
                    this.initialStateKnown = true;
                }
            }
        }
    }

    async close() {
        await this.stop();
        removeFromArray(this.source.onClose, this.closeFn);
        removeFromArray(this.destination.onClose, this.destinationCloseFn);
    }

    private async stop() {
        await this.processQueue;
        this.stopped = true;
        this.destination.awaitBeforeReads.delete(this.waitBeforeWriteFn);
        /**
         * A stopped pipeline never processes the remaining documents,
         * so pending awaitIdle() calls must be woken up.
         * Must be emitted before the subscriptions are closed, so that
         * an awaitIdle() call that is asking the storage at this moment,
         * detects the change and checks the stopped state again.
         */
        this.somethingChanged.next({});
        this.subs.forEach(s => s.unsubscribe());
        await this.processQueue;
    }

    /**
     * Remove the pipeline and all metadata which it has stored
     */
    async remove() {
        await this.close();
        await removeCheckpointDoc(this.destination, this.checkpointId);
    }
}

async function removeCheckpointDoc(
    destination: RxCollection<any>,
    pipelineCheckpointId: string
) {
    const insternalStore = destination.database.internalStore;
    const checkpointDoc = (await insternalStore.findDocumentsById([
        getPrimaryKeyOfInternalDocument(
            pipelineCheckpointId,
            INTERNAL_CONTEXT_PIPELINE_CHECKPOINT
        )
    ], false))[0];
    if (checkpointDoc) {
        const newDoc: RxDocumentData<InternalStoreDocType> = clone(checkpointDoc);
        newDoc._deleted = true;
        newDoc._meta.lwt = now();
        newDoc._rev = createRevision(destination.database.token, checkpointDoc);
        const writeResult = await insternalStore.bulkWrite([{
            previous: checkpointDoc,
            document: newDoc,
        }], 'rx-pipeline');
        /**
         * Multiple pipeline instances with the same identifier
         * can remove the same checkpoint at the same time.
         * A conflict with an already deleted checkpoint is fine.
         */
        const errors = writeResult.error.filter(
            err => err.status !== 409 || !err.documentInDb._deleted
        );
        if (errors.length > 0) {
            throw errors;
        }
    }
}

export async function getCheckpointDoc<RxDocType>(
    pipeline: RxPipeline<RxDocType>
): Promise<RxDocumentData<InternalStoreDocType<CheckpointDocData>> | undefined> {
    const insternalStore = pipeline.destination.database.internalStore;
    const checkpointId = getPrimaryKeyOfInternalDocument(
        pipeline.checkpointId,
        INTERNAL_CONTEXT_PIPELINE_CHECKPOINT
    );
    const results = await insternalStore.findDocumentsById([checkpointId], false);
    const result: RxDocumentData<InternalStoreDocType> = results[0];
    if (result) {
        return result;
    } else {
        return undefined;
    }
}

/**
 * Returns true when the source collection contains documents
 * that are newer than the stored checkpoint of the pipeline.
 */
export async function hasUnprocessedDocuments<RxDocType>(
    pipeline: RxPipeline<RxDocType>
): Promise<boolean> {
    const checkpointDoc = await getCheckpointDoc(pipeline);
    const docsSinceResult = await getChangedDocumentsSince(
        pipeline.source.storageInstance,
        1,
        checkpointDoc ? checkpointDoc.data.checkpoint : undefined
    );
    return docsSinceResult.documents.length > 0;
}

export async function setCheckpointDoc<RxDocType>(
    pipeline: RxPipeline<RxDocType>,
    newCheckpoint: CheckpointDocData,
    previous?: RxDocumentData<InternalStoreDocType>
): Promise<void> {
    const insternalStore = pipeline.destination.database.internalStore;
    const newDoc: RxDocumentData<InternalStoreDocType<CheckpointDocData>> = {
        _attachments: {},
        _deleted: false,
        _meta: {
            lwt: now()
        },
        _rev: createRevision(pipeline.destination.database.token, previous),
        context: INTERNAL_CONTEXT_PIPELINE_CHECKPOINT,
        data: newCheckpoint,
        id: getPrimaryKeyOfInternalDocument(
            pipeline.checkpointId,
            INTERNAL_CONTEXT_PIPELINE_CHECKPOINT
        ),
        key: pipeline.checkpointId
    };

    const writeResult = await insternalStore.bulkWrite([{
        previous,
        document: newDoc,
    }], 'rx-pipeline');
    if (writeResult.error.length > 0) {
        throw writeResult.error;
    }
}


export async function addPipeline<RxDocType>(
    this: RxCollection<RxDocType>,
    options: RxPipelineOptions<RxDocType>
): Promise<RxPipeline<RxDocType>> {
    const pipeline = new RxPipeline<RxDocType>(
        options.identifier,
        this,
        options.destination,
        options.handler,
        options.batchSize
    );
    const waitForLeadership = typeof options.waitForLeadership === 'undefined' ? true : options.waitForLeadership;
    const startPromise = waitForLeadership ? this.database.waitForLeadership() : PROMISE_RESOLVE_VOID;
    startPromise.then(() => {
        pipeline.trigger();
        pipeline.somethingChanged.next({});
        pipeline.subs.push(
            this.eventBulks$.pipe(
                filter((bulk: RxChangeEventBulk<RxDocType>) => {
                    if (pipeline.stopped) {
                        return false;
                    }
                    return !bulk.isLocal;
                })
            ).subscribe(() => pipeline.trigger())
        );
    });

    return pipeline;
}
