import type { SemPageData } from '../sem-page-types';
import { SNIPPET_FIRESTORE_AFTER, SNIPPET_FIRESTORE_BEFORE } from '../sem-snippets';

/**
 * Alternative / Comparison.
 * For competitor keywords like "firestore alternative".
 */
export const SEM_PAGE_ALTERNATIVE: SemPageData = {
    id: 'alternative',
    metaTitle: 'The Local-First Firestore Alternative',
    metaDescription: 'Compare Firestore with RxDB. Keep Firestore as the backend or replace it, with local queries, offline start and no per-read billing on the client.',
    sections: [
        {
            id: 'hero',
            type: 'hero-centered',
            eyebrow: 'Firestore Alternative',
            title: 'The **Firestore Alternative** That Runs on the Device',
            text: 'Firestore is a solid cloud database. But every query goes to Google Cloud, offline mode is a cache and every read is billed. RxDB keeps the data in the app and syncs it to Firestore or to your own backend.',
            ctas: {
                primary: { label: 'Migrate Your First Collection', href: '/replication-firestore.html' },
                secondary: { label: 'Read the Comparison', href: '/articles/firestore-alternative.html' }
            },
            visual: {
                type: 'comparison',
                columns: ['Feature', 'Firestore', 'RxDB'],
                rows: [
                    { feature: 'Queries run on the device', values: ['partial', true] },
                    { feature: 'App starts and writes while offline', values: ['partial', true] },
                    { feature: 'Reactive queries', values: [true, true] },
                    { feature: 'Self-hosted backend', values: [false, true] },
                    { feature: 'Sync with Firestore', values: [true, true] },
                    { feature: 'Custom conflict handling', values: [false, true] },
                    { feature: 'Billing per document read', values: ['Yes', 'No'] },
                    { feature: 'Open-source', values: ['SDK only', 'Core (Apache 2.0)'] },
                ]
            }
        },
        { id: 'proof', type: 'proof-bar' },
        {
            id: 'pros-cons',
            type: 'before-after',
            eyebrow: 'Honest Comparison',
            title: 'What Firestore Does Well and Where It **Falls Short**',
            before: {
                title: 'Firestore',
                items: [
                    'Managed by Google, no server to operate',
                    'Every query result is billed per document read',
                    'Offline mode is a cache in front of the cloud',
                    'Conflicts are resolved with last-write-wins',
                    'Data lives in Google Cloud only',
                ]
            },
            after: {
                title: 'RxDB',
                items: [
                    'The local database is the source of truth',
                    'Local reads cost nothing, only changes are synced',
                    'The app starts and writes without a connection',
                    'You define the conflict handler per collection',
                    'Sync to Firestore, CouchDB, Supabase or your own API',
                ]
            }
        },
        { id: 'trophy-github', type: 'trophy', name: 'github' },
        {
            id: 'migration',
            type: 'code',
            bg: 'dark',
            eyebrow: 'Migration',
            title: 'Keep Firestore, Move the Reads to the **Client**',
            lead: 'You do not have to replace your backend. The Firestore replication plugin syncs an RxDB collection with a Firestore collection, so the UI reads local data and Firestore stays the server.',
            panes: [
                { label: 'Before: Firestore SDK', title: 'todos.ts', code: SNIPPET_FIRESTORE_BEFORE },
                { label: 'After: RxDB with Firestore sync', title: 'todos.ts', code: SNIPPET_FIRESTORE_AFTER, highlight: true },
            ]
        },
        {
            id: 'fair-play',
            type: 'features',
            eyebrow: 'Fair Play',
            title: 'When Firestore Still Makes Sense',
            items: [
                { title: 'Server-only data', text: 'When the data is never needed on the device and every user always has a connection, a cloud database is simpler.' },
                { title: 'No sync logic wanted', text: 'When you want zero backend code and accept last-write-wins, Firestore with its security rules is less work.' },
                { title: 'Large shared datasets', text: 'When each client only touches a tiny slice of a huge dataset, replicating to the device adds no value.' },
            ]
        },
        { id: 'trophy-discord', type: 'trophy', name: 'discord' },
        {
            id: 'faq',
            type: 'faq',
            bg: 'dark',
            eyebrow: 'FAQ',
            title: 'Firestore Alternative Questions',
            items: [
                { question: 'Can I use RxDB together with Firestore?', answer: 'Yes. The [Firestore replication plugin](/replication-firestore.html) syncs RxDB collections with Firestore collections, so you can migrate one collection at a time.' },
                { question: 'Is RxDB free?', answer: 'Yes. The core of [RxDB](/) is open source under the Apache 2.0 license. Some faster storages and plugins are part of [RxDB Premium](/premium/).' },
                { question: 'Does RxDB work offline from the first app start?', answer: 'Yes. RxDB is an [offline-first](/offline-first.html) database. The app can start, read and write without ever having been online.' },
            ]
        },
        {
            id: 'final',
            type: 'final-cta',
            title: 'Sync Your First Firestore Collection',
            text: 'The Firestore plugin is part of the open-source core.',
            primary: { label: 'Migrate Your First Collection', href: '/replication-firestore.html' },
            secondary: { label: 'Quickstart', href: '/quickstart.html' }
        }
    ]
};
