/**
 * This plugin can be used to sync collections with a remote CouchDB endpoint.
 */
import {
    ensureNotFalsy,
    errorToPlainJson,
    flatClone,
    getFromMapOrThrow,
    now,
    promiseWait
} from '../../plugins/utils/index.ts';

import { RxDBLeaderElectionPlugin } from '../leader-election/index.ts';
import type {
    RxCollection,
    ReplicationPullOptions,
    ReplicationPushOptions,
    RxReplicationWriteToMasterRow,
    RxReplicationPullStreamItem,
    CouchdbChangesResult,
    CouchBulkDocResultRow,
    CouchAllDocsResponse,
    RxConflictHandler
} from '../../types/index.d.ts';
import {
    RxReplicationState,
    startReplicationOnLeaderShip
} from '../replication/index.ts';
import {
    addRxPlugin,
    newRxError,
    WithDeleted
} from '../../index.ts';

import { Subject } from 'rxjs';
import type {
    CouchDBCheckpointType,
    FetchMethodType,
    SyncOptionsCouchDB
} from './couchdb-types.ts';
import {
    couchDBDocToRxDocData,
    couchDBChangesDocsToRxDocData,
    mergeUrlQueryParams,
    couchSwapPrimaryToId,
    getDefaultFetch,
    getCouchDBResponseJson,
    removeCredentialsFromUrl
} from './couchdb-helper.ts';
import { awaitRetry, openStreamWhileStarted } from '../replication/replication-helper.ts';

export * from './couchdb-helper.ts';
export * from './couchdb-types.ts';

export class RxCouchDBReplicationState<RxDocType> extends RxReplicationState<RxDocType, CouchDBCheckpointType> {
    constructor(
        public readonly url: string,
        public fetch: FetchMethodType,
        public readonly replicationIdentifier: string,
        public readonly collection: RxCollection<RxDocType, any, any, any>,
        public readonly pull?: ReplicationPullOptions<RxDocType, CouchDBCheckpointType>,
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
 * Documentation: https://rxdb.info/replication-couchdb.html
 */
export function replicateCouchDB<RxDocType>(
    options: SyncOptionsCouchDB<RxDocType>
) {
    const collection = options.collection;
    const conflictHandler: RxConflictHandler<any> = collection.conflictHandler;
    addRxPlugin(RxDBLeaderElectionPlugin);
    const primaryPath = options.collection.schema.primaryPath;

    if (!options.url.endsWith('/')) {
        throw newRxError('RC_COUCHDB_1', {
            args: {
                collection: options.collection.name,
                url: options.url
            }
        });
    }

    options = flatClone(options);
    if (!options.url.endsWith('/')) {
        options.url = options.url + '/';
    }
    options.waitForLeadership = typeof options.waitForLeadership === 'undefined' ? true : options.waitForLeadership;
    const pullStream$: Subject<RxReplicationPullStreamItem<RxDocType, CouchDBCheckpointType>> = new Subject();
    let replicationPrimitivesPull: ReplicationPullOptions<RxDocType, CouchDBCheckpointType> | undefined;
    if (options.pull) {
        replicationPrimitivesPull = {
            async handler(
                lastPulledCheckpoint: CouchDBCheckpointType | undefined,
                batchSize: number
            ) {
                /**
                 * @link https://docs.couchdb.org/en/3.2.2-docs/api/database/changes.html
                 */
                const url = options.url + '_changes?' + mergeUrlQueryParams({
                    style: 'all_docs',
                    feed: 'normal',
                    include_docs: true,
                    since: lastPulledCheckpoint ? lastPulledCheckpoint.sequence : 0,
                    heartbeat: options.pull && options.pull.heartbeat ? options.pull.heartbeat : 60000,
                    limit: batchSize,
                    seq_interval: batchSize
                });

                const response = await replicationState.fetch(url);
                const jsonResponse: CouchdbChangesResult = await response.json();
                if (!jsonResponse.results) {
                    throw newRxError('RC_COUCHDB_2', {
                        args: { jsonResponse }
                    });
                }
                const documents: WithDeleted<RxDocType>[] = await couchDBChangesDocsToRxDocData(
                    collection,
                    jsonResponse.results.map(row => ensureNotFalsy(row.doc))
                );
                const checkpoint = {
                    sequence: jsonResponse.last_seq
                };
                /**
                 * Tombstones of documents that are not stored locally
                 * and design documents are not returned. So a full page of changes can result
                 * in fewer documents than the batchSize, which the replication
                 * would see as the end of the data.
                 * In that case the next page is fetched and added to the result.
                 */
                if (
                    documents.length < batchSize &&
                    jsonResponse.results.length === batchSize
                ) {
                    const next = await ensureNotFalsy(replicationPrimitivesPull).handler(
                        checkpoint,
                        batchSize
                    );
                    return {
                        documents: documents.concat(next.documents),
                        checkpoint: next.checkpoint
                    };
                }
                return {
                    documents,
                    checkpoint
                };
            },
            batchSize: ensureNotFalsy(options.pull).batchSize,
            modifier: ensureNotFalsy(options.pull).modifier,
            stream$: pullStream$.asObservable(),
            initialCheckpoint: options.pull.initialCheckpoint
        };
    }

    /**
     * Fetches the current master states of the given document ids, including the deleted ones.
     * The _all_docs endpoint does not return the body of a deleted document,
     * so the deleted states are fetched with a second request to _bulk_get.
     * Documents that never existed are not in the returned map.
     * @link https://docs.couchdb.org/en/stable/api/database/bulk-api.html#db-bulk-get
     */
    async function fetchMasterStates(ids: string[]): Promise<Map<string, any>> {
        const ret = new Map<string, any>();
        const docsByIdUrl = options.url + '_all_docs?' + mergeUrlQueryParams({});
        const docsByIdResponse = await replicationState.fetch(
            docsByIdUrl,
            {
                method: 'POST',
                headers: {
                    'content-type': 'application/json'
                },
                body: JSON.stringify({
                    keys: ids,
                    include_docs: true
                })
            }
        );
        const docsByIdRows = await getCouchDBResponseJson<CouchAllDocsResponse>(
            docsByIdResponse,
            docsByIdUrl,
            json => !!json && Array.isArray(json.rows)
        );
        const deletedDocs: { id: string; rev: string; }[] = [];
        docsByIdRows.rows.forEach(row => {
            if (row.doc) {
                ret.set(row.id, row.doc);
            } else if (row.value && row.value.deleted) {
                deletedDocs.push({ id: row.id, rev: row.value.rev });
            }
        });
        if (deletedDocs.length === 0) {
            return ret;
        }

        const bulkGetUrl = options.url + '_bulk_get?' + mergeUrlQueryParams({});
        const bulkGetResponse = await replicationState.fetch(
            bulkGetUrl,
            {
                method: 'POST',
                headers: {
                    'content-type': 'application/json'
                },
                body: JSON.stringify({ docs: deletedDocs })
            }
        );
        const bulkGetJson = await getCouchDBResponseJson<{ results: { id: string; docs: { ok?: any; }[]; }[]; }>(
            bulkGetResponse,
            bulkGetUrl,
            json => !!json && Array.isArray(json.results)
        );
        bulkGetJson.results.forEach(result => {
            const found = result.docs.find(d => d.ok);
            if (found) {
                ret.set(result.id, found.ok);
            }
        });
        return ret;
    }

    /**
     * A document that was deleted with a DELETE request is stored
     * in CouchDB as a tombstone that only contains _id, _rev and _deleted.
     * The missing fields of such a master state are taken from the pushed row
     * so that the state matches the schema of the collection.
     */
    function masterStateToDocData(
        couchDoc: any,
        pushRow: RxReplicationWriteToMasterRow<RxDocType>
    ): WithDeleted<RxDocType> {
        const docData = couchDBDocToRxDocData<RxDocType>(primaryPath, couchDoc);
        const isTombstoneWithoutBody = docData._deleted &&
            Object.keys(docData).every(key => key === primaryPath || key.startsWith('_'));
        if (!isTombstoneWithoutBody) {
            return docData;
        }
        return Object.assign(
            {},
            pushRow.assumedMasterState ? pushRow.assumedMasterState : pushRow.newDocumentState,
            docData
        );
    }

    let replicationPrimitivesPush: ReplicationPushOptions<RxDocType> | undefined;
    if (options.push) {
        replicationPrimitivesPush = {
            async handler(
                rows: RxReplicationWriteToMasterRow<RxDocType>[]
            ) {
                const conflicts: WithDeleted<RxDocType>[] = [];
                const pushRowsById = new Map<string, RxReplicationWriteToMasterRow<RxDocType>>();
                rows.forEach(row => {
                    const id = (row.newDocumentState as any)[primaryPath];
                    pushRowsById.set(id, row);
                });

                /**
                 * First get the current master state from the remote
                 * to check for conflicts
                 */
                const masterStateById = await fetchMasterStates(
                    rows.map(row => (row.newDocumentState as any)[primaryPath])
                );
                const nonConflictRows: typeof rows = [];
                const remoteRevById = new Map<string, string>();
                rows.forEach(pushRow => {
                    const id = (pushRow.newDocumentState as any)[primaryPath];
                    const masterState = masterStateById.get(id);
                    if (!masterState) {
                        nonConflictRows.push(pushRow);
                        return;
                    }
                    const realMasterState = masterStateToDocData(masterState, pushRow);
                    if (
                        pushRow.assumedMasterState &&
                        conflictHandler.isEqual(realMasterState, pushRow.assumedMasterState, 'couchdb-push-1')
                    ) {
                        /**
                         * CouchDB rejects a write that contains the revision of a deleted document.
                         * To write a deleted document again, the write must contain no revision.
                         * Writing a deleted state on top of a deleted document is not possible,
                         * so such a row is not sent because the document is already deleted.
                         */
                        if (!masterState._deleted) {
                            remoteRevById.set(id, masterState._rev);
                            nonConflictRows.push(pushRow);
                        } else if (!pushRow.newDocumentState._deleted) {
                            nonConflictRows.push(pushRow);
                        }
                    } else {
                        conflicts.push(realMasterState);
                    }
                });

                /**
                 * @link https://docs.couchdb.org/en/3.2.2-docs/api/database/bulk-api.html#db-bulk-docs
                 */
                const url = options.url + '_bulk_docs?' + mergeUrlQueryParams({});
                const body = {
                    docs: nonConflictRows.map(row => {
                        const docId = (row.newDocumentState as any)[primaryPath];
                        const sendDoc = flatClone(row.newDocumentState);
                        if (remoteRevById.has(docId)) {
                            (sendDoc as any)._rev = getFromMapOrThrow(remoteRevById, docId);
                        }
                        return couchSwapPrimaryToId(collection.schema.primaryPath, sendDoc);
                    })
                };

                const response = await replicationState.fetch(
                    url,
                    {
                        method: 'POST',
                        headers: {
                            'content-type': 'application/json'
                        },
                        body: JSON.stringify(body)
                    }
                );
                const responseJson = await getCouchDBResponseJson<CouchBulkDocResultRow[]>(
                    response,
                    url,
                    json => Array.isArray(json)
                );

                // get conflicting writes
                const conflictAgainIds: string[] = [];
                responseJson.forEach(writeResultRow => {
                    const isConflict = writeResultRow.error === 'conflict';
                    if (!writeResultRow.ok && !isConflict) {
                        throw newRxError('RC_COUCHDB_3', {
                            url: removeCredentialsFromUrl(url),
                            status: response.status,
                            body: writeResultRow
                        });
                    }
                    if (isConflict) {
                        conflictAgainIds.push(writeResultRow.id);
                    }
                });

                if (conflictAgainIds.length === 0) {
                    return conflicts;
                }

                const conflictStateById = await fetchMasterStates(conflictAgainIds);
                conflictAgainIds.forEach(id => {
                    const masterState = conflictStateById.get(id);
                    if (masterState) {
                        conflicts.push(masterStateToDocData(masterState, getFromMapOrThrow(pushRowsById, id)));
                    }
                });

                return conflicts;
            },
            batchSize: options.push.batchSize,
            modifier: options.push.modifier,
            initialCheckpoint: options.push.initialCheckpoint
        };
    }

    const replicationState = new RxCouchDBReplicationState<RxDocType>(
        options.url,
        options.fetch ? options.fetch : getDefaultFetch(),
        options.replicationIdentifier,
        collection,
        replicationPrimitivesPull,
        replicationPrimitivesPush,
        options.live,
        options.retryTime,
        options.autoStart
    );

    /**
     * Use long polling to get live changes for the pull.stream$
     */
    if (options.live && options.pull) {
        openStreamWhileStarted(replicationState, () => {
            const abortController = new AbortController();
            let since: string | number = 'now';
            const batchSize = options.pull && options.pull.batchSize ? options.pull.batchSize : 20;

            (async () => {
                let lastRequestStartTime = now();
                while (!abortController.signal.aborted) {
                    const url = options.url + '_changes?' + mergeUrlQueryParams({
                        style: 'all_docs',
                        feed: 'longpoll',
                        since,
                        include_docs: true,
                        heartbeat: options.pull && options.pull.heartbeat ? options.pull.heartbeat : 60000,
                        limit: batchSize,
                        seq_interval: batchSize
                    });

                    let jsonResponse: CouchdbChangesResult;
                    try {
                        lastRequestStartTime = now();
                        jsonResponse = await getCouchDBResponseJson<CouchdbChangesResult>(
                            await replicationState.fetch(url, { signal: abortController.signal }),
                            url,
                            json => !!json && Array.isArray(json.results)
                        );
                    } catch (err: any) {
                        if (abortController.signal.aborted) {
                            return;
                        }
                        replicationState.subjects.error.next(
                            newRxError('RC_STREAM', {
                                args: { url },
                                error: errorToPlainJson(err)
                            })
                        );

                        if (lastRequestStartTime < (now() - replicationState.retryTime)) {
                            /**
                             * Last request start was long ago,
                             * so we directly retry.
                             * This mostly happens on timeouts
                             * which are normal behavior for long polling requests.
                             */
                            await promiseWait(0);
                        } else {
                            // await next tick here otherwise we could go in to a 100% CPU blocking cycle.
                            await awaitRetry(
                                collection,
                                replicationState.retryTime
                            );
                        }
                        /**
                         * When since is still 'now', the next longpoll request
                         * would miss the changes that happened on the server
                         * while the requests failed. A RESYNC runs the
                         * checkpoint based pull which fetches them.
                         */
                        pullStream$.next('RESYNC');
                        continue;
                    }
                    const documents: WithDeleted<RxDocType>[] = await couchDBChangesDocsToRxDocData(
                        collection,
                        jsonResponse.results.map(row => ensureNotFalsy(row.doc))
                    );
                    const requestedSince = since;
                    since = jsonResponse.last_seq;

                    if (requestedSince === 'now') {
                        /**
                         * The server resolves 'now' when the request arrives,
                         * so changes between the last pulled checkpoint and
                         * that moment are not part of this response.
                         * Emitting its last_seq as checkpoint would skip them,
                         * so a RESYNC runs the checkpoint based pull instead.
                         */
                        pullStream$.next('RESYNC');
                        continue;
                    }

                    pullStream$.next({
                        documents,
                        checkpoint: {
                            sequence: jsonResponse.last_seq
                        }
                    });
                }
            })();
            return () => abortController.abort();
        });
    }

    startReplicationOnLeaderShip(options.waitForLeadership, replicationState);

    return replicationState;
}
