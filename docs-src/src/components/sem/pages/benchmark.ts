import type { SemPageData } from '../sem-page-types';

/**
 * Benchmark-Led.
 * For performance keywords like "fastest browser database".
 */
export const SEM_PAGE_BENCHMARK: SemPageData = {
    id: 'benchmark',
    metaTitle: 'Fastest Browser Database Storage - RxDB Benchmarks',
    metaDescription: 'Compare browser database storages by measured time: IndexedDB, OPFS, Dexie.js and memory. Reproducible RxDB benchmarks with methodology.',
    headerCta: { label: 'Quickstart', href: '/quickstart.html' },
    sections: [
        {
            id: 'hero',
            type: 'hero-split',
            eyebrow: 'Browser Database Performance',
            title: 'A **Fast Browser Database** Starts With the Storage',
            text: 'IndexedDB is slow for many small operations. RxDB lets you swap the storage under the same API, so you can move to OPFS or an optimized IndexedDB layer without rewriting queries. Measured in milliseconds, lower is better.',
            agentPrompt: { prompt: 'Set up RxDB and show me the performance difference' },
            ctas: {
                primary: { label: 'See All Benchmarks', href: '/rx-storage-performance.html' },
                secondary: { label: 'Quickstart', href: '/quickstart.html' },
                note: 'You can reproduce all performance tests in the RxDB repository.'
            },
            visual: {
                type: 'benchmark',
                chart: {
                    title: 'Find 3000 documents by query',
                    metric: 'find-by-query',
                    storages: ['OPFS (Main-Thread)', 'OPFS (Worker)', 'IndexedDB', 'Dexie.js'],
                    labels: ['OPFS (Main-Thread)', 'OPFS (Worker)', 'IndexedDB (Premium)', 'Dexie.js storage'],
                    source: { label: 'Methodology and raw data', href: '/rx-storage-performance.html' }
                }
            }
        },
        {
            id: 'inserts',
            type: 'benchmark',
            eyebrow: 'Writes',
            title: 'Insert 500 Documents',
            charts: [{
                title: 'Insert 500 documents (bulk)',
                metric: 'insert-documents-500',
                storages: ['OPFS (Main-Thread)', 'OPFS (Worker)', 'IndexedDB', 'Dexie.js'],
                labels: ['OPFS (Main-Thread)', 'OPFS (Worker)', 'IndexedDB (Premium)', 'Dexie.js storage'],
            }]
        },
        {
            id: 'all',
            type: 'benchmark-full',
            bg: 'dark',
            eyebrow: 'All Metrics',
            title: 'Browser **Storages** Compared',
            lead: 'Eight operations that an app runs at startup and while the user works. Hover the bars for the exact values.',
            dataset: 'browser',
            chartTitle: 'Browser Storages'
        },
        {
            id: 'why',
            type: 'features',
            eyebrow: 'Why It Is Faster',
            title: 'Where the Time Goes',
            items: [
                { title: 'Fewer transactions', text: 'Bulk writes and reads are batched into one IndexedDB transaction instead of one per document.' },
                { title: 'Off the main thread', text: 'The OPFS storage can run in a Worker, so long queries do not block rendering.' },
                { title: 'Query planner', text: 'RxDB picks the best index for a query and only reads the matching key range.' },
            ]
        },
        {
            id: 'faq',
            type: 'faq',
            bg: 'dark',
            eyebrow: 'FAQ',
            title: 'Browser Database Performance Questions',
            items: [
                { question: 'Which is the fastest storage for browser apps?', answer: 'In the RxDB benchmarks the [OPFS storage](/rx-storage-opfs.html) is the fastest persistent storage for most operations. Running it in a Worker keeps long queries off the main thread. The memory storage is faster but does not persist data.' },
                { question: 'Can I change the storage later?', answer: 'Yes. The storage is one option of `createRxDatabase()`. Switching storages is a configuration change, not a rewrite.' },
                { question: 'Are the fast storages free?', answer: 'No. The OPFS and IndexedDB storages are part of [RxDB Premium](/premium/). The free core has the localStorage, Dexie.js and memory storages.' },
            ]
        },
        {
            id: 'final',
            type: 'final-cta',
            title: 'Measure It in Your Own App',
            text: 'Start with a free storage and switch when you need the speed.',
            agentPrompt: { prompt: 'Set up RxDB and show me the performance difference' },
            primary: { label: 'Start the Quickstart', href: '/quickstart.html' }
        }
    ],
    stickyCta: { label: 'See All Benchmarks', href: '/rx-storage-performance.html' }
};
