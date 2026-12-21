import assert from 'assert';
import {
    readJsonFileContent as driveReadJsonFileContent,
    createEmptyFile as driveCreateEmptyFile,
    isTransactionTimedOut as driveIsTransactionTimedOut,
    readWalContent as driveReadWalContent
} from '../src/plugins/replication-google-drive/index.ts';
import {
    isTransactionTimedOut as oneDriveIsTransactionTimedOut
} from '../src/plugins/replication-microsoft-onedrive/index.ts';

/**
 * In a browser, cross-origin fetch only exposes CORS-safelisted
 * response headers (plus Access-Control-Expose-Headers). Neither
 * Google nor Microsoft exposes `Date`, and `ETag` exposure on media
 * reads is not guaranteed. The Drive plugin asserted on both
 * headers, so documented browser usage threw before any body was
 * read. Node tests see all headers, and google-drive-mock sends
 * Access-Control-Expose-Headers: ETag, Date, which masks the bug
 * even in browser tests against the mock.
 *
 * These tests stub fetch at the test boundary with responses that
 * carry no Date/ETag headers but whose bodies carry the same
 * values, modelling the browser/CORS view without requiring any
 * mock-server change. Transaction expiry without a Date header
 * must use locally observed elapsed time for one unchanged
 * transaction stamp, never a local-vs-server clock comparison
 * (any skew between the two clocks would read as transaction age
 * and steal a live lock on the first check).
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

const oneDriveOptions: any = {
    authToken: 'tok',
    apiEndpoint: 'https://graph.test/v1.0',
    driveId: 'me/drive',
    folderPath: 'app/vault',
    transactionTimeout: 60
};

describe('replication-drive-hidden-headers.test.ts', function () {
    this.timeout(60 * 1000);
    afterEach(() => {
        globalThis.fetch = realFetch;
    });

    it('google-drive readJsonFileContent works without Date/ETag headers (etag from metadata body)', async () => {
        let mediaReads = 0;
        globalThis.fetch = ((url: any) => {
            const u = String(url);
            if (u.includes('alt=media')) {
                mediaReads++;
                return hiddenHeaderResponse(JSON.stringify({ hello: 1 }));
            }
            if (u.includes('/drive/v2/files/file-1')) {
                return jsonResponse(
                    { etag: '"body-etag-1"', fileSize: '11', createdDate: '2026-01-01T00:00:00.000Z' }
                );
            }
            throw new Error('unexpected ' + u);
        }) as any;
        const result = await driveReadJsonFileContent(driveOptions, 'file-1');
        assert.deepStrictEqual(result.content, { hello: 1 });
        assert.strictEqual(result.etag, '"body-etag-1"');
        assert.ok(mediaReads >= 1);
        assert.strictEqual(typeof result.serverTime, 'number');
    });

    it('google-drive createEmptyFile works without an ETag response header (etag from v2 body)', async () => {
        globalThis.fetch = ((url: any, init?: any) => {
            const u = String(url);
            if (u.includes('/drive/v3/files?fields=id') && init?.method === 'POST') {
                return jsonResponse({ id: 'file-9' });
            }
            if (u.includes('/drive/v3/files?fields=files(id)')) {
                return jsonResponse({ files: [{ id: 'file-9' }] });
            }
            if (u.includes('/drive/v2/files/file-9')) {
                return jsonResponse(
                    { fileSize: '2', createdDate: '2026-01-01T00:00:00.000Z', etag: '"body-etag-9"' }
                );
            }
            throw new Error('unexpected ' + u);
        }) as any;
        const result = await driveCreateEmptyFile(driveOptions, 'folder-1', 'rxdb.json');
        assert.strictEqual(result.etag, '"body-etag-9"');
        assert.strictEqual(result.fileId, 'file-9');
    });

    it('google-drive readWalContent works without an ETag header (etag from metadata, content refetched)', async () => {
        globalThis.fetch = ((url: any) => {
            const u = String(url);
            if (u.includes('alt=media')) {
                return hiddenHeaderResponse('');
            }
            if (u.includes('/drive/v2/files/wal1')) {
                return jsonResponse({ etag: '"wal-etag"', fileSize: '0', createdDate: '2026-01-01T00:00:00.000Z' });
            }
            throw new Error('unexpected ' + u);
        }) as any;
        const init: any = { walFile: { fileId: 'wal1' } };
        const result = await driveReadWalContent(driveOptions, init);
        assert.strictEqual(result.etag, '"wal-etag"');
        assert.strictEqual(result.rows, undefined);
    });

    it('google-drive isTransactionTimedOut without a Date header never expires on first observation, even for an old stamp', async () => {
        globalThis.fetch = (() => jsonResponse({
            modifiedDate: new Date(Date.now() - 1000 * 60 * 60).toISOString(),
            etag: '"tx-etag"'
        })) as any;
        const opts = { ...driveOptions, transactionTimeout: 60000 };
        const init: any = { transactionFile: { fileId: 'txfile-hidden-date' } };
        const first = await driveIsTransactionTimedOut(opts, init);
        assert.strictEqual(first.expired, false);
        assert.strictEqual(first.etag, '"tx-etag"');
    });

    it('microsoft-onedrive isTransactionTimedOut without a Date header uses observed duration, not clock skew', async () => {
        const stamp = new Date(Date.now() - 1000 * 60 * 60).toISOString();
        globalThis.fetch = (() => jsonResponse({
            lastModifiedDateTime: stamp,
            eTag: '"tx-etag-od"'
        })) as any;
        const init: any = { transactionFile: { fileId: 'txfile-od-hidden-date' } };
        const first = await oneDriveIsTransactionTimedOut(oneDriveOptions, init);
        assert.strictEqual(first.expired, false);
        assert.strictEqual(first.etag, '"tx-etag-od"');
        await new Promise(resolve => setTimeout(resolve, 90));
        const second = await oneDriveIsTransactionTimedOut(oneDriveOptions, init);
        assert.strictEqual(second.expired, true);
    });
});
