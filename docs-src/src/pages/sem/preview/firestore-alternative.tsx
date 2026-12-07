import { SemPageWithVariations } from '../../../components/sem/sem-page-renderer';
import type { SemPageData } from '../../../components/sem/sem-page-types';
import { SNIPPET_FIRESTORE_AFTER, SNIPPET_FIRESTORE_BEFORE } from '../../../components/sem/sem-snippets';

/**
 * Keyword page for "firestore alternative".
 * Leads with the read cost, then shows that Firestore can stay the backend.
 */
export const PAGE_DATA: SemPageData = {
    id: 'firestore_alternative',
    metaTitle: 'Firestore Alternative With Local Queries and No Read Billing',
    metaDescription: 'Compare Firestore with RxDB. Run queries on the device, start offline and sync with Firestore or your own backend without paying for every read.',
    sections: [
        {
            id: 'hero',
            type: 'hero-split',
            eyebrow: 'Firestore Alternative',
            title: 'A **Firestore Alternative** That Reads From the Device',
            text: 'Firestore bills every document a query returns. RxDB keeps the data in a local database, so reads cost nothing and only changes go over the network. Keep Firestore as the backend, or move to your own.',
            bullets: [
                'Queries run locally without a network round trip',
                'The app starts and writes without a connection',
                'Sync with Firestore, Supabase, CouchDB or your own API',
            ],
            agentPrompt: {
                title: 'Migrate from Firestore with your agent',
                prompt: 'Migrate the client data layer of this project from the Firestore SDK to RxDB, and keep Firestore as the backend with the RxDB Firestore replication. Then show me the difference in read latency and in the number of billed Firestore reads: https://rxdb.info/llms.txt'
            },
            ctas: {
                primary: { label: 'Sync With Firestore', href: '/replication-firestore.html' },
                secondary: { label: 'Full Comparison', href: '/articles/firestore-alternative.html' }
            },
            visual: {
                type: 'comparison',
                columns: ['Feature', 'Firestore', 'RxDB'],
                rows: [
                    { feature: 'Queries run on the device', values: ['partial', true] },
                    { feature: 'Offline app start', values: ['partial', true] },
                    { feature: 'Billing per document read', values: ['Yes', 'No'] },
                    { feature: 'Self-hosted backend', values: [false, true] },
                    { feature: 'Custom conflict handling', values: [false, true] },
                ]
            }
        },
        { id: 'proof', type: 'proof-bar' },
        {
            id: 'cost',
            type: 'blocks',
            bg: 'dark',
            eyebrow: 'Read Costs',
            title: 'What Your **Firestore Reads** Cost',
            lead: 'With Firestore every query result is billed. With a local database only the changed documents are read from Firestore once.',
            blocks: [{ type: 'cost-calculator' }]
        },
        {
            id: 'latency',
            type: 'blocks',
            eyebrow: 'Latency',
            title: 'Local Reads Versus **Server Round Trips**',
            blocks: [{ type: 'latency-compare', localTitle: 'RxDB', serverTitle: 'Cloud database' }]
        },
        { id: 'trophy-github', type: 'trophy', name: 'github' },
        {
            id: 'migration',
            type: 'code',
            bg: 'dark',
            eyebrow: 'Migration',
            title: 'Keep Firestore, Move the Reads to the **Client**',
            lead: 'The Firestore replication plugin syncs an RxDB collection with a Firestore collection. You can migrate one collection at a time.',
            panes: [
                { label: 'Before: Firestore SDK', title: 'todos.ts', code: SNIPPET_FIRESTORE_BEFORE },
                { label: 'After: RxDB with Firestore sync', title: 'todos.ts', code: SNIPPET_FIRESTORE_AFTER, highlight: true },
            ]
        },
        {
            id: 'customers',
            type: 'testimonials',
            eyebrow: 'In Production',
            title: 'Teams That Moved Their Data to the **Device**',
            labels: ['Readwise', 'Venice.ai', 'myAgro']
        },
        { id: 'trophy-mongodb', type: 'trophy', name: 'mongodb' },
        {
            id: 'decision',
            type: 'decision',
            bg: 'dark',
            eyebrow: 'Fair Play',
            title: 'Which One to **Pick**',
            columns: [
                { title: 'Pick Firestore when', items: ['The data is only needed while online', 'You want no backend code at all', 'Each user touches a tiny slice of a huge dataset'] },
                { title: 'Pick RxDB when', highlight: true, items: ['The app has to work offline', 'Read costs grow with your users', 'You want to own the backend or change it later'] },
            ]
        },
        {
            id: 'faq',
            type: 'faq',
            eyebrow: 'FAQ',
            title: 'Firestore Alternative Questions',
            items: [
                { question: 'What is a good open source alternative to Firestore?', answer: 'RxDB is an open-source, local-first database with realtime queries and sync. It can replicate with [Firestore](/replication-firestore.html) or with your own backend over [HTTP](/replication-http.html).' },
                { question: 'Can I use RxDB together with Firestore?', answer: 'Yes. The [Firestore replication plugin](/replication-firestore.html) syncs RxDB collections with Firestore collections, so Firestore stays the backend.' },
                { question: 'Does RxDB reduce Firestore costs?', answer: 'Yes. Queries run against the local database and are not billed. Firestore only reads the documents that changed since the last checkpoint.' },
                { question: 'Is RxDB free?', answer: 'Yes. The core of [RxDB](/) is open source under the Apache 2.0 license. Some faster storages and plugins are part of [RxDB Premium](/premium/).' },
            ]
        },
        {
            id: 'final',
            type: 'final-cta',
            title: 'Sync Your First Firestore Collection',
            text: 'The Firestore plugin is part of the open-source core.',
            primary: { label: 'Sync With Firestore', href: '/replication-firestore.html' },
            secondary: { label: 'Quickstart', href: '/quickstart.html' }
        }
    ],
    /**
     * a: control.
     * b: the hero title shows the search keyword from the ad, for example
     *    ?utm_term=firebase+alternative.
     * c: the comparison article is the primary call to action and the
     *    latency section is removed.
     * d: the same hero content, centered instead of split.
     */
    keywords: ['Firestore Alternative', 'Firebase Alternative', 'Firestore Offline'],
    variations: {
        a: {},
        b: {
            sections: {
                hero: {
                    eyebrow: '{keyword|Firestore Alternative}',
                    title: 'A **{keyword|Firestore Alternative}** That Reads From the Device'
                }
            }
        },
        c: {
            sections: {
                hero: {
                    ctas: {
                        primary: { label: 'Read the Comparison', href: '/articles/firestore-alternative.html' },
                        secondary: { label: 'Sync With Firestore', href: '/replication-firestore.html' }
                    }
                },
                latency: null
            }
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
