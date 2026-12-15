import assert from 'assert';
import { Subject } from 'rxjs';
import {
    deepEqual,
    ensureNotFalsy,
    promiseWait,
    randomToken,
    rxStorageInstanceToReplicationHandler
} from '../../plugins/core/index.mjs';
import { humansCollection } from '../../plugins/test-utils/index.mjs';
import {
    testReplicationEndpoint,
    replicationEndpointTestReportToString
} from '../../plugins/replication-endpoint-tester/index.mjs';
import type {
    ReplicationEndpointTestReport,
    ReplicationEndpointTesterOptions
} from '../../plugins/replication-endpoint-tester/index.mjs';

type TestDoc = {
    id: string;
    name: string;
    age: number;
    _deleted: boolean;
};
type TestCheckpoint = {
    id: string;
    lwt: number;
};

/**
 * Wrong behaviors that the in-memory endpoint can be switched to.
 */
type EndpointBugs = Partial<{
    noConflictDetection: boolean;
    upsertOnInsert: boolean;
    conflictReturnsNewState: boolean;
    hardDeletes: boolean;
    checkpointWithoutId: boolean;
    checkpointIncludesEqual: boolean;
    ignoreBatchSize: boolean;
    halfBatches: boolean;
    nonAtomicPush: boolean;
    pushReturnsNothing: boolean;
    pullReturnsArray: boolean;
    stringCompare: boolean;
    noStream: boolean;
    throwOnKnownState: boolean;
    serverField: boolean;
    staticCheckpoint: boolean;
}>;

function createEndpoint(bugs: EndpointBugs = {}) {
    const state = new Map<string, { doc: TestDoc; lwt: number; }>();
    const stream$ = new Subject<any>();
    let lwtCounter = 0;

    const isEqual = (a: any, b: any) => bugs.stringCompare ?
        JSON.stringify(a) === JSON.stringify(b) :
        deepEqual(a, b);

    const options: ReplicationEndpointTesterOptions<TestDoc, TestCheckpoint> = {
        primaryPath: 'id',
        createDocument: id => ({ id, name: 'alice', age: 1, _deleted: false }),
        modifyDocument: doc => ({ ...doc, age: doc.age + 1 }),
        streamTimeout: 100,
        streamWarmup: 0,
        pull: {
            stream$,
            handler: (checkpoint, batchSize) => {
                let rows = Array.from(state.values())
                    .sort((a, b) => a.lwt - b.lwt || (a.doc.id < b.doc.id ? -1 : 1));
                if (checkpoint) {
                    rows = rows.filter(row => row.lwt > checkpoint.lwt || (
                        !bugs.checkpointWithoutId &&
                        row.lwt === checkpoint.lwt &&
                        (bugs.checkpointIncludesEqual ? row.doc.id >= checkpoint.id : row.doc.id > checkpoint.id)
                    ));
                }
                if (!bugs.ignoreBatchSize) {
                    rows = rows.slice(0, bugs.halfBatches ? Math.max(1, batchSize / 2) : batchSize);
                }
                const last = rows[rows.length - 1];
                const documents = rows.map(row => bugs.serverField ? { ...row.doc, updatedAt: row.lwt } : row.doc);
                if (bugs.pullReturnsArray) {
                    return Promise.resolve(documents as any);
                }
                return Promise.resolve({
                    documents,
                    checkpoint: bugs.staticCheckpoint ?
                        { id: '', lwt: 0 } :
                        last ? { id: last.doc.id, lwt: last.lwt } : checkpoint
                });
            }
        },
        push: {
            handler: async (rows) => {
                const lwt = ++lwtCounter;
                const conflicts: TestDoc[] = [];
                const written: TestDoc[] = [];
                const masters = rows.map(row => state.get(row.newDocumentState.id));
                if (bugs.nonAtomicPush) {
                    await promiseWait(5);
                }
                rows.forEach((row, i) => {
                    const master = masters[i];
                    const newState = row.newDocumentState as TestDoc;
                    if (bugs.throwOnKnownState && master && deepEqual(master.doc, newState)) {
                        throw new Error('duplicate write');
                    }
                    let hasConflict = false;
                    if (!bugs.noConflictDetection && master) {
                        hasConflict = row.assumedMasterState ?
                            !isEqual(master.doc, row.assumedMasterState) :
                            !bugs.upsertOnInsert;
                    }
                    if (hasConflict) {
                        conflicts.push(bugs.conflictReturnsNewState ? newState : ensureNotFalsy(master).doc);
                        return;
                    }
                    if (bugs.hardDeletes && newState._deleted) {
                        state.delete(newState.id);
                    } else {
                        state.set(newState.id, { doc: newState, lwt });
                    }
                    written.push(newState);
                });
                if (!bugs.noStream && written.length > 0) {
                    const lastId = written.map(d => d.id).sort().pop() as string;
                    stream$.next({
                        documents: written,
                        checkpoint: { id: lastId, lwt }
                    });
                }
                return bugs.pushReturnsNothing ? undefined as any : conflicts;
            }
        }
    };
    return { options, state };
}

function statusOf(report: ReplicationEndpointTestReport, id: string) {
    const result = report.results.find(r => r.id === id);
    assert.ok(result, 'missing result ' + id);
    return result.status;
}

/**
 * Runs the tester against an endpoint with the given bugs
 * and ensures that exactly the expected checks did not pass.
 */
async function assertProblems(
    bugs: EndpointBugs,
    expected: { [checkId: string]: 'failed' | 'warning'; },
    allowOthers = false
) {
    const report = await testReplicationEndpoint(createEndpoint(bugs).options);
    const text = replicationEndpointTestReportToString(report);
    Object.entries(expected).forEach(([id, status]) => {
        assert.strictEqual(statusOf(report, id), status, id + '\n' + text);
    });
    report.results.forEach(result => {
        if (result.status !== 'passed') {
            assert.ok(result.message, result.id);
            assert.ok(result.recommendation, result.id);
            if (!allowOthers) {
                assert.ok(expected[result.id], 'unexpected problem ' + result.id + '\n' + text);
            }
        }
    });
    assert.strictEqual(report.ok, !Object.values(expected).includes('failed'));
    return report;
}

describe('replication-endpoint-tester.test.ts', () => {
    describe('correct endpoint', () => {
        it('should pass all checks', async () => {
            const endpoint = createEndpoint();
            const report = await testReplicationEndpoint(endpoint.options);
            const text = replicationEndpointTestReportToString(report);
            assert.strictEqual(report.ok, true, text);
            assert.strictEqual(report.counts.passed, report.results.length, text);
            assert.ok(text.includes('0 failed'));
        });
        it('should flag all test documents as deleted afterwards', async () => {
            const endpoint = createEndpoint();
            await testReplicationEndpoint(endpoint.options);
            assert.ok(endpoint.state.size > 0);
            endpoint.state.forEach(row => assert.strictEqual(row.doc._deleted, true));
        });
        it('should not clean up when cleanup is false', async () => {
            const endpoint = createEndpoint();
            await testReplicationEndpoint({ ...endpoint.options, cleanup: false });
            assert.ok(Array.from(endpoint.state.values()).some(row => !row.doc._deleted));
        });
        it('should pass when the endpoint already contains documents', async () => {
            const endpoint = createEndpoint();
            await testReplicationEndpoint({ ...endpoint.options, cleanup: false });
            const report = await testReplicationEndpoint(endpoint.options);
            assert.strictEqual(report.ok, true, replicationEndpointTestReportToString(report));
        });
        it('should work with a custom deletedField', async () => {
            const endpoint = createEndpoint();
            const toServer = (doc: any) => {
                const { removed, ...rest } = doc;
                return { ...rest, _deleted: removed };
            };
            const toClient = (doc: any) => {
                const { _deleted, ...rest } = doc;
                return { ...rest, removed: _deleted };
            };
            const report = await testReplicationEndpoint<any>({
                primaryPath: 'id',
                deletedField: 'removed',
                createDocument: id => ({ id, name: 'alice', age: 1 }),
                modifyDocument: doc => ({ ...doc, age: doc.age + 1 }),
                pull: {
                    handler: async (checkpoint, batchSize) => {
                        const result = await ensureNotFalsy(endpoint.options.pull).handler(checkpoint, batchSize);
                        return { checkpoint: result.checkpoint, documents: result.documents.map(toClient) };
                    }
                },
                push: {
                    handler: async rows => {
                        const conflicts = await ensureNotFalsy(endpoint.options.push).handler(rows.map(row => ({
                            newDocumentState: toServer(row.newDocumentState),
                            assumedMasterState: row.assumedMasterState ? toServer(row.assumedMasterState) : undefined
                        })));
                        return conflicts.map(toClient);
                    }
                }
            });
            assert.strictEqual(report.ok, true, replicationEndpointTestReportToString(report));
            assert.strictEqual(report.counts.failed + report.counts.warning, 0);
        });
        it('should pass with the replication handler of an RxStorageInstance', async () => {
            const collection = await humansCollection.create(0);
            const handler = rxStorageInstanceToReplicationHandler(
                collection.storageInstance,
                collection.conflictHandler,
                randomToken(10)
            );
            const report = await testReplicationEndpoint<any>({
                primaryPath: 'passportId',
                createDocument: id => ({ passportId: id, firstName: 'alice', lastName: 'kelso', age: 1 }),
                modifyDocument: doc => ({ ...doc, age: doc.age + 1 }),
                pull: {
                    handler: (checkpoint, batchSize) => handler.masterChangesSince(checkpoint, batchSize),
                    stream$: handler.masterChangeStream$
                },
                push: {
                    handler: rows => handler.masterWrite(rows)
                }
            });
            const text = replicationEndpointTestReportToString(report);
            assert.strictEqual(report.ok, true, text);
            assert.strictEqual(report.counts.failed + report.counts.warning, 0, text);
            await collection.database.close();
        });
        it('should skip the checks of missing handlers', async () => {
            const endpoint = createEndpoint();
            const pullOnly = await testReplicationEndpoint({
                ...endpoint.options,
                push: undefined,
                pull: { handler: ensureNotFalsy(endpoint.options.pull).handler }
            });
            assert.strictEqual(pullOnly.ok, true);
            assert.strictEqual(statusOf(pullOnly, 'pull-response-format'), 'passed');
            assert.strictEqual(statusOf(pullOnly, 'push-insert'), 'skipped');
            assert.strictEqual(statusOf(pullOnly, 'stream-emits-writes'), 'skipped');
            assert.strictEqual(endpoint.state.size, 0);

            const pushOnly = await testReplicationEndpoint({
                ...endpoint.options,
                pull: undefined
            });
            assert.strictEqual(pushOnly.ok, true, replicationEndpointTestReportToString(pushOnly));
            assert.strictEqual(statusOf(pushOnly, 'push-conflict-update'), 'passed');
            assert.strictEqual(statusOf(pushOnly, 'pull-iteration-ends'), 'skipped');
        });
    });
    describe('broken endpoints', () => {
        it('missing conflict detection', async () => {
            await assertProblems({ noConflictDetection: true }, {
                'push-conflict-update': 'failed',
                'push-conflict-insert': 'failed',
                'push-conflict-delete': 'failed',
                'push-mixed-batch': 'failed',
                'push-concurrent-update': 'failed',
                'push-concurrent-insert': 'failed'
            });
        });
        it('upsert when the assumedMasterState is missing', async () => {
            await assertProblems({ upsertOnInsert: true }, {
                'push-conflict-insert': 'failed',
                'push-concurrent-insert': 'failed'
            });
        });
        it('conflict response contains the pushed state', async () => {
            await assertProblems({ conflictReturnsNewState: true }, {
                'push-conflict-update': 'failed',
                'push-conflict-insert': 'failed',
                'push-conflict-delete': 'failed',
                'push-mixed-batch': 'failed'
            });
        });
        it('hard deletes', async () => {
            const report = await assertProblems({ hardDeletes: true }, {
                'push-delete': 'failed'
            });
            const result = report.results.find(r => r.id === 'push-delete');
            assert.ok(result && result.recommendation && result.recommendation.includes('Do not remove deleted documents'));
        });
        it('checkpoint without a unique field', async () => {
            await assertProblems({ checkpointWithoutId: true }, {
                'pull-no-skipped-documents': 'failed'
            });
        });
        it('checkpoint query returns the same documents again', async () => {
            const report = await assertProblems({ checkpointIncludesEqual: true }, {
                'push-insert': 'failed'
            }, true);
            const result = report.results.find(r => r.id === 'push-insert');
            assert.ok(result && result.message && result.message.includes('endless loop'));
        });
        it('checkpoint does not move forward', async () => {
            const endpoint = createEndpoint({ staticCheckpoint: true });
            await ensureNotFalsy(endpoint.options.push).handler([{
                newDocumentState: { id: 'existing', name: 'bob', age: 1, _deleted: false }
            }]);
            const report = await testReplicationEndpoint(endpoint.options);
            assert.strictEqual(statusOf(report, 'pull-iteration-ends'), 'failed');
            assert.strictEqual(report.ok, false);
        });
        it('ignored batchSize', async () => {
            await assertProblems({ ignoreBatchSize: true }, {
                'pull-batch-size': 'warning'
            });
        });
        it('batches smaller than the batchSize', async () => {
            await assertProblems({ halfBatches: true }, {
                'pull-batch-size': 'failed'
            });
        });
        it('push that is not atomic', async () => {
            await assertProblems({ nonAtomicPush: true }, {
                'push-concurrent-update': 'failed',
                'push-concurrent-insert': 'failed'
            });
        });
        it('push handler returns no array', async () => {
            const report = await assertProblems({ pushReturnsNothing: true }, {
                'push-response-format': 'failed'
            }, true);
            assert.strictEqual(statusOf(report, 'pull-response-format'), 'passed');
        });
        it('pull handler returns only the documents', async () => {
            const report = await assertProblems({ pullReturnsArray: true }, {
                'pull-response-format': 'failed',
                'pull-iteration-ends': 'failed'
            }, true);
            assert.strictEqual(statusOf(report, 'push-response-format'), 'passed');
        });
        it('conflict detection by JSON string', async () => {
            await assertProblems({ stringCompare: true }, {
                'push-update-key-order': 'failed'
            });
        });
        it('stream that does not emit', async () => {
            await assertProblems({ noStream: true }, {
                'stream-emits-writes': 'failed',
                'stream-emits-deletes': 'failed'
            });
        });
        it('push handler that throws on a retry', async () => {
            const report = await assertProblems({ throwOnKnownState: true }, {
                'push-retry': 'failed'
            });
            const result = report.results.find(r => r.id === 'push-retry');
            assert.ok(result && result.message && result.message.includes('duplicate write'));
        });
        it('server-only fields in the pulled documents', async () => {
            await assertProblems({ serverField: true }, {
                'pull-returns-pushed-state': 'warning'
            });
        });
        it('handler that always throws', async () => {
            const endpoint = createEndpoint();
            const report = await testReplicationEndpoint({
                ...endpoint.options,
                push: {
                    handler: () => Promise.reject(new Error('status 500'))
                }
            });
            assert.strictEqual(report.ok, false);
            const result = report.results.find(r => r.id === 'push-response-format');
            assert.ok(result && result.message && result.message.includes('status 500'));
            assert.strictEqual(statusOf(report, 'pull-response-format'), 'passed');
        });
    });
});
