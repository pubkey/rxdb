import type { SemPageData } from '../sem-page-types';

const SNIPPET_SUPABASE_SYNC = `import { createClient } from '@supabase/supabase-js';
import {
    replicateSupabase
} from 'rxdb/plugins/replication-supabase';

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

// Sync the local todos collection with the
// todos table in Postgres, in both directions.
replicateSupabase({
    tableName: 'todos',
    client: supabase,
    collection: myDatabase.todos,
    replicationIdentifier: 'todos-supabase',
    live: true,
    pull: {},
    push: {}
});`;

const SNIPPET_SUPABASE_QUERY = `// Runs against the local database,
// also when the device is offline.
myDatabase.todos.find({
    selector: { done: false },
    sort: [{ priority: 'desc' }]
}).$.subscribe(todos => renderList(todos));

// Stored locally at once,
// pushed to Supabase when online.
await myDatabase.todos.insert({
    id: 'todo5',
    name: 'Write offline',
    done: false
});`;

/**
 * Keyword page for "supabase offline".
 * Supabase has no offline mode in supabase-js, RxDB adds it.
 */
export const SEM_PAGE_SUPABASE_OFFLINE: SemPageData = {
    id: 'supabase_offline',
    metaTitle: 'Supabase Offline Sync - Local-First Postgres Data in the App',
    metaDescription: 'Make your Supabase app work offline. RxDB stores Postgres rows on the device, queries them locally and syncs changes back to Supabase.',
    sections: [
        {
            id: 'hero',
            type: 'hero-split',
            eyebrow: 'Supabase Offline',
            title: 'Make Your **Supabase App** Work Offline',
            text: 'supabase-js sends every query to the server, so the app stops working without a connection. RxDB keeps a local copy of your tables on the device and syncs it with Supabase in both directions.',
            bullets: [
                'Reads and writes work without a connection',
                'Changes sync back to Postgres when the device is online',
                'Keep your Supabase auth, tables and row level security',
            ],
            agentPrompt: {
                title: 'Add offline mode with your agent',
                prompt: 'Add RxDB to this Supabase project and sync the tables with the RxDB Supabase replication, so the app works offline. Then show me the difference in read latency: https://rxdb.info/llms.txt'
            },
            ctas: {
                primary: { label: 'Set Up Supabase Sync', href: '/replication-supabase.html' },
                secondary: { label: 'Quickstart', href: '/quickstart.html' }
            },
            visual: {
                type: 'code-tabs',
                tabs: [
                    { label: 'sync.ts', code: SNIPPET_SUPABASE_SYNC },
                    { label: 'todos.ts', code: SNIPPET_SUPABASE_QUERY },
                ]
            }
        },
        { id: 'proof', type: 'proof-bar' },
        {
            id: 'flow',
            type: 'blocks',
            bg: 'dark',
            eyebrow: 'How It Works',
            title: 'Postgres Stays the **Source of Truth**',
            blocks: [
                { type: 'text', text: 'The app reads and writes the local RxDB database. The replication pulls changed rows from Supabase with a checkpoint on the `_modified` column and pushes local writes as upserts. Supabase Realtime events trigger a pull, so other devices see the change without polling.' },
                { type: 'bullets', items: ['Pull with checkpoints, so a restart continues where it stopped', 'Push with conflict detection on the server state', 'Soft deletes with a `_deleted` column'] },
            ],
            aside: [{ type: 'animation', name: 'ReplicationPushPull' }]
        },
        { id: 'trophy-supabase', type: 'trophy', name: 'supabase' },
        {
            id: 'offline',
            type: 'blocks',
            eyebrow: 'Offline-First',
            title: 'Writes Are Queued While **Offline**',
            blocks: [{ type: 'sync-simulation' }]
        },
        {
            id: 'mapping',
            type: 'mapping',
            bg: 'dark',
            eyebrow: 'What Changes',
            title: 'supabase-js Calls and Their **RxDB** Counterparts',
            head: ['supabase-js', 'RxDB'],
            rows: [
                ['`supabase.from(\'todos\').select()`', '`myDatabase.todos.find().exec()`'],
                ['`.eq(\'done\', false)`', '`find({ selector: { done: false } })`'],
                ['`supabase.channel().on(\'postgres_changes\')`', '`find().$.subscribe()`'],
                ['`supabase.from(\'todos\').insert(row)`', '`myDatabase.todos.insert(doc)`'],
                ['`supabase.from(\'todos\').update(row).eq(\'id\', id)`', '`doc.patch(changes)`'],
            ]
        },
        { id: 'trophy-github', type: 'trophy', name: 'github' },
        {
            id: 'not-for',
            type: 'blocks',
            eyebrow: 'Fair Play',
            title: 'When You Do **Not** Need RxDB',
            blocks: [{
                type: 'not-for',
                items: [
                    { title: 'Always online', text: 'When every user has a stable connection and the app is only a view on the server, supabase-js alone is less code.' },
                    { title: 'Large tables per user', text: 'When each client would have to download gigabytes, replicate only a subset with a pull query, or stay server-side.' },
                ]
            }]
        },
        {
            id: 'faq',
            type: 'faq',
            bg: 'dark',
            eyebrow: 'FAQ',
            title: 'Supabase Offline Questions',
            items: [
                { question: 'Does Supabase work offline?', answer: 'No. supabase-js sends each query to the server. To work offline you need a local database that syncs with Supabase, for example RxDB with the [Supabase replication](/replication-supabase.html).' },
                { question: 'Which columns does the Supabase replication need?', answer: 'A primary key, a `_modified` timestamp that is updated by a trigger, and a `_deleted` boolean for soft deletes. The SQL is on the [Supabase replication](/replication-supabase.html) page.' },
                { question: 'Does row level security still work?', answer: 'Yes. The replication uses your Supabase client, so every pull and push runs with the permissions of the logged-in user.' },
                { question: 'Which storage should I use in the browser?', answer: 'Use the [IndexedDB storage](/rx-storage-indexeddb.html) or the [OPFS storage](/rx-storage-opfs.html) in the browser and the [SQLite storage](/rx-storage-sqlite.html) in React Native.' },
            ]
        },
        {
            id: 'final',
            type: 'final-cta',
            title: 'Take Your Supabase App Offline',
            text: 'The Supabase replication is part of the open-source core.',
            primary: { label: 'Set Up Supabase Sync', href: '/replication-supabase.html' },
            secondary: { label: 'View on GitHub', href: '/code/' }
        }
    ],
    /**
     * a: control.
     * b: an agent prompt section directly after the proof bar.
     * c: the card style for the footer.
     * d: the same hero content, centered instead of split.
     */
    variations: {
        a: {},
        b: {
            add: [{
                after: 'proof',
                section: {
                    id: 'agent',
                    type: 'blocks',
                    blocks: [{
                        type: 'agent-prompt',
                        title: 'Add offline mode with your agent',
                        prompt: 'Add RxDB to this Supabase project and sync the tables with the RxDB Supabase replication, so the app works offline: https://rxdb.info/llms.txt'
                    }]
                }
            }]
        },
        c: {
            finalCtaStyle: 'card'
        },
        d: {
            sections: {
                hero: { type: 'hero-centered' }
            }
        }
    }
};
