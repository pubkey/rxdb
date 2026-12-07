/**
 * this plugin adds the RxCollection.syncGraphQl()-function to rxdb
 * you can use it to sync collections with a remote graphql endpoint.
 */
import {
    ensureNotFalsy,
    errorToPlainJson,
    flatClone,
    PROMISE_RESOLVE_VOID,
    randomToken,
    toArray
} from '../../plugins/utils/index.ts';

import {
    getDataFromResult,
    graphQLRequest
} from './helper.ts';

import { RxDBLeaderElectionPlugin } from '../leader-election/index.ts';
import type {
    RxCollection,
    ReplicationPullOptions,
    ReplicationPushOptions,
    RxReplicationWriteToMasterRow,
    GraphQLServerUrl,
    RxReplicationPullStreamItem,
    RxGraphQLReplicationQueryBuilderResponseObject,
    RxGraphQLReplicationClientState,
    ById
} from '../../types/index.d.ts';
import {
    RxReplicationState,
    startReplicationOnLeaderShip
} from '../replication/index.ts';
import { openStreamWhileStarted } from '../replication/replication-helper.ts';
import {
    addRxPlugin,
    SyncOptionsGraphQL,
    WithDeleted
} from '../../index.ts';

import {
    removeGraphQLWebSocketRef,
    getGraphQLWebSocket
} from './graphql-websocket.ts';
import { Subject } from 'rxjs';
import { newRxError } from '../../rx-error.ts';


export class RxGraphQLReplicationState<RxDocType, CheckpointType> extends RxReplicationState<RxDocType, CheckpointType> {
    constructor(
        public readonly url: GraphQLServerUrl,
        public readonly clientState: RxGraphQLReplicationClientState,
        public readonly replicationIdentifier: string,
        public readonly collection: RxCollection<RxDocType, any, any, any>,
        public readonly deletedField: string,
        public readonly pull?: ReplicationPullOptions<RxDocType, CheckpointType>,
        public readonly push?: ReplicationPushOptions<RxDocType>,
        public readonly live?: boolean,
        public retryTime?: number,
        public autoStart?: boolean,
        public readonly customFetch?: WindowOrWorkerGlobalScope['fetch']
    ) {
        super(
            replicationIdentifier,
            collection,
            deletedField,
            pull,
            push,
            live,
            retryTime,
            autoStart
        );
    }

    setHeaders(headers: ById<string>): void {
        this.clientState.headers = flatClone(headers);
    }

    setCredentials(credentials: RequestCredentials | undefined) {
        this.clientState.credentials = credentials;
    }

    graphQLRequest(
        queryParams: RxGraphQLReplicationQueryBuilderResponseObject
    ) {
        return graphQLRequest(
            this.customFetch ?? fetch,
            ensureNotFalsy(this.url.http),
            this.clientState,
            queryParams
        );
    }
}

export function replicateGraphQL<RxDocType, CheckpointType>(
    {
        collection,
        url,
        headers = {},
        credentials,
        deletedField = '_deleted',
        waitForLeadership = true,
        pull,
        push,
        live = true,
        fetch: customFetch,
        retryTime = 1000 * 5, // in ms
        autoStart = true,
        replicationIdentifier
    }: SyncOptionsGraphQL<RxDocType, CheckpointType>
): RxGraphQLReplicationState<RxDocType, CheckpointType> {
    addRxPlugin(RxDBLeaderElectionPlugin);
    /**
     * We use this object to store the GraphQL client
     * so we can later swap out the client inside of the replication handlers.
     */
    const mutateableClientState = {
        headers,
        credentials
    };


    const pullStream$: Subject<RxReplicationPullStreamItem<RxDocType, CheckpointType>> = new Subject();

    let replicationPrimitivesPull: ReplicationPullOptions<RxDocType, CheckpointType> | undefined;
    if (pull) {
        replicationPrimitivesPull = {
            async handler(
                lastPulledCheckpoint: CheckpointType | undefined,
                pullBatchSize: number
            ) {
                const pullGraphQL = await pull.queryBuilder(lastPulledCheckpoint, pullBatchSize);
                const result = await graphqlReplicationState.graphQLRequest(pullGraphQL);
                if (result.errors) {
                    throw result.errors;
                }
                let data: any = getDataFromResult(result, pull.dataPath);
                if (pull.responseModifier) {
                    data = await pull.responseModifier(
                        data,
                        'handler',
                        lastPulledCheckpoint
                    );
                }

                const docsData: WithDeleted<RxDocType>[] = data.documents;
                const newCheckpoint = data.checkpoint;

                return {
                    documents: docsData,
                    checkpoint: newCheckpoint
                };
            },
            batchSize: pull.batchSize,
            modifier: pull.modifier,
            stream$: pullStream$.asObservable()
        };
    }
    let replicationPrimitivesPush: ReplicationPushOptions<RxDocType> | undefined;
    if (push) {
        replicationPrimitivesPush = {
            async handler(
                rows: RxReplicationWriteToMasterRow<RxDocType>[]
            ) {
                const pushObj = await push.queryBuilder(rows);
                const result = await graphqlReplicationState.graphQLRequest(pushObj);

                if (result.errors) {
                    throw result.errors;
                }
                let data: any = getDataFromResult(result, push.dataPath);
                if (push.responseModifier) {
                    data = await push.responseModifier(
                        data,
                    );
                }

                return data;
            },
            batchSize: push.batchSize,
            modifier: push.modifier
        };
    }

    const graphqlReplicationState = new RxGraphQLReplicationState(
        url,
        mutateableClientState,
        replicationIdentifier,
        collection,
        deletedField,
        replicationPrimitivesPull,
        replicationPrimitivesPush,
        live,
        retryTime,
        autoStart,
        customFetch
    );

    const mustUseSocket = url.ws &&
        pull &&
        pull.streamQueryBuilder &&
        live;

    if (mustUseSocket) {
        const wsUrl = ensureNotFalsy(url.ws);
        /**
         * A websocket client is only shared with other replications
         * when it does not depend on the headers or wsOptions of this replication.
         */
        const wsSocketKey = pull.includeWsHeaders || pull.wsOptions ? wsUrl + '|' + randomToken(10) : wsUrl;
        openStreamWhileStarted(graphqlReplicationState, () => {
            const httpHeaders = pull.includeWsHeaders ? () => mutateableClientState.headers : undefined;
            const wsClient = getGraphQLWebSocket(wsUrl, httpHeaders, pull.wsOptions, wsSocketKey);

            const streamQueryBuilder = ensureNotFalsy(pull.streamQueryBuilder);
            const query: any = streamQueryBuilder(mutateableClientState.headers);

            let closed = false;
            let processStreamResponses: Promise<void> = PROMISE_RESOLVE_VOID;
            const removeConnectedListener = wsClient.on('connected', () => {
                /**
                 * graphql-ws sends the same query object again when it subscribes on a new connection.
                 * Updating that object ensures that the stream query
                 * is built from the headers that are set at that time.
                 */
                Object.assign(query, streamQueryBuilder(mutateableClientState.headers));
                pullStream$.next('RESYNC');
            });

            const unsubscribe = wsClient.subscribe(
                query,
                {
                    next: (streamResponse: any) => {
                        processStreamResponses = processStreamResponses.then(async () => {
                            try {
                                if (streamResponse.errors) {
                                    throw streamResponse.errors;
                                }
                                const firstField = Object.keys(streamResponse.data)[0];
                                let data = streamResponse.data[firstField];
                                if (pull.responseModifier) {
                                    data = await pull.responseModifier(
                                        data,
                                        'stream'
                                    );
                                }
                                pullStream$.next(data);
                            } catch (err: any | Error | Error[]) {
                                graphqlReplicationState.subjects.error.next(
                                    newRxError('RC_STREAM', {
                                        errors: toArray(err).map(er => errorToPlainJson(er)),
                                        direction: 'pull'
                                    })
                                );
                                /**
                                 * The documents of the failed event
                                 * are fetched by the checkpoint iteration instead.
                                 */
                                pullStream$.next('RESYNC');
                            }
                        });
                    },
                    error: (error: any) => {
                        processStreamResponses = processStreamResponses.then(() => {
                            if (!closed) {
                                pullStream$.error(error);
                            }
                        });
                    },
                    complete: () => {
                        processStreamResponses = processStreamResponses.then(() => {
                            if (!closed) {
                                pullStream$.complete();
                            }
                        });
                    }
                });
            return () => {
                closed = true;
                removeConnectedListener();
                unsubscribe();
                removeGraphQLWebSocketRef(wsSocketKey);
            };
        });
    }

    const cancelBefore = graphqlReplicationState.cancel.bind(graphqlReplicationState);
    graphqlReplicationState.cancel = () => {
        if (!graphqlReplicationState.isStopped()) {
            pullStream$.complete();
        }
        return cancelBefore();
    };

    startReplicationOnLeaderShip(waitForLeadership, graphqlReplicationState);
    return graphqlReplicationState;
}

export * from './helper.ts';
export * from './graphql-schema-from-rx-schema.ts';
export * from './query-builder-from-rx-schema.ts';
export * from './graphql-websocket.ts';

