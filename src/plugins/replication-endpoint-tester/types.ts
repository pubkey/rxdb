import type { Observable } from 'rxjs';
import type {
    HashFunction,
    MaybePromise,
    WithDeleted,
    ReplicationPullHandler,
    ReplicationPushHandler,
    RxJsonSchema,
    RxReplicationPullStreamItem
} from '../../types/index.d.ts';

export type ReplicationEndpointTesterOptions<RxDocType, CheckpointType = any> = {
    /**
     * The same pull options that are given to replicateRxCollection().
     * Checks that need a missing handler are skipped.
     */
    pull?: {
        handler: ReplicationPullHandler<RxDocType, CheckpointType>;
        stream$?: Observable<RxReplicationPullStreamItem<RxDocType, CheckpointType>>;
        /**
         * Batch size that is used when the tester reads the server state.
         * The tester never calls the pull handler with a larger batchSize,
         * so set it when the server only accepts batch sizes up to a limit.
         * [default=100]
         */
        batchSize?: number;
        /**
         * The same pull.modifier that is given to the replication.
         * It runs on the documents of the pull handler, the pull stream
         * and the conflicts of the push handler.
         * (optional)
         */
        modifier?: (docData: any) => MaybePromise<WithDeleted<RxDocType>>;
    };
    /**
     * The same push options that are given to replicateRxCollection().
     */
    push?: {
        handler: ReplicationPushHandler<RxDocType>;
        /**
         * The same push.modifier that is given to the replication.
         * It runs on the newDocumentState and the assumedMasterState
         * of each row before the row is sent to the push handler.
         * (optional)
         */
        modifier?: (docData: WithDeleted<RxDocType>) => MaybePromise<any | null>;
    };
    /**
     * Writes documents to the backend without the push handler,
     * for example directly into the database or with an admin API.
     * Use it to test a pull-only endpoint: the pull and stream checks
     * then write their test documents with this function.
     * The documents have the format of the collection, the push.modifier
     * is not applied to them. The deleted flag is in the deletedField.
     * A deleted document must be stored as deleted and not be removed.
     * Not used when push.handler is given.
     * (optional)
     */
    writeDocuments?: (documents: WithDeleted<RxDocType>[]) => Promise<void>;
    /**
     * The schema of the collection that is replicated with the endpoint.
     * The tester reads the primary key from it and validates
     * all pushed and pulled documents against it.
     */
    schema: RxJsonSchema<RxDocType>;
    /**
     * Name of the field that flags a document as deleted.
     * Must be equal to the deletedField of the replication.
     * [default='_deleted']
     */
    deletedField?: string;
    /**
     * Creates a new valid test document with the given primary key.
     * The tester writes these documents to the endpoint.
     */
    createDocument: (id: string) => RxDocType;
    /**
     * Returns a changed version of the given document with the same primary key.
     * Each call must return a state that is different from the given one,
     * like (doc) => ({ ...doc, priority: doc.priority + 1 })
     */
    modifyDocument: (doc: RxDocType) => RxDocType;
    /**
     * Fields of the documents that the server sets by itself, like 'updatedAt'.
     * The server can change the value of these fields on a write,
     * so they are ignored when a pushed document is compared with the server state.
     * [default=[]]
     */
    serverFields?: string[];
    /**
     * Set this to true when the collection has attachments
     * and the endpoint replicates them. The test documents then
     * contain the _attachments field and the attachment checks are run.
     * [default=false]
     */
    attachments?: boolean;
    /**
     * Creates the digest of the attachment data.
     * Must be equal to the hashFunction of the RxDatabase.
     * [default=sha256]
     */
    hashFunction?: HashFunction;
    /**
     * Time in milliseconds to wait after each push
     * before the state is pulled. Use it for eventually consistent backends.
     * [default=0]
     */
    waitAfterPush?: number;
    /**
     * Time in milliseconds to wait for an event on the pull.stream$.
     * [default=3000]
     */
    streamTimeout?: number;
    /**
     * Time in milliseconds to wait after subscribing to pull.stream$
     * before a write is made, so that the stream can connect.
     * [default=200]
     */
    streamWarmup?: number;
    /**
     * If true, all test documents are flagged as deleted when the checks have finished.
     * This needs a push.handler or writeDocuments.
     * [default=true]
     */
    cleanup?: boolean;
    /**
     * Ids of checks that are not run.
     * Use this when the endpoint cannot fulfill a check by design,
     * for example when the backend stores no deleted documents.
     * (optional)
     */
    skipChecks?: string[];
};

export type ReplicationEndpointTestStatus = 'passed' | 'failed' | 'warning' | 'skipped';

export type ReplicationEndpointTestResult = {
    /**
     * Stable identifier of the check, like 'push-conflict-update'.
     */
    id: string;
    title: string;
    status: ReplicationEndpointTestStatus;
    /**
     * What the endpoint did wrong.
     * Not set when the check has passed.
     */
    message?: string;
    /**
     * How the endpoint can be fixed.
     * Not set when the check has passed.
     */
    recommendation?: string;
};

export type ReplicationEndpointTestReport = {
    /**
     * True when no check has failed.
     * Warnings and skipped checks do not set this to false.
     */
    ok: boolean;
    results: ReplicationEndpointTestResult[];
    counts: Record<ReplicationEndpointTestStatus, number>;
};
