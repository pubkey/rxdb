import type { SemPageData } from '../sem-page-types';

const DEXIE_QUERY = `// Dexie.js
const todos = await db.todos
  .where('priority').above(5)
  // non-indexed condition: JS filter
  .filter(t => t.done === false)
  .toArray();`;

const RXDB_QUERY = `// RxDB
const todos = await myDatabase.todos.find({
  selector: {
    priority: { $gt: 5 },
    done: false
  }
}).exec();`;

const COMBINED = `import { getRxStorageDexie } from 'rxdb/plugins/storage-dexie';

// RxDB on top of Dexie.js: queries, schemas
// and replication, stored through Dexie.
const myDatabase = await createRxDatabase({
  name: 'mydatabase',
  storage: getRxStorageDexie()
});`;

/**
 * Head-to-Head ("X vs RxDB").
 * For "Dexie vs RxDB" keywords.
 */
export const SEM_PAGE_VERSUS: SemPageData = {
    id: 'versus',
    metaTitle: 'Dexie.js vs RxDB - Which IndexedDB Library to Pick',
    metaDescription: 'Compare Dexie.js with RxDB. Pick by use case: a thin IndexedDB wrapper or a database with Mango queries, schemas and replication.',
    sections: [
        {
            id: 'hero',
            type: 'hero-centered',
            eyebrow: 'Dexie.js vs RxDB',
            title: '**Dexie.js vs RxDB**: Pick by What Your App Needs',
            text: 'Dexie.js is a small, well-made wrapper around IndexedDB. RxDB is a database with Mango queries, schemas and replication that can use Dexie.js as its storage. The right choice depends on whether your data has to leave the browser.',
            ctas: {
                primary: { label: 'Try RxDB on Dexie Storage', href: '/rx-storage-dexie.html' },
                secondary: { label: 'Full Comparison', href: '/articles/alternatives/dexie-alternative.html' }
            }
        },
        {
            id: 'proof',
            type: 'proof-bar',
            items: [
                { value: '14,507', label: 'Dexie.js GitHub stars (Jul 2026)' },
                { value: '23,296', label: 'RxDB GitHub stars (Jul 2026)' },
                { value: 'Apache 2.0', label: 'license of both' },
                { value: 'Yes', label: 'RxDB can run on Dexie.js' },
            ]
        },
        {
            id: 'verdict',
            type: 'decision',
            eyebrow: 'Verdict',
            title: 'Which One to Pick',
            columns: [
                {
                    title: 'Pick Dexie.js when',
                    items: [
                        'The data stays in one browser and never syncs',
                        'Your queries fit on indexed fields',
                        'Bundle size matters more than features',
                        'You want the hosted Dexie Cloud for sync',
                    ]
                },
                {
                    title: 'Pick RxDB when',
                    highlight: true,
                    items: [
                        'The data has to sync with your own backend',
                        'You need operators like `$or`, `$in`, `$regex` on any field',
                        'Stored data needs schema validation and migrations',
                        'The same code has to run on React Native, Electron or Node.js',
                    ]
                },
            ]
        },
        { id: 'trophy-github', type: 'trophy', name: 'github' },
        {
            id: 'queries',
            type: 'code',
            bg: 'dark',
            eyebrow: 'Queries',
            title: 'The Same Query in **Both**',
            lead: 'Dexie.js queries one index range and filters the rest in JavaScript. RxDB takes a MongoDB-style selector and its query planner picks the index.',
            panes: [
                { title: 'dexie.ts', code: DEXIE_QUERY },
                { title: 'rxdb.ts', code: RXDB_QUERY },
            ]
        },
        {
            id: 'table',
            type: 'comparison',
            eyebrow: 'Feature by Feature',
            title: 'Comparison Table',
            columns: ['Feature', 'Dexie.js', 'RxDB'],
            rows: [
                { feature: 'Query language', values: ['Index ranges + JS filter', 'Mango queries'] },
                { feature: 'Observable queries', values: ['liveQuery', 'RxJS observables'] },
                { feature: 'Schema validation', values: [false, true] },
                { feature: 'Schema migrations', values: ['Version callbacks', 'Migration strategies'] },
                { feature: 'Sync with own backend', values: [false, true] },
                { feature: 'Hosted sync', values: ['Dexie Cloud (paid)', 'Not needed'] },
                { feature: 'Conflict handler', values: ['App code', 'Per collection'] },
                { feature: 'Runtimes', values: ['Browser', 'Browser, Node.js, React Native, Electron'] },
            ]
        },
        { id: 'trophy-discord', type: 'trophy', name: 'discord' },
        {
            id: 'combine',
            type: 'code',
            bg: 'dark',
            eyebrow: 'Use Both',
            title: 'Keep Dexie.js, Add **RxDB** on Top',
            lead: 'The Dexie.js RxStorage stores RxDB data through Dexie.js. You get queries, schemas and replication without dropping the storage you already trust.',
            panes: [{ title: 'database.ts', code: COMBINED }],
            note: 'Notice that existing Dexie.js tables are not read by RxDB. Move the data once with `bulkInsert()`.'
        },
        {
            id: 'faq',
            type: 'faq',
            eyebrow: 'FAQ',
            title: 'Dexie.js vs RxDB Questions',
            items: [
                { question: 'Is RxDB faster than Dexie.js?', answer: 'Not on the same storage, because RxDB runs on top of it. With the Premium IndexedDB storage, inserting 500 documents takes 9.67 ms compared to 73.92 ms on the Dexie.js storage in the [RxDB benchmarks](/rx-storage-performance.html).' },
                { question: 'Can RxDB use Dexie.js under the hood?', answer: 'Yes. The [Dexie.js RxStorage](/rx-storage-dexie.html) is part of the free core.' },
                { question: 'Does Dexie.js support sync?', answer: 'Yes, through Dexie Cloud, a hosted paid service. Syncing with your own backend needs your own sync code. [RxDB replication](/replication.html) works with any backend.' },
            ]
        },
        {
            id: 'final',
            type: 'final-cta',
            title: 'Run RxDB on the Storage You Know',
            primary: { label: 'Try RxDB on Dexie Storage', href: '/rx-storage-dexie.html' },
            secondary: { label: 'Quickstart', href: '/quickstart.html' }
        }
    ]
};
