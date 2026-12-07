import assert from 'assert';
import config from './config.ts';
import {
    randomToken
} from '../../plugins/core/index.mjs';
import {
    replicateAppwrite
} from '../../plugins/replication-appwrite/index.mjs';
import {
    humansCollection,
    schemaObjects
} from '../../plugins/test-utils/index.mjs';
import {
    Client,
    AppwriteException
} from 'appwrite';

/**
 * In-memory emulation of the Appwrite documents REST endpoints
 * with the documented server behavior that list endpoints
 * return 25 documents when no limit query is given
 * and query strings can have at most 4096 characters.
 */
class MockAppwriteClient extends Client {
    docs = new Map<string, any>();
    time = 0;
    constructor() {
        super();
        this.setProject('p');
        this.setEndpoint('http://localhost/v1');
    }
    now() {
        this.time++;
        return new Date(Date.UTC(2026, 0, 1) + this.time).toISOString();
    }
    matches(doc: any, q: any): boolean {
        switch (q.method) {
            case 'or': return q.values.some((sub: any) => this.matches(doc, sub));
            case 'and': return q.values.every((sub: any) => this.matches(doc, sub));
            case 'equal': return q.values.includes(doc[q.attribute]);
            case 'greaterThan': return doc[q.attribute] > q.values[0];
            default: return true;
        }
    }
    // eslint-disable-next-line require-await
    override async call(method: string, url: URL, _headers?: any, params: any = {}): Promise<any> {
        const parts = url.pathname.split('/documents');
        const docId = parts[1] ? decodeURIComponent(parts[1].slice(1)) : undefined;
        if (method === 'get' && !docId) {
            (params.queries || []).forEach((q: string) => {
                if (q.length > 4096) {
                    throw new AppwriteException('Invalid queries param', 400);
                }
            });
            const queries = (params.queries || []).map((q: string) => JSON.parse(q));
            let limit = 25;
            let docs = Array.from(this.docs.values());
            queries.forEach((q: any) => {
                if (q.method === 'limit') {
                    limit = q.values[0];
                } else if (!q.method.startsWith('order')) {
                    docs = docs.filter(d => this.matches(d, q));
                }
            });
            docs.sort((a, b) => a.$updatedAt === b.$updatedAt ? (a.$id < b.$id ? -1 : 1) : (a.$updatedAt < b.$updatedAt ? -1 : 1));
            return { total: docs.length, documents: docs.slice(0, limit).map(d => ({ ...d })) };
        }
        if (method === 'get' && docId) {
            const doc = this.docs.get(docId);
            if (!doc) {
                throw new AppwriteException('not found', 404);
            }
            return { ...doc };
        }
        if (method === 'post') {
            if (this.docs.has(params.documentId)) {
                throw new AppwriteException('exists', 409);
            }
            const t = this.now();
            const doc = { ...params.data, $id: params.documentId, $createdAt: t, $updatedAt: t };
            this.docs.set(params.documentId, doc);
            return { ...doc };
        }
        if (method === 'patch' && docId) {
            const doc = { ...this.docs.get(docId), ...params.data, $updatedAt: this.now() };
            this.docs.set(docId, doc);
            return { ...doc };
        }
        throw new Error('not implemented ' + method + ' ' + url.toString());
    }
}

describe('replication-appwrite-mock.test.ts', () => {
    if (!config.storage.hasReplication) {
        return;
    }
    it('should push updates of more documents than the default list limit of 25', async () => {
        const client = new MockAppwriteClient();
        const collection = await humansCollection.create(0);
        const docsData = new Array(30).fill(0).map((_v, i) => schemaObjects.humanData('doc' + i, 20));
        await collection.bulkInsert(docsData);

        const replicationIdentifier = randomToken(10);
        function runPush() {
            return replicateAppwrite({
                replicationIdentifier,
                collection,
                client,
                databaseId: 'db',
                collectionId: 'col',
                deletedField: 'deleted',
                live: false,
                retryTime: 100,
                push: {}
            });
        }

        const first = runPush();
        await first.awaitInitialReplication();
        await first.cancel();
        assert.strictEqual(client.docs.size, 30);

        const docs = await collection.find().exec();
        await Promise.all(docs.map(doc => doc.incrementalPatch({ age: 50 })));

        const second = runPush();
        const errors: any[] = [];
        second.error$.subscribe(err => errors.push(err));
        await Promise.race([
            second.awaitInitialReplication(),
            new Promise(res => setTimeout(res, 2000))
        ]);
        await second.cancel();

        assert.deepStrictEqual(errors.map(e => e.code), []);
        const notUpdated = Array.from(client.docs.values()).filter(d => d.age !== 50);
        assert.strictEqual(notUpdated.length, 0);

        await collection.database.close();
    });
});
