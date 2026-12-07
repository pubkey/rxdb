import { SemPageWithVariations } from '../../../components/sem/sem-page-renderer';
import type { SemPageData } from '../../../components/sem/sem-page-types';
import { SNIPPET_CREATE, SNIPPET_QUERY, SNIPPET_SYNC } from '../../../components/sem/sem-snippets';

/**
 * Keyword page for "offline ready apps" and "offline-ready app".
 * The visitor wants an app that keeps working without a connection,
 * so the page lets them turn off the network first and explains after.
 */
export const PAGE_DATA: SemPageData = {
    id: 'offline_ready_apps',
    metaTitle: 'Offline-Ready Apps - Local Data, Queued Writes and Sync',
    metaDescription: 'Build offline-ready apps with RxDB. Store data on the device, save writes without a connection and sync them with your backend when the device is online.',
    sections: [
        {
            id: 'hero',
            type: 'hero-split',
            eyebrow: 'Offline-Ready Apps',
            title: 'Build **Offline-Ready Apps** That Keep Working Without a Connection',
            text: 'An offline-ready app keeps its data on the device. RxDB stores the data in a local database, runs the queries there and syncs the changes with your backend when the connection is back.',
            bullets: [
                'The app reads its data without a connection',
                'Writes are saved on the device and queued',
                'Changes sync in both directions when online',
            ],
            agentPrompt: {
                title: 'Make your app offline-ready with your agent',
                prompt: 'Make this app offline-ready with RxDB: store the data in a local RxDB database, sync it with my backend and test it with the network turned off: https://rxdb.info/llms.txt'
            },
            ctas: {
                primary: { label: 'Start the Quickstart', href: '/quickstart.html' },
                secondary: { label: 'What Offline-First Means', href: '/offline-first.html' }
            },
            visual: {
                type: 'code-tabs',
                tabs: [
                    { label: 'database.ts', code: SNIPPET_CREATE },
                    { label: 'sync.ts', code: SNIPPET_SYNC },
                    { label: 'todos.ts', code: SNIPPET_QUERY },
                ]
            }
        },
        { id: 'proof', type: 'proof-bar' },
        {
            id: 'test',
            type: 'blocks',
            bg: 'dark',
            eyebrow: 'Try It',
            title: 'Turn Off the **Network**',
            lead: 'Go offline, add a todo and reload both apps. Then go online again and watch the queued writes sync.',
            blocks: [{ type: 'offline-toggle' }]
        },
        {
            id: 'checklist',
            type: 'features',
            eyebrow: 'Checklist',
            title: 'What an **Offline-Ready App** Needs',
            items: [
                { title: 'Data on the device', text: 'The data lives in a local database on top of IndexedDB, OPFS or SQLite, so reads do not need the network.', href: '/rx-storage.html' },
                { title: 'A write queue', text: 'Every write goes to the local database first. The replication pushes it to the backend when the device is online.', href: '/replication.html' },
                { title: 'Sync with checkpoints', text: 'The pull continues where it stopped, so a restart or a lost connection does not download everything again.', href: '/replication.html' },
                { title: 'Conflict handling', text: 'When two devices edit the same document while offline, a conflict handler decides how the edits merge.', href: '/transactions-conflicts-revisions.html' },
                { title: 'Cached app code', text: 'A Service Worker caches the HTML, JavaScript and CSS so that the app can start offline. RxDB handles the data, not the app code.' },
            ]
        },
        { id: 'trophy-github', type: 'trophy', name: 'github' },
        {
            id: 'queue',
            type: 'blocks',
            bg: 'dark',
            eyebrow: 'How It Works',
            title: 'Writes Wait in a **Queue**',
            blocks: [
                { type: 'text', text: 'The UI reads from and writes to the local RxDB database. It never waits for the network. The [replication](/replication.html) runs in the background: it pushes the queued writes in order and pulls the changes of other devices when the connection is back.' },
                { type: 'bullets', items: ['Sync with any backend over HTTP', 'Ready plugins for Supabase, CouchDB, Firestore and GraphQL', 'Queries emit a new result when pulled data arrives'] },
            ],
            aside: [{ type: 'animation', name: 'OfflineQueue' }]
        },
        {
            id: 'simulation',
            type: 'blocks',
            eyebrow: 'Offline Sync',
            title: 'Two Devices, One Goes **Offline**',
            lead: 'Each client writes to its local database. When the connection comes back, the changes are replicated in both directions.',
            blocks: [{ type: 'sync-simulation' }]
        },
        {
            id: 'compat',
            type: 'blocks',
            bg: 'dark',
            eyebrow: 'Platforms',
            title: 'Offline-Ready on **Every Platform**',
            blocks: [{ type: 'compat-grid' }]
        },
        { id: 'trophy-discord', type: 'trophy', name: 'discord' },
        {
            id: 'not-for',
            type: 'blocks',
            eyebrow: 'Fair Play',
            title: 'When an Offline-Ready App Is **Not** the Right Choice',
            blocks: [{
                type: 'not-for',
                items: [
                    { title: 'Every action needs the live server state', text: 'Seat bookings or stock trades have to be checked by the server at the moment of the action. A queued offline write would be wrong.' },
                    { title: 'The dataset does not fit on the device', text: 'When a user needs more data than the device can store, sync only a part of it or keep a server-first app.' },
                ]
            }]
        },
        {
            id: 'faq',
            type: 'faq',
            bg: 'dark',
            eyebrow: 'FAQ',
            title: 'Offline-Ready App Questions',
            items: [
                { question: 'What is an offline-ready app?', answer: 'An offline-ready app keeps its data on the device, so users can read and write without a connection. The changes sync with the backend later. Read more about [offline-first](/offline-first.html).' },
                { question: 'Does RxDB make my app work offline?', answer: 'Yes, for the data. RxDB stores the data locally and queues the writes. To start the app itself without a connection, cache the app code with a Service Worker.' },
                { question: 'What happens to writes made while offline?', answer: 'They are stored in the local database at once and the UI updates. When the device is online, the [replication](/replication.html) pushes them to the backend.' },
                { question: 'How are conflicts handled?', answer: 'The server detects the conflict and RxDB calls your conflict handler on the client. Keep the newest value, merge fields, or use the [CRDT plugin](/crdt.html). See [conflict handling](/transactions-conflicts-revisions.html).' },
                { question: 'What are the downsides of offline-first?', answer: 'The data has to fit on the device, and conflicts need a strategy. The page [downsides of offline-first](/downsides-of-offline-first.html) lists them.' },
            ]
        },
        {
            id: 'final',
            type: 'final-cta',
            title: 'Make Your App Offline-Ready',
            text: 'The local database and the replication are part of the open-source core.',
            primary: { label: 'Start the Quickstart', href: '/quickstart.html' },
            secondary: { label: 'How Sync Works', href: '/replication.html' }
        }
    ],
    /**
     * a: control.
     * b: the offline test is the first thing after the hero, without the
     *    proof bar.
     * c: the hero shows the replication diagram instead of code.
     * d: the same hero content, centered instead of split.
     */
    variations: {
        a: {},
        b: {
            order: ['hero', 'test', 'checklist', 'trophy-github', 'queue', 'simulation', 'compat', 'trophy-discord', 'not-for', 'faq', 'final']
        },
        c: {
            sections: {
                hero: { visual: { type: 'replication-diagram' } }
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
