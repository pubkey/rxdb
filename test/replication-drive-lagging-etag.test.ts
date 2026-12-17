import assert from 'assert';
import {
    fillFileIfEtagMatches as driveFillFileIfEtagMatches,
    commitTransaction as driveCommitTransaction
} from '../src/plugins/replication-google-drive/index.ts';

/**
 * In a browser the ETag header is hidden, so the post-write etag
 * after a successful PUT comes from a separate v2 metadata read.
 * That read can lag the just-completed PUT and still serve the
 * pre-write etag, poisoning every caller that stores it for a
 * later If-Match write (the transaction commit then fails 412
 * although nobody else wrote the file).
 *
 * fillFileIfEtagMatches originally re-read a bounded number of
 * times until the served etag moved past the matched one. That
 * loop is superseded: the fill now accepts the etag from the PUT
 * response itself (the v2 upload returns the updated File
 * resource, whose body carries the new etag even with the header
 * hidden) and returns the content it just wrote, falling back to
 * exactly one re-read when the PUT response carries no etag. A
 * stale etag from that single re-read fails safe with a 412 on
 * the next If-Match write, and commitTransaction still retries a
 * refused clear only while the file still holds its own marker;
 * a stealer's marker still fails the commit instead of being
 * cleared.
 *
 * The fetch stub models the lag at the test boundary: the v2
 * metadata read serves the old etag twice, then the new one, and
 * in the PUT-etag case serves the old etag forever.
 */

const realFetch = globalThis.fetch;

function jsonResponse(body: any, status = 200, headers: Record<string, string> = {}) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json', ...headers }
    });
}
/** Response with only CORS-safelisted headers, as a browser would expose it. */
function hiddenHeaderResponse(bodyText: string) {
    return new Response(bodyText, {
        status: 200,
        headers: { 'content-type': 'application/json' }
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

describe('replication-drive-lagging-etag.test.ts', function () {
    this.timeout(60 * 1000);
    afterEach(() => {
        globalThis.fetch = realFetch;
    });

    it('google-drive fillFileIfEtagMatches accepts the PUT response etag with no re-read while metadata lags', async () => {
        let reads = 0;
        globalThis.fetch = ((url: any, _init?: any) => {
            const u = String(url);
            if (u.includes('/upload/drive/v2/files/txfile')) {
                // No ETag header (hidden), etag only in the v2 body.
                return jsonResponse({ id: 'txfile', etag: '"put-etag"' });
            }
            reads++;
            if (u.includes('alt=media')) {
                return hiddenHeaderResponse(JSON.stringify({ createdAtClientTime: 42 }));
            }
            if (u.includes('/drive/v2/files/txfile')) {
                return jsonResponse(
                    { etag: '"old-etag"', fileSize: '2', createdDate: '2026-01-01T00:00:00.000Z' }
                );
            }
            throw new Error('unexpected ' + u);
        }) as any;
        const result = await driveFillFileIfEtagMatches(
            driveOptions,
            'txfile',
            '"old-etag"',
            { createdAtClientTime: 42 }
        );
        assert.strictEqual(result.status, 200);
        assert.strictEqual(result.etag, '"put-etag"');
        assert.deepStrictEqual(result.content, { createdAtClientTime: 42 });
        assert.strictEqual(reads, 0, 'expected no follow-up read at all');
    });

    it('google-drive fillFileIfEtagMatches caps the no-etag fallback at one re-read of a lagging etag', async () => {
        let metadataReads = 0;
        globalThis.fetch = ((url: any, _init?: any) => {
            const u = String(url);
            if (u.includes('/upload/drive/v2/files/txfile')) {
                return hiddenHeaderResponse('');
            }
            if (u.includes('alt=media')) {
                return hiddenHeaderResponse(JSON.stringify({ createdAtClientTime: 42 }));
            }
            if (u.includes('/drive/v2/files/txfile')) {
                metadataReads++;
                const etag = metadataReads >= 3 ? '"new-etag"' : '"old-etag"';
                return jsonResponse(
                    { etag, fileSize: '2', createdDate: '2026-01-01T00:00:00.000Z' }
                );
            }
            throw new Error('unexpected ' + u);
        }) as any;
        const result = await driveFillFileIfEtagMatches(
            driveOptions,
            'txfile',
            '"old-etag"',
            { createdAtClientTime: 42 }
        );
        assert.strictEqual(result.status, 200);
        // One capped re-read serves the lagging pre-write etag; the
        // next If-Match write fails safe with a 412 on it.
        assert.strictEqual(result.etag, '"old-etag"');
        assert.strictEqual(metadataReads, 1, 'expected exactly one metadata read');
    });

    it('google-drive commitTransaction retries clearing its own marker after a stale-etag 412', async () => {
        let puts = 0;
        globalThis.fetch = ((url: any, init?: any) => {
            const u = String(url);
            if (u.includes('/upload/drive/v2/files/txfile')) {
                puts++;
                const ifMatch = init?.headers?.['If-Match'];
                if (ifMatch === '"current-etag"') {
                    return jsonResponse({}, 200);
                }
                return jsonResponse({ error: 'precondition failed' }, 412);
            }
            if (u.includes('alt=media')) {
                return hiddenHeaderResponse(JSON.stringify({ createdAtClientTime: 12345 }));
            }
            if (u.includes('/drive/v2/files/txfile')) {
                const etag = puts >= 2 ? '"after-clear-etag"' : '"current-etag"';
                return jsonResponse(
                    { etag, fileSize: '2', createdDate: '2026-01-01T00:00:00.000Z' }
                );
            }
            throw new Error('unexpected ' + u);
        }) as any;
        const txInit: any = { transactionFile: { fileId: 'txfile' } };
        await driveCommitTransaction(driveOptions, txInit, {
            etag: '"stale-etag"',
            createdAtClientTime: 12345
        } as any);
        assert.strictEqual(puts, 2);
    });

    it('google-drive commitTransaction fails instead of clearing a stealer marker', async () => {
        let puts = 0;
        globalThis.fetch = ((url: any) => {
            const u = String(url);
            if (u.includes('/upload/drive/v2/files/txfile')) {
                puts++;
                return jsonResponse({ error: 'precondition failed' }, 412);
            }
            if (u.includes('alt=media')) {
                return hiddenHeaderResponse(JSON.stringify({ createdAtClientTime: 99999 }));
            }
            if (u.includes('/drive/v2/files/txfile')) {
                return jsonResponse(
                    { etag: '"stealer-etag"', fileSize: '2', createdDate: '2026-01-01T00:00:00.000Z' }
                );
            }
            throw new Error('unexpected ' + u);
        }) as any;
        const txInit: any = { transactionFile: { fileId: 'txfile' } };
        await assert.rejects(
            driveCommitTransaction(driveOptions, txInit, {
                etag: '"stale-etag"',
                createdAtClientTime: 12345
            } as any),
            (err: any) => err && err.code === 'GDR11'
        );
        assert.strictEqual(puts, 1);
    });
});
