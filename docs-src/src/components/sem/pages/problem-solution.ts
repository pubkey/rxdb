import type { SemPageData } from '../sem-page-types';
import { SNIPPET_SYNC } from '../sem-snippets';

/**
 * Problem-Agitate-Solve.
 * For symptom keywords like "offline sync javascript".
 */
export const SEM_PAGE_PROBLEM_SOLUTION: SemPageData = {
    id: 'problem_solution',
    metaTitle: 'Offline Sync for JavaScript Apps',
    metaDescription: 'Offline sync for JavaScript apps without writing your own sync engine. RxDB stores data locally, queues changes and resolves conflicts with your backend.',
    sections: [
        {
            id: 'hero',
            type: 'hero-split',
            eyebrow: 'Offline Sync',
            title: '**Offline Sync** Is Harder Than It Looks',
            text: 'Storing data offline is easy. Keeping it in sync with a server is not: queued writes, retries, partial failures, conflicts and multiple browser tabs. RxDB ships a Sync Engine that handles all of these.',
            ctas: {
                primary: { label: 'Build Offline Sync', href: '/replication.html' },
                secondary: { label: 'See How It Works', href: '#how' }
            },
            visual: { type: 'replication-diagram' }
        },
        { id: 'logos', type: 'logo-wall', title: 'Offline sync in production at' },
        {
            id: 'problem',
            type: 'before-after',
            eyebrow: 'The Problem',
            title: 'A Do-It-Yourself Sync Breaks in **Production**',
            lead: 'Most teams start with a `fetch()` call and a local cache. The trouble starts when users go offline for more than a few seconds.',
            before: {
                title: 'Hand-written sync',
                items: [
                    'Writes made offline get lost on reload',
                    'Two devices edit the same document, one change disappears',
                    'Each open tab runs its own sync loop',
                    'A failed request in the middle leaves half-synced data',
                    'Every new collection needs new sync code',
                ]
            },
            after: {
                title: 'RxDB Sync Engine',
                items: [
                    'Writes are stored locally first and pushed when online',
                    'A conflict handler decides how to merge both versions',
                    'Leader election runs one sync per browser',
                    'Checkpoints let the sync resume where it stopped',
                    'One replication call per collection',
                ]
            }
        },
        { id: 'trophy-github', type: 'trophy', name: 'github' },
        {
            id: 'how',
            type: 'steps',
            bg: 'dark',
            eyebrow: 'The Solution',
            title: 'Offline Sync in **Three Steps**',
            steps: [
                {
                    title: 'Store data locally',
                    text: 'Create a database with a storage for your runtime. Reads and writes go to the device.',
                    code: 'await myDatabase.todos.insert({\n    id: \'todo1\',\n    name: \'Learn RxDB\'\n});'
                },
                {
                    title: 'Connect your backend',
                    text: 'Two endpoints, pull and push. Use HTTP, WebSocket, GraphQL or a ready-made plugin.',
                    code: SNIPPET_SYNC.split('\n').slice(3).join('\n')
                },
                {
                    title: 'Render from local data',
                    text: 'Subscribe to a query. The UI updates when local or remote changes arrive.',
                    code: 'myDatabase.todos\n    .find({ selector: { done: false } })\n    .$.subscribe(renderList);'
                },
            ]
        },
        { id: 'case-study', type: 'testimonial', eyebrow: 'Case Study', label: 'Venice.ai' },
        { id: 'trophy-discord', type: 'trophy', name: 'discord' },
        {
            id: 'faq',
            type: 'faq',
            bg: 'dark',
            eyebrow: 'FAQ',
            title: 'Offline Sync Questions',
            items: [
                { question: 'Which backends can RxDB sync with?', answer: 'Any backend you can reach over HTTP, WebSocket or GraphQL. There are plugins for [CouchDB](/replication-couchdb.html), [Firestore](/replication-firestore.html), [Supabase](/replication-supabase.html) and more.' },
                { question: 'How are sync conflicts resolved?', answer: 'With a [conflict handler](/transactions-conflicts-revisions.html) per collection. The default keeps the server state, you can replace it with your own merge function.' },
                { question: 'Do I need to change my database schema on the server?', answer: 'No. The server needs a way to return changes since a checkpoint, for example an `updatedAt` field. See the [HTTP replication](/replication-http.html) guide.' },
            ]
        },
        {
            id: 'final',
            type: 'final-cta',
            title: 'Stop Writing Sync Code',
            text: 'Replication is part of the open-source core.',
            primary: { label: 'Build Offline Sync', href: '/replication.html' },
            secondary: { label: 'Quickstart', href: '/quickstart.html' }
        }
    ]
};
