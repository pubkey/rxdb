import assert from 'assert';
import {
    fetchChangesFiles as driveFetchChangesFiles
} from '../src/plugins/replication-google-drive/index.ts';
import {
    fetchChangesFiles as oneDriveFetchChangesFiles
} from '../src/plugins/replication-microsoft-onedrive/index.ts';

/**
 * The DriveFileMetadata type declares modifiedTime optional, and a
 * listing can return a just-created file without it. The pull
 * checkpoint is built from the last listed entry, so asserting on
 * that field makes the pull fail on a field the API contract marks
 * optional. fetchChangesFiles() must fall back to a by-id timestamp
 * read and then to createdTime instead.
 * (This asserts listing-shape fragility only; it does not claim a
 * specific server-internal cause for a field-less listing entry.)
 */

const realFetch = globalThis.fetch;

function jsonResponse(body: any, status = 200) {
    return new Response(JSON.stringify(body), {
        status,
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
    transactionTimeout: 60000
};

describe('replication-drive-pull-timestamps.test.ts', function () {
    this.timeout(60 * 1000);
    afterEach(() => {
        globalThis.fetch = realFetch;
    });

    it('google-drive fetchChangesFiles survives a last listing entry without modifiedTime (by-id read)', async () => {
        globalThis.fetch = ((url: any) => {
            const u = String(url);
            if (u.includes('/drive/v3/files/d2')) {
                return jsonResponse({
                    id: 'd2',
                    modifiedTime: '2026-01-02T00:00:00.000Z',
                    createdTime: '2026-01-01T00:00:00.000Z'
                });
            }
            return jsonResponse({
                files: [
                    { id: 'd1', name: 'a.json', mimeType: 'application/json', modifiedTime: '2026-01-01T00:00:00.000Z', size: '10' },
                    { id: 'd2', name: 'b.json', mimeType: 'application/json', size: '10' }
                ]
            });
        }) as any;
        const init: any = { docsFolderId: 'docs-1' };
        const result = await driveFetchChangesFiles(driveOptions, init, undefined, 10);
        assert.strictEqual(result.checkpoint?.modifiedTime, '2026-01-02T00:00:00.000Z');
        assert.strictEqual(result.files.length, 2);
    });

    it('google-drive fetchChangesFiles falls back to createdTime when even the by-id read has no modifiedTime', async () => {
        globalThis.fetch = ((url: any) => {
            const u = String(url);
            if (u.includes('/drive/v3/files/d2')) {
                return jsonResponse({
                    id: 'd2',
                    createdTime: '2026-01-03T00:00:00.000Z'
                });
            }
            return jsonResponse({
                files: [
                    { id: 'd1', name: 'a.json', mimeType: 'application/json', modifiedTime: '2026-01-01T00:00:00.000Z', size: '10' },
                    { id: 'd2', name: 'b.json', mimeType: 'application/json', createdTime: '2026-01-03T00:00:00.000Z', size: '10' }
                ]
            });
        }) as any;
        const init: any = { docsFolderId: 'docs-1' };
        const result = await driveFetchChangesFiles(driveOptions, init, undefined, 10);
        assert.strictEqual(result.checkpoint?.modifiedTime, '2026-01-03T00:00:00.000Z');
    });

    it('microsoft-onedrive fetchChangesFiles survives a last listing entry without lastModifiedDateTime', async () => {
        globalThis.fetch = ((url: any) => {
            const u = String(url);
            if (u.includes('/items/d2?') || u.includes('/items/d2&')) {
                return jsonResponse({
                    id: 'd2',
                    lastModifiedDateTime: '2026-01-02T00:00:00.000Z',
                    createdDateTime: '2026-01-01T00:00:00.000Z'
                });
            }
            return jsonResponse({
                value: [
                    { id: 'd1', name: 'a.json', lastModifiedDateTime: '2026-01-01T00:00:00.000Z', eTag: '"e1"', size: 10 },
                    { id: 'd2', name: 'b.json', eTag: '"e2"', size: 10 }
                ]
            });
        }) as any;
        const init: any = { docsFolderId: 'docs-1' };
        const result = await oneDriveFetchChangesFiles(oneDriveOptions, init, undefined, 10);
        assert.strictEqual((result.checkpoint as any)?.lastModifiedDateTime, '2026-01-02T00:00:00.000Z');
        assert.strictEqual(result.files.length, 2);
    });
});
