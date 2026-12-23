import { RxReplicationState, startReplicationOnLeaderShip } from '../replication/index.ts';
import { openStreamWhileStarted } from '../replication/replication-helper.ts';
import { SupabaseCheckpoint, SyncOptionsSupabase } from './types.ts';
import { addRxPlugin } from '../../plugin.ts';
import { RxDBLeaderElectionPlugin } from '../leader-election/index.ts';
import {
    ReplicationPullOptions,
    ReplicationPushOptions,
    RxCollection,
    RxDocumentData,
    RxJsonSchema,
    RxReplicationPullStreamItem,
    RxReplicationWriteToMasterRow,
    WithDeleted
} from '../../types/index';
import { Subject, filter, firstValueFrom } from 'rxjs';
import {
    DEFAULT_DELETED_FIELD,
    DEFAULT_MODIFIED_FIELD,
    POSTGRES_INSERT_CONFLICT_CODE,
    addDocEqualityToQuery,
    quotePostgrestFilterValue
} from './helper.ts';
import { PROMISE_RESOLVE_VOID, ensureNotFalsy, flatClone, lastOfArray } from '../utils/index.ts';

const EVENT_FETCH_BATCH_SIZE = 50;



export class RxSupabaseReplicationState<RxDocType> extends RxReplicationState<RxDocType, SupabaseCheckpoint> {
    constructor(
        public readonly replicationIdentifier: string,
        public readonly collection: RxCollection<RxDocType, any, any, any>,
        public readonly pull?: ReplicationPullOptions<RxDocType, SupabaseCheckpoint>,
        public readonly push?: ReplicationPushOptions<RxDocType>,
        public readonly live: boolean = true,
        public retryTime: number = 1000 * 5,
        public autoStart: boolean = true
    ) {
        super(
            replicationIdentifier,
            collection,
            '_deleted',
            pull,
            push,
            live,
            retryTime,
            autoStart
        );
    }
}


/**
 * Documentation: https://rxdb.info/replication-supabase.html
 */
export function replicateSupabase<RxDocType>(
    options: SyncOptionsSupabase<RxDocType>
) {
    options = flatClone(options);
    addRxPlugin(RxDBLeaderElectionPlugin);
    const collection = options.collection;
    const primaryPath = collection.schema.primaryPath;

    // set defaults
    options.waitForLeadership = typeof options.waitForLeadership === 'undefined' ? true : options.waitForLeadership;
    options.live = typeof options.live === 'undefined' ? true : options.live;
    const modifiedField = options.modifiedField ? options.modifiedField : DEFAULT_MODIFIED_FIELD;
    const deletedField = options.deletedField ? options.deletedField : DEFAULT_DELETED_FIELD;

    const pullStream$: Subject<RxReplicationPullStreamItem<RxDocType, SupabaseCheckpoint>> = new Subject();
    let replicationPrimitivesPull: ReplicationPullOptions<RxDocType, SupabaseCheckpoint> | undefined;
    let pushedDuringFetch: Set<string> | undefined;


    function docToRow(doc: WithDeleted<RxDocType>): Record<string, any> {
        const row: Record<string, any> = flatClone(doc);
        delete row._deleted;
        row[deletedField] = !!doc._deleted;
        return row;
    }

    function rowToDoc(row: any): WithDeleted<RxDocType> {
        const deleted = !!row[deletedField];
        const modified = row[modifiedField];

        const doc: WithDeleted<RxDocType> = flatClone(row);
        delete (doc as any)[deletedField];
        delete (doc as any)[modifiedField];

        doc._deleted = deleted;

        /**
         * Only keep the modified value if that field is defined
         * in the schema.
         */
        if ((collection.schema.jsonSchema.properties as any)[modifiedField]) {
            (doc as any)[modifiedField] = modified;
        }

        return doc;
    }
    async function fetchById(id: string): Promise<WithDeleted<RxDocType> | undefined> {
        const { data, error } = await (options.client as any)
            .from(options.tableName)
            .select()
            .eq(primaryPath, id)
            .limit(1)
        if (error) throw error
        if (data.length !== 1) {
            return undefined;
        }
        return rowToDoc(data[0])
    }


    if (options.pull) {
        replicationPrimitivesPull = {
            async handler(
                lastPulledCheckpoint: SupabaseCheckpoint | undefined,
                batchSize: number
            ) {
                let query = options.client
                    .from(options.tableName)
                    .select('*');


                if (options.pull?.queryBuilder) {
                    const maybeNewQuery = options.pull.queryBuilder({
                        query,
                        lastPulledCheckpoint,
                        batchSize,
                    });
                    if (maybeNewQuery) {
                        query = maybeNewQuery;
                    }
                }

                if (lastPulledCheckpoint) {
                    const { modified, id } = lastPulledCheckpoint;

                    // WHERE modified > :m OR (modified = :m AND id > :id)
                    // PostgREST or() takes comma-separated disjuncts; use nested and() for the tie-breaker.
                    // Wrap identifiers with double quotes to be safe if they're mixed-case.
                    // Quote the values too, so a primary key with reserved characters like ( ) , cannot break the filter.
                    const quotedModified = quotePostgrestFilterValue(modified);
                    const quotedId = quotePostgrestFilterValue(id);
                    query = query.or(
                        `"${modifiedField}".gt.${quotedModified},and("${modifiedField}".eq.${quotedModified},"${primaryPath}".gt.${quotedId})`
                    );
                }

                // deterministic order & batch size
                query = query
                    .order(modifiedField as any, { ascending: true })
                    .order(primaryPath as any, { ascending: true })
                    .limit(batchSize);

                const { data, error } = await query;
                if (error) {
                    throw error;
                }

                const lastDoc: any = lastOfArray(data);
                const newCheckpoint: SupabaseCheckpoint | undefined = lastDoc ? {
                    id: lastDoc[primaryPath],
                    modified: lastDoc[modifiedField]
                } : undefined;

                const docs = data.map((row: any) => rowToDoc(row))
                return {
                    documents: docs,
                    checkpoint: newCheckpoint
                };
            },
            batchSize: ensureNotFalsy(options.pull).batchSize,
            modifier: ensureNotFalsy(options.pull).modifier,
            stream$: pullStream$.asObservable(),
            initialCheckpoint: options.pull.initialCheckpoint
        };
    }

    const replicationPrimitivesPush: ReplicationPushOptions<RxDocType> | undefined = options.push ? {
        batchSize: options.push.batchSize,
        initialCheckpoint: options.push.initialCheckpoint,
        modifier: options.push.modifier,
        async handler(
            rows: RxReplicationWriteToMasterRow<RxDocType>[]
        ) {
            async function insertOrReturnConflict(doc: WithDeleted<RxDocType>): Promise<WithDeleted<RxDocType> | undefined> {
                const id = (doc as any)[primaryPath];
                const { error } = await options.client.from(options.tableName).insert(docToRow(doc))
                if (!error) {
                    return;
                } else if (error.code == POSTGRES_INSERT_CONFLICT_CODE) {
                    // conflict!
                    const conflict = await fetchById(id);
                    return ensureNotFalsy(conflict);
                } else {
                    throw error
                }
            }
            async function updateOrReturnConflict(
                doc: WithDeleted<RxDocType>,
                assumedMasterState: WithDeleted<RxDocType>
            ): Promise<WithDeleted<RxDocType> | undefined> {
                ensureNotFalsy(assumedMasterState);
                const id = (doc as any)[primaryPath];
                const toRow = docToRow(doc);

                // modified field will be set server-side
                delete toRow[modifiedField];

                /**
                 * PostgREST only updates the columns that are in the body,
                 * so a field that was removed from the document
                 * must be sent as null to clear the column.
                 */
                Object.keys(collection.schema.jsonSchema.properties).forEach(key => {
                    if (
                        toRow[key] === undefined &&
                        key !== modifiedField &&
                        key !== deletedField &&
                        key !== '_deleted' &&
                        key !== '_meta' &&
                        key !== '_attachments' &&
                        key !== '_rev'
                    ) {
                        toRow[key] = null;
                    }
                });

                let query = options.client
                    .from(options.tableName)
                    .update(toRow);

                query = addDocEqualityToQuery(
                    collection.schema.jsonSchema,
                    deletedField,
                    modifiedField,
                    assumedMasterState,
                    query
                );

                const { data, error } = await query.select();
                if (error) {
                    throw error;
                }

                if (data && data.length > 0) {
                    return;
                }
                const current = await fetchById(id);
                if (current) {
                    // no match -> conflict
                    return current;
                }
                /**
                 * The document does not exist on the server,
                 * so the server has already removed its tombstone.
                 * Then the update is written like an insert.
                 */
                return insertOrReturnConflict(doc);
            }

            const conflicts: WithDeleted<RxDocType>[] = [];
            await Promise.all(
                rows.map(async (row) => {
                    const newDoc = row.newDocumentState as WithDeleted<RxDocType>;
                    if (!row.assumedMasterState) {
                        const c = await insertOrReturnConflict(newDoc);
                        if (c) conflicts.push(c);
                    } else {
                        const c = await updateOrReturnConflict(newDoc, row.assumedMasterState as any);
                        if (c) conflicts.push(c);
                    }
                })
            );

            rows.forEach(row => pushedDuringFetch?.add((row.newDocumentState as any)[primaryPath]));
            return conflicts;
        }
    } : undefined;


    const replicationState = new RxSupabaseReplicationState<RxDocType>(
        options.replicationIdentifier,
        collection,
        replicationPrimitivesPull,
        replicationPrimitivesPush,
        options.live,
        options.retryTime,
        options.autoStart
    );

    /**
     * The row of a realtime event can be older than the last push of this client,
     * so only the id is taken from the event and the current row is fetched.
     * Rows that were pushed in the meantime are left out,
     * because the push returns their conflict or causes another event.
     */
    const openEvents = new Map<string, SupabaseCheckpoint>();
    let eventQueue = PROMISE_RESOLVE_VOID;
    async function processOpenEvents(): Promise<void> {
        const events = Array.from(openEvents.values()).slice(0, EVENT_FETCH_BATCH_SIZE);
        const checkpoint = lastOfArray(events);
        if (!checkpoint) {
            return;
        }
        events.forEach(event => openEvents.delete(event.id));

        const upstreamActive$ = ensureNotFalsy(replicationState.internalReplicationState).events.active.up;
        const quotedIds = events.map(event => quotePostgrestFilterValue(event.id));
        const pushedIds = pushedDuringFetch = new Set<string>();
        const { data, error } = await options.client
            .from(options.tableName)
            .select('*')
            .filter(primaryPath, 'in', '(' + quotedIds.join(',') + ')');
        if (error) {
            throw error;
        }
        while (upstreamActive$.getValue()) {
            await firstValueFrom(upstreamActive$.pipe(filter(active => !active)));
        }

        pullStream$.next({
            checkpoint,
            documents: data
                .filter((row: any) => !pushedIds.has(row[primaryPath]))
                .map((row: any) => rowToDoc(row))
        });
    }

    /**
     * Subscribe to changes for the pull.stream$
     */
    if (options.live && options.pull) {
        openStreamWhileStarted(replicationState, () => {
            /**
             * Use a unique channel name per replication instance.
             * The supabase client reuses channels with the same topic, so
             * two replications sharing the same client and tableName would
             * otherwise get the same channel object. Calling .on() on an
             * already-joined channel throws in realtime-js v2.101+, which
             * prevents startBefore() from running and leaves startPromise
             * forever unresolved.
             */
            const sub = options.client
                .channel(options.replicationIdentifier)
                .on(
                    'postgres_changes',
                    { event: '*', schema: 'public', table: options.tableName },
                    (payload: any) => {
                        /**
                         * We assume soft-deletes in supabase
                         * and therefore cleanup-hard-deletes
                         * are not relevant for the sync.
                         */
                        if (payload.eventType === 'DELETE') {
                            return;
                        }

                        if (options.pull?.queryBuilder) {
                            pullStream$.next('RESYNC');
                            return;
                        }

                        const id = payload.new[primaryPath];
                        openEvents.delete(id);
                        openEvents.set(id, {
                            id,
                            modified: payload.new[modifiedField]
                        });
                        eventQueue = eventQueue
                            .then(() => processOpenEvents())
                            .catch(() => pullStream$.next('RESYNC'));
                    }
                )
                .subscribe((status: string) => {
                    /**
                     * Trigger resync flag on reconnects
                     */
                    if (status === 'SUBSCRIBED') {
                        pullStream$.next('RESYNC');
                    }
                });
            return () => options.client.removeChannel(sub);
        });
        const startBefore = replicationState.start.bind(replicationState);
        replicationState.start = async () => {
            await startBefore();
            /**
             * Emit a RESYNC after startBefore() resolves so that
             * pull.stream$ is guaranteed to have a subscriber by now.
             * Without this, a SUBSCRIBED event emitted by the channel
             * before _start() subscribes to pull.stream$ would be
             * silently dropped, causing the initial resync to be missed.
             */
            replicationState.reSync();
        };
    }


    startReplicationOnLeaderShip(options.waitForLeadership, replicationState);
    return replicationState;
}


