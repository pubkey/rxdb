import assert from 'assert';
import {
    createFolder as driveCreateFolder,
    createEmptyFile as driveCreateEmptyFile
} from '../src/plugins/replication-google-drive/index.ts';
import {
    createFolder as oneDriveCreateFolder,
    createEmptyFile as oneDriveCreateEmptyFile
} from '../src/plugins/replication-microsoft-onedrive/index.ts';

/**
 * A real Drive/OneDrive name search can lag behind a just-created
 * folder or file for a few seconds (eventual consistency).
 * createFolder()/createEmptyFile() must retry the search a bounded
 * number of times and fall back to the id returned by the creation
 * request instead of asserting on the first empty search result.
 * The fetch stub below models exactly that lag at the test boundary,
 * so no server-side mock behaviour is assumed.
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

const oneDriveOptions: any = {
    authToken: 'tok',
    apiEndpoint: 'https://graph.test/v1.0',
    driveId: 'me/drive',
    folderPath: 'app/vault',
    transactionTimeout: 60000
};

describe('replication-drive-create-visibility.test.ts', function () {
    this.timeout(60 * 1000);
    afterEach(() => {
        globalThis.fetch = realFetch;
    });

    it('google-drive createFolder retries a lagging name search', async () => {
        let searches = 0;
        globalThis.fetch = ((url: any, init?: any) => {
            const u = String(url);
            if (u.includes('/drive/v3/files?fields=id,name') && init?.method === 'POST') {
                return jsonResponse({ id: 'folder-1', name: 'vault', mimeType: 'application/vnd.google-apps.folder' });
            }
            if (u.includes('/drive/v3/files?')) {
                searches++;
                return jsonResponse({
                    files: searches > 2 ? [{ id: 'folder-1', mimeType: 'application/vnd.google-apps.folder' }] : []
                });
            }
            throw new Error('unexpected ' + u);
        }) as any;
        const id = await driveCreateFolder(driveOptions, 'root', 'vault');
        assert.strictEqual(id, 'folder-1');
        assert.ok(searches > 2);
    });

    it('google-drive createFolder falls back to the creation-response id when search never surfaces it', async () => {
        globalThis.fetch = ((url: any, init?: any) => {
            const u = String(url);
            if (u.includes('/drive/v3/files?fields=id,name') && init?.method === 'POST') {
                return jsonResponse({ id: 'folder-1', name: 'vault', mimeType: 'application/vnd.google-apps.folder' });
            }
            if (u.includes('/drive/v3/files?')) {
                return jsonResponse({ files: [] });
            }
            throw new Error('unexpected ' + u);
        }) as any;
        const id = await driveCreateFolder(driveOptions, 'root', 'vault');
        assert.strictEqual(id, 'folder-1');
    });

    it('google-drive createEmptyFile retries a lagging name search', async () => {
        let searches = 0;
        globalThis.fetch = ((url: any, init?: any) => {
            const u = String(url);
            if (u.includes('/drive/v3/files?fields=id') && init?.method === 'POST') {
                return jsonResponse({ id: 'file-9' });
            }
            if (u.includes('/drive/v3/files?fields=files(id)')) {
                searches++;
                return jsonResponse({ files: searches > 2 ? [{ id: 'file-9' }] : [] });
            }
            if (u.includes('/drive/v2/files/file-9')) {
                return jsonResponse(
                    { fileSize: '0', createdDate: '2026-01-01T00:00:00.000Z' },
                    200,
                    { ETag: '"etag9"', date: new Date().toUTCString() }
                );
            }
            throw new Error('unexpected ' + u);
        }) as any;
        const result = await driveCreateEmptyFile(driveOptions, 'folder-1', 'rxdb.json');
        assert.strictEqual(result.fileId, 'file-9');
        assert.ok(searches > 2);
    });

    it('microsoft-onedrive createFolder retries a lagging listing', async () => {
        let listings = 0;
        globalThis.fetch = ((url: any, init?: any) => {
            const u = String(url);
            if (u.includes('/items/root/children') && init?.method === 'POST') {
                return jsonResponse({ id: 'folder-1', name: 'vault', folder: {} });
            }
            if (u.includes('/items/root/children')) {
                listings++;
                return jsonResponse({
                    value: listings > 2 ? [{ id: 'folder-1', name: 'vault', folder: {}, createdDateTime: '2026-01-01T00:00:00.000Z' }] : []
                });
            }
            throw new Error('unexpected ' + u);
        }) as any;
        const id = await oneDriveCreateFolder(oneDriveOptions, 'root', 'vault');
        assert.strictEqual(id, 'folder-1');
        assert.ok(listings > 2);
    });

    it('microsoft-onedrive createEmptyFile falls back to the creation-response item when listing never surfaces it', async () => {
        globalThis.fetch = ((url: any, init?: any) => {
            const u = String(url);
            if (u.includes('/items/folder-1/children') && init?.method === 'POST') {
                return jsonResponse({
                    id: 'file-9',
                    name: 'rxdb.json',
                    eTag: '"etag9"',
                    lastModifiedDateTime: '2026-01-01T00:00:00.000Z',
                    size: 0
                });
            }
            if (u.includes('/items/folder-1/children')) {
                return jsonResponse({ value: [] });
            }
            throw new Error('unexpected ' + u);
        }) as any;
        const result = await oneDriveCreateEmptyFile(oneDriveOptions, 'folder-1', 'rxdb.json');
        assert.strictEqual(result.fileId, 'file-9');
        assert.strictEqual(result.etag, '"etag9"');
    });
});
