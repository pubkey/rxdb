import assert from 'assert';
import {
    stripAllAttachmentDataForComparison
} from '../src/replication-protocol/helper.ts';
import {
    startTransaction as driveStartTransaction
} from '../src/plugins/replication-google-drive/index.ts';

/**
 * The master-state comparison behind fetchConflicts included the
 * replication-internal _meta/_rev stamps, which differ between
 * devices (and between a device's own WAL-materialized write and
 * the assumed master state), so content-identical writes re-fired
 * as conflicts on every pass. The comparison must ignore those
 * stamps while a genuine content edit still reads as different.
 *
 * startTransaction also slept the raw exponential backoff (capped
 * at 100s) before checking a stale holder's expiry, overshooting
 * the remaining time to expiry by up to a whole sleep. It must
 * check the timeout first and sleep only until the remaining
 * expiry, bounded by the backoff.
 */

const realFetch = globalThis.fetch;

function jsonResponse(body: any, status = 200, headers: Record<string, string> = {}) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json', ...headers }
    });
}

const driveOptions: any = {
    oauthClientId: 'x',
    authToken: 'tok',
    apiEndpoint: 'https://drive.test',
    folderPath: 'app/vault',
    space: 'drive',
    transactionTimeout: 60000
};

describe('replication-conflict-stamps-expiry.test.ts', function () {
    this.timeout(60 * 1000);
    afterEach(() => {
        globalThis.fetch = realFetch;
    });

    it('content-identical documents with different _meta/_rev stamps compare equal', () => {
        const a: any = {
            _id: 'doc1',
            title: 'hello',
            _deleted: false,
            _attachments: {},
            _meta: { lwt: 111, dv: 1 },
            _rev: 'rev-a'
        };
        const b: any = {
            _id: 'doc1',
            title: 'hello',
            _deleted: false,
            _attachments: {},
            _meta: { lwt: 222, dv: 9 },
            _rev: 'rev-b'
        };
        assert.deepStrictEqual(
            stripAllAttachmentDataForComparison(a),
            stripAllAttachmentDataForComparison(b)
        );
        // Stripping must not mutate the caller's documents.
        assert.strictEqual(a._rev, 'rev-a');
        assert.strictEqual(b._rev, 'rev-b');
        assert.deepStrictEqual(a._meta, { lwt: 111, dv: 1 });
    });

    it('a genuine remote content edit still compares different', () => {
        const a: any = {
            _id: 'doc1',
            title: 'hello',
            _deleted: false,
            _attachments: {},
            _meta: { lwt: 111 },
            _rev: 'rev-a'
        };
        const b: any = {
            ...a,
            title: 'edited elsewhere',
            _meta: { lwt: 222 },
            _rev: 'rev-b'
        };
        assert.notDeepStrictEqual(
            stripAllAttachmentDataForComparison(a),
            stripAllAttachmentDataForComparison(b)
        );
    });

    it('google-drive startTransaction wait is capped at the remaining expiry', async () => {
        const modifiedDate = '2026-01-01T00:00:00.000Z';
        // Always exactly 1s after the holder stamp (HTTP dates have
        // seconds precision) against a 1005ms timeout: 5ms of expiry
        // remain, never expired, regardless of real elapsed time.
        const dateHeader = new Date(Date.parse(modifiedDate) + 1000).toUTCString();
        let blocked = true;
        let timeoutChecks = 0;
        globalThis.fetch = ((url: any, _init?: any) => {
            const u = String(url);
            if (u.includes('/upload/drive/v2/files/txfile')) {
                return jsonResponse({}, 200, {
                    ETag: '"tx-etag-new"',
                    date: new Date().toUTCString()
                });
            }
            if (u.includes('alt=media')) {
                return new Response(blocked ? JSON.stringify({ createdAtClientTime: 111 }) : '', {
                    status: 200,
                    headers: {
                        'content-type': 'application/json',
                        ETag: '"tx-etag-1"',
                        date: new Date().toUTCString()
                    }
                });
            }
            if (u.includes('/drive/v2/files/txfile')) {
                timeoutChecks++;
                if (timeoutChecks >= 7) {
                    blocked = false;
                }
                return jsonResponse(
                    { modifiedDate },
                    200,
                    { ETag: '"tx-etag-1"', date: dateHeader }
                );
            }
            throw new Error('unexpected ' + u);
        }) as any;
        const started = Date.now();
        const tx = await driveStartTransaction(
            { ...driveOptions, transactionTimeout: 1005 },
            { transactionFile: { fileId: 'txfile' } } as any
        );
        const elapsed = Date.now() - started;
        assert.ok(tx.etag);
        assert.ok(timeoutChecks >= 7);
        // Raw exponential backoff across 7 rounds sums to seconds;
        // capped at the remaining 5ms expiry each round stays fast.
        assert.ok(elapsed < 1500, 'expected expiry-capped waits, took ' + elapsed + 'ms');
    });
});
