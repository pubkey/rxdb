import assert from 'assert';
import { Observable, concatMap } from 'rxjs';
import { rxStorageInstanceToReplicationHandler } from '../../replication-protocol/index.ts';
import type {
    DeepReadonly,
    ReplicationPullHandler,
    ReplicationPushHandler,
    RxCollection,
    RxReplicationPullStreamItem,
    RxReplicationWriteToMasterRow
} from '../../types';
import { deepEqual } from '../utils/index.ts';
import type { RxReplicationState } from '../replication/index.ts';
import {
    testReplicationEndpoint,
    replicationEndpointTestReportToString
} from '../replication-endpoint-tester/index.ts';
import type {
    ReplicationEndpointTestReport,
    ReplicationEndpointTesterOptions
} from '../replication-endpoint-tester/index.ts';

/**
 * Creates a pull handler that always returns
 * all documents.
*/
export function getPullHandler<RxDocType, CheckpointType>(
    remoteCollection: RxCollection<RxDocType, {}, {}, {}>
): ReplicationPullHandler<RxDocType, CheckpointType> {
    const helper = rxStorageInstanceToReplicationHandler<RxDocType, CheckpointType>(
        remoteCollection.storageInstance,
        remoteCollection.database.conflictHandler as any,
        remoteCollection.database.token
    );
    const handler: ReplicationPullHandler<RxDocType, CheckpointType> = async (
        latestPullCheckpoint: CheckpointType | undefined,
        batchSize: number
    ) => {
        const result = await helper.masterChangesSince(latestPullCheckpoint, batchSize);
        return result;
    };
    return handler;
}
export function getPullStream<RxDocType>(
    remoteCollection: RxCollection<RxDocType, {}, {}, {}>
): Observable<RxReplicationPullStreamItem<RxDocType, any>> {
    const helper = rxStorageInstanceToReplicationHandler(
        remoteCollection.storageInstance,
        remoteCollection.conflictHandler,
        remoteCollection.database.token
    );
    return helper.masterChangeStream$;
}
export function getPushHandler<RxDocType>(
    remoteCollection: RxCollection<RxDocType, {}, {}, {}>
): ReplicationPushHandler<RxDocType> {
    const helper = rxStorageInstanceToReplicationHandler(
        remoteCollection.storageInstance,
        remoteCollection.conflictHandler,
        remoteCollection.database.token
    );
    const handler: ReplicationPushHandler<RxDocType> = async (
        rows: RxReplicationWriteToMasterRow<RxDocType>[]
    ) => {
        const result = await helper.masterWrite(rows);
        return result;
    };
    return handler;
}


export async function ensureEqualState<RxDocType>(
    collectionA: RxCollection<RxDocType>,
    collectionB: RxCollection<RxDocType>,
    context?: string
) {
    const [
        docsA,
        docsB
    ] = await Promise.all([
        collectionA.find().exec().then(docs => docs.map(d => d.toJSON(true))),
        collectionB.find().exec().then(docs => docs.map(d => d.toJSON(true)))
    ]);

    docsA.forEach((docA, idx) => {
        const docB = docsB[idx];
        const cleanDocToCompare = (doc: DeepReadonly<RxDocType>) => {
            return Object.assign({}, doc, {
                _meta: undefined,
                _rev: undefined
            });
        };


        if (!deepEqual(
            cleanDocToCompare(docA),
            cleanDocToCompare(docB)
        )) {
            console.log('## ERROR: State not equal (context: "' + context + '")');
            console.log(JSON.stringify(docA, null, 4));
            console.log(JSON.stringify(docB, null, 4));
            throw new Error('STATE not equal (context: "' + context + '")');
        }
    });
}


/**
 * Runs the replication endpoint tester against the handlers
 * of a replication state and throws when the endpoint
 * does not follow the replication protocol.
 * The modifiers and the deletedField of the replication are applied like RxDB does it,
 * so that the handlers get the documents in the format of the backend.
 */
export async function ensureReplicationEndpointIsValid<RxDocType>(
    replicationState: RxReplicationState<RxDocType, any>,
    options: Pick<ReplicationEndpointTesterOptions<RxDocType>, 'createDocument' | 'modifyDocument'> &
        Partial<ReplicationEndpointTesterOptions<RxDocType>>,
    /**
     * Set this to true when the events of the pull.stream$ do not come from the backend,
     * like when the clients signal their writes to each other.
     */
    withoutStream: boolean = false
): Promise<ReplicationEndpointTestReport> {
    const pull = replicationState.pull;
    const push = replicationState.push;
    const pullModifier = pull && pull.modifier ? pull.modifier : (d: any) => d;
    const pushModifier = push && push.modifier ? push.modifier : (d: any) => d;
    const deletedField = replicationState.deletedField;
    const renameField = (doc: any, from: string, to: string) => {
        if (from === to) {
            return doc;
        }
        const ret = Object.assign({}, doc);
        ret[to] = !!ret[from];
        delete ret[from];
        return ret;
    };
    const modifyPulled = (docs: any[]) => Promise.all(
        docs.map(d => pullModifier(renameField(d, deletedField, '_deleted')))
    );
    const modifyPushed = async (doc: any) => renameField(await pushModifier(doc), '_deleted', deletedField);
    const report = await testReplicationEndpoint<any>({
        primaryPath: replicationState.collection.schema.primaryPath as string,
        pull: pull ? {
            batchSize: pull.batchSize,
            handler: async (checkpoint, batchSize) => {
                const result = await pull.handler(checkpoint, batchSize);
                return {
                    checkpoint: result.checkpoint,
                    documents: await modifyPulled(result.documents)
                };
            },
            stream$: pull.stream$ && !withoutStream ? pull.stream$.pipe(
                concatMap(async (event) => event === 'RESYNC' ? event : {
                    checkpoint: event.checkpoint,
                    documents: await modifyPulled(event.documents)
                })
            ) as any : undefined
        } : undefined,
        push: push ? {
            handler: async (rows) => {
                const useRows = await Promise.all(rows.map(async (row) => ({
                    newDocumentState: await modifyPushed(row.newDocumentState),
                    assumedMasterState: row.assumedMasterState ? await modifyPushed(row.assumedMasterState) : undefined
                })));
                return modifyPulled(await push.handler(useRows));
            }
        } : undefined,
        ...options
    });
    assert.strictEqual(
        report.ok,
        true,
        replicationEndpointTestReportToString(report)
    );
    return report;
}
