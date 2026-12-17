import assert from 'assert';
import {
    initDriveStructure as driveInitDriveStructure,
    readFolderById as driveReadFolderById
} from '../src/plugins/replication-google-drive/index.ts';

/**
 * initDriveStructure used to re-walk the folder path by name search
 * (readFolder) right after ensureFolderExists had already returned
 * the folder id. A real Drive name search can lag behind a
 * just-created folder, so that re-walk missed the folder it had
 * just created and threw SNH. It must list the root folder by the
 * id ensureFolderExists already returned (readFolderById).
 *
 * The fetch stub models the lag at the test boundary: name searches
 * in the path-walk shape (fields=files(id) with the folder mime
 * type in the query) never surface the just-created folders, while
 * the confirm searches inside createFolder/createEmptyFile and the
 * by-id listing behave normally.
 */

const realFetch = globalThis.fetch;
const FOLDER_ID_BY_NAME: Record<string, string> = {
    app: 'folder-app',
    vault: 'folder-vault',
    docs: 'folder-docs',
    signaling: 'folder-signaling'
};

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

function queryName(q: string): string {
    const match = q.match(/name = '([^']*)'/);
    return match ? match[1] : '';
}

describe('replication-drive-init-folder.test.ts', function () {
    this.timeout(60 * 1000);
    afterEach(() => {
        globalThis.fetch = realFetch;
    });

    it('google-drive initDriveStructure lists the root folder by id when the name re-walk lags', async () => {
        const createdFolders = new Set<string>();
        const createdFiles = new Map<string, string>();
        const requestedUrls: string[] = [];
        globalThis.fetch = ((url: any, init?: any) => {
            const u = String(url);
            requestedUrls.push(u);
            const parsed = new URL(u);
            const fields = parsed.searchParams.get('fields') ?? '';
            const q = parsed.searchParams.get('q') ?? '';
            const method = init?.method ?? 'GET';

            if (method === 'POST' && fields.includes('id,name,mimeType')) {
                const body = JSON.parse(init.body);
                createdFolders.add(body.name);
                return jsonResponse({
                    id: FOLDER_ID_BY_NAME[body.name],
                    name: body.name,
                    mimeType: 'application/vnd.google-apps.folder'
                });
            }
            if (method === 'POST' && fields === 'id') {
                const body = JSON.parse(init.body);
                const id = 'file-' + body.name;
                createdFiles.set(body.name, id);
                return jsonResponse({ id });
            }
            if (method === 'PUT') {
                return jsonResponse({}, 200, {
                    ETag: '"etag-after-put"',
                    date: new Date().toUTCString()
                });
            }
            if (u.includes('alt=media')) {
                return jsonResponse(
                    { replicationIdentifier: 'rid-1' },
                    200,
                    { ETag: '"etag-rxdb-after"', date: new Date().toUTCString() }
                );
            }
            if (u.includes('/drive/v2/files/')) {
                const fileId = decodeURIComponent(u.split('/drive/v2/files/')[1]);
                return jsonResponse(
                    { fileSize: '0', createdDate: '2026-01-01T00:00:00.000Z' },
                    200,
                    { ETag: '"etag-' + fileId + '"', date: new Date().toUTCString() }
                );
            }
            if (u.includes('/drive/v3/files') && method === 'GET') {
                // Path-walk shape used by readFolder: single name search
                // per segment. Model the index lag: never surfaces.
                if (fields === 'files(id)' && q.includes('application/vnd.google-apps.folder')) {
                    return jsonResponse({ files: [] });
                }
                // findFolder confirm/lookup shape.
                if (fields === 'files(id,mimeType)') {
                    const name = queryName(q);
                    if (createdFolders.has(name)) {
                        return jsonResponse({
                            files: [{ id: FOLDER_ID_BY_NAME[name], mimeType: 'application/vnd.google-apps.folder' }]
                        });
                    }
                    return jsonResponse({ files: [] });
                }
                // createEmptyFile confirm shape.
                if (fields === 'files(id)') {
                    const name = queryName(q);
                    const id = createdFiles.get(name);
                    return jsonResponse({ files: id ? [{ id }] : [] });
                }
                // By-id listing shape (readFolderById).
                if (fields.includes('files(id,name')) {
                    return jsonResponse({ files: [] });
                }
            }
            throw new Error('unexpected ' + method + ' ' + u);
        }) as any;

        const structure = await driveInitDriveStructure(driveOptions);
        assert.strictEqual(structure.rootFolderId, 'folder-vault');
        assert.strictEqual(structure.docsFolderId, 'folder-docs');
        assert.strictEqual(structure.signalingFolderId, 'folder-signaling');
        assert.strictEqual(structure.replicationIdentifier, 'rid-1');
        assert.strictEqual(structure.transactionFile.fileId, 'file-transaction.json');
        // The root listing went by the known folder id, and no request
        // re-walked the path by folder name search.
        const byIdListing = requestedUrls.some(u => {
            const p = new URL(u);
            return (p.searchParams.get('fields') ?? '').includes('files(id,name') &&
                (p.searchParams.get('q') ?? '').includes('\'folder-vault\' in parents');
        });
        assert.ok(byIdListing, 'expected a by-id listing of the vault folder');
        const pathWalk = requestedUrls.some(u => {
            const p = new URL(u);
            return p.searchParams.get('fields') === 'files(id)' &&
                (p.searchParams.get('q') ?? '').includes('application/vnd.google-apps.folder');
        });
        assert.strictEqual(pathWalk, false);
    });

    it('google-drive readFolderById lists children by folder id', async () => {
        let seenQuery = '';
        globalThis.fetch = ((url: any) => {
            const u = String(url);
            seenQuery = new URL(u).searchParams.get('q') ?? '';
            return jsonResponse({
                files: [{ id: 'child-1', name: 'rxdb.json', parents: ['folder-vault'] }]
            });
        }) as any;
        const files = await driveReadFolderById(driveOptions, 'folder-vault', 'app/vault');
        assert.strictEqual(seenQuery, '\'folder-vault\' in parents and trashed = false');
        assert.strictEqual(files.length, 1);
        assert.strictEqual(files[0].name, 'rxdb.json');
    });
});
