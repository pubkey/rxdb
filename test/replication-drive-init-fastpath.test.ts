import assert from 'assert';
import {
    initDriveStructure as driveInitDriveStructure
} from '../src/plugins/replication-google-drive/index.ts';

/**
 * initDriveStructure used to resolve every folder by re-walking the
 * full folder path segment by segment with name searches: once for
 * the root folder, then again for `docs` and again for `signaling`,
 * and it created `rxdb.json`, `transaction.json` and `rxdb-wal.json`
 * through createEmptyFile even when the root listing it had just
 * taken already showed them. On an existing structure that is
 * roughly 25 sequential requests for a four-segment path.
 *
 * The fixed init lists the root folder by id once and takes the
 * child folder ids and the existing files (with one metadata read
 * each for etag and size) from that listing; only entries the
 * listing does not show are ensured or created, as children of the
 * known root folder id. A settled init is then about nine requests.
 *
 * The fetch stub models Drive at the test boundary with a stateful
 * fake. Its name-search leg can additionally be made to resolve a
 * folder name to a stale (deleted, then recreated) folder id while
 * the by-parent listing already shows the recreated folder: the
 * listing the init just took is authoritative for the children of
 * the known root id, and a stale name-search result must never win.
 */

const realFetch = globalThis.fetch;
const FOLDER_MIME = 'application/vnd.google-apps.folder';

function jsonResponse(body: any, status = 200, headers: Record<string, string> = {}) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json', ...headers }
    });
}

type FakeEntry = {
    id: string;
    name: string;
    mimeType: string;
    parents: string[];
    content: string;
    etagSeq: number;
    createdSeq: number;
};

const driveOptions: any = {
    oauthClientId: 'x',
    authToken: 'tok',
    apiEndpoint: 'https://drive.test',
    folderPath: 'ns/vaults/v1/documents',
    space: 'drive',
    transactionTimeout: 60000
};

class FakeDriveState {
    entries = new Map<string, FakeEntry>();
    requests: Array<{ method: string; url: string; fields: string; q: string; }> = [];
    seq = 0;
    /** Folder name -> stale id the name-search leg resolves to (delete-and-recreate lag). */
    staleNameSearchIdByName: Record<string, string> = {};

    etagOf(entry: FakeEntry) {
        return '"' + entry.id + '-' + entry.etagSeq + '"';
    }

    addFolder(name: string, parentId: string, id?: string, mimeType: string = FOLDER_MIME): FakeEntry {
        const entry: FakeEntry = {
            id: id ?? ('folder-' + name + '-' + (++this.seq)),
            name,
            mimeType,
            parents: [parentId],
            content: '',
            etagSeq: 1,
            createdSeq: ++this.seq
        };
        this.entries.set(entry.id, entry);
        return entry;
    }

    addFile(name: string, parentId: string, content: string, id?: string): FakeEntry {
        const entry: FakeEntry = {
            id: id ?? ('file-' + name + '-' + (++this.seq)),
            name,
            mimeType: 'application/json',
            parents: [parentId],
            content,
            etagSeq: 1,
            createdSeq: ++this.seq
        };
        this.entries.set(entry.id, entry);
        return entry;
    }

    children(parentId: string) {
        return [...this.entries.values()]
            .filter(e => e.parents.includes(parentId))
            .sort((a, b) => a.createdSeq - b.createdSeq);
    }

    findByNameAndParent(name: string, parentId: string, mimeType?: string) {
        return this.children(parentId).find(e =>
            e.name === name && (!mimeType || e.mimeType === mimeType)
        );
    }

    seedSettledStructure(nameSearchStaleDocsId?: string) {
        const ns = this.addFolder('ns', 'root', 'folder-ns');
        const vaults = this.addFolder('vaults', ns.id, 'folder-vaults');
        const v1 = this.addFolder('v1', vaults.id, 'folder-v1');
        const root = this.addFolder('documents', v1.id, 'folder-root');
        this.addFile('rxdb.json', root.id, JSON.stringify({ replicationIdentifier: 'rid-seeded' }), 'file-rxdb');
        this.addFolder('docs', root.id, 'folder-docs');
        this.addFolder('signaling', root.id, 'folder-signaling');
        this.addFile('transaction.json', root.id, '', 'file-tx');
        this.addFile('rxdb-wal.json', root.id, '', 'file-wal');
        if (nameSearchStaleDocsId) {
            // The folder was deleted and recreated: the parent listing
            // shows the recreated folder, the name search still
            // resolves to the deleted one's id.
            const recreated = this.addFolder('docs', root.id, 'folder-docs-recreated');
            const stale = this.entries.get('folder-docs');
            if (stale) {
                stale.createdSeq = recreated.createdSeq - 100;
            }
            this.staleNameSearchIdByName['docs'] = nameSearchStaleDocsId;
            // The listing must not show the stale entry: it is trashed,
            // so the by-parent listing filters it out here by removing
            // it from the visible children while the stale name-search
            // resolution below still returns its id.
            this.entries.delete('folder-docs');
        }
        return root;
    }

    fetch = (url: any, init?: any) => {
        const u = String(url);
        const parsed = new URL(u);
        const method = init?.method ?? 'GET';
        const fields = parsed.searchParams.get('fields') ?? '';
        const q = parsed.searchParams.get('q') ?? '';
        this.requests.push({ method, url: u, fields, q });
        const path = parsed.pathname;

        const nameQuery = q.match(/name = '((?:\\.|[^'])*)'/);
        const parentQuery = q.match(/'([^']*)' in parents/);
        const queryName = nameQuery ? nameQuery[1].replace(/\\'/g, '\'').replace(/\\\\/g, '\\') : '';
        const queryParent = parentQuery ? parentQuery[1] : '';

        // createFolder
        if (method === 'POST' && path === '/drive/v3/files' && fields.includes('id,name,mimeType')) {
            const body = JSON.parse(init.body);
            const existing = this.findByNameAndParent(body.name, body.parents[0], FOLDER_MIME);
            if (existing) {
                return jsonResponse({ error: 'duplicate' }, 409);
            }
            const entry = this.addFolder(body.name, body.parents[0]);
            return jsonResponse({ id: entry.id, name: entry.name, mimeType: entry.mimeType });
        }
        // createEmptyFile
        if (method === 'POST' && path === '/drive/v3/files' && fields === 'id') {
            const body = JSON.parse(init.body);
            const entry = this.addFile(body.name, body.parents[0], '');
            return jsonResponse({ id: entry.id });
        }
        // fillFileIfEtagMatches
        if (method === 'PUT' && path.startsWith('/upload/drive/v2/files/')) {
            const id = decodeURIComponent(path.slice('/upload/drive/v2/files/'.length));
            const entry = this.entries.get(id);
            if (!entry) {
                return jsonResponse({ error: 'not found' }, 404);
            }
            if (init?.headers?.['If-Match'] !== this.etagOf(entry)) {
                return jsonResponse({ error: 'precondition failed' }, 412);
            }
            entry.content = typeof init.body === 'string' ? init.body : '';
            entry.etagSeq += 1;
            const etag = this.etagOf(entry);
            return jsonResponse(
                { id: entry.id, name: entry.name, mimeType: entry.mimeType, etag },
                200,
                { ETag: etag, date: new Date().toUTCString() }
            );
        }
        // readJsonFileContent media leg
        if (method === 'GET' && path.startsWith('/drive/v2/files/') && parsed.searchParams.get('alt') === 'media') {
            const id = decodeURIComponent(path.slice('/drive/v2/files/'.length));
            const entry = this.entries.get(id);
            if (!entry) {
                return jsonResponse({ error: 'not found' }, 404);
            }
            return new Response(entry.content, {
                status: 200,
                headers: {
                    'content-type': 'application/json',
                    ETag: this.etagOf(entry),
                    date: new Date().toUTCString()
                }
            });
        }
        // getFileMetadataV2 / getFileEtag leg
        if (method === 'GET' && path.startsWith('/drive/v2/files/')) {
            const id = decodeURIComponent(path.slice('/drive/v2/files/'.length));
            const entry = this.entries.get(id);
            if (!entry) {
                return jsonResponse({ error: 'not found' }, 404);
            }
            const etag = this.etagOf(entry);
            return jsonResponse(
                {
                    id: entry.id,
                    name: entry.name,
                    mimeType: entry.mimeType,
                    etag,
                    fileSize: String(entry.content.length),
                    createdDate: '2026-01-01T00:00:00.000Z'
                },
                200,
                { ETag: etag, date: new Date().toUTCString() }
            );
        }
        if (method === 'GET' && path === '/drive/v3/files') {
            // readFolderById listing shape. Returned newest first,
            // as a listing without an order is free to do: callers
            // that need the oldest entry must sort themselves.
            if (fields.includes('files(id,name')) {
                const files = this.children(queryParent).reverse().map(e => ({
                    id: e.id,
                    name: e.name,
                    mimeType: e.mimeType,
                    trashed: false,
                    parents: e.parents,
                    createdTime: new Date(1700000000000 + e.createdSeq * 1000).toISOString()
                }));
                return jsonResponse({ files });
            }
            // findFolder shape (folder mime type in the query)
            if (q.includes(FOLDER_MIME)) {
                const staleId = this.staleNameSearchIdByName[queryName];
                if (staleId) {
                    return jsonResponse({
                        files: [{ id: staleId, mimeType: FOLDER_MIME }]
                    });
                }
                const found = this.findByNameAndParent(queryName, queryParent, FOLDER_MIME);
                return jsonResponse({ files: found ? [{ id: found.id, mimeType: FOLDER_MIME }] : [] });
            }
            // createEmptyFile confirm shape: oldest match wins
            if (fields === 'files(id)') {
                const found = this.findByNameAndParent(queryName, queryParent);
                return jsonResponse({ files: found ? [{ id: found.id }] : [] });
            }
        }
        throw new Error('unexpected ' + method + ' ' + u);
    };

    nameSearchesFor(name: string) {
        return this.requests.filter(r =>
            r.method === 'GET' &&
            r.q.includes('name = \'' + name + '\'') &&
            r.q.includes(FOLDER_MIME)
        ).length;
    }

    posts() {
        return this.requests.filter(r => r.method === 'POST');
    }
}

describe('replication-drive-init-fastpath.test.ts', function () {
    this.timeout(60 * 1000);
    afterEach(() => {
        globalThis.fetch = realFetch;
    });

    it('settled init takes the existing files and folders from the root listing without creates or re-walks', async () => {
        const state = new FakeDriveState();
        state.seedSettledStructure();
        globalThis.fetch = state.fetch as any;

        const structure = await driveInitDriveStructure(driveOptions);
        assert.strictEqual(structure.rootFolderId, 'folder-root');
        assert.strictEqual(structure.docsFolderId, 'folder-docs');
        assert.strictEqual(structure.signalingFolderId, 'folder-signaling');
        assert.strictEqual(structure.replicationIdentifier, 'rid-seeded');
        assert.strictEqual(structure.transactionFile.fileId, 'file-tx');
        assert.strictEqual(structure.walFile.fileId, 'file-wal');
        assert.strictEqual(state.posts().length, 0, 'settled init must not create anything');
        // Root walk (4 segment finds) + root listing + rxdb.json
        // metadata + rxdb.json content read + transaction metadata +
        // WAL metadata = 9 sequential requests.
        assert.ok(
            state.requests.length <= 10,
            'expected at most 10 requests for a settled init, got ' + state.requests.length
        );
    });

    it('delete-and-recreate: the recreated docs folder from the listing wins over a stale name-search id', async () => {
        const state = new FakeDriveState();
        state.seedSettledStructure('folder-docs');
        globalThis.fetch = state.fetch as any;

        const structure = await driveInitDriveStructure(driveOptions);
        assert.strictEqual(structure.docsFolderId, 'folder-docs-recreated');
        assert.strictEqual(state.posts().length, 0, 'init must not create a replacement docs folder');
    });

    it('duplicate same-name listing entries resolve to the oldest entry', async () => {
        const state = new FakeDriveState();
        const root = state.seedSettledStructure();
        // A second docs folder from a failed convergence, created
        // later; the listing returns it before the original.
        state.addFolder('docs', root.id, 'folder-docs-duplicate');
        globalThis.fetch = state.fetch as any;

        const structure = await driveInitDriveStructure(driveOptions);
        assert.strictEqual(structure.docsFolderId, 'folder-docs');
    });

    it('fresh init ensures docs and signaling as children of the known root id without re-walking the path', async () => {
        const state = new FakeDriveState();
        globalThis.fetch = state.fetch as any;

        const structure = await driveInitDriveStructure(driveOptions);
        assert.ok(structure.replicationIdentifier);
        const docs = state.entries.get(structure.docsFolderId);
        const signaling = state.entries.get(structure.signalingFolderId);
        assert.ok(docs, 'docs folder must exist');
        assert.strictEqual(docs.parents[0], structure.rootFolderId);
        assert.ok(signaling, 'signaling folder must exist');
        assert.strictEqual(signaling.parents[0], structure.rootFolderId);
        // Each path segment is searched at most twice on the fresh
        // path: once by the root walk, once by the createFolder
        // confirm for that segment. The docs and signaling legs must
        // not search the parent segments again (the pre-fix walk
        // searched them four times each).
        assert.ok(
            state.nameSearchesFor('ns') <= 2,
            'expected at most 2 searches for ns, got ' + state.nameSearchesFor('ns')
        );
        assert.ok(
            state.nameSearchesFor('vaults') <= 2,
            'expected at most 2 searches for vaults, got ' + state.nameSearchesFor('vaults')
        );
        assert.ok(
            state.nameSearchesFor('documents') <= 2,
            'expected at most 2 searches for documents, got ' + state.nameSearchesFor('documents')
        );
    });
});
