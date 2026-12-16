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
 * fillFileIfEtagMatches must re-read a bounded number of times
 * until the served etag moves past the matched one, and
 * commitTransaction must retry a refused clear only while the
 * file still holds its own marker; a stealer's marker still
 * fails the commit instead of being cleared.
 *
 * The fetch stub models the lag at the test boundary: the v2
 * metadata read serves the old etag twice, then the new one.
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

    it('google-drive fillFileIfEtagMatches re-reads a lagging post-write etag until it moves', async () => {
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
        assert.strictEqual(result.etag, '"new-etag"');
        assert.ok(metadataReads >= 3, 'expected bounded re-reads past the lagging etag');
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
