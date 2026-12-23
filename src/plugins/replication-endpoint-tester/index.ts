/**
 * Runs a suite of checks against the push handler, the pull handler
 * and the pull stream of a replication endpoint.
 * The checks only call the handlers, so no RxDatabase is required.
 */
import {
    defaultHashSha256,
    randomToken
} from '../utils/index.ts';
import type {
    RxReplicationState
} from '../replication/index.ts';
import {
    newRxError
} from '../../rx-error.ts';
import {
    getPrimaryFieldOfPrimaryKey
} from '../../rx-schema-helper.ts';
import type {
    ReplicationEndpointTestReport,
    ReplicationEndpointTestResult,
    ReplicationEndpointTestStatus,
    ReplicationEndpointTesterOptions
} from './types.ts';
import type {
    Requirement,
    CheckProblem,
    TesterContext,
    Check
} from './internal-types.ts';
import {
    RECOMMENDATIONS
} from './recommendations.ts';
import {
    json,
    createSchemaValidator,
    push,
    cleanup
} from './helpers.ts';
import {
    applyModifiers
} from './modifiers.ts';
import { BASIC_CHECKS } from './checks/checks-basic.ts';
import { PUSH_CHECKS } from './checks/checks-push.ts';
import { PULL_CHECKS } from './checks/checks-pull.ts';
import { STREAM_CHECKS } from './checks/checks-stream.ts';
import { ATTACHMENT_CHECKS } from './checks/checks-attachments.ts';
import { SCHEMA_CHECKS } from './checks/checks-schema.ts';

export * from './types.ts';

const CHECKS: Check[] = [
    ...BASIC_CHECKS,
    ...PUSH_CHECKS,
    ...PULL_CHECKS,
    ...STREAM_CHECKS,
    ...ATTACHMENT_CHECKS,
    ...SCHEMA_CHECKS
];

export async function testReplicationEndpoint<RxDocType, CheckpointType>(
    /**
     * NoInfer ensures that the document type and the checkpoint type
     * are given as generics and are not inferred from the options.
     */
    givenOptions: NoInfer<ReplicationEndpointTesterOptions<RxDocType, CheckpointType>>
): Promise<ReplicationEndpointTestReport> {
    if (!givenOptions.push) {
        throw newRxError('RET3');
    }
    const options = applyModifiers(givenOptions);
    const deletedField = options.deletedField ?? '_deleted';
    const ctx: TesterContext = {
        options,
        validate: createSchemaValidator({ options, deletedField }),
        schemaViolations: [],
        skipSchemaIds: new Set(),
        primaryPath: getPrimaryFieldOfPrimaryKey(options.schema.primaryKey) as string,
        deletedField,
        batchSize: (options.pull && options.pull.batchSize) || 100,
        attachments: !!options.attachments,
        ignoreFields: options.serverFields || [],
        hashFunction: options.hashFunction || defaultHashSha256,
        checkpoint: undefined,
        written: new Map(),
        idPrefix: 'rxdb-endpoint-test-' + randomToken(10),
        idCounter: 0
    };
    const available: Record<Requirement, boolean> = {
        pull: !!options.pull,
        stream: !!(options.pull && options.pull.stream$),
        attachments: !!options.attachments
    };
    if (options.skipChecks) {
        const unknownIds = options.skipChecks.filter(id => !CHECKS.some(check => check.id === id));
        if (unknownIds.length > 0) {
            throw newRxError('RET2', {
                ids: unknownIds
            });
        }
    }
    const results: ReplicationEndpointTestResult[] = [];
    for (const check of CHECKS) {
        const result: ReplicationEndpointTestResult = {
            id: check.id,
            title: check.title,
            status: 'passed'
        };
        results.push(result);
        if (options.skipChecks && options.skipChecks.includes(check.id)) {
            result.status = 'skipped';
            result.message = 'Not run because the check is listed in the skipChecks option.';
            continue;
        }
        const missing = check.requires.filter(requirement => !available[requirement]);
        if (missing.length > 0) {
            result.status = 'skipped';
            const labels: Record<Requirement, string> = {
                pull: 'pull.handler',
                stream: 'pull.stream$',
                attachments: 'attachments: true'
            };
            result.message = 'Not run because the options contain no ' + missing.map(m => labels[m]).join(' and no ') + '.';
            continue;
        }
        try {
            await check.run(ctx);
        } catch (err: any) {
            if (err && err.isCheckProblem) {
                result.status = (err as CheckProblem).status;
                result.message = (err as CheckProblem).message;
                if ((err as CheckProblem).recommendation) {
                    result.recommendation = (err as CheckProblem).recommendation;
                }
            } else {
                result.status = 'failed';
                result.message = 'A handler threw an error: ' + (err && err.message ? err.message : json(err));
                result.recommendation = RECOMMENDATIONS.handlerThrew;
            }
        }
        let cleanupProblem: string | undefined;
        try {
            const remainingIds = await cleanup(ctx);
            if (remainingIds.length > 0) {
                cleanupProblem = 'The push handler returned conflicts for the deletes of the test documents ' + json(remainingIds) + '.';
            }
        } catch (err: any) {
            cleanupProblem = 'A handler threw an error: ' + (err && err.message ? err.message : json(err));
        }
        if (cleanupProblem && result.status === 'passed') {
            result.status = 'failed';
            result.message = 'The test documents of this check could not be flagged as deleted after the check. ' + cleanupProblem;
            result.recommendation = RECOMMENDATIONS.cleanupFailed;
        }
    }

    if (ctx.stream) {
        ctx.stream.subscription.unsubscribe();
    }

    const counts: Record<ReplicationEndpointTestStatus, number> = {
        passed: 0,
        failed: 0,
        skipped: 0
    };
    results.forEach(result => counts[result.status]++);
    return {
        ok: counts.failed === 0,
        results,
        counts
    };
}

const STATUS_LABELS: Record<ReplicationEndpointTestStatus, string> = {
    passed: 'PASSED ',
    failed: 'FAILED ',
    skipped: 'SKIPPED'
};

/**
 * Formats the report as a text that can be logged to the console.
 */
export function replicationEndpointTestReportToString(
    report: ReplicationEndpointTestReport
): string {
    const lines: string[] = [];
    report.results.forEach(result => {
        lines.push(STATUS_LABELS[result.status] + ' ' + result.id + ': ' + result.title);
        if (result.message) {
            lines.push('    Problem: ' + result.message);
        }
        if (result.recommendation) {
            lines.push('    Fix: ' + result.recommendation);
        }
    });
    lines.push('');
    lines.push(
        report.counts.passed + ' passed, ' +
        report.counts.failed + ' failed, ' +
        report.counts.skipped + ' skipped'
    );
    return lines.join('\n');
}


/**
 * Runs the replication endpoint tester against the handlers
 * of a replication state and throws when the endpoint
 * does not follow the replication protocol.
 * The schema, the batchSize, the modifiers and the deletedField
 * are taken from the replication state, so the handlers get
 * the documents in the format of the backend.
 */
export async function ensureReplicationEndpointIsValid<RxDocType>(
    replicationState: RxReplicationState<RxDocType, any>,
    options: Pick<ReplicationEndpointTesterOptions<RxDocType>, 'createDocument' | 'modifyDocument'> &
        Partial<ReplicationEndpointTesterOptions<RxDocType>>
): Promise<ReplicationEndpointTestReport> {
    const pull = replicationState.pull;
    const push = replicationState.push;
    if (!push) {
        throw newRxError('RET3');
    }
    const report = await testReplicationEndpoint<any, any>({
        schema: replicationState.collection.schema.jsonSchema,
        deletedField: replicationState.deletedField,
        pull: pull ? {
            batchSize: pull.batchSize,
            handler: pull.handler,
            stream$: pull.stream$,
            modifier: pull.modifier
        } : undefined,
        push: {
            handler: push.handler,
            modifier: push.modifier
        },
        ...options
    });
    if (!report.ok) {
        throw newRxError('RET1', {
            errorText: replicationEndpointTestReportToString(report)
        });
    }
    return report;
}
