import type { SemPageData } from '../sem-page-types';
import { SNIPPET_CREATE, SNIPPET_QUERY, SNIPPET_SYNC } from '../sem-snippets';

/**
 * Code-First Click-Through.
 * For generic and brand keywords like "javascript database".
 */
export const SEM_PAGE_CODE_FIRST: SemPageData = {
    id: 'code_first',
    metaTitle: 'JavaScript Database on Top of IndexedDB',
    metaDescription: 'RxDB is a NoSQL database for JavaScript that stores data in IndexedDB. Reactive queries, JSON schemas and sync to any backend.',
    sections: [
        {
            id: 'hero',
            type: 'hero-split',
            eyebrow: 'JavaScript Database',
            title: 'A **JavaScript Database** With Queries, Schemas and Sync',
            text: 'RxDB stores your data on the device and adds what IndexedDB is missing: a NoSQL query API, JSON schemas, query results that update themselves and replication to your own backend.',
            install: true,
            agentPrompt: {},
            ctas: {
                primary: { label: 'Start the Quickstart', href: '/quickstart.html' },
                secondary: { label: 'View on GitHub', href: '/code/' },
                note: 'Open-source core. No account, no API key.'
            },
            visual: {
                type: 'code-tabs',
                tabs: [
                    { label: 'Create', code: SNIPPET_CREATE },
                    { label: 'Query', code: SNIPPET_QUERY },
                    { label: 'Sync', code: SNIPPET_SYNC },
                ]
            }
        },
        { id: 'proof', type: 'proof-bar' },
        { id: 'logos', type: 'logo-wall' },
        {
            id: 'features',
            type: 'features',
            eyebrow: 'Why RxDB',
            title: 'What You Get on Top of **IndexedDB**',
            lead: 'Raw IndexedDB gives you a key-value store with transactions and cursors. RxDB turns it into a database you can build a product on.',
            items: [
                { title: 'Local Queries', text: 'Queries run on the device with MongoDB-style (Mango) selectors. No network round trip, also when the user is offline.' },
                { title: 'Reactive Results', text: 'Subscribe to a query with `.$` and the UI updates when data changes, in every open browser tab.' },
                { title: 'Sync With Any Backend', text: 'Replicate over HTTP, WebSocket or GraphQL to your own server, or use the plugins for CouchDB, Firestore and Supabase.' },
                { title: 'JSON Schema', text: 'Every collection has a schema with validation and data migrations, so stored data keeps its shape across app versions.' },
                { title: 'Encryption and Compression', text: 'Encrypt sensitive fields and compress documents with plugins, without changing your queries.' },
                { title: 'Swap the Storage', text: 'Start with localStorage, move to IndexedDB, OPFS or SQLite later. Switching storages is a configuration change, not a rewrite.' },
            ]
        },
        { id: 'trophy-github', type: 'trophy', name: 'github' },
        {
            id: 'performance',
            type: 'benchmark',
            bg: 'dark',
            eyebrow: 'Performance',
            title: 'Measured, Not Claimed',
            lead: 'Time in milliseconds for two common operations in the browser. You can reproduce all performance tests in the RxDB repository.',
            charts: [
                {
                    title: 'Insert 500 documents',
                    metric: 'insert-documents-500',
                    storages: ['IndexedDB', 'Dexie.js'],
                    labels: ['IndexedDB (Premium)', 'Dexie.js storage'],
                },
                {
                    title: 'Find 3000 documents by query',
                    metric: 'find-by-query',
                    storages: ['IndexedDB', 'Dexie.js'],
                    labels: ['IndexedDB (Premium)', 'Dexie.js storage'],
                    source: { label: 'See all storage benchmarks', href: '/rx-storage-performance.html' }
                },
            ]
        },
        { id: 'quote', type: 'testimonial', label: 'Readwise' },
        { id: 'trophy-discord', type: 'trophy', name: 'discord' },
        {
            id: 'final',
            type: 'final-cta',
            title: 'Store Your First Document in 5 Minutes',
            text: 'The Quickstart runs in the browser without a server.',
            install: true,
            agentPrompt: {},
            primary: { label: 'Start the Quickstart', href: '/quickstart.html' }
        }
    ]
};
