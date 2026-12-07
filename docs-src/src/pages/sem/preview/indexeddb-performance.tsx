import { SemPageWithVariations } from '../../../components/sem/sem-page-renderer';
import type { SemPageData } from '../../../components/sem/sem-page-types';

/**
 * Keyword page for "indexeddb performance" and "indexeddb slow".
 * The visitor already has a slow app, so the page starts with the
 * causes, then shows the measured fix and how to switch the storage.
 */
const BENCHMARK_STORAGES = ['Dexie.js', 'IndexedDB', 'OPFS (Worker)'];
const BENCHMARK_LABELS = ['Dexie.js storage (free)', 'IndexedDB storage', 'OPFS storage'];
const BENCHMARK_SOURCE = { label: 'Methodology and raw data', href: '/rx-storage-performance.html' };

const CODE_BEFORE = `import { createRxDatabase } from 'rxdb/plugins/core';
import {
    getRxStorageDexie
} from 'rxdb/plugins/storage-dexie';

const myDatabase = await createRxDatabase({
    name: 'mydatabase',
    storage: getRxStorageDexie()
});`;

const CODE_AFTER = `import { createRxDatabase } from 'rxdb/plugins/core';
import {
    getRxStorageIndexedDB
} from 'rxdb-premium/plugins/storage-indexeddb';

const myDatabase = await createRxDatabase({
    name: 'mydatabase',
    storage: getRxStorageIndexedDB()
});`;

export const PAGE_DATA: SemPageData = {
    id: 'indexeddb_performance',
    metaTitle: 'IndexedDB Performance - Why It Is Slow and How to Fix It',
    metaDescription: 'Learn why IndexedDB is slow and how to fix it. RxDB batches transactions, reads with a batched cursor and lets you switch to OPFS with the same queries.',
    sections: [
        {
            id: 'hero',
            type: 'hero-split',
            eyebrow: 'IndexedDB Performance',
            title: 'Fix **IndexedDB Performance** Without Rewriting Your Queries',
            text: 'IndexedDB spends its time on transactions, not on data. RxDB batches writes into one transaction, reads with a batched cursor and lets you swap the storage under the same query API.',
            bullets: [
                'Bulk writes in one transaction',
                'Batched cursor reads over your indexes',
                'Switch to OPFS when IndexedDB is not fast enough',
            ],
            agentPrompt: {
                title: 'Find the slow IndexedDB calls with your agent',
                prompt: 'Find the IndexedDB calls in this project that run one transaction per document. Move the data layer to RxDB and measure the time before and after: https://rxdb.info/llms.txt'
            },
            ctas: {
                primary: { label: 'See the Benchmarks', href: '/rx-storage-performance.html' },
                secondary: { label: 'Why IndexedDB Is Slow', href: '/slow-indexeddb.html' }
            },
            visual: {
                type: 'benchmark',
                chart: {
                    title: 'Find 3000 documents by query',
                    metric: 'find-by-query',
                    storages: BENCHMARK_STORAGES,
                    labels: BENCHMARK_LABELS,
                    highlight: 'fastest',
                    race: true,
                    source: BENCHMARK_SOURCE
                }
            }
        },
        { id: 'proof', type: 'proof-bar' },
        {
            id: 'causes',
            type: 'features',
            eyebrow: 'Where the Time Goes',
            title: 'Why **IndexedDB Is Slow**',
            lead: 'Inserting 1k documents with one transaction per write takes about 2 seconds. With 100x bigger documents it takes about the same time. The limit is the transaction handling, not the data size.',
            items: [
                { title: 'One transaction per write', text: 'Every write that the user, the sync or another tab starts opens its own transaction. Many small transactions add up to seconds.' },
                { title: 'Cursors that read one row at a time', text: '`openCursor()` calls back once per document. `getAll()` with a key range reads a whole batch in one call.' },
                { title: 'Queries without a fitting index', text: 'When no index matches the query, the whole store is read and filtered in JavaScript.' },
            ]
        },
        {
            id: 'fixes',
            type: 'before-after',
            bg: 'dark',
            eyebrow: 'The Fix',
            title: 'Plain IndexedDB Versus **IndexedDB With RxDB**',
            before: {
                title: 'Plain IndexedDB',
                items: [
                    'Each write opens a transaction',
                    'Reads go through a cursor, one document per callback',
                    'You pick the index for each query by hand',
                    'The UI polls the store for changes',
                ]
            },
            after: {
                title: 'IndexedDB With RxDB',
                items: [
                    'Writes are batched into one transaction',
                    'Queries run a batched cursor with getAll()',
                    'The query planner picks the best index',
                    'Queries emit a new result when data changes',
                ]
            }
        },
        { id: 'trophy-github', type: 'trophy', name: 'github' },
        {
            id: 'benchmarks',
            type: 'benchmark',
            eyebrow: 'Measured',
            title: 'The Same Queries on **Three Storages**',
            lead: 'Measured in milliseconds, lower is better. You can reproduce all performance tests in the RxDB repository.',
            charts: [
                {
                    title: 'Insert 500 documents (bulk)',
                    metric: 'insert-documents-500',
                    storages: BENCHMARK_STORAGES,
                    labels: BENCHMARK_LABELS,
                    highlight: 'fastest'
                },
                {
                    title: 'Count 3000 documents (4x)',
                    metric: '4x-count',
                    storages: BENCHMARK_STORAGES,
                    labels: BENCHMARK_LABELS,
                    highlight: 'fastest',
                    source: BENCHMARK_SOURCE
                }
            ]
        },
        {
            id: 'try',
            type: 'blocks',
            bg: 'dark',
            eyebrow: 'Try It',
            title: 'Measure It **in Your Browser**',
            lead: 'This runs RxDB with the free Dexie.js storage on top of IndexedDB in this tab.',
            blocks: [{ type: 'benchmark-live', documents: 1000 }]
        },
        {
            id: 'swap',
            type: 'blocks',
            eyebrow: 'Switch the Storage',
            title: 'Faster Storage, **Same Queries**',
            blocks: [
                { type: 'text', text: 'The storage is one option of `createRxDatabase()`. Start with the free Dexie.js storage and move to the [IndexedDB storage](/rx-storage-indexeddb.html) or the [OPFS storage](/rx-storage-opfs.html) when you need the speed. Switching storages is a configuration change, not a rewrite.' },
                { type: 'code-diff', title: 'database.ts', before: CODE_BEFORE, after: CODE_AFTER },
            ],
            aside: [{ type: 'animation', name: 'StorageSwap' }]
        },
        { id: 'trophy-discord', type: 'trophy', name: 'discord' },
        {
            id: 'quiz',
            type: 'blocks',
            bg: 'dark',
            eyebrow: 'Storages',
            title: 'Which Storage Fits **Your App**',
            blocks: [{ type: 'storage-quiz' }]
        },
        {
            id: 'not-for',
            type: 'blocks',
            eyebrow: 'Fair Play',
            title: 'When You Do **Not** Need This',
            blocks: [{
                type: 'not-for',
                items: [
                    { title: 'Small datasets', text: 'When the app stores a few hundred documents and writes rarely, plain IndexedDB is fast enough.' },
                    { title: 'Writes already in one transaction', text: 'When all writes already happen in one bulk transaction, the biggest IndexedDB cost is gone.' },
                ]
            }]
        },
        {
            id: 'faq',
            type: 'faq',
            bg: 'dark',
            eyebrow: 'FAQ',
            title: 'IndexedDB Performance Questions',
            items: [
                { question: 'Why is IndexedDB so slow?', answer: 'Most of the time goes into transaction handling, not into reading or writing the data. Many small transactions are slow, one big transaction is fast. Read the details in [Why IndexedDB is slow](/slow-indexeddb.html).' },
                { question: 'How can I make IndexedDB faster?', answer: 'Batch writes into one transaction, read with `getAll()` over a key range instead of a cursor, and create indexes that match your queries. The [IndexedDB storage](/rx-storage-indexeddb.html) of RxDB does all three.' },
                { question: 'Is OPFS faster than IndexedDB?', answer: 'Yes, for most operations. The [OPFS storage](/rx-storage-opfs.html) is the fastest persistent storage in the [RxDB benchmarks](/rx-storage-performance.html), and it can run in a Worker so that long queries do not block rendering.' },
                { question: 'Is the fast IndexedDB storage free?', answer: 'No. The IndexedDB and OPFS storages are part of [RxDB Premium](/premium/). The free Dexie.js storage also runs on IndexedDB and uses the same API.' },
            ]
        },
        {
            id: 'final',
            type: 'final-cta',
            title: 'Make Your IndexedDB App Fast',
            text: 'Start with the free storage, measure, and switch when you need the speed.',
            primary: { label: 'Start the Quickstart', href: '/quickstart.html' },
            secondary: { label: 'See the Benchmarks', href: '/rx-storage-performance.html' }
        }
    ],
    /**
     * a: control.
     * b: hero copy that leads with the symptom of the visitor's app.
     * c: the live benchmark directly after the proof bar.
     * d: the same hero content, centered instead of split.
     */
    variations: {
        a: {},
        b: {
            sections: {
                hero: {
                    title: 'Your App Got Slow Because of **IndexedDB Transactions**',
                    text: 'Inserting 1k documents with one transaction per write takes about 2 seconds in IndexedDB. RxDB batches the writes, reads with a batched cursor and keeps your queries when you switch to a faster storage.'
                }
            }
        },
        c: {
            order: ['hero', 'proof', 'try', 'causes', 'fixes', 'trophy-github', 'benchmarks', 'swap', 'trophy-discord', 'quiz', 'not-for', 'faq', 'final']
        },
        d: {
            sections: {
                hero: { type: 'hero-centered' }
            }
        }
    }
};

export default function Page() {
    return <SemPageWithVariations data={PAGE_DATA} />;
}
