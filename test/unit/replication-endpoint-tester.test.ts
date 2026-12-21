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
import type { RxJsonSchema } from '../../plugins/core/index.mjs';
import config from './config.ts';
import {
    testReplicationEndpoint,
    replicationEndpointTestReportToString,
    ensureReplicationEndpointIsValid
} from '../../plugins/replication-endpoint-tester/index.mjs';
import type {
    ReplicationEndpointTestReport,
    ReplicationEndpointTesterOptions
} from '../../plugins/replication-endpoint-tester/index.mjs';

type TestDoc = {
    id: string;
    name: string;
    age: number;
    note?: string;
    _deleted: boolean;
};
type TestCheckpoint = {
    id: string;
    lwt: number;
};
const TEST_SCHEMA: RxJsonSchema<any> = {
    version: 0,
    primaryKey: 'id',
    type: 'object',
    properties: {
        id: {
            type: 'string',
            maxLength: 100
        },
        name: {
            type: 'string'
        },
        age: {
            type: 'number'
        },
        note: {
            type: 'string'
        }
    },
    required: ['id', 'name', 'age']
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
    /**
     * The push is only not atomic for the second pair of concurrent pushes,
     * like a race condition that does not show on each run.
     */
    nonAtomicPushInSecondRace: boolean;
    pushReturnsNothing: boolean;
    pullReturnsArray: boolean;
    stringCompare: boolean;
    noStream: boolean;
    throwOnKnownState: boolean;
    serverField: boolean;
    acceptUnknownFields: boolean;
    acceptWrongTypes: boolean;
    acceptLongIds: boolean;
    keepClientServerField: boolean;
    conflictWithUnknownField: boolean;
    ageAsString: boolean;
    staticCheckpoint: boolean;
    checkpointInUrl: boolean;
    pushRowLimit: boolean;
    updateKeepsPosition: boolean;
    dateInCheckpoint: boolean;
    throwOnDeletedInsert: boolean;
    firstConflictOnly: boolean;
    attachmentsStoredById: boolean;
    attachmentsDropped: boolean;
    attachmentsWithoutData: boolean;
    attachmentsAsBase64: boolean;
    attachmentsLostOnUpdate: boolean;
    attachmentsMerged: boolean;
    attachmentsIgnoredInConflict: boolean;
    attachmentsConflictWithoutData: boolean;
    attachmentsAsText: boolean;
    attachmentsStoredByDigest: boolean;
    attachmentsOwnDigest: boolean;
    attachmentsSizeLimit: boolean;
    attachmentsStreamWithoutData: boolean;
    mergeOnUpdate: boolean;
    pullLimit20: boolean;
    dropDeletedAfterLimit: boolean;
    specialIdsBreakUpdate: boolean;
    throwOnUnknownAssumed: boolean;
    streamAddsField: boolean;
    streamEmitsRejected: boolean;
}>;

const SCHEMA_FIELDS = ['id', 'name', 'age', 'note', '_deleted', '_attachments'];

function createEndpoint(bugs: EndpointBugs = {}, attachments = false) {
    const state = new Map<string, { doc: TestDoc; lwt: number; }>();
    let pushesInFlight = 0;
    let concurrentPushes = 0;
    /**
     * Attachment data by document id and attachment id,
     * or by digest when the attachmentsStoredByDigest bug is set.
     */
    const blobs = new Map<string, Blob>();
    const blobKey = (doc: any, attachmentId: string) => {
        if (bugs.attachmentsStoredById) {
            return attachmentId;
        }
        return bugs.attachmentsStoredByDigest ?
            doc._attachments[attachmentId].digest :
            doc.id + '|' + attachmentId;
    };
    const stubs = (doc: any) => {
        if (!doc._attachments) {
            return doc;
        }
        const ret: any = {};
        Object.entries<any>(doc._attachments).forEach(([id, att]) => ret[id] = {
            digest: att.digest,
            length: att.length,
            type: att.type
        });
        return { ...doc, _attachments: ret };
    };
    const withData = (doc: any, skipData = false): any => {
        if (!doc._attachments) {
            return doc;
        }
        const ret: any = {};
        Object.entries<any>(doc._attachments).forEach(([id, att]) => {
            ret[id] = { ...att };
            const blob = blobs.get(blobKey(doc, id));
            if (blob && !skipData && !bugs.attachmentsWithoutData) {
                ret[id].data = bugs.attachmentsAsBase64 ? 'aGVsbG8=' : blob;
            }
            if (bugs.attachmentsOwnDigest) {
                ret[id].digest = 'server-' + att.digest;
            }
        });
        return { ...doc, _attachments: ret };
    };
    const storeAttachments = async (newState: any, previous?: any): Promise<any> => {
        if (!newState._attachments) {
            return newState;
        }
        if (bugs.attachmentsDropped) {
            return { ...newState, _attachments: {} };
        }
        const previousAttachments = previous && previous._attachments ? previous._attachments : {};
        Object.keys(previousAttachments).forEach(id => {
            if (!newState._attachments[id] && !bugs.attachmentsMerged) {
                blobs.delete(blobKey(previous, id));
            }
        });
        for (const [id, att] of Object.entries<any>(newState._attachments)) {
            if (att.data) {
                blobs.set(
                    blobKey(newState, id),
                    bugs.attachmentsAsText ? new Blob([await att.data.text()], { type: att.type }) : att.data
                );
            } else if (bugs.attachmentsLostOnUpdate) {
                blobs.delete(blobKey(newState, id));
            }
        }
        const stored = stubs(newState);
        if (bugs.attachmentsMerged) {
            stored._attachments = { ...previousAttachments, ...stored._attachments };
        }
        return stored;
    };
    const withoutAttachments = (doc: any) => {
        const ret = { ...doc };
        delete ret._attachments;
        return ret;
    };
    const stream$ = new Subject<any>();
    let lwtCounter = 0;

    const isEqual = (a: any, b: any) => {
        if (bugs.attachmentsIgnoredInConflict) {
            a = withoutAttachments(a);
            b = withoutAttachments(b);
        }
        return bugs.stringCompare ?
            JSON.stringify(a) === JSON.stringify(b) :
            deepEqual(a, b);
    };

    const options: ReplicationEndpointTesterOptions<TestDoc, TestCheckpoint> = {
        attachments,
        schema: TEST_SCHEMA,
        createDocument: id => ({ id, name: 'alice', age: 1, note: 'milk', _deleted: false }),
        modifyDocument: doc => ({ ...doc, age: doc.age + 1 }),
        streamTimeout: 100,
        streamWarmup: 0,
        pull: {
            stream$,
            handler: (checkpoint, batchSize) => {
                let rows = Array.from(state.values())
                    .sort((a, b) => a.lwt - b.lwt || (a.doc.id < b.doc.id ? -1 : 1));
                if (checkpoint && bugs.checkpointInUrl) {
                    const params = new URLSearchParams('id=' + checkpoint.id + '&lwt=' + checkpoint.lwt);
                    checkpoint = { id: params.get('id') as string, lwt: Number(params.get('lwt')) };
                }
                if (checkpoint) {
                    rows = rows.filter(row => row.lwt > checkpoint.lwt || (
                        !bugs.checkpointWithoutId &&
                        row.lwt === checkpoint.lwt &&
                        (bugs.checkpointIncludesEqual ? row.doc.id >= checkpoint.id : row.doc.id > checkpoint.id)
                    ));
                }
                if (!bugs.ignoreBatchSize) {
                    const limit = bugs.pullLimit20 ? Math.min(20, batchSize) : batchSize;
                    rows = rows.slice(0, bugs.halfBatches ? Math.max(1, limit / 2) : limit);
                }
                const last = rows[rows.length - 1];
                if (bugs.dropDeletedAfterLimit) {
                    rows = rows.filter(row => !row.doc._deleted);
                }
                const documents = rows.map(row => {
                    let doc: any = row.doc;
                    if (bugs.serverField) {
                        const clientValue = (row.doc as any).updatedAt;
                        doc = {
                            ...row.doc,
                            updatedAt: bugs.keepClientServerField && typeof clientValue !== 'undefined' ? clientValue : row.lwt
                        };
                    }
                    if (bugs.ageAsString) {
                        doc = { ...doc, age: String(doc.age) };
                    }
                    return withData(doc);
                });
                if (bugs.pullReturnsArray) {
                    return Promise.resolve(documents as any);
                }
                return Promise.resolve({
                    documents,
                    checkpoint: bugs.staticCheckpoint ?
                        { id: '', lwt: 0 } :
                        last ? {
                            id: last.doc.id,
                            lwt: last.lwt,
                            ...(bugs.dateInCheckpoint ? { at: new Date(0) } : {})
                        } : checkpoint
                });
            }
        },
        push: {
            handler: async (rows) => {
                if (bugs.pushRowLimit) {
                    rows = rows.slice(0, 10);
                }
                if (!bugs.acceptUnknownFields && rows.some(row => Object.keys(row.newDocumentState).some(key => !SCHEMA_FIELDS.includes(key)))) {
                    throw new Error('document does not match the schema');
                }
                if (!bugs.acceptWrongTypes && rows.some(row => {
                    const doc: any = row.newDocumentState;
                    return typeof doc.name !== 'string' || typeof doc.age !== 'number';
                })) {
                    throw new Error('wrong field type');
                }
                if (!bugs.acceptLongIds && rows.some(row => row.newDocumentState.id.length > 100)) {
                    throw new Error('primary key too long');
                }
                let isRace = false;
                if (bugs.nonAtomicPushInSecondRace) {
                    pushesInFlight++;
                    await promiseWait(0);
                    if (pushesInFlight > 1) {
                        concurrentPushes++;
                        isRace = Math.ceil(concurrentPushes / 2) === 2;
                    }
                    setTimeout(() => pushesInFlight--, 0);
                }
                const lwt = ++lwtCounter;
                const conflicts: TestDoc[] = [];
                const rejected: TestDoc[] = [];
                const written: TestDoc[] = [];
                const masters = rows.map(row => state.get(row.newDocumentState.id));
                if (bugs.nonAtomicPush || isRace) {
                    await promiseWait(5);
                }
                if (bugs.attachmentsSizeLimit && rows.some(row => Object.values<any>((row.newDocumentState as any)._attachments || {})
                    .some(att => att.data && att.data.size > 100 * 1024))) {
                    throw new Error('request entity too large');
                }
                /**
                 * Storing the attachments is async, so the conflict detection
                 * and the write run first without any await in between.
                 */
                const toStore: { newState: any; previous?: any; }[] = [];
                rows.forEach((row, i) => {
                    const master = masters[i];
                    const newState = stubs(row.newDocumentState) as TestDoc;
                    if (bugs.throwOnDeletedInsert && !master && newState._deleted) {
                        throw new Error('document not found');
                    }
                    if (bugs.throwOnUnknownAssumed && !master && row.assumedMasterState) {
                        throw new Error('document not found');
                    }
                    if (bugs.specialIdsBreakUpdate && row.assumedMasterState && /[#%&]/.test(newState.id)) {
                        throw new Error('document not found');
                    }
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
                        rejected.push(newState);
                        const conflict = withData(
                            bugs.conflictReturnsNewState ? newState : ensureNotFalsy(master).doc,
                            bugs.attachmentsConflictWithoutData
                        );
                        conflicts.push(bugs.conflictWithUnknownField ? { ...conflict, serverVersion: 2 } : conflict);
                        return;
                    }
                    if (bugs.hardDeletes && newState._deleted) {
                        state.delete(newState.id);
                    } else {
                        state.set(newState.id, {
                            doc: bugs.mergeOnUpdate && master ? { ...master.doc, ...newState } : newState,
                            lwt: bugs.updateKeepsPosition && master ? master.lwt : lwt
                        });
                    }
                    toStore.push({
                        newState: bugs.mergeOnUpdate && master ? { ...master.doc, ...row.newDocumentState } : row.newDocumentState,
                        previous: master ? master.doc : undefined
                    });
                    written.push(newState);
                });
                for (const item of toStore) {
                    const stored = await storeAttachments(item.newState, item.previous);
                    const current = state.get(stored.id);
                    if (current && (current.lwt === lwt || bugs.updateKeepsPosition)) {
                        current.doc = stored;
                    }
                }
                if (!bugs.noStream && written.length > 0) {
                    const lastId = written.map(d => d.id).sort().pop() as string;
                    stream$.next({
                        documents: written.map(doc => withData(
                            ensureNotFalsy(state.get(doc.id) || { doc }).doc,
                            bugs.attachmentsStreamWithoutData
                        )).map(doc => bugs.streamAddsField ? { ...doc, rawRow: true } : doc)
                            .concat(bugs.streamEmitsRejected ? rejected : []),
                        checkpoint: { id: lastId, lwt }
                    });
                } else if (bugs.streamEmitsRejected && rejected.length > 0) {
                    stream$.next({
                        documents: rejected,
                        checkpoint: { id: rejected[0].id, lwt }
                    });
                }
                if (bugs.firstConflictOnly) {
                    return conflicts.slice(0, 1);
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
    allowOthers = false,
    attachments = false
) {
    const report = await testReplicationEndpoint<TestDoc, TestCheckpoint>(createEndpoint(bugs, attachments).options);
    const text = replicationEndpointTestReportToString(report);
    Object.entries(expected).forEach(([id, status]) => {
        assert.strictEqual(statusOf(report, id), status, id + '\n' + text);
    });
    report.results.forEach(result => {
        if (result.status !== 'passed' && result.status !== 'skipped') {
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

/**
 * Writes documents with one push, like data that
 * already exists on the server before the tester runs.
 */
async function writeExistingDocuments(endpoint: ReturnType<typeof createEndpoint>, amount = 10) {
    const conflicts = await ensureNotFalsy(endpoint.options.push).handler(
        new Array(amount).fill(0).map((_v, i) => ({
            newDocumentState: { id: 'existing-' + i, name: 'alice', age: 1, note: 'milk', _deleted: false }
        })) as any
    );
    assert.deepStrictEqual(conflicts, []);
}

describe('replication-endpoint-tester.test.ts', () => {
    describe('correct endpoint', () => {
        it('should pass all checks', async () => {
            const endpoint = createEndpoint();
            const report = await testReplicationEndpoint<TestDoc, TestCheckpoint>(endpoint.options);
            const text = replicationEndpointTestReportToString(report);
            assert.strictEqual(report.ok, true, text);
            assert.strictEqual(report.counts.failed + report.counts.warning, 0, text);
            assert.ok(text.includes('0 failed'));
        });
        it('should flag all test documents as deleted afterwards', async () => {
            const endpoint = createEndpoint();
            await testReplicationEndpoint<TestDoc, TestCheckpoint>(endpoint.options);
            assert.ok(endpoint.state.size > 0);
            endpoint.state.forEach(row => assert.strictEqual(row.doc._deleted, true));
        });
        it('should flag the test documents as deleted after each check', async () => {
            const endpoint = createEndpoint();
            const pushHandler = ensureNotFalsy(endpoint.options.push).handler;
            let maxNotDeleted = 0;
            const report = await testReplicationEndpoint<TestDoc, TestCheckpoint>({
                ...endpoint.options,
                push: {
                    handler: rows => {
                        const notDeleted = Array.from(endpoint.state.values()).filter(row => !row.doc._deleted).length;
                        maxNotDeleted = Math.max(maxNotDeleted, notDeleted);
                        return pushHandler(rows);
                    }
                }
            });
            assert.strictEqual(report.ok, true, replicationEndpointTestReportToString(report));
            // Without the cleanup after each check, nearly all test documents would exist at the same time.
            assert.ok(maxNotDeleted < endpoint.state.size / 2, maxNotDeleted + ' of ' + endpoint.state.size);
            endpoint.state.forEach(row => assert.strictEqual(row.doc._deleted, true));
        });
        it('should throw when skipChecks contains an unknown id', async () => {
            const endpoint = createEndpoint();
            let error: any;
            try {
                await testReplicationEndpoint<TestDoc, TestCheckpoint>({
                    ...endpoint.options,
                    skipChecks: ['push-conflict-update', 'push-conflcit-update']
                });
            } catch (err) {
                error = err;
            }
            assert.ok(error, 'must throw');
            assert.strictEqual(error.code, 'RET2');
            assert.deepStrictEqual(error.parameters.ids, ['push-conflcit-update']);
            assert.strictEqual(endpoint.state.size, 0);
        });
        it('should pass when the endpoint already contains documents', async () => {
            const endpoint = createEndpoint();
            await writeExistingDocuments(endpoint);
            const report = await testReplicationEndpoint<TestDoc, TestCheckpoint>(endpoint.options);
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
            const report = await testReplicationEndpoint<any, any>({
                schema: TEST_SCHEMA,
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
        it('should apply the pull.modifier and the push.modifier', async () => {
            const endpoint = createEndpoint();
            /**
             * The backend stores the name in the field fullName
             * and the deleted flag in the field removed.
             */
            const toBackend = (doc: any) => {
                const { name, _deleted, ...rest } = doc;
                return { ...rest, fullName: name, removed: _deleted };
            };
            const fromBackend = (doc: any) => {
                const { fullName, removed, ...rest } = doc;
                return { ...rest, name: fullName, _deleted: removed };
            };
            const backendOptions = (withModifiers: boolean): ReplicationEndpointTesterOptions<any, any> => ({
                schema: TEST_SCHEMA,
                deletedField: 'removed',
                createDocument: id => ({ id, name: 'alice', age: 1 }),
                modifyDocument: doc => ({ ...doc, age: doc.age + 1 }),
                pull: {
                    handler: async (checkpoint, batchSize) => {
                        const result = await ensureNotFalsy(endpoint.options.pull).handler(checkpoint, batchSize);
                        return { checkpoint: result.checkpoint, documents: result.documents.map(toBackend) };
                    },
                    modifier: withModifiers ? (doc: any) => {
                        const { fullName, ...rest } = doc;
                        return { ...rest, name: fullName };
                    } : undefined
                },
                push: {
                    handler: async rows => {
                        const conflicts = await ensureNotFalsy(endpoint.options.push).handler(rows.map(row => ({
                            newDocumentState: fromBackend(row.newDocumentState),
                            assumedMasterState: row.assumedMasterState ? fromBackend(row.assumedMasterState) : undefined
                        })));
                        return conflicts.map(toBackend);
                    },
                    modifier: withModifiers ? (doc: any) => {
                        const { name, ...rest } = doc;
                        return { ...rest, fullName: name };
                    } : undefined
                }
            });

            const report = await testReplicationEndpoint<any, any>(backendOptions(true));
            assert.strictEqual(report.ok, true, replicationEndpointTestReportToString(report));
            assert.strictEqual(report.counts.failed + report.counts.warning, 0);

            const reportWithoutModifiers = await testReplicationEndpoint<any, any>(backendOptions(false));
            assert.strictEqual(reportWithoutModifiers.ok, false);
        });
        it('should pass with the replication handler of an RxStorageInstance', async function () {
            this.timeout(1000 * 120);
            const collection = await humansCollection.create(0);
            const handler = rxStorageInstanceToReplicationHandler(
                collection.storageInstance,
                collection.conflictHandler,
                randomToken(10)
            );
            const report = await testReplicationEndpoint<any, any>({
                schema: collection.schema.jsonSchema,
                createDocument: id => ({ passportId: id, firstName: 'alice', lastName: 'kelso', age: 1 }),
                modifyDocument: doc => ({ ...doc, age: doc.age + 1 }),
                pull: {
                    handler: (checkpoint, batchSize) => handler.masterChangesSince(checkpoint, batchSize),
                    stream$: handler.masterChangeStream$
                },
                push: {
                    handler: rows => handler.masterWrite(rows)
                },
                /**
                 * The trial SQLite storage throws SQL3 after 500 operations
                 * and these checks write more documents than that.
                 */
                skipChecks: config.storage.name === 'sqlite-trial' ? [
                    'pull-batch-size-large',
                    'pull-full-batches-with-updates-and-deletes'
                ] : []
            });
            const text = replicationEndpointTestReportToString(report);
            assert.strictEqual(report.ok, true, text);
            assert.strictEqual(report.counts.failed + report.counts.warning, 0, text);
            await collection.database.close();
        });
        it('should pass all attachment checks', async () => {
            const endpoint = createEndpoint({}, true);
            const report = await testReplicationEndpoint<TestDoc, TestCheckpoint>(endpoint.options);
            const text = replicationEndpointTestReportToString(report);
            report.results
                .filter(result => result.id !== 'push-overwrites-server-fields')
                .forEach(result => assert.strictEqual(result.status, 'passed', text));
            assert.strictEqual(statusOf(report, 'push-overwrites-server-fields'), 'skipped');
            assert.strictEqual(statusOf(report, 'attachment-conflict'), 'passed');
        });
        it('should skip the attachment checks when attachments are not enabled', async () => {
            const report = await testReplicationEndpoint<TestDoc, TestCheckpoint>(createEndpoint().options);
            const skipped = report.results.filter(r => r.status === 'skipped');
            assert.ok(skipped.length > 5);
            skipped
                .filter(r => r.id !== 'push-overwrites-server-fields')
                .forEach(r => assert.ok(r.id.startsWith('attachment-'), r.id));
        });
        it('should pass the attachment checks with the replication handler of an RxStorageInstance', async function () {
            this.timeout(1000 * 120);
            if (!config.storage.hasAttachments) {
                return;
            }
            const collection = await humansCollection.createAttachments(0);
            const handler = rxStorageInstanceToReplicationHandler(
                collection.storageInstance,
                collection.conflictHandler,
                randomToken(10)
            );
            const report = await testReplicationEndpoint<any, any>({
                attachments: true,
                hashFunction: collection.database.hashFunction,
                schema: collection.schema.jsonSchema,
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
            /**
             * Some storages have a size limit for a single value,
             * which makes the check with the 1 MB attachment end with a warning.
             */
            report.results
                .filter(result => result.id !== 'attachment-large' && result.id !== 'push-overwrites-server-fields')
                .forEach(result => assert.strictEqual(result.status, 'passed', text));
            assert.strictEqual(report.ok, true, text);
            await collection.database.close();
        });
        it('should skip the checks of missing handlers', async () => {
            const endpoint = createEndpoint();
            const pullOnly = await testReplicationEndpoint<TestDoc, TestCheckpoint>({
                ...endpoint.options,
                push: undefined,
                pull: { handler: ensureNotFalsy(endpoint.options.pull).handler }
            });
            assert.strictEqual(pullOnly.ok, true);
            assert.strictEqual(statusOf(pullOnly, 'pull-response-format'), 'passed');
            assert.strictEqual(statusOf(pullOnly, 'push-insert'), 'skipped');
            assert.strictEqual(statusOf(pullOnly, 'stream-emits-writes'), 'skipped');
            assert.strictEqual(endpoint.state.size, 0);

            const pushOnly = await testReplicationEndpoint<TestDoc, TestCheckpoint>({
                ...endpoint.options,
                pull: undefined
            });
            assert.strictEqual(pushOnly.ok, true, replicationEndpointTestReportToString(pushOnly));
            assert.strictEqual(statusOf(pushOnly, 'push-conflict-update'), 'passed');
            assert.strictEqual(statusOf(pushOnly, 'pull-iteration-ends'), 'skipped');
        });
    });
    describe('pull-only and push-only endpoints', () => {
        /**
         * Writes documents into the mock endpoint like a direct database write
         * that does not go through the conflict detection of the push handler.
         */
        function directWriter(endpoint: ReturnType<typeof createEndpoint>, received: any[][] = []) {
            return async (docs: any[]) => {
                received.push(docs);
                await ensureNotFalsy(endpoint.options.push).handler(docs.map(doc => {
                    const current = endpoint.state.get(doc.id);
                    return current ? { newDocumentState: doc, assumedMasterState: current.doc } : { newDocumentState: doc };
                }) as any);
            };
        }
        async function seed(endpoint: ReturnType<typeof createEndpoint>) {
            await writeExistingDocuments(endpoint);
        }
        it('should run the pull checks on the existing data of a pull-only endpoint', async () => {
            const endpoint = createEndpoint();
            await seed(endpoint);
            const sizeBefore = endpoint.state.size;
            const report = await testReplicationEndpoint<TestDoc, TestCheckpoint>({
                ...endpoint.options,
                push: undefined
            });
            const text = replicationEndpointTestReportToString(report);
            assert.strictEqual(report.ok, true, text);
            [
                'pull-response-format',
                'pull-iteration-ends',
                'pull-deterministic',
                'pull-json-serializable',
                'pull-no-skipped-documents',
                'pull-batch-size'
            ].forEach(id => assert.strictEqual(statusOf(report, id), 'passed', id + ' ' + text));
            assert.strictEqual(statusOf(report, 'pull-special-character-ids'), 'skipped');
            assert.strictEqual(statusOf(report, 'stream-emits-writes'), 'skipped');
            assert.ok(ensureNotFalsy(report.results.find(r => r.id === 'stream-emits-writes')).message?.includes('writeDocuments'));
            assert.strictEqual(endpoint.state.size, sizeBefore);
        });
        it('should skip the existing data checks when the pull-only endpoint is empty', async () => {
            const endpoint = createEndpoint();
            const report = await testReplicationEndpoint<TestDoc, TestCheckpoint>({
                ...endpoint.options,
                push: undefined
            });
            assert.strictEqual(report.ok, true, replicationEndpointTestReportToString(report));
            assert.strictEqual(statusOf(report, 'pull-json-serializable'), 'skipped');
            assert.strictEqual(statusOf(report, 'pull-no-skipped-documents'), 'skipped');
            assert.strictEqual(statusOf(report, 'pull-batch-size'), 'skipped');
        });
        it('should find a broken checkpoint in the existing data of a pull-only endpoint', async () => {
            const endpoint = createEndpoint({ checkpointWithoutId: true });
            await writeExistingDocuments(endpoint);
            const report = await testReplicationEndpoint<TestDoc, TestCheckpoint>({
                ...endpoint.options,
                push: undefined
            });
            assert.strictEqual(statusOf(report, 'pull-no-skipped-documents'), 'failed', replicationEndpointTestReportToString(report));
        });
        it('should find a batch size problem in the existing data of a pull-only endpoint', async () => {
            const endpoint = createEndpoint({ halfBatches: true });
            await writeExistingDocuments(endpoint);
            const report = await testReplicationEndpoint<TestDoc, TestCheckpoint>({
                ...endpoint.options,
                push: undefined
            });
            assert.strictEqual(statusOf(report, 'pull-batch-size'), 'failed', replicationEndpointTestReportToString(report));
        });
        it('should not pull with a larger batchSize than pull.batchSize', async () => {
            const maxBatchSize = 10;
            const requested: number[] = [];
            const limitedPull = (endpoint: ReturnType<typeof createEndpoint>) => {
                const pull = ensureNotFalsy(endpoint.options.pull);
                return {
                    ...pull,
                    batchSize: maxBatchSize,
                    handler: (checkpoint: any, batchSize: number) => {
                        requested.push(batchSize);
                        if (batchSize > maxBatchSize) {
                            throw new Error('batchSize too large');
                        }
                        return pull.handler(checkpoint, batchSize);
                    }
                };
            };

            const full = createEndpoint();
            const fullReport = await testReplicationEndpoint<TestDoc, TestCheckpoint>({
                ...full.options,
                pull: limitedPull(full)
            });
            assert.strictEqual(fullReport.ok, true, replicationEndpointTestReportToString(fullReport));

            const pullOnly = createEndpoint();
            await seed(pullOnly);
            const pullOnlyReport = await testReplicationEndpoint<TestDoc, TestCheckpoint>({
                ...pullOnly.options,
                push: undefined,
                pull: limitedPull(pullOnly)
            });
            const text = replicationEndpointTestReportToString(pullOnlyReport);
            assert.strictEqual(pullOnlyReport.ok, true, text);
            assert.strictEqual(statusOf(pullOnlyReport, 'pull-no-skipped-documents'), 'passed', text);

            assert.ok(requested.length > 0);
            assert.ok(requested.every(size => size <= maxBatchSize), JSON.stringify(requested));
        });
        it('should write the test documents of a pull-only endpoint with writeDocuments', async () => {
            const endpoint = createEndpoint();
            const received: any[][] = [];
            const report = await testReplicationEndpoint<TestDoc, TestCheckpoint>({
                ...endpoint.options,
                push: undefined,
                writeDocuments: directWriter(endpoint, received)
            });
            const text = replicationEndpointTestReportToString(report);
            assert.strictEqual(report.ok, true, text);
            [
                'pull-returns-pushed-state',
                'pull-special-character-ids',
                'pull-writes-during-iteration',
                'pull-no-skipped-documents',
                'pull-batch-size-large',
                'pull-full-batches-with-updates-and-deletes',
                'stream-emits-writes',
                'stream-emits-updates',
                'stream-emits-deletes',
                'stream-checkpoint',
                'stream-documents-match-pull'
            ].forEach(id => assert.strictEqual(statusOf(report, id), 'passed', id + ' ' + text));
            assert.strictEqual(statusOf(report, 'push-conflict-update'), 'skipped');
            assert.strictEqual(statusOf(report, 'stream-no-rejected-writes'), 'skipped');
            assert.ok(received.length > 0);

            // the test documents are flagged as deleted afterwards
            const testDocs = Array.from(endpoint.state.values()).map(v => v.doc);
            assert.ok(testDocs.length > 0);
            assert.ok(testDocs.every(doc => doc._deleted), 'not all test documents are deleted');
        });
        it('should find problems of a pull-only endpoint with writeDocuments', async () => {
            const endpoint = createEndpoint({ checkpointWithoutId: true });
            const report = await testReplicationEndpoint<TestDoc, TestCheckpoint>({
                ...endpoint.options,
                push: undefined,
                writeDocuments: directWriter(endpoint)
            });
            assert.strictEqual(report.ok, false);
            assert.strictEqual(statusOf(report, 'pull-no-skipped-documents'), 'failed');
        });
        it('should give writeDocuments the documents with the deletedField when modifiers are used', async () => {
            const endpoint = createEndpoint();
            const received: any[][] = [];
            const writer = directWriter(endpoint);
            const report = await testReplicationEndpoint<any, any>({
                schema: TEST_SCHEMA,
                deletedField: 'removed',
                createDocument: id => ({ id, name: 'alice', age: 1 }),
                modifyDocument: doc => ({ ...doc, age: doc.age + 1 }),
                pull: {
                    handler: async (checkpoint, batchSize) => {
                        const result = await ensureNotFalsy(endpoint.options.pull).handler(checkpoint, batchSize);
                        return {
                            checkpoint: result.checkpoint,
                            documents: result.documents.map(doc => {
                                const { _deleted, ...rest } = doc as any;
                                return { ...rest, removed: _deleted };
                            })
                        };
                    },
                    modifier: doc => doc
                },
                writeDocuments: async docs => {
                    received.push(docs);
                    await writer(docs.map((doc: any) => {
                        const { removed, ...rest } = doc;
                        return { ...rest, _deleted: removed };
                    }));
                }
            });
            assert.strictEqual(report.ok, true, replicationEndpointTestReportToString(report));
            const all = received.flat();
            assert.ok(all.length > 0);
            assert.ok(all.every(doc => typeof doc.removed === 'boolean' && !('_deleted' in doc)));
            assert.ok(all.some(doc => doc.removed === true));
        });
        it('should not report checks as passed that need the pull handler of a push-only endpoint', async () => {
            const endpoint = createEndpoint();
            const report = await testReplicationEndpoint<TestDoc, TestCheckpoint>({
                ...endpoint.options,
                pull: undefined
            });
            assert.strictEqual(report.ok, true, replicationEndpointTestReportToString(report));
            assert.strictEqual(statusOf(report, 'push-conflict-update'), 'passed');
            assert.strictEqual(statusOf(report, 'push-concurrent-update'), 'passed');
            assert.strictEqual(statusOf(report, 'push-delete'), 'skipped');
            assert.strictEqual(statusOf(report, 'push-update-removes-field'), 'skipped');
            assert.strictEqual(statusOf(report, 'push-many-documents'), 'skipped');
        });
        it('should find problems of a push-only endpoint', async () => {
            const endpoint = createEndpoint({ noConflictDetection: true });
            const report = await testReplicationEndpoint<TestDoc, TestCheckpoint>({
                ...endpoint.options,
                pull: undefined
            });
            assert.strictEqual(report.ok, false);
            assert.strictEqual(statusOf(report, 'push-conflict-update'), 'failed');
        });
    });
    describe('ensureReplicationEndpointIsValid()', () => {
        function fakeReplicationState(endpoint: ReturnType<typeof createEndpoint>): any {
            return {
                collection: { schema: { jsonSchema: endpoint.options.schema } },
                deletedField: '_deleted',
                pull: endpoint.options.pull,
                push: endpoint.options.push
            };
        }
        it('should return the report of a valid endpoint', async () => {
            const endpoint = createEndpoint();
            const report = await ensureReplicationEndpointIsValid<TestDoc>(fakeReplicationState(endpoint), {
                createDocument: endpoint.options.createDocument,
                modifyDocument: endpoint.options.modifyDocument,
                streamTimeout: endpoint.options.streamTimeout,
                streamWarmup: endpoint.options.streamWarmup
            });
            assert.strictEqual(report.ok, true);
        });
        it('should throw RET1 with the report when a check failed', async () => {
            const endpoint = createEndpoint({ noConflictDetection: true });
            let error: any;
            try {
                await ensureReplicationEndpointIsValid<TestDoc>(fakeReplicationState(endpoint), {
                    createDocument: endpoint.options.createDocument,
                    modifyDocument: endpoint.options.modifyDocument,
                    streamTimeout: endpoint.options.streamTimeout,
                    streamWarmup: endpoint.options.streamWarmup
                });
            } catch (err) {
                error = err;
            }
            assert.ok(error, 'must throw');
            assert.strictEqual(error.code, 'RET1');
            assert.ok(error.parameters.errorText.includes('push-conflict-update'), error.parameters.errorText);
        });
    });
    describe('options', () => {
        it('should not run the checks of skipChecks', async () => {
            const endpoint = createEndpoint({ hardDeletes: true });
            const report = await testReplicationEndpoint<TestDoc, TestCheckpoint>({
                ...endpoint.options,
                skipChecks: ['push-delete', 'push-conflict-deleted', 'push-conflict-deleted-insert']
            });
            assert.strictEqual(statusOf(report, 'push-delete'), 'skipped');
            assert.strictEqual(statusOf(report, 'push-conflict-deleted-insert'), 'skipped');
            assert.strictEqual(statusOf(report, 'push-insert'), 'passed');
        });
    });
    describe('broken endpoints', () => {
        it('missing conflict detection', async () => {
            await assertProblems({ noConflictDetection: true }, {
                'push-special-character-ids-update': 'failed',
                'push-conflict-update': 'failed',
                'push-conflict-insert': 'failed',
                'push-conflict-delete': 'failed',
                'push-conflict-deleted': 'failed',
                'push-conflict-deleted-insert': 'failed',
                'push-multiple-conflicts': 'failed',
                'push-mixed-batch': 'failed',
                'push-concurrent-update': 'failed',
                'push-concurrent-insert': 'failed'
            });
        });
        it('upsert when the assumedMasterState is missing', async () => {
            await assertProblems({ upsertOnInsert: true }, {
                'push-conflict-insert': 'failed',
                'push-conflict-deleted-insert': 'failed',
                'push-concurrent-insert': 'failed'
            });
        });
        it('conflict response contains the pushed state', async () => {
            await assertProblems({ conflictReturnsNewState: true }, {
                'push-special-character-ids-update': 'failed',
                'push-conflict-update': 'failed',
                'push-conflict-insert': 'failed',
                'push-conflict-delete': 'failed',
                'push-conflict-deleted': 'failed',
                'push-conflict-deleted-insert': 'failed',
                'push-update-after-conflict': 'failed',
                'push-multiple-conflicts': 'failed',
                'push-mixed-batch': 'failed'
            });
        });
        it('hard deletes', async () => {
            const report = await assertProblems({ hardDeletes: true }, {
                'push-special-character-ids-update': 'failed',
                'pull-full-batches-with-updates-and-deletes': 'failed',
                'push-delete': 'failed',
                'push-conflict-deleted': 'failed',
                'push-conflict-deleted-insert': 'failed'
            });
            const result = report.results.find(r => r.id === 'push-delete');
            assert.ok(result && result.recommendation && result.recommendation.includes('Do not remove deleted documents'));
        });
        it('checkpoint without a unique field', async () => {
            await assertProblems({ checkpointWithoutId: true }, {
                'pull-full-batches-with-updates-and-deletes': 'failed',
                'pull-no-skipped-documents': 'failed',
                'pull-special-character-ids': 'failed'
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
            const report = await testReplicationEndpoint<TestDoc, TestCheckpoint>(endpoint.options);
            assert.strictEqual(statusOf(report, 'pull-iteration-ends'), 'failed');
            assert.strictEqual(report.ok, false);
        });
        it('checkpoint that is not encoded in the URL', async () => {
            const report = await assertProblems({ checkpointInUrl: true }, {
                'push-special-character-ids-update': 'failed',
                'pull-special-character-ids': 'failed'
            });
            const result = ensureNotFalsy(report.results.find(r => r.id === 'pull-special-character-ids'));
            assert.ok(ensureNotFalsy(result.recommendation).includes('encodeURIComponent'));
        });
        it('push that only writes the first rows', async () => {
            await assertProblems({ pushRowLimit: true }, {
                'pull-batch-size-large': 'failed',
                'push-many-documents': 'failed'
            });
        });
        it('update that does not move the document in the sort order', async () => {
            await assertProblems({ updateKeepsPosition: true }, {
                'pull-writes-during-iteration': 'failed'
            }, true);
        });
        it('checkpoint that is not JSON data', async () => {
            await assertProblems({ dateInCheckpoint: true }, {
                'pull-json-serializable': 'failed'
            });
        });
        it('push handler that throws for a deleted document that does not exist', async () => {
            await assertProblems({ throwOnDeletedInsert: true }, {
                'push-insert-deleted': 'failed'
            });
        });
        it('push handler that only returns the first conflict', async () => {
            await assertProblems({ firstConflictOnly: true }, {
                'push-multiple-conflicts': 'failed'
            });
        });
        it('ignored batchSize', async () => {
            await assertProblems({ ignoreBatchSize: true }, {
                'pull-batch-size-large': 'warning',
                'pull-batch-size': 'warning'
            });
        });
        it('batches smaller than the batchSize', async () => {
            await assertProblems({ halfBatches: true }, {
                'pull-batch-size-large': 'failed',
                'pull-full-batches-with-updates-and-deletes': 'failed',
                'pull-batch-size': 'failed'
            });
        });
        it('push that is not atomic', async () => {
            await assertProblems({ nonAtomicPush: true }, {
                'push-concurrent-update': 'failed',
                'push-concurrent-insert': 'failed'
            });
        });
        it('update that merges the fields into the stored document', async () => {
            await assertProblems({ mergeOnUpdate: true }, {
                'push-update-removes-field': 'failed'
            });
        });
        it('pull limit below the batchSize', async () => {
            await assertProblems({ pullLimit20: true }, {
                'pull-batch-size-large': 'failed'
            });
        });
        it('deleted documents filtered out after the limit', async () => {
            const report = await assertProblems({ dropDeletedAfterLimit: true }, {
                'pull-full-batches-with-updates-and-deletes': 'failed'
            }, true);
            assert.strictEqual(statusOf(report, 'pull-batch-size'), 'passed');
        });
        it('special characters in the primary key only work for inserts', async () => {
            const report = await assertProblems({ specialIdsBreakUpdate: true }, {
                'push-special-character-ids-update': 'failed',
                // the check itself passes, but its test documents cannot be deleted afterwards
                'pull-special-character-ids': 'warning'
            });
            const result = ensureNotFalsy(report.results.find(r => r.id === 'pull-special-character-ids'));
            assert.ok(ensureNotFalsy(result.message).includes('could not be flagged as deleted'));
        });
        it('push handler that throws for an unknown assumedMasterState', async () => {
            await assertProblems({ throwOnUnknownAssumed: true }, {
                'push-update-unknown-document': 'failed'
            });
        });
        it('stream emits documents with other fields than the pull handler', async () => {
            await assertProblems({ streamAddsField: true }, {
                'stream-documents-match-pull': 'failed',
                'documents-match-schema': 'failed'
            });
        });
        it('stream emits the rejected states of conflicts', async () => {
            await assertProblems({ streamEmitsRejected: true }, {
                'stream-no-rejected-writes': 'failed'
            });
        });
        it('race condition that only shows in the second run', async () => {
            const report = await assertProblems({ nonAtomicPushInSecondRace: true }, {
                'push-concurrent-update': 'failed'
            });
            const result = ensureNotFalsy(report.results.find(r => r.id === 'push-concurrent-update'));
            assert.ok(ensureNotFalsy(result.message).includes('in run 2 of 4'), ensureNotFalsy(result.message));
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
                'stream-emits-updates': 'failed',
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
            const report = await assertProblems({ serverField: true, acceptUnknownFields: true }, {
                'stream-documents-match-pull': 'failed',
                'pull-returns-pushed-state': 'warning',
                'push-update-assumed-from-pull': 'failed',
                'push-reject-unknown-field': 'failed',
                'documents-match-schema': 'failed'
            });
            const schemaResult = ensureNotFalsy(report.results.find(r => r.id === 'documents-match-schema'));
            assert.ok(ensureNotFalsy(schemaResult.message).includes('must NOT have additional properties "updatedAt"'));
            const result = ensureNotFalsy(report.results.find(r => r.id === 'push-update-assumed-from-pull'));
            assert.ok(ensureNotFalsy(result.recommendation).includes('strip them in the pull handler'));
        });
        describe('attachments', () => {
            const ALL_WITH_DATA = [
                'attachment-insert',
                'attachment-multiple',
                'attachment-binary',
                'attachment-keep-on-update',
                'attachment-add',
                'attachment-replace',
                'attachment-remove',
                'attachment-after-delete',
                'attachment-shared-data'
            ];
            const failed = (ids: string[]) => {
                const ret: { [id: string]: 'failed'; } = {};
                ids.forEach(id => ret[id] = 'failed');
                return ret;
            };
            const recommendationOf = (report: ReplicationEndpointTestReport, id: string) => {
                return ensureNotFalsy(ensureNotFalsy(report.results.find(r => r.id === id)).recommendation);
            };
            it('attachments are not stored', async () => {
                const report = await assertProblems({ attachmentsDropped: true }, failed(ALL_WITH_DATA), true, true);
                assert.ok(recommendationOf(report, 'attachment-insert').includes('Store the attachments'));
            });
            it('pulled attachments have no data', async () => {
                const report = await assertProblems({ attachmentsWithoutData: true }, {
                    ...failed(ALL_WITH_DATA),
                    'attachment-empty': 'failed',
                    'attachment-same-id': 'failed',
                    'attachment-conflict': 'failed',
                    'attachment-conflict-added': 'failed',
                    'attachment-stream': 'failed',
                    'attachment-large': 'warning'
                }, false, true);
                assert.ok(recommendationOf(report, 'attachment-insert').includes('must be a Blob'));
            });
            it('pulled attachments have base64 strings as data', async () => {
                const report = await assertProblems({ attachmentsAsBase64: true }, failed(['attachment-insert']), true, true);
                assert.ok(ensureNotFalsy(report.results.find(r => r.id === 'attachment-insert')).message?.includes('type string'));
            });
            it('attachment data is lost when the document is updated', async () => {
                await assertProblems({ attachmentsLostOnUpdate: true }, failed([
                    'attachment-keep-on-update',
                    'attachment-add',
                    'attachment-replace',
                    'attachment-remove'
                ]), false, true);
            });
            it('removed attachments are kept', async () => {
                const report = await assertProblems({ attachmentsMerged: true }, failed([
                    'attachment-remove',
                    'attachment-after-delete'
                ]), true, true);
                assert.ok(recommendationOf(report, 'attachment-remove').includes('instead of merging'));
            });
            it('attachments are ignored in the conflict detection', async () => {
                const report = await assertProblems({ attachmentsIgnoredInConflict: true }, failed([
                    'attachment-conflict',
                    'attachment-conflict-added'
                ]), false, true);
                assert.ok(recommendationOf(report, 'attachment-conflict').includes('Include the _attachments'));
            });
            it('conflicts have no attachment data', async () => {
                const report = await assertProblems({ attachmentsConflictWithoutData: true }, failed([
                    'attachment-conflict',
                    'attachment-conflict-added'
                ]), false, true);
                assert.ok(recommendationOf(report, 'attachment-conflict').includes('returns as conflicts'));
            });
            it('attachment data is converted to text', async () => {
                const report = await assertProblems({ attachmentsAsText: true }, {
                    'attachment-binary': 'failed',
                    'attachment-large': 'warning'
                }, false, true);
                assert.ok(recommendationOf(report, 'attachment-binary').includes('UTF-8'));
            });
            it('attachment data is stored once per digest', async () => {
                await assertProblems({ attachmentsStoredByDigest: true }, failed([
                    'attachment-shared-data'
                ]), false, true);
            });
            it('attachment data is stored once per attachment id', async () => {
                const report = await assertProblems({ attachmentsStoredById: true }, failed([
                    'attachment-same-id'
                ]), true, true);
                assert.ok(recommendationOf(report, 'attachment-same-id').includes('per document and attachment id'));
            });
            it('server calculates its own digest', async () => {
                const report = await assertProblems({ attachmentsOwnDigest: true }, failed(['attachment-insert']), true, true);
                assert.ok(recommendationOf(report, 'attachment-insert').includes('Do not calculate an own digest'));
            });
            it('request size limit', async () => {
                const report = await assertProblems({ attachmentsSizeLimit: true }, {
                    'attachment-large': 'warning'
                }, false, true);
                assert.ok(ensureNotFalsy(report.results.find(r => r.id === 'attachment-large')).message?.includes('too large'));
            });
            it('stream events have no attachment data', async () => {
                await assertProblems({ attachmentsStreamWithoutData: true }, failed([
                    'attachment-stream'
                ]), false, true);
            });
        });
        it('server accepts fields that are not in the schema', async () => {
            const report = await assertProblems({ acceptUnknownFields: true }, {
                'push-reject-unknown-field': 'failed'
            });
            const result = ensureNotFalsy(report.results.find(r => r.id === 'push-reject-unknown-field'));
            assert.ok(ensureNotFalsy(result.message).includes('rxdbEndpointTest'));
            assert.ok(ensureNotFalsy(result.recommendation).includes('additionalProperties'));
        });
        it('pulled documents with a wrong field type', async () => {
            const report = await assertProblems({ ageAsString: true }, {
                'documents-match-schema': 'failed'
            }, true);
            const result = ensureNotFalsy(report.results.find(r => r.id === 'documents-match-schema'));
            assert.ok(ensureNotFalsy(result.message).includes('/age must be number'));
            assert.ok(ensureNotFalsy(result.message).includes('pull handler'));
        });
        it('conflicts with a field that is not in the schema', async () => {
            const report = await assertProblems({ conflictWithUnknownField: true }, {
                'documents-match-schema': 'failed'
            }, true);
            const result = ensureNotFalsy(report.results.find(r => r.id === 'documents-match-schema'));
            assert.ok(ensureNotFalsy(result.message).includes('push handler conflicts'));
            assert.ok(ensureNotFalsy(result.message).includes('"serverVersion"'));
        });
        it('test documents that do not match the schema', async () => {
            const endpoint = createEndpoint({ acceptUnknownFields: true });
            const report = await testReplicationEndpoint<TestDoc, TestCheckpoint>({
                ...endpoint.options,
                createDocument: id => ({ id, name: 'alice', age: 'one' } as any)
            });
            assert.strictEqual(statusOf(report, 'test-documents-match-schema'), 'failed');
            assert.strictEqual(report.ok, false);
        });
        it('server accepts fields with the wrong type', async () => {
            const report = await assertProblems({ acceptWrongTypes: true }, {
                'push-reject-wrong-type': 'failed'
            });
            const result = ensureNotFalsy(report.results.find(r => r.id === 'push-reject-wrong-type'));
            assert.ok(ensureNotFalsy(result.message).includes('"name" has the value 12345'));
        });
        it('should skip the wrong type check when the schema has no field to change', async () => {
            const endpoint = createEndpoint();
            const report = await testReplicationEndpoint<TestDoc, TestCheckpoint>({
                ...endpoint.options,
                schema: {
                    ...TEST_SCHEMA,
                    properties: {
                        ...TEST_SCHEMA.properties,
                        name: {},
                        age: { type: ['number', 'null'] },
                        note: {}
                    }
                } as any
            });
            const result = ensureNotFalsy(report.results.find(r => r.id === 'push-reject-wrong-type'));
            assert.strictEqual(result.status, 'skipped');
            assert.ok(ensureNotFalsy(result.message).includes('no top-level field'));
        });
        it('server accepts a primary key that is too long', async () => {
            const report = await assertProblems({ acceptLongIds: true }, {
                'push-reject-long-primary-key': 'failed'
            });
            const result = ensureNotFalsy(report.results.find(r => r.id === 'push-reject-long-primary-key'));
            assert.ok(ensureNotFalsy(result.message).includes('primary key of 101 characters'));
        });
        it('server keeps the server-only fields that the client has sent', async () => {
            const endpoint = createEndpoint({ serverField: true, acceptUnknownFields: true, keepClientServerField: true });
            const report = await testReplicationEndpoint<TestDoc, TestCheckpoint>({
                ...endpoint.options,
                serverFields: ['updatedAt']
            });
            assert.strictEqual(statusOf(report, 'push-overwrites-server-fields'), 'failed');

            const correct = createEndpoint({ serverField: true, acceptUnknownFields: true });
            const correctReport = await testReplicationEndpoint<TestDoc, TestCheckpoint>({
                ...correct.options,
                serverFields: ['updatedAt']
            });
            assert.strictEqual(statusOf(correctReport, 'push-overwrites-server-fields'), 'passed');
        });
        it('server-only fields that are listed in serverFields', async () => {
            const endpoint = createEndpoint({ serverField: true, acceptUnknownFields: true });
            const report = await testReplicationEndpoint<TestDoc, TestCheckpoint>({
                ...endpoint.options,
                serverFields: ['updatedAt']
            });
            assert.strictEqual(statusOf(report, 'pull-returns-pushed-state'), 'passed');
            assert.strictEqual(statusOf(report, 'push-update-assumed-from-pull'), 'failed');
        });
        it('handler that always throws', async () => {
            const endpoint = createEndpoint();
            const report = await testReplicationEndpoint<TestDoc, TestCheckpoint>({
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
