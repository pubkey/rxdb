import type {
    Subscription
} from 'rxjs';
import type {
    HashFunction
} from '../../types/index.d.ts';
import type {
    ReplicationEndpointTesterOptions
} from './types.ts';
import {
    manyDocsSetup
} from './helpers.ts';

export type Requirement = 'pull' | 'stream' | 'attachments';

/**
 * Thrown inside of a check to end it with a 'failed' or 'skipped' status.
 */
export type CheckProblem = {
    isCheckProblem: true;
    status: 'failed' | 'skipped';
    message: string;
    recommendation?: string;
};

export type PullResult = {
    documents: any[];
    checkpoint: any;
};

export type PullAllResult = PullResult & {
    batchSizes: number[];
};

export type SchemaViolation = {
    source: string;
    doc: any;
    errors: string[];
};

export type TesterContext = {
    options: ReplicationEndpointTesterOptions<any, any>;
    /**
     * Returns the schema errors of a document
     * or an empty array when the document matches the schema.
     */
    validate: (doc: any) => string[];
    /**
     * Documents from the endpoint that do not match the schema.
     * They are collected during all checks and reported by the
     * documents-match-schema check, so that a single wrong field
     * does not make all other checks fail.
     */
    schemaViolations: SchemaViolation[];
    /**
     * Ids of documents that are written with an invalid state on purpose
     * and are therefore not checked against the schema.
     */
    skipSchemaIds: Set<string>;
    primaryPath: string;
    deletedField: string;
    batchSize: number;
    attachments: boolean;
    hashFunction: HashFunction;
    ignoreFields: string[];
    /**
     * Latest checkpoint that is known to the tester,
     * so that it does not have to pull the whole server state in each check.
     */
    checkpoint: any;
    /**
     * Last state of each test document that was accepted by the push handler.
     */
    written: Map<string, any>;
    idPrefix: string;
    idCounter: number;
    manyDocsSetup?: Promise<{ ids: string[]; pulled: PullAllResult; }>;
    /**
     * One subscription to pull.stream$ for the whole run,
     * so that the stream only has to connect once.
     */
    stream?: {
        subscription: Subscription;
        events: any[];
    };
};

export type Check = {
    id: string;
    title: string;
    requires: Requirement[];
    run: (ctx: TesterContext) => Promise<void>;
};
