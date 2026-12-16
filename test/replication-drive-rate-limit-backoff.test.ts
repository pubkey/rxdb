import assert from 'assert';
import {
    findFolder as driveFindFolder,
    isTransactionTimedOut as driveIsTransactionTimedOut,
    SignalingState as DriveSignalingState
} from '../src/plugins/replication-google-drive/index.ts';
import {
    isRateLimitedHandlerError
} from '../src/plugins/replication/index.ts';

/**
 * A Drive 403 rateLimitExceeded refusal must surface as its fetch
 * error, never be read as an empty listing or a missing field:
 * findFolder/isTransactionTimedOut previously fell through to the
 * create path or a broken-field assert, masking the quota refusal
 * behind retries. Handler failures that are provider rate limits
 * (FETCH 429, or FETCH 403 naming a quota reason) are the ones the
 * pull/push retry loops back off exponentially for; every other
 * failure keeps the flat retryTime wait.
 *
 * A fresh polling-only SignalingState primes its standing message
 * backlog from the folder listing alone, without downloading every
 * accumulated message file on its first poll; a message whose
 * createdTime does not parse keeps the download-and-resync path.
 */

const realFetch = globalThis.fetch;
const realNextTick = (process as any).nextTick;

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

function isFetch403(err: any) {
    return err && err.code === 'FETCH' && err.parameters?.status === 403;
}

function hideNextTick() {
    (process as any).nextTick = undefined;
}
function restoreNextTick() {
    (process as any).nextTick = realNextTick;
}

describe('replication-drive-rate-limit-backoff.test.ts', function () {
    this.timeout(60 * 1000);
    afterEach(() => {
        globalThis.fetch = realFetch;
        restoreNextTick();
    });

    it('google-drive findFolder surfaces a refused listing instead of reporting not-found', async () => {
        globalThis.fetch = (() => jsonResponse(
            { error: { message: 'rateLimitExceeded', status: 403 } },
            403
        )) as any;
        await assert.rejects(
            driveFindFolder(driveOptions, 'root', 'vault'),
            isFetch403
        );
    });

    it('google-drive isTransactionTimedOut surfaces a refused metadata read as FETCH 403', async () => {
        globalThis.fetch = (() => jsonResponse(
            { error: { message: 'rateLimitExceeded', status: 403 } },
            403
        )) as any;
        const init: any = { transactionFile: { fileId: 'txfile-rl' } };
        await assert.rejects(
            driveIsTransactionTimedOut(driveOptions, init),
            isFetch403
        );
    });

    it('isRateLimitedHandlerError matches only 429 and quota-named 403 fetch failures', () => {
        assert.strictEqual(isRateLimitedHandlerError({ parameters: { status: 429 } }), true);
        assert.strictEqual(
            isRateLimitedHandlerError({ parameters: { status: 403, errorText: 'rateLimitExceeded' } }),
            true
        );
        assert.strictEqual(
            isRateLimitedHandlerError({ parameters: { status: 403, errorText: 'userRateLimitExceeded' } }),
            true
        );
        assert.strictEqual(
            isRateLimitedHandlerError({ parameters: { status: 403, errorText: 'forbidden' } }),
            false
        );
        assert.strictEqual(isRateLimitedHandlerError({ parameters: { status: 500 } }), false);
        assert.strictEqual(isRateLimitedHandlerError(new Error('boom')), false);
        assert.strictEqual(isRateLimitedHandlerError(undefined), false);
    });

    it('polling-only SignalingState primes the standing backlog from the listing without downloads', async () => {
        const past = new Date(Date.now() - 60 * 1000).toISOString();
        let mediaDownloads = 0;
        globalThis.fetch = ((url: any, init?: any) => {
            const u = String(url);
            if (init?.method === 'POST' || init?.method === 'PUT') {
                return jsonResponse({ id: 'x' });
            }
            if (u.includes('alt=media')) {
                mediaDownloads++;
                return jsonResponse(
                    { i: 'resync' },
                    200,
                    { ETag: '"etag-media"', date: new Date().toUTCString() }
                );
            }
            if (u.includes('/drive/v2/files/')) {
                return jsonResponse(
                    { etag: '"etag-meta"', fileSize: '2', createdDate: past },
                    200,
                    { ETag: '"etag-meta"', date: new Date().toUTCString() }
                );
            }
            return jsonResponse({
                files: [
                    { id: 'm1', name: 'sess1_1000_msg1.json', createdTime: past },
                    { id: 'm2', name: 'sess1_2000_msg2.json', createdTime: past }
                ]
            });
        }) as any;
        hideNextTick();
        let state: any;
        try {
            state = new DriveSignalingState(driveOptions, { signalingFolderId: 'sig-1' } as any, {});
        } finally {
            restoreNextTick();
        }
        try {
            assert.strictEqual(state.webRtcEnabled, false);
            await state.processNewMessages();
            assert.ok(state.processedMessageIds.has('msg1'));
            assert.ok(state.processedMessageIds.has('msg2'));
            assert.strictEqual(mediaDownloads, 0);
        } finally {
            state.close();
        }
    });

    it('polling-only SignalingState downloads a backlog message with an unparseable stamp', async () => {
        let mediaDownloads = 0;
        globalThis.fetch = ((url: any, init?: any) => {
            const u = String(url);
            if (init?.method === 'POST' || init?.method === 'PUT') {
                return jsonResponse({ id: 'x' });
            }
            if (u.includes('alt=media')) {
                mediaDownloads++;
                return jsonResponse(
                    { i: 'resync' },
                    200,
                    { ETag: '"etag-media"', date: new Date().toUTCString() }
                );
            }
            if (u.includes('/drive/v2/files/')) {
                return jsonResponse(
                    { etag: '"etag-meta"', fileSize: '2', createdDate: new Date().toISOString() },
                    200,
                    { ETag: '"etag-meta"', date: new Date().toUTCString() }
                );
            }
            return jsonResponse({
                files: [
                    { id: 'm9', name: 'sess9_9000_msg9.json', createdTime: 'not-a-date' }
                ]
            });
        }) as any;
        hideNextTick();
        let state: any;
        try {
            state = new DriveSignalingState(driveOptions, { signalingFolderId: 'sig-1' } as any, {});
        } finally {
            restoreNextTick();
        }
        try {
            // First poll primes (parseable stamps only); a later poll
            // takes the normal download path for the unparseable one.
            await state.processNewMessages();
            await state.processNewMessages();
            assert.ok(state.processedMessageIds.has('msg9'));
            assert.ok(mediaDownloads >= 1);
        } finally {
            state.close();
        }
    });
});
