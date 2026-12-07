import { SemPageWithVariations } from '../../../components/sem/sem-page-renderer';
import type { SemPageData } from '../../../components/sem/sem-page-types';
import { SNIPPET_QUERY, SNIPPET_SYNC } from '../../../components/sem/sem-snippets';

/**
 * Keyword page for "reduce server costs" and "sync instead of
 * one request per user interaction". The visitor pays for every API
 * request, so the page counts the requests first and explains after.
 */
export const PAGE_DATA: SemPageData = {
    id: 'reduce_server_costs',
    metaTitle: 'Reduce Server Costs - Sync Data Instead of One Request per Click',
    metaDescription: 'Reduce server costs by syncing data to the client. RxDB runs queries on the device and pushes writes in batches instead of one API request per interaction.',
    sections: [
        {
            id: 'hero',
            type: 'hero-split',
            eyebrow: 'Reduce Server Costs',
            title: 'Cut **Server Requests** by Syncing Data Instead of Fetching It',
            text: 'A server-first app sends a request for every list, filter and click. With RxDB the queries run on the device, and only changed documents go over the network, in batches.',
            bullets: [
                'Reads run on the device, without a request',
                'Writes are pushed in batches',
                'Pulls only fetch what changed since the last checkpoint',
            ],
            agentPrompt: {
                title: 'Count your API requests with your agent',
                prompt: 'List the API requests this app sends per user interaction. Then move the data layer to RxDB with a pull and push replication and compare the number of requests: https://rxdb.info/llms.txt'
            },
            ctas: {
                primary: { label: 'How Sync Works', href: '/replication.html' },
                secondary: { label: 'HTTP Replication', href: '/replication-http.html' }
            },
            visual: {
                type: 'code-tabs',
                tabs: [
                    { label: 'sync.ts', code: SNIPPET_SYNC },
                    { label: 'todos.ts', code: SNIPPET_QUERY },
                ]
            }
        },
        { id: 'proof', type: 'proof-bar' },
        {
            id: 'counter',
            type: 'blocks',
            bg: 'dark',
            eyebrow: 'Try It',
            title: 'Count the **Requests**',
            lead: 'Click through the todo app. The left counter shows the requests of a server-first app, the right one the requests of the same app with RxDB sync.',
            blocks: [{ type: 'request-counter' }]
        },
        {
            id: 'compare',
            type: 'before-after',
            eyebrow: 'Where the Requests Go',
            title: 'One Request per Interaction Versus **Sync**',
            before: {
                title: 'One request per interaction',
                items: [
                    'Every list view fetches from the API',
                    'Every filter and sort is a new query on the server',
                    'After a write the client fetches the list again',
                    'Polling for updates costs requests even when nothing changed',
                ]
            },
            after: {
                title: 'Sync with RxDB',
                items: [
                    'The list is read from the local database',
                    'Filter and sort run on the device',
                    'Writes are pushed in batches',
                    'The server sends only changes, over one open stream',
                ]
            }
        },
        { id: 'trophy-github', type: 'trophy', name: 'github' },
        {
            id: 'steps',
            type: 'steps',
            bg: 'dark',
            eyebrow: 'Setup',
            title: 'Move to Sync in **Three Steps**',
            steps: [
                { title: 'Store the data on the device', text: 'Create a local database. The queries of your UI run against it instead of the API.', code: 'const myDatabase = await createRxDatabase({\n    name: \'mydatabase\',\n    storage: getRxStorageLocalstorage()\n});' },
                { title: 'Add a pull and a push endpoint', text: 'The pull endpoint returns the documents changed since a checkpoint. The push endpoint stores a batch of writes.', code: 'replicateRxCollection({\n    collection: myDatabase.todos,\n    replicationIdentifier: \'todos-sync\',\n    pull: { handler: pullHandler },\n    push: { handler: pushHandler, batchSize: 50 }\n});' },
                { title: 'Render from local queries', text: 'The query emits a new result when a local write or a pulled change touches it, so the UI never polls.', code: 'myDatabase.todos.find().$.subscribe(\n    todos => renderList(todos)\n);' },
            ],
            note: 'The [HTTP replication](/replication-http.html) page shows both endpoints for an Express server.'
        },
        {
            id: 'cost',
            type: 'blocks',
            eyebrow: 'Cloud Databases',
            title: 'Estimate the **Monthly Read Cost**',
            lead: 'Cloud databases like Firestore bill every document read. With sync, a user only reads the documents that changed.',
            blocks: [{ type: 'cost-calculator' }]
        },
        { id: 'trophy-discord', type: 'trophy', name: 'discord' },
        {
            id: 'not-for',
            type: 'blocks',
            bg: 'dark',
            eyebrow: 'Fair Play',
            title: 'When Sync Does **Not** Save Requests',
            blocks: [{
                type: 'not-for',
                items: [
                    { title: 'Users who visit once', text: 'When a user opens one page and leaves, the initial pull costs more than a single API request.' },
                    { title: 'Large shared datasets', text: 'When each user only needs a few documents out of millions, syncing a big part of the data costs more than querying the server.' },
                ]
            }]
        },
        {
            id: 'faq',
            type: 'faq',
            eyebrow: 'FAQ',
            title: 'Server Cost Questions',
            items: [
                { question: 'How does sync reduce server costs?', answer: 'The queries run on the device, so reads do not reach the server. The [replication](/replication.html) only transfers documents that changed, and the push sends many writes in one request.' },
                { question: 'Does the initial sync cost more than a request?', answer: 'Yes. The first pull downloads the documents the user needs. After that, only changes are sent, so the initial pull pays off when the user comes back or clicks around.' },
                { question: 'How many writes go into one push request?', answer: 'The push handler gets up to `batchSize` documents at once. Writes that happen while a push is running are sent in the next batch.' },
                { question: 'Do I have to change my backend?', answer: 'You add a pull and a push endpoint to your existing backend. The [HTTP replication](/replication-http.html) page shows them for an Express server, and there are ready plugins for Supabase, CouchDB, Firestore and GraphQL.' },
            ]
        },
        {
            id: 'final',
            type: 'final-cta',
            title: 'Send Fewer Requests',
            text: 'The local database and the replication are part of the open-source core.',
            primary: { label: 'How Sync Works', href: '/replication.html' },
            secondary: { label: 'Start the Quickstart', href: '/quickstart.html' }
        }
    ],
    /**
     * a: control.
     * b: hero copy that leads with the cost instead of the requests.
     * c: the split style for the footer.
     * d: the same hero content, centered instead of split.
     */
    variations: {
        a: {},
        b: {
            sections: {
                hero: {
                    title: '**Lower Your Server Bill** by Syncing Instead of Fetching',
                    text: 'Each click in a server-first app is an API request that you pay for. RxDB keeps the data on the device, answers queries locally and syncs only the changes with your backend.'
                }
            }
        },
        c: {
            finalCtaStyle: 'split'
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
