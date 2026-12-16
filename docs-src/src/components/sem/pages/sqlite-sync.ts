import type { SemPageData } from '../sem-page-types';
import { SNIPPET_REACT_HOOK, SNIPPET_REACT_NATIVE, SNIPPET_SYNC } from '../sem-snippets';

/**
 * Keyword page for "sqlite sync".
 */
export const SEM_PAGE_SQLITE_SYNC: SemPageData = {
    id: 'sqlite_sync',
    metaTitle: 'SQLite Sync With Any Backend - Offline Replication',
    metaDescription: 'Sync SQLite on the device with your own backend. RxDB stores data in SQLite, queries it reactively and replicates changes with conflict handling.',
    sections: [
        {
            id: 'hero',
            type: 'hero-split',
            eyebrow: 'SQLite Sync',
            title: '**SQLite Sync** With the Backend You Already Run',
            text: 'SQLite stores data on the device, but it has no sync. RxDB puts a replication layer on top of SQLite that pushes local writes, pulls remote changes and resolves conflicts.',
            bullets: [
                'SQLite on mobile, desktop and Node.js',
                'Sync with any backend',
                'Queries that update the UI on change',
            ],
            agentPrompt: {
                title: 'Add SQLite sync with your agent',
                prompt: 'Add RxDB with the SQLite storage to this project and sync it with my backend. Then show me how offline writes are replicated: https://rxdb.info/llms.txt'
            },
            ctas: {
                primary: { label: 'Set Up SQLite Storage', href: '/rx-storage-sqlite.html' },
                secondary: { label: 'How Sync Works', href: '/replication.html' }
            },
            visual: {
                type: 'code-tabs',
                tabs: [
                    { label: 'database.ts', code: SNIPPET_REACT_NATIVE },
                    { label: 'sync.ts', code: SNIPPET_SYNC },
                    { label: 'TodoList.tsx', code: SNIPPET_REACT_HOOK },
                ]
            }
        },
        { id: 'proof', type: 'proof-bar' },
        {
            id: 'problem',
            type: 'before-after',
            eyebrow: 'The Sync Problem',
            title: 'Plain SQLite Versus **SQLite With RxDB**',
            lead: 'Writing to SQLite is easy. Keeping many devices in sync with a server is where most of the work goes.',
            before: {
                title: 'Plain SQLite',
                items: [
                    'You track changed rows by hand',
                    'You write retry logic for failed uploads',
                    'Two devices edit the same row and one edit is lost',
                    'The UI has to poll for new data',
                ]
            },
            after: {
                title: 'SQLite With RxDB',
                items: [
                    'Every write is queued and replicated with checkpoints',
                    'The sync continues where it stopped after a restart',
                    'A conflict handler decides how parallel edits merge',
                    'Queries emit a new result when data changes',
                ]
            }
        },
        { id: 'trophy-github', type: 'trophy', name: 'github' },
        {
            id: 'simulation',
            type: 'blocks',
            bg: 'dark',
            eyebrow: 'Offline Sync',
            title: 'Two Devices, One Goes **Offline**',
            lead: 'Each client writes to its local database. When the connection comes back, the changes are replicated in both directions.',
            blocks: [{ type: 'sync-simulation' }]
        },
        {
            id: 'steps',
            type: 'steps',
            eyebrow: 'Setup',
            title: 'SQLite Sync in **Three Steps**',
            steps: [
                { title: 'Store data in SQLite', text: 'Create a database with the SQLite storage and the adapter for your platform.' },
                { title: 'Connect your backend', text: 'Implement a pull and a push handler, or use a ready plugin for Supabase, CouchDB, Firestore or GraphQL.', code: 'replicateRxCollection({\n    collection: myDatabase.todos,\n    replicationIdentifier: \'todos-sync\',\n    pull: { handler: pullHandler },\n    push: { handler: pushHandler }\n});' },
                { title: 'Render from local data', text: 'Subscribe to a query. It re-emits when a local write or a pulled change touches the result.', code: 'myDatabase.todos.find().$.subscribe(\n    todos => renderList(todos)\n);' },
            ],
            note: 'All SQLite adapters are listed on the [SQLite storage page](/rx-storage-sqlite.html).'
        },
        {
            id: 'conflicts',
            type: 'blocks',
            bg: 'dark',
            eyebrow: 'Conflict Handling',
            title: 'You Decide How **Parallel Edits** Merge',
            blocks: [
                { type: 'text', text: 'When two devices change the same document while offline, the server detects the conflict and RxDB calls your conflict handler on the client. Keep the newest value, merge fields, or use the [CRDT plugin](/crdt.html).' },
                { type: 'ctas', primary: { label: 'Read About Conflicts', href: '/transactions-conflicts-revisions.html' } },
            ],
            aside: [{ type: 'animation', name: 'ConflictHandling' }]
        },
        {
            id: 'compat',
            type: 'blocks',
            eyebrow: 'Platforms',
            title: 'Runs Where **SQLite** Runs',
            blocks: [{ type: 'compat-grid' }]
        },
        { id: 'trophy-discord', type: 'trophy', name: 'discord' },
        {
            id: 'not-for',
            type: 'blocks',
            bg: 'dark',
            eyebrow: 'Fair Play',
            title: 'When RxDB Is **Not** the Right Choice',
            blocks: [{
                type: 'not-for',
                items: [
                    { title: 'You need SQL on the client', text: 'RxDB is a NoSQL database with MongoDB-style queries. When your app depends on joins in SQL, use SQLite directly.' },
                    { title: 'Data never leaves the device', text: 'When there is no backend to sync with, plain SQLite is less code.' },
                ]
            }]
        },
        {
            id: 'faq',
            type: 'faq',
            eyebrow: 'FAQ',
            title: 'SQLite Sync Questions',
            items: [
                { question: 'How do I sync SQLite with a server?', answer: 'Use RxDB with the [SQLite storage](/rx-storage-sqlite.html) and one of the [replication plugins](/replication.html). RxDB tracks local changes, pushes them to the server and pulls remote changes with checkpoints.' },
                { question: 'Can I sync SQLite with PostgreSQL?', answer: 'Yes. The [Supabase replication](/replication-supabase.html) syncs with a Postgres table, and the [HTTP replication](/replication-http.html) works with any Postgres backend that exposes a pull and a push endpoint.' },
                { question: 'Is the SQLite storage free?', answer: 'There is a free trial version of the [SQLite storage](/rx-storage-sqlite.html) in the RxDB core for prototypes. It is limited to 500 documents and 500 operations per collection instance. The production version is part of [RxDB Premium](/premium/).' },
                { question: 'Does SQLite sync work with Expo?', answer: 'Yes. RxDB uses `expo-sqlite` through the `getSQLiteBasicsExpoSQLiteAsync` adapter. See the [React Native database](/react-native-database.html) page.' },
            ]
        },
        {
            id: 'final',
            type: 'final-cta',
            title: 'Sync Your SQLite Data',
            text: 'Start with the free trial storage, switch to the premium storage for production.',
            primary: { label: 'Set Up SQLite Storage', href: '/rx-storage-sqlite.html' },
            secondary: { label: 'Quickstart', href: '/quickstart.html' }
        }
    ],
    /**
     * a: control.
     * b: hero copy that leads with offline writes instead of SQLite.
     * c: shorter page, conflict handling moves up and "not for" is skipped.
     * d: the same hero content, centered instead of split.
     */
    variations: {
        a: {},
        b: {
            sections: {
                hero: {
                    title: 'Your App Writes to **SQLite** Offline, RxDB Syncs It Later',
                    text: 'Writes go into SQLite on the device and the UI updates at once. When the device is online, RxDB pushes the changes to your backend, pulls new ones and resolves conflicts.'
                }
            }
        },
        c: {
            order: ['hero', 'proof', 'problem', 'trophy-github', 'conflicts', 'simulation', 'steps', 'compat', 'trophy-discord', 'faq', 'final']
        },
        d: {
            sections: {
                hero: { type: 'hero-centered' }
            }
        }
    }
};
