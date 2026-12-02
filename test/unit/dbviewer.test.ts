import assert from 'assert';
import {
    createRxDatabase,
    ensureNotFalsy,
    randomToken
} from '../../plugins/core/index.mjs';
import { replicateRxCollection } from '../../plugins/replication/index.mjs';
import { waitUntil } from 'async-test-util';
import config from './config.ts';
import {
    attachViewerBridge,
    createLiveDataSource,
    createViewerEventHub,
    analyzeViewerDocuments,
    buildViewerWillRun,
    colorViewerJson,
    createDumpDataSource,
    diffViewerJson,
    formatByteSize,
    formatInteger,
    formatTimeAgo,
    matchesViewerSelector,
    mountRxDBViewer,
    parseViewerSelector,
    relaxViewerSelectorInput,
    shortRev,
    viewerTypeOf
} from '../../plugins/dbviewer/index.mjs';

describe('dbviewer.test.ts', () => {
    describe('.viewerTypeOf()', () => {
        it('should detect all types', () => {
            assert.strictEqual(viewerTypeOf('foo'), 'string');
            assert.strictEqual(viewerTypeOf(42), 'number');
            assert.strictEqual(viewerTypeOf(false), 'boolean');
            assert.strictEqual(viewerTypeOf([1, 2]), 'array');
            assert.strictEqual(viewerTypeOf({ a: 1 }), 'object');
            assert.strictEqual(viewerTypeOf(null), 'null');
            assert.strictEqual(viewerTypeOf(undefined), 'null');
        });
    });
    describe('.parseViewerSelector()', () => {
        it('should parse a valid selector', () => {
            const result = parseViewerSelector('{ "done": false }');
            assert.deepStrictEqual(result.selector, { done: false });
            assert.strictEqual(typeof result.error, 'undefined');
        });
        it('empty input equals match-all', () => {
            const result = parseViewerSelector('   ');
            assert.deepStrictEqual(result.selector, {});
        });
        it('should return an error with a position on invalid JSON', () => {
            const result = parseViewerSelector('{ "done": nope }');
            assert.ok(result.error);
            assert.ok(result.error.message.includes('valid JSON'));
            assert.strictEqual(typeof result.error.position, 'number');
        });
        it('should reject non-object selectors', () => {
            const result = parseViewerSelector('[1,2]');
            assert.ok(result.error);
        });
        it('should accept relaxed javascript object syntax', () => {
            assert.deepStrictEqual(parseViewerSelector('{ name: "foo" }').selector, { name: 'foo' });
            assert.deepStrictEqual(parseViewerSelector('{ name: \'foo\', done: true, }').selector, { name: 'foo', done: true });
            assert.deepStrictEqual(parseViewerSelector('{ age: { $gt: 10 } }').selector, { age: { $gt: 10 } });
            assert.deepStrictEqual(parseViewerSelector('{ owner.id: "u_1" }').selector, { 'owner.id': 'u_1' });
            assert.deepStrictEqual(parseViewerSelector('{ tags: [\'a\', \'b\',] }').selector, { tags: ['a', 'b'] });
        });
        it('relaxed parsing must not touch string contents', () => {
            assert.deepStrictEqual(
                parseViewerSelector('{ url: "http://x, y:z" }').selector,
                { url: 'http://x, y:z' }
            );
        });
        it('single quoted strings handle an escaped backslash and escaped quotes like double quoted strings', () => {
            const pairs: [string, string][] = [
                ['{ name: { $regex: \'^\\\\d+$\' } }', '{ "name": { "$regex": "^\\\\d+$" } }'],
                ['{ name: \'a\\\\\' }', '{ "name": "a\\\\" }'],
                ['{ name: \'say \\"hi\\"\' }', '{ "name": "say \\"hi\\"" }']
            ];
            pairs.forEach(([singleQuoted, doubleQuoted]) => {
                const expected = parseViewerSelector(doubleQuoted).selector;
                assert.ok(expected, doubleQuoted);
                assert.deepStrictEqual(parseViewerSelector(singleQuoted).selector, expected, singleQuoted);
            });
            assert.deepStrictEqual(parseViewerSelector('{ name: { $regex: \'^\\\\d+$\' } }').selector, { name: { $regex: '^\\d+$' } });
            assert.deepStrictEqual(parseViewerSelector('{ name: \'it\\\'s\' }').selector, { name: 'it\'s' });
            assert.deepStrictEqual(parseViewerSelector('{ name: \'say "hi"\' }').selector, { name: 'say "hi"' });
            assert.deepStrictEqual(parseViewerSelector('{ name: \'a\\\\\' }').selector, { name: 'a\\' });
        });
        it('single quoted strings keep a backslash that does not start an escape', () => {
            const cases: [string, string][] = [
                [String.raw`{ name: { $regex: '\d+' } }`, String.raw`\d+`],
                [String.raw`{ name: { $regex: '^\w+\.\s$' } }`, String.raw`^\w+\.\s$`],
                [String.raw`{ name: { $regex: 'C:\dir' } }`, String.raw`C:\dir`],
                [String.raw`{ name: { $regex: '\u00' } }`, String.raw`\u00`],
                [String.raw`{ name: { $regex: '\d\'\\' } }`, String.raw`\d'` + '\\']
            ];
            cases.forEach(([input, regex]) => {
                assert.deepStrictEqual(parseViewerSelector(input).selector, { name: { $regex: regex } }, input);
            });
        });
        it('single quoted strings keep a backslash in front of a letter of a JSON escape', () => {
            const cases: [string, string][] = [
                [String.raw`{ name: { $regex: '\bLearn\b' } }`, String.raw`\bLearn\b`],
                [String.raw`{ name: { $regex: '\f\n\r\t' } }`, String.raw`\f\n\r\t`],
                [String.raw`{ name: { $regex: 'a\nb' } }`, String.raw`a\nb`],
                [String.raw`{ name: { $regex: 'A' } }`, String.raw`A`],
                [String.raw`{ name: { $regex: 'a\/b' } }`, String.raw`a\/b`]
            ];
            cases.forEach(([input, regex]) => {
                assert.deepStrictEqual(parseViewerSelector(input).selector, { name: { $regex: regex } }, input);
            });

            const matchingNames = (input: string, names: string[]) => {
                const selector = parseViewerSelector(input).selector;
                assert.ok(selector, input);
                const regex = new RegExp(selector.name.$regex);
                return names.filter(name => regex.test(name));
            };
            assert.deepStrictEqual(
                matchingNames(String.raw`{ name: { $regex: '\bLearn\b' } }`, ['Learn RxDB', 'Relearn things']),
                ['Learn RxDB']
            );
            assert.deepStrictEqual(
                matchingNames(String.raw`{ name: { $regex: 'a\nb' } }`, ['a\nb', 'anb']),
                ['a\nb']
            );

            // double quoted strings stay strict JSON
            assert.deepStrictEqual(parseViewerSelector(String.raw`{ name: "a\nbA" }`).selector, { name: 'a\nbA' });
            assert.ok(parseViewerSelector(String.raw`{ name: { $regex: "\d+" } }`).error);
        });
        it('should still error on broken relaxed input', () => {
            assert.ok(parseViewerSelector('{ name: }').error);
        });
    });
    describe('.relaxViewerSelectorInput()', () => {
        it('quotes keys, converts quotes and drops trailing commas', () => {
            assert.strictEqual(relaxViewerSelectorInput('{name: \'a\',}'), '{"name": "a"}');
            assert.strictEqual(relaxViewerSelectorInput('{a: true, b: [1, 2,]}'), '{"a": true, "b": [1, 2]}');
        });
        it('keeps already valid JSON unchanged', () => {
            const input = '{ "done": false, "tags": ["work"] }';
            assert.strictEqual(relaxViewerSelectorInput(input), input);
        });
    });
    describe('.matchesViewerSelector()', () => {
        const doc = {
            id: 'a1',
            done: false,
            age: 12,
            tags: ['work', 'home'],
            owner: { id: 'u_102' }
        };
        it('equality and dot paths', () => {
            assert.strictEqual(matchesViewerSelector(doc, { done: false }), true);
            assert.strictEqual(matchesViewerSelector(doc, { done: true }), false);
            assert.strictEqual(matchesViewerSelector(doc, { 'owner.id': 'u_102' }), true);
        });
        it('comparison operators', () => {
            assert.strictEqual(matchesViewerSelector(doc, { age: { $gt: 10 } }), true);
            assert.strictEqual(matchesViewerSelector(doc, { age: { $lt: 10 } }), false);
            assert.strictEqual(matchesViewerSelector(doc, { age: { $gte: 12, $lte: 12 } }), true);
        });
        it('$in on arrays and scalars', () => {
            assert.strictEqual(matchesViewerSelector(doc, { tags: { $in: ['work'] } }), true);
            assert.strictEqual(matchesViewerSelector(doc, { id: { $in: ['a1', 'b2'] } }), true);
            assert.strictEqual(matchesViewerSelector(doc, { tags: { $in: ['nope'] } }), false);
        });
        it('array contains scalar', () => {
            assert.strictEqual(matchesViewerSelector(doc, { tags: 'work' }), true);
        });
        it('$exists, $regex, $or', () => {
            assert.strictEqual(matchesViewerSelector(doc, { missing: { $exists: false } }), true);
            assert.strictEqual(matchesViewerSelector(doc, { id: { $regex: '^a' } }), true);
            assert.strictEqual(matchesViewerSelector(doc, { $or: [{ done: true }, { age: 12 }] }), true);
        });
    });
    describe('.analyzeViewerDocuments()', () => {
        const docs = [
            { id: 'a', title: 'foo', done: true, priority: 1 },
            { id: 'b', title: 'bar', done: false, priority: 'high' },
            { id: 'c', title: 'baz', done: false }
        ];
        const jsonSchema = {
            properties: {
                id: { type: 'string' },
                title: { type: 'string' },
                done: { type: 'boolean' },
                priority: { type: 'number' }
            },
            required: ['id', 'title', 'owner']
        };
        it('computes presence and type shares', () => {
            const analysis = analyzeViewerDocuments(docs, undefined, 'id');
            assert.strictEqual(analysis.sampled, 3);
            const priority = analysis.fields.find(f => f.name === 'priority');
            assert.ok(priority);
            assert.strictEqual(priority.presence, 67);
            const types = priority.types.map(t => t.type).sort();
            assert.deepStrictEqual(types, ['missing', 'number', 'string']);
        });
        it('collects schema violations with exact messages', () => {
            const analysis = analyzeViewerDocuments(docs, jsonSchema, 'id');
            const typeViolation = analysis.violations.find(v => v.id === 'b' && v.message.includes('priority'));
            assert.ok(typeViolation);
            assert.strictEqual(typeViolation.message, 'priority: expected number, got string "high"');
            const requiredViolation = analysis.violations.find(v => v.message === 'required field owner is missing');
            assert.ok(requiredViolation);
        });
    });
    describe('.diffViewerJson()', () => {
        it('marks changed lines as removed and added', () => {
            const before = { id: 'a1', title: 'Buy milk', done: false };
            const after = { id: 'a1', title: 'Buy milk (2%)', done: false };
            const diff = diffViewerJson(before, after);
            const removed = diff.filter(line => line.kind === 'removed');
            const added = diff.filter(line => line.kind === 'added');
            assert.strictEqual(removed.length, 1);
            assert.strictEqual(added.length, 1);
            assert.ok(removed[0].text.includes('Buy milk'));
            assert.ok(added[0].text.includes('Buy milk (2%)'));
            assert.ok(diff.some(line => line.kind === 'same' && line.text.includes('"done"')));
        });
        it('handles inserts with no previous document', () => {
            const diff = diffViewerJson(null, { id: 'x' });
            assert.ok(diff.every(line => line.kind === 'added'));
        });
    });
    describe('.buildViewerWillRun()', () => {
        it('previews the exact upsert call with changed lines marked', () => {
            const lines = buildViewerWillRun('mydb', 'todos', { id: 'a1b2c3', title: 'Buy milk (2%)', done: false }, ['title']);
            assert.strictEqual(lines[0].text, 'await mydb.todos.upsert({');
            assert.strictEqual(lines[lines.length - 1].text, '})');
            const changed = lines.filter(line => line.changed);
            assert.strictEqual(changed.length, 1);
            assert.ok(changed[0].text.includes('"title"'));
        });
        it('marks all lines of a changed nested field', () => {
            const lines = buildViewerWillRun('mydb', 'todos', { id: 'a', owner: { id: 'u_1', name: 'Anna' } }, ['owner']);
            const changed = lines.filter(line => line.changed);
            assert.ok(changed.length >= 3);
        });
        it('supports insert operations', () => {
            const lines = buildViewerWillRun('mydb', 'todos', { id: 'a' }, [], 'insert');
            assert.strictEqual(lines[0].text, 'await mydb.todos.insert({');
        });
        it('previews edits as incrementalPatch with only the changed fields', () => {
            const lines = buildViewerWillRun('mydb', 'todos', { id: 'a1', title: 'new title', done: true }, ['title'], 'patch', 'a1');
            assert.strictEqual(lines[0].text, 'await mydb.todos');
            assert.strictEqual(lines[1].text, '  .findOne("a1")');
            assert.strictEqual(lines[2].text, '  .incrementalPatch({');
            const fieldLines = lines.slice(3, -1);
            assert.strictEqual(fieldLines.length, 1);
            assert.ok(fieldLines[0].text.includes('"title"'));
            assert.strictEqual(fieldLines[0].changed, true);
            assert.strictEqual(lines[lines.length - 1].text, '  })');
        });
    });
    describe('formatting helpers', () => {
        it('formatByteSize', () => {
            assert.strictEqual(formatByteSize(0), '—');
            assert.strictEqual(formatByteSize(500), '500 B');
            assert.strictEqual(formatByteSize(2048), '2.0 KB');
            assert.strictEqual(formatByteSize(3.5 * 1024 * 1024), '3.5 MB');
        });
        it('formatInteger', () => {
            assert.strictEqual(formatInteger(1204), '1,204');
        });
        it('shortRev', () => {
            assert.strictEqual(shortRev('1-9f2a4cabcdef'), '1-9f2a');
            assert.strictEqual(shortRev(undefined), '—');
        });
        it('formatTimeAgo', () => {
            const now = Date.now();
            assert.strictEqual(formatTimeAgo(now - 5000, now), '5s ago');
            assert.strictEqual(formatTimeAgo(now - 4 * 60 * 1000, now), '4m ago');
            assert.strictEqual(formatTimeAgo(now - 25 * 60 * 60 * 1000, now), 'yesterday');
        });
        it('colorViewerJson escapes html', () => {
            const html = colorViewerJson({ title: '<script>' });
            assert.ok(!html.includes('<script>'));
            assert.ok(html.includes('&lt;script&gt;'));
        });
    });
    describe('.createDumpDataSource()', () => {
        const dump = {
            name: 'mydb',
            collections: [
                {
                    name: 'todos',
                    docs: [
                        { id: 'a1', title: 'foo', done: false },
                        { id: 'b2', title: 'bar', done: true }
                    ]
                }
            ]
        };
        it('lists, counts and queries', async () => {
            const source = createDumpDataSource(dump, 'mydb-2026-08-05.json');
            assert.strictEqual(source.kind, 'dump');
            assert.strictEqual(source.readOnly, true);
            const collections = source.listCollections();
            assert.strictEqual(collections.length, 1);
            assert.strictEqual(collections[0].primaryPath, 'id');
            assert.strictEqual(await source.count('todos'), 2);
            const result = await source.query('todos', { done: true }, 0, 100);
            assert.strictEqual(result.total, 1);
            assert.strictEqual(result.docs[0].id, 'b2');
            const byId = await source.getById('todos', 'a1');
            assert.strictEqual(byId.title, 'foo');
        });
        it('gives the same documents as the live source for the same selector and sort', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });
            await db.addCollections({
                docs: {
                    schema: {
                        version: 0,
                        primaryKey: 'id',
                        type: 'object',
                        properties: {
                            id: { type: 'string', maxLength: 100 },
                            name: { type: 'string' },
                            n: { type: 'number' },
                            tags: { type: 'array', items: { type: 'string' } },
                            opt: { type: ['string', 'null'] }
                        },
                        required: ['id']
                    }
                }
            });
            const docs = [
                { id: 'a', name: 'Alice', n: 2, tags: ['a', 'b'], opt: null },
                { id: 'b', name: 'bob', n: 1, tags: ['b'], opt: 'v' },
                { id: 'c', name: 'alice', tags: [] },
                { id: 'd', name: 'Carol', n: 1, tags: ['a'] }
            ];
            await db.docs.bulkInsert(docs);
            const liveSource = createLiveDataSource(db as any);
            const dumpSource = createDumpDataSource({
                name: 'dumped',
                collections: [{ name: 'docs', docs }]
            });
            const cases: { selector: any; sort: { [field: string]: 'asc' | 'desc'; }[]; ids: string[]; }[] = [
                { selector: { name: { $regex: 'ali', $options: 'i' } }, sort: [{ id: 'asc' }], ids: ['a', 'c'] },
                { selector: { opt: null }, sort: [{ id: 'asc' }], ids: ['a', 'c', 'd'] },
                { selector: { opt: { $ne: null } }, sort: [{ id: 'asc' }], ids: ['b'] },
                { selector: { tags: { $ne: 'a' } }, sort: [{ id: 'asc' }], ids: ['b', 'c'] },
                { selector: { tags: { $size: 1 } }, sort: [{ id: 'asc' }], ids: ['b', 'd'] },
                { selector: { tags: { $elemMatch: { $eq: 'a' } } }, sort: [{ id: 'asc' }], ids: ['a', 'd'] },
                { selector: { n: { $not: { $gt: 1 } } }, sort: [{ id: 'asc' }], ids: ['b', 'c', 'd'] },
                { selector: { n: { $mod: [2, 0] } }, sort: [{ id: 'asc' }], ids: ['a'] },
                { selector: {}, sort: [{ n: 'asc' }], ids: ['c', 'b', 'd', 'a'] },
                { selector: {}, sort: [{ n: 'desc' }], ids: ['a', 'b', 'd', 'c'] }
            ];
            for (const testCase of cases) {
                const label = JSON.stringify(testCase.selector) + ' ' + JSON.stringify(testCase.sort);
                const liveResult = await liveSource.query('docs', testCase.selector, 0, 100, testCase.sort);
                assert.deepStrictEqual(liveResult.docs.map(doc => doc.id), testCase.ids, 'live ' + label);
                const dumpResult = await dumpSource.query('docs', testCase.selector, 0, 100, testCase.sort);
                assert.deepStrictEqual(dumpResult.docs.map(doc => doc.id), testCase.ids, 'dump ' + label);
                assert.strictEqual(dumpResult.total, testCase.ids.length, 'dump total ' + label);
                assert.strictEqual(await dumpSource.count('docs', testCase.selector), testCase.ids.length, 'dump count ' + label);
            }
            await db.close();
        });
        it('sorts equal and missing values like the live source when the primary key is not the id field', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });
            await db.addCollections({
                docs: {
                    schema: {
                        version: 0,
                        primaryKey: 'key',
                        type: 'object',
                        properties: {
                            key: { type: 'string', maxLength: 100 },
                            id: { type: 'string' },
                            n: { type: 'number' }
                        },
                        required: ['key']
                    }
                }
            });
            await db.docs.bulkInsert([
                { key: 'k2', id: 'y', n: 10 },
                { key: 'k5', n: 1 },
                { key: 'k1', id: 'z', n: 2 },
                { key: 'k4', id: 'x', n: 1 },
                { key: 'k3', id: 'x' }
            ]);
            const liveSource = createLiveDataSource(db as any);
            const dumpSource = createDumpDataSource({
                name: 'dumped',
                collections: [await liveSource.exportCollection('docs')]
            });
            const cases: { sort: { [field: string]: 'asc' | 'desc'; }[]; keys: string[]; }[] = [
                { sort: [{ n: 'asc' }], keys: ['k3', 'k4', 'k5', 'k1', 'k2'] },
                { sort: [{ n: 'desc' }], keys: ['k2', 'k1', 'k4', 'k5', 'k3'] },
                { sort: [{ id: 'asc' }], keys: ['k5', 'k3', 'k4', 'k2', 'k1'] },
                { sort: [{ key: 'desc' }], keys: ['k5', 'k4', 'k3', 'k2', 'k1'] }
            ];
            for (const testCase of cases) {
                const label = JSON.stringify(testCase.sort);
                const liveResult = await liveSource.query('docs', {}, 0, 100, testCase.sort);
                assert.deepStrictEqual(liveResult.docs.map(doc => doc.key), testCase.keys, 'live ' + label);
                const dumpResult = await dumpSource.query('docs', {}, 0, 100, testCase.sort);
                assert.deepStrictEqual(dumpResult.docs.map(doc => doc.key), testCase.keys, 'dump ' + label);
            }
            await db.close();
        });
        it('rejects writes', async () => {
            const source = createDumpDataSource(dump);
            await assert.rejects(() => source.upsert('todos', { id: 'x' }));
            await assert.rejects(() => source.removeByIds('todos', ['a1']));
        });
    });
    describe('.createViewerEventHub()', () => {
        it('marks pulled writes as fromReplication, local writes not', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                multiInstance: false
            });
            await db.addCollections({
                docs: {
                    schema: {
                        version: 0,
                        primaryKey: 'id',
                        type: 'object',
                        properties: {
                            id: { type: 'string', maxLength: 100 },
                            name: { type: 'string' }
                        },
                        required: ['id', 'name']
                    }
                }
            });
            const hub = createViewerEventHub(db as any);

            await db.docs.insert({ id: 'local1', name: 'local' });
            await waitUntil(() => hub.changes.some((c: any) => c.documentId === 'local1'));
            const localEntry = hub.changes.find((c: any) => c.documentId === 'local1');
            assert.ok(localEntry);
            assert.strictEqual(!!localEntry.fromReplication, false);
            assert.strictEqual(localEntry.collectionName, 'docs');

            let pullDone = false;
            const replicationState = replicateRxCollection({
                collection: db.docs,
                replicationIdentifier: 'dbviewer-test-replication',
                live: false,
                pull: {
                    handler: () => {
                        if (pullDone) {
                            return Promise.resolve({ documents: [], checkpoint: { id: 'remote1' } });
                        }
                        pullDone = true;
                        return Promise.resolve({
                            documents: [{ id: 'remote1', name: 'remote', _deleted: false }],
                            checkpoint: { id: 'remote1' }
                        });
                    }
                },
                push: {
                    handler: () => Promise.resolve([])
                }
            });
            await replicationState.awaitInitialReplication();
            await waitUntil(() => hub.changes.some((c: any) => c.documentId === 'remote1'));
            const pulledEntry = hub.changes.find((c: any) => c.documentId === 'remote1');
            assert.ok(pulledEntry);
            assert.strictEqual(pulledEntry.fromReplication, true);
            assert.ok(hub.counters.writes >= 1);

            await replicationState.cancel();
            hub.destroy();
            await db.close();
        });
    });
    describe('.attachViewerBridge()', () => {
        it('answers rpc requests and pushes change events over any transport', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                multiInstance: false
            });
            await db.addCollections({
                docs: {
                    schema: {
                        version: 0,
                        primaryKey: 'id',
                        type: 'object',
                        properties: {
                            id: { type: 'string', maxLength: 100 },
                            name: { type: 'string' }
                        },
                        required: ['id', 'name']
                    }
                }
            });
            await db.docs.insert({ id: 'one', name: 'first' });
            const hub = createViewerEventHub(db as any);
            const source = createLiveDataSource(db as any);

            const received: any[] = [];
            const listeners = new Set<(message: any) => void>();
            const bridge = attachViewerBridge({
                database: db as any,
                source,
                hub,
                info: {
                    databaseName: db.name,
                    storageName: 'test',
                    rxdbVersion: 'test',
                    readOnly: false,
                    pageSize: 0,
                    showCloseButton: false
                },
                transport: {
                    send(message: any) {
                        received.push(message);
                    },
                    onMessage(listener: (message: any) => void) {
                        listeners.add(listener);
                        return () => listeners.delete(listener);
                    },
                    destroy() {
                        listeners.clear();
                    }
                }
            });
            const request = (requestId: number, method: string, params: any[] = []) => {
                listeners.forEach(listener => listener({
                    type: 'rxdbv-request',
                    requestId,
                    method,
                    params
                }));
            };

            request(1, 'listCollections');
            await waitUntil(() => received.some(message => message.requestId === 1));
            const listResponse = received.find(message => message.requestId === 1);
            assert.strictEqual(listResponse.type, 'rxdbv-response');
            assert.strictEqual(listResponse.result[0].name, 'docs');

            request(2, 'query', ['docs', {}, 0, 10]);
            await waitUntil(() => received.some(message => message.requestId === 2));
            const queryResponse = received.find(message => message.requestId === 2);
            assert.strictEqual(queryResponse.result.docs.length, 1);

            request(3, 'unknown-method');
            await waitUntil(() => received.some(message => message.requestId === 3));
            const errorResponse = received.find(message => message.requestId === 3);
            assert.ok(errorResponse.error.message.includes('unknown method'));

            await db.docs.insert({ id: 'two', name: 'second' });
            await waitUntil(() => received.some(message =>
                message.type === 'rxdbv-event' &&
                message.name === 'change' &&
                message.payload.documentId === 'two'
            ));

            bridge.destroy();
            hub.destroy();
            await db.close();
        });
        it('pushes every change and replication feed entry, also when they happen in the same millisecond', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                multiInstance: false
            });
            await db.addCollections({
                docs: {
                    schema: {
                        version: 0,
                        primaryKey: 'id',
                        type: 'object',
                        properties: {
                            id: { type: 'string', maxLength: 100 },
                            name: { type: 'string' }
                        },
                        required: ['id', 'name']
                    }
                }
            });
            const remoteDocs = ['r1', 'r2', 'r3'].map(id => ({ id, name: 'remote', _deleted: false }));
            const replicationState = replicateRxCollection({
                collection: db.docs,
                replicationIdentifier: 'dbviewer-test-same-ms',
                live: false,
                pull: {
                    handler: (checkpoint: any) => Promise.resolve(checkpoint ? {
                        documents: [],
                        checkpoint
                    } : {
                        documents: remoteDocs,
                        checkpoint: { id: 'r3' }
                    })
                }
            });
            const hub = createViewerEventHub(db as any);
            const source = createLiveDataSource(db as any);
            const received: any[] = [];
            const bridge = attachViewerBridge({
                database: db as any,
                source,
                hub,
                info: {
                    databaseName: db.name,
                    storageName: 'test',
                    rxdbVersion: 'test',
                    readOnly: false,
                    pageSize: 0,
                    showCloseButton: false
                },
                transport: {
                    send(message: any) {
                        received.push(message);
                    },
                    onMessage() {
                        return () => { };
                    },
                    destroy() { }
                }
            });
            const pushedIds = (name: string) => received
                .filter(message => message.type === 'rxdbv-event' && message.name === name)
                .map(message => message.payload.documentId)
                .sort();

            await replicationState.awaitInitialReplication();

            await Promise.all(
                ['l1', 'l2', 'l3', 'l4'].map(id => db.docs.insert({ id, name: 'local' }))
            );

            await waitUntil(() => hub.changes.length === 7 && hub.replicationFeed.length === 3);
            assert.deepStrictEqual(pushedIds('replication-feed'), ['r1', 'r2', 'r3']);
            assert.deepStrictEqual(pushedIds('change'), ['l1', 'l2', 'l3', 'l4', 'r1', 'r2', 'r3']);

            await replicationState.cancel();
            bridge.destroy();
            hub.destroy();
            await db.close();
        });
    });
    describe('query sorting', () => {
        it('sorts over the whole collection in the live source and in a dump', async () => {
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage()
            });
            await db.addCollections({
                docs: {
                    schema: {
                        version: 0,
                        primaryKey: 'id',
                        type: 'object',
                        properties: {
                            id: { type: 'string', maxLength: 100 },
                            power: { type: 'number' }
                        },
                        required: ['id']
                    }
                }
            });
            await db.docs.bulkInsert([
                { id: 'a', power: 10 },
                { id: 'b', power: 30 },
                { id: 'c', power: 20 }
            ]);
            const source = createLiveDataSource(db as any);
            const descending = await source.query('docs', {}, 0, 2, [{ power: 'desc' }]);
            assert.deepStrictEqual(descending.docs.map(doc => doc.id), ['b', 'c']);
            const secondPage = await source.query('docs', {}, 2, 2, [{ power: 'desc' }]);
            assert.deepStrictEqual(secondPage.docs.map(doc => doc.id), ['a']);

            const dumpSource = createDumpDataSource({
                name: 'dumped',
                collections: [{
                    name: 'docs',
                    docs: [
                        { id: 'a', power: 10 },
                        { id: 'b', power: 30 },
                        { id: 'c', power: 20 }
                    ]
                }]
            });
            const dumpSorted = await dumpSource.query('docs', {}, 0, 10, [{ power: 'asc' }]);
            assert.deepStrictEqual(dumpSorted.docs.map(doc => doc.id), ['a', 'c', 'b']);
            await db.close();
        });
    });
    describe('system collections', () => {
        it('lists internal store, local documents and rx-state as view-only and rejects writes', async () => {
            const { addRxPlugin } = await import('../../plugins/core/index.mjs');
            const { RxDBLocalDocumentsPlugin } = await import('../../plugins/local-documents/index.mjs');
            const { RxDBStatePlugin } = await import('../../plugins/state/index.mjs');
            addRxPlugin(RxDBLocalDocumentsPlugin);
            addRxPlugin(RxDBStatePlugin);
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                multiInstance: false,
                localDocuments: true
            });
            await db.addCollections({
                docs: {
                    schema: {
                        version: 0,
                        primaryKey: 'id',
                        type: 'object',
                        properties: {
                            id: { type: 'string', maxLength: 100 },
                            name: { type: 'string' }
                        },
                        required: ['id', 'name']
                    }
                }
            });
            await db.insertLocal('viewer-test-local', { hello: 'world' });
            const state = await (db as any).addState('viewertest');
            await state.set('counter', () => 42);

            const source = createLiveDataSource(db as any);
            const infos = source.listCollections();

            const internalInfo = infos.find(info => info.name === '.internal');
            assert.ok(internalInfo, 'has .internal');
            assert.strictEqual(internalInfo?.viewOnly, true);

            const localInfo = infos.find(info => info.name === '.local');
            assert.ok(localInfo, 'has .local');
            assert.strictEqual(localInfo?.viewOnly, true);

            const stateInfo = ensureNotFalsy(infos.find(info => info.name.startsWith('rx-state-')), 'has the rx-state collection');
            assert.strictEqual(stateInfo.viewOnly, true);

            const internalDocs = await source.query('.internal', {}, 0, 100);
            assert.ok(internalDocs.docs.length > 0, 'internal store has documents');

            const localDocs = await source.query('.local', {}, 0, 100);
            assert.strictEqual(localDocs.docs.length, 1);
            assert.strictEqual(localDocs.docs[0].id, 'viewer-test-local');
            const byId = await source.getById('.local', 'viewer-test-local');
            assert.strictEqual(byId.data.hello, 'world');

            const stateDocs = await source.query(stateInfo.name, {}, 0, 100);
            assert.ok(stateDocs.docs.length > 0, 'state collection has documents');

            const exported = await source.exportCollection('.local');
            assert.strictEqual(exported.docs.length, 1);

            await assert.rejects(
                () => source.insert('.internal', { id: 'x' }),
                (err: any) => err.code === 'DVW4'
            );
            await assert.rejects(
                () => source.removeByIds(stateInfo.name, ['x']),
                (err: any) => err.code === 'DVW4'
            );

            await db.close();
        });
        it('evaluates selectors and sort on a system collection like on a normal collection', async () => {
            const { addRxPlugin } = await import('../../plugins/core/index.mjs');
            const { RxDBLocalDocumentsPlugin } = await import('../../plugins/local-documents/index.mjs');
            addRxPlugin(RxDBLocalDocumentsPlugin);
            const db = await createRxDatabase({
                name: randomToken(10),
                storage: config.storage.getStorage(),
                multiInstance: false,
                localDocuments: true
            });
            await db.insertLocal('local-a', { name: 'Alice', n: 2 });
            await db.insertLocal('local-b', { name: 'bob', n: 1 });
            await db.insertLocal('local-c', { name: 'alice' });
            const source = createLiveDataSource(db as any);

            const byRegex = await source.query('.local', { 'data.name': { $regex: 'ali', $options: 'i' } }, 0, 100, [{ id: 'asc' }]);
            assert.deepStrictEqual(byRegex.docs.map(doc => doc.id), ['local-a', 'local-c']);
            assert.strictEqual(await source.count('.local', { 'data.name': { $regex: 'ali', $options: 'i' } }), 2);

            const byNull = await source.query('.local', { 'data.n': null }, 0, 100, [{ id: 'asc' }]);
            assert.deepStrictEqual(byNull.docs.map(doc => doc.id), ['local-c']);

            const sorted = await source.query('.local', {}, 0, 100, [{ 'data.n': 'asc' }]);
            assert.deepStrictEqual(sorted.docs.map(doc => doc.id), ['local-c', 'local-b', 'local-a']);

            await db.close();
        });
    });
    describe('.mountRxDBViewer()', () => {
        it('throws DVW1 outside of a browser environment', () => {
            if (typeof document !== 'undefined') {
                return;
            }
            assert.throws(
                () => mountRxDBViewer({ dump: { name: 'x', collections: [] } }),
                (err: any) => err.code === 'DVW1'
            );
        });
    });
});
