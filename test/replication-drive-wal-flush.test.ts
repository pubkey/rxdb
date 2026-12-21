import assert from 'assert';
import {
    initDriveStructure as driveInitDriveStructure,
    runInTransaction,
    handleUpstreamBatch
} from '../src/plugins/replication-google-drive/index.ts';

/**
 * The push transaction used to write its rows only into the WAL file:
 * document files materialized when the NEXT transaction (usually the
 * runner's mandatory reSync pull right after initial sync) flushed
 * the WAL at transaction start, costing a whole extra pull round per
 * collection on first sync. The push now materializes its own rows
 * into document files inside the same transaction and clears the
 * WAL before commit, so a freshly pushed document stands as soon as
 * the push returns. Conflict detection keeps its meaning with one
 * precision: a retry re-offering rows a partially flushed first
 * attempt already materialized is recognized by identical content
 * instead of conflicting with itself. Genuinely conflicting rows
 * still come back as conflicts and write no document file.
 *
 * The fetch stub models Drive at the test boundary with a stateful
 * fake speaking the v2/v3 legs the transaction, WAL and document
 * helpers call.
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
    requests: Array<{ method: string; url: string; }> = [];
    seq = 0;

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

    seedSettledStructure() {
        const ns = this.addFolder('ns', 'root', 'folder-ns');
        const vaults = this.addFolder('vaults', ns.id, 'folder-vaults');
        const v1 = this.addFolder('v1', vaults.id, 'folder-v1');
        const root = this.addFolder('documents', v1.id, 'folder-root');
        this.addFile('rxdb.json', root.id, JSON.stringify({ replicationIdentifier: 'rid-seeded' }), 'file-rxdb');
        this.addFolder('docs', root.id, 'folder-docs');
        this.addFolder('signaling', root.id, 'folder-signaling');
        this.addFile('transaction.json', root.id, '', 'file-tx');
        this.addFile('rxdb-wal.json', root.id, '', 'file-wal');
        return root;
    }

    fetch = (url: any, init?: any) => {
        const u = String(url);
        const parsed = new URL(u);
        const method = init?.method ?? 'GET';
        const fields = parsed.searchParams.get('fields') ?? '';
        const q = parsed.searchParams.get('q') ?? '';
        this.requests.push({ method, url: u });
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
        // insertMultipartFile (document insert)
        if (method === 'POST' && path === '/upload/drive/v3/files') {
            const contentType = init?.headers?.['Content-Type'] ?? init?.headers?.['content-type'] ?? '';
            const boundary = /boundary="?([^";]+)"?/.exec(contentType)?.[1] ?? '';
            const segments = boundary ? String(init.body).split('--' + boundary) : [];
            const partBody = (segment: string | undefined) => {
                if (!segment) {
                    return '';
                }
                const headEnd = segment.indexOf('\r\n\r\n');
                let body = headEnd >= 0 ? segment.slice(headEnd + 4) : segment;
                const closeAt = body.indexOf('\r\n--');
                if (closeAt >= 0) {
                    body = body.slice(0, closeAt);
                }
                return body.replace(/\r\n$/, '');
            };
            const metadata = JSON.parse(partBody(segments[1]));
            const content = partBody(segments[2]);
            const entry = this.addFile(metadata.name, metadata.parents[0], content);
            return jsonResponse({ id: entry.id, name: entry.name, mimeType: entry.mimeType });
        }
        // fillFileIfEtagMatches and document update PUT legs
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
        // readJsonFileContent media leg (v2) and WAL content read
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
        // fetchDocumentContents media leg (v3)
        if (method === 'GET' && path.startsWith('/drive/v3/files/') && parsed.searchParams.get('alt') === 'media') {
            const id = decodeURIComponent(path.slice('/drive/v3/files/'.length));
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
        // v3 by-id metadata read
        if (method === 'GET' && path.startsWith('/drive/v3/files/')) {
            const id = decodeURIComponent(path.slice('/drive/v3/files/'.length));
            const entry = this.entries.get(id);
            if (!entry) {
                return jsonResponse({ error: 'not found' }, 404);
            }
            return jsonResponse({
                id: entry.id,
                name: entry.name,
                mimeType: entry.mimeType,
                fileSize: String(entry.content.length),
                createdTime: new Date(1700000000000 + entry.createdSeq * 1000).toISOString(),
                modifiedTime: new Date(1700000000000 + entry.createdSeq * 1000).toISOString()
            });
        }
        if (method === 'GET' && path === '/drive/v3/files') {
            // Listing shapes (root listing and document-file lookup):
            // children of the queried parent, newest first.
            if (fields.includes('files(id,name')) {
                const files = this.children(queryParent).reverse().map(e => ({
                    id: e.id,
                    name: e.name,
                    mimeType: e.mimeType,
                    trashed: false,
                    parents: e.parents,
                    createdTime: new Date(1700000000000 + e.createdSeq * 1000).toISOString(),
                    modifiedTime: new Date(1700000000000 + e.createdSeq * 1000).toISOString(),
                    size: String(e.content.length)
                }));
                return jsonResponse({ files });
            }
            // findFolder shape (folder mime type in the query)
            if (q.includes(FOLDER_MIME)) {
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

    walContent() {
        return this.entries.get('file-wal')?.content ?? '';
    }

    docFile(name: string) {
        return this.findByNameAndParent(name, 'folder-docs');
    }
}

async function pushRows(state: FakeDriveState, rows: any[]) {
    globalThis.fetch = state.fetch as any;
    const structure = await driveInitDriveStructure(driveOptions);
    return runInTransaction(
        driveOptions,
        structure,
        'id',
        async () => handleUpstreamBatch(driveOptions, structure, 'id' as any, rows)
    );
}

describe('replication-drive-wal-flush.test.ts', function () {
    this.timeout(60 * 1000);
    afterEach(() => {
        globalThis.fetch = realFetch;
    });

    it('push transaction materializes a new document file and clears the WAL in the same transaction', async () => {
        const state = new FakeDriveState();
        state.seedSettledStructure();
        const row: any = {
            newDocumentState: { id: 'doc-1', title: 'Wal flush deed', _deleted: false }
        };
        const conflicts = await pushRows(state, [row]);
        assert.deepStrictEqual(conflicts, []);
        const doc = state.docFile('doc-1.json');
        assert.ok(doc, 'document file must stand after the push transaction returns');
        assert.strictEqual(JSON.parse(doc.content).title, 'Wal flush deed');
        assert.strictEqual(state.walContent(), '', 'WAL must be cleared by the same transaction');
        assert.strictEqual(state.entries.get('file-tx')?.content, '', 'transaction marker must be committed clear');
    });

    it('push transaction updates an existing document file in the same transaction', async () => {
        const state = new FakeDriveState();
        state.seedSettledStructure();
        const existing = { id: 'doc-2', title: 'Before edit', _deleted: false };
        state.addFile('doc-2.json', 'folder-docs', JSON.stringify(existing), 'file-doc-2');
        const row: any = {
            newDocumentState: { id: 'doc-2', title: 'After edit', _deleted: false },
            assumedMasterState: { ...existing }
        };
        const conflicts = await pushRows(state, [row]);
        assert.deepStrictEqual(conflicts, []);
        const doc = state.docFile('doc-2.json');
        assert.ok(doc, 'document file must stand');
        assert.strictEqual(JSON.parse(doc.content).title, 'After edit');
        assert.strictEqual(state.walContent(), '', 'WAL must be cleared by the same transaction');
    });

    it('a push retry re-offering rows a partial first attempt already flushed is not a conflict', async () => {
        const state = new FakeDriveState();
        state.seedSettledStructure();
        // A first attempt flushed this document, then failed on a
        // later row before clearing the WAL; the protocol retries
        // the push with the same row. The document file already
        // holds the exact state being pushed, so the retry must not
        // manufacture a conflict out of its own flush.
        const flushed = { id: 'doc-4', title: 'Flushed then retried', _deleted: false };
        state.addFile('doc-4.json', 'folder-docs', JSON.stringify(flushed), 'file-doc-4');
        const row: any = {
            newDocumentState: { ...flushed }
        };
        const conflicts = await pushRows(state, [row]);
        assert.deepStrictEqual(conflicts, []);
        const doc = state.docFile('doc-4.json');
        assert.ok(doc, 'document file must stand');
        assert.strictEqual(JSON.parse(doc.content).title, 'Flushed then retried');
        assert.strictEqual(state.walContent(), '', 'WAL must be cleared by the retry transaction');
    });

    it('a conflicting push returns the conflict and leaves the document file untouched', async () => {
        const state = new FakeDriveState();
        state.seedSettledStructure();
        const existing = { id: 'doc-3', title: 'Remote title', _deleted: false };
        state.addFile('doc-3.json', 'folder-docs', JSON.stringify(existing), 'file-doc-3');
        const row: any = {
            newDocumentState: { id: 'doc-3', title: 'Local title', _deleted: false }
        };
        const conflicts = await pushRows(state, [row]);
        assert.strictEqual(conflicts.length, 1, 'the remote state must come back as the conflict');
        assert.strictEqual(conflicts[0]?.title, 'Remote title');
        const doc = state.docFile('doc-3.json');
        assert.ok(doc, 'document file must stand');
        assert.strictEqual(JSON.parse(doc.content).title, 'Remote title');
    });
});
