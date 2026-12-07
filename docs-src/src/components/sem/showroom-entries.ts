import type { SemBlock, SemSection } from './sem-page-types';
import {
    SNIPPET_CREATE, SNIPPET_QUERY, SNIPPET_SYNC,
    SNIPPET_FIRESTORE_BEFORE, SNIPPET_FIRESTORE_AFTER
} from './sem-snippets';

/**
 * Entries of the showroom page /sem/showroom. Every section type and
 * every block type is shown in one or more versions, together with the
 * data that produces it. Add an entry here when a new type is added.
 */

export type ShowroomEntry = {
    group: string;
    /**
     * Section or block type, as written in the data.
     */
    type: string;
    variant: string;
    section: SemSection;
};

const CTAS = {
    primary: { label: 'Start the Quickstart', href: '/quickstart.html' },
    secondary: { label: 'View on GitHub', href: '/code/' }
};

let counter = 0;
function section(group: string, type: string, variant: string, data: Record<string, unknown>): ShowroomEntry {
    counter++;
    return { group, type, variant, section: { id: 'item' + counter, ...data } as SemSection };
}

/**
 * Shows one block inside a `blocks` section.
 */
function block(type: string, variant: string, data: SemBlock, aside?: SemBlock[]): ShowroomEntry {
    return section('Blocks', type, variant, {
        type: 'blocks',
        bg: 'dark',
        title: 'Block: **' + type + '**',
        blocks: [data],
        ...(aside ? { aside } : {})
    });
}

export const SHOWROOM_ENTRIES: ShowroomEntry[] = [
    // Heroes
    section('Heroes', 'hero-split', 'code tabs, install box, bullets', {
        type: 'hero-split',
        eyebrow: 'JavaScript Database',
        title: 'A **JavaScript Database** With Queries, Schemas and Sync',
        text: 'RxDB stores your data on the device, queries it reactively and syncs it with your backend.',
        bullets: ['Local queries', 'Reactive results', 'Sync with any backend'],
        install: true,
        ctas: { ...CTAS, note: 'Open-source core. No account, no API key.' },
        visual: { type: 'code-tabs', tabs: [{ label: 'Create', code: SNIPPET_CREATE }, { label: 'Query', code: SNIPPET_QUERY }, { label: 'Sync', code: SNIPPET_SYNC }] }
    }),
    section('Heroes', 'hero-split', 'notice, agent prompt, benchmark visual', {
        type: 'hero-split',
        eyebrow: 'Browser Database Performance',
        title: 'A **Fast Browser Database** Starts With the Storage',
        text: 'Swap the storage under the same API. Measured in milliseconds, lower is better.',
        notice: { title: 'Example notice.', text: 'Used for shutdown dates of a competitor, with a [link to the source](/).' },
        agentPrompt: {},
        ctas: CTAS,
        visual: { type: 'benchmark', chart: { title: 'Find 3000 documents by query', metric: 'find-by-query', storages: ['OPFS (Main-Thread)', 'IndexedDB', 'Dexie.js'], labels: ['OPFS (Premium)', 'IndexedDB (Premium)', 'Dexie.js storage'] } }
    }),
    section('Heroes', 'hero-split', 'replication diagram', {
        type: 'hero-split',
        iconUrl: '/files/icons/react.svg',
        eyebrow: 'Offline Sync',
        title: '**Offline Sync** Is Harder Than It Looks',
        text: 'Queued writes, retries, conflicts and multiple tabs. RxDB handles all of these.',
        ctas: CTAS,
        visual: { type: 'replication-diagram' }
    }),
    section('Heroes', 'hero-centered', 'comparison table visual', {
        type: 'hero-centered',
        eyebrow: 'Firestore Alternative',
        title: 'The **Firestore Alternative** That Runs on the Device',
        text: 'Keep the data in the app and sync it to Firestore or to your own backend.',
        ctas: CTAS,
        visual: { type: 'comparison', columns: ['Feature', 'Firestore', 'RxDB'], rows: [{ feature: 'Queries run on the device', values: ['partial', true] }, { feature: 'Self-hosted backend', values: [false, true] }, { feature: 'Billing per document read', values: ['Yes', 'No'] }] }
    }),
    section('Heroes', 'hero-centered', 'with blocks', {
        type: 'hero-centered',
        eyebrow: 'Local-First Database',
        title: 'The Local-First Database for **JavaScript** Apps',
        text: 'Install it from npm or let your coding agent set it up.',
        blocks: [{ type: 'agent-prompt' }, { type: 'github-stars' }]
    }),
    section('Heroes', 'hero-centered', 'text and buttons only', {
        type: 'hero-centered',
        eyebrow: 'Offline-First',
        title: 'Apps That Work **Without a Connection**',
        text: 'RxDB stores the data on the device and syncs it with your backend when the connection is back.',
        ctas: CTAS
    }),
    section('Heroes', 'hero-centered', 'bullets, agent prompt, code tabs', {
        type: 'hero-centered',
        eyebrow: 'SQLite Sync',
        title: '**SQLite Sync** With the Backend You Already Run',
        text: 'RxDB puts a replication layer on top of SQLite that pushes local writes, pulls remote changes and resolves conflicts.',
        bullets: ['SQLite on mobile, desktop and Node.js', 'Sync with any backend', 'Queries that update the UI on change'],
        agentPrompt: {},
        ctas: CTAS,
        visual: { type: 'code-tabs', tabs: [{ label: 'database.ts', code: SNIPPET_CREATE }, { label: 'todos.ts', code: SNIPPET_QUERY }] }
    }),
    section('Heroes', 'hero-centered', 'install box and benchmark race', {
        type: 'hero-centered',
        eyebrow: 'IndexedDB Performance',
        title: 'Fix **IndexedDB Performance** Without Rewriting Your Queries',
        text: 'Swap the storage under the same query API and measure the difference.',
        install: true,
        visual: { type: 'benchmark', chart: { title: 'Find 3000 documents by query', metric: 'find-by-query', storages: ['Dexie.js', 'IndexedDB', 'OPFS (Worker)'], labels: ['Dexie.js storage (free)', 'IndexedDB storage', 'OPFS storage'], highlight: 'fastest', race: true } }
    }),
    section('Heroes', 'hero-video', 'default video', {
        type: 'hero-video',
        eyebrow: 'Local-First Database',
        title: 'What Is a **Local-First Database**?',
        text: 'RxDB stores the data on the device and syncs it with your backend.',
        install: true,
        ctas: CTAS
    }),
    section('Heroes', 'hero-demo', 'offline sync demo', {
        type: 'hero-demo',
        eyebrow: 'Live Demo',
        title: 'Turn Off the Network and **Keep Writing**',
        text: 'This demo simulates two devices that each keep their data locally.',
        ctas: CTAS
    }),
    section('Heroes', 'hero-offer', 'lead-gen offer card', {
        type: 'hero-offer',
        eyebrow: 'Offline Sync Architecture',
        title: 'Plan Your **Offline Sync** Before You Build It',
        text: 'Talk it through with the team that builds RxDB.',
        stats: [{ value: 'Since 2016', label: 'building RxDB' }, { value: 'Apache 2.0', label: 'open-source core' }],
        offer: { title: 'Your app, your data model, your backend', items: ['Your use case', 'Storage choice', 'Replication with your backend'], cta: { label: 'Book a Call', href: '/meeting/' } }
    }),
    section('Heroes', 'blocks', 'hero: true with aside', {
        type: 'blocks',
        hero: true,
        eyebrow: 'Custom Hero',
        title: 'A Hero **Built From Blocks**',
        lead: 'Store data locally, query it reactively and sync it with any backend.',
        blocks: [{ type: 'bullets', items: ['Free and open source', 'Runs on every JavaScript runtime'] }, { type: 'install' }, { type: 'ctas', ...CTAS }],
        aside: [{ type: 'animation', name: 'ReplicationPushPull' }]
    }),

    // Bars and proof
    section('Proof', 'announcement', 'with link', { type: 'announcement', text: 'RxDB 17 is out with the WebMCP plugin and the Expo Filesystem storage.', href: '/releases/17.0.0.html', linkText: 'Read the release notes' }),
    section('Proof', 'proof-bar', 'default numbers', { type: 'proof-bar' }),
    section('Proof', 'trophy', 'github', { type: 'trophy', name: 'github' }),
    section('Proof', 'trophy', 'supabase', { type: 'trophy', name: 'supabase' }),
    section('Proof', 'proof-bar', 'custom numbers', { type: 'proof-bar', items: [{ value: '10 storages', label: 'one API' }, { value: '7 runtimes', label: 'same code' }, { value: 'Apache 2.0', label: 'open-source core' }] }),
    section('Proof', 'logo-wall', 'default', { type: 'logo-wall' }),
    section('Proof', 'testimonial', 'one large quote', { type: 'testimonial', label: 'Readwise' }),
    section('Proof', 'testimonials', 'grid of three', { type: 'testimonials', title: 'What **Teams** Say', labels: ['Venice.ai', 'SafeEx', 'myAgro'] }),

    // Content sections
    section('Content', 'features', '3 columns', { type: 'features', eyebrow: 'Why RxDB', title: 'Features in **3 Columns**', items: [{ title: 'Local Queries', text: 'Queries run on the device.' }, { title: 'Reactive Results', text: 'The UI updates when data changes.' }, { title: 'Sync', text: 'Replicate with any backend.', href: '/replication.html' }] }),
    section('Content', 'features', '2 columns, dark', { type: 'features', bg: 'dark', columns: 2, title: 'Features in **2 Columns**', items: [{ title: 'Offline by Default', text: 'All reads and writes go to the local database.' }, { title: 'Schema Migrations', text: 'Stored documents are migrated on the device.' }] }),
    section('Content', 'steps', 'with code', { type: 'steps', title: 'Offline Sync in **Three Steps**', steps: [{ title: 'Store data locally', text: 'Create a database.', code: 'await myDatabase.todos.insert(todo);' }, { title: 'Connect your backend', text: 'Pull and push handlers.', code: 'replicateRxCollection({\n    collection: myDatabase.todos,\n    replicationIdentifier: \'todos-sync\',\n    pull: { handler: pullHandler },\n    push: { handler: pushHandler }\n});' }, { title: 'Render from local data', text: 'Subscribe to a query.', code: 'myDatabase.todos.find().$.subscribe(\n    todos => renderList(todos)\n);' }], note: 'The full setup is in the [Quickstart](/quickstart.html).' }),
    section('Content', 'before-after', 'problem vs solution', { type: 'before-after', bg: 'dark', title: 'Before and **After**', before: { title: 'Hand-written sync', items: ['Writes made offline get lost', 'Each tab runs its own sync'] }, after: { title: 'RxDB Sync Engine', items: ['Writes are stored locally first', 'Leader election runs one sync per browser'] } }),
    section('Content', 'decision', 'pick X when', { type: 'decision', title: 'Which One to **Pick**', columns: [{ title: 'Pick Dexie.js when', items: ['The data never leaves the browser'] }, { title: 'Pick RxDB when', highlight: true, items: ['The data has to sync with your backend'] }] }),
    section('Content', 'comparison', 'table', { type: 'comparison', bg: 'dark', title: 'Comparison **Table**', columns: ['Feature', 'Dexie.js', 'RxDB'], rows: [{ feature: 'Schema validation', values: [false, true] }, { feature: 'Observable queries', values: ['liveQuery', 'RxJS observables'] }, { feature: 'Sync with own backend', values: ['partial', true] }] }),
    section('Content', 'mapping', 'API mapping', { type: 'mapping', title: 'Concept **Mapping**', head: ['Realm', 'RxDB'], rows: [['`Realm.open()`', 'RxDatabase'], ['`results.addListener()`', '`query.$.subscribe()`']] }),
    section('Content', 'code', 'one pane', { type: 'code', bg: 'dark', title: 'Code, **One Pane**', panes: [{ title: 'database.ts', code: SNIPPET_CREATE }] }),
    section('Content', 'code', 'two panes, before and after', { type: 'code', title: 'Code, **Two Panes**', panes: [{ label: 'Before: Firestore SDK', title: 'todos.ts', code: SNIPPET_FIRESTORE_BEFORE }, { label: 'After: RxDB', title: 'todos.ts', code: SNIPPET_FIRESTORE_AFTER, highlight: true }] }),
    section('Content', 'benchmark', 'bars', { type: 'benchmark', bg: 'dark', title: 'Benchmark **Bars**', charts: [{ title: 'Insert 500 documents', metric: 'insert-documents-500', storages: ['IndexedDB', 'Dexie.js'], labels: ['IndexedDB (Premium)', 'Dexie.js storage'] }, { title: 'Expo storages, find by query', metric: 'find-by-query', storages: ['Expo Fs (Async)', 'Expo Fs (Sync)', 'Expo SQLite'] }] }),
    section('Content', 'benchmark', 'race: true', { type: 'benchmark', title: 'Benchmark **Race**', charts: [{ title: 'Find 3000 documents by query', metric: 'find-by-query', storages: ['OPFS (Main-Thread)', 'IndexedDB', 'Dexie.js'], labels: ['OPFS (Premium)', 'IndexedDB (Premium)', 'Dexie.js storage'], race: true, source: { label: 'Methodology', href: '/rx-storage-performance.html' } }] }),
    section('Content', 'benchmark-full', 'all browser metrics', { type: 'benchmark-full', bg: 'dark', title: 'All **Browser** Metrics', dataset: 'browser', chartTitle: 'Browser Storages' }),
    section('Content', 'agent-prompt', 'as a section', { type: 'agent-prompt', title: 'Agent Prompt **Section**', agentPrompt: { prompt: 'Add RxDB to my app and make it work offline: https://rxdb.info/llms.txt' } }),
    section('Content', 'faq', 'details', { type: 'faq', bg: 'dark', title: '**FAQ**', items: [{ question: 'Is RxDB free?', answer: 'Yes. The core is open source. Some storages are part of [RxDB Premium](/premium/).' }, { question: 'Does RxDB work offline?', answer: 'Yes. RxDB is an [offline-first](/offline-first.html) database.' }] }),

    // Blocks
    block('heading', 'level 2 and 3', { type: 'heading', text: 'A **Heading** Block' }, [{ type: 'heading', text: 'A level 3 heading', level: 3 }]),
    block('text', 'lead, normal, small', { type: 'text', text: 'Lead text, the default size, with **bold**, `code` and a [link](/quickstart.html).' }, [{ type: 'text', text: 'Normal text.', size: 'normal' }, { type: 'text', text: 'Small text for notes.', size: 'small' }]),
    block('bullets', 'list', { type: 'bullets', items: ['Works offline', 'Syncs with any backend', 'Runs on every JavaScript runtime'] }),
    block('notice', 'shutdown notice', { type: 'notice', title: 'Atlas Device Sync was shut down.', text: 'MongoDB ended Atlas Device Sync in September 2025 ([MongoDB docs](https://www.mongodb.com/docs/atlas/device-sdks/)).' }),
    block('install', 'default and custom command', { type: 'install' }, [{ type: 'install', command: 'npx expo install rxdb rxjs expo-sqlite' }]),
    block('agent-prompt', 'default and custom', { type: 'agent-prompt' }, [{ type: 'agent-prompt', title: 'Migrate with your agent', prompt: 'Replace my localStorage code with RxDB: https://rxdb.info/llms.txt' }]),
    block('agent-setup', 'multi-line prompt', { type: 'agent-setup' }),
    block('ctas', 'two buttons with note', { type: 'ctas', ...CTAS, note: 'Free and open source.' }),
    block('two-step-cta', 'asks first, then links', { type: 'two-step-cta', label: 'Get Started', question: 'Where does your app run?', options: [{ label: 'Browser', href: '/quickstart.html' }, { label: 'React Native', href: '/react-native-database.html' }, { label: 'Node.js', href: '/nodejs-database.html' }] }),
    block('github-stars', 'default and custom label', { type: 'github-stars' }, [{ type: 'github-stars', label: 'Star RxDB' }]),
    block('stats', 'two numbers', { type: 'stats', items: [{ value: 'Since 2016', label: 'in production use' }, { value: 'Apache 2.0', label: 'open-source core' }] }),
    block('goal-router', 'four goals', { type: 'goal-router', options: [{ title: 'Quickstart', text: 'Build a todo app in the browser.', href: '/quickstart.html' }, { title: 'Sync my backend', text: 'HTTP, GraphQL, CouchDB and more.', href: '/replication.html' }, { title: 'Migrate from Realm', text: 'Step by step.', href: '/articles/realm-to-rxdb-migration.html' }, { title: 'Set up with my agent', text: 'Copy a setup prompt.', href: '#' }] }),
    block('storage-quiz', 'tabs per runtime', { type: 'storage-quiz' }),
    block('case-study', 'Venice.ai', { type: 'case-study', label: 'Venice.ai', result: 'Venice.ai keeps every conversation on the user\'s device and uses one RxDB data layer for its React web app and its React Native apps.', href: '/articles/case-studies/venice-ai.html' }),
    block('testimonial', 'one quote', { type: 'testimonial', label: 'SafeEx' }),
    block('testimonial-wall', 'all quotes', { type: 'testimonial-wall' }),
    block('logos', 'logo row', { type: 'logos', title: 'Used in production by' }),
    block('pricing', 'all plans', { type: 'pricing' }),
    block('pricing', 'selected plans with custom content', {
        type: 'pricing',
        tiers: [
            { id: 'free', description: 'Everything to build and ship an offline-first app.', features: ['RxDB core and replication', 'localStorage and Dexie.js storages'] },
            { id: 'pro', name: 'Premium', description: 'Faster storages for large datasets.', features: ['IndexedDB and OPFS storages', 'SQLite for mobile and Electron', 'Encryption and fulltext search'], cta: 'Get Premium' }
        ]
    }),
    block('not-for', 'honest anti-sell', { type: 'not-for', items: [{ title: 'Your data only lives on the server', text: 'A server database is simpler.' }, { title: 'You need SQL joins on the client', text: 'RxDB is a NoSQL document database.' }] }),
    block('features', 'grid in a block', { type: 'features', items: [{ title: 'Local Queries', text: 'No network round trip.' }, { title: 'Reactive Results', text: 'The UI follows the data.' }] }),
    block('faq', 'FAQ in a block', { type: 'faq', items: [{ question: 'Can I use RxDB with Firestore?', answer: 'Yes, with the [Firestore replication](/replication-firestore.html).' }] }),
    block('visual', 'code', { type: 'visual', visual: { type: 'code', title: 'query.ts', code: SNIPPET_QUERY } }, [{ type: 'visual', visual: { type: 'code-tabs', tabs: [{ label: 'Create', code: SNIPPET_CREATE }, { label: 'Sync', code: SNIPPET_SYNC }] } }]),
    block('visual', 'comparison and image', { type: 'visual', visual: { type: 'comparison', columns: ['Feature', 'Other', 'RxDB'], rows: [{ feature: 'Offline', values: ['partial', true] }] } }, [{ type: 'visual', visual: { type: 'image', src: '/files/logo/logo_text_white.svg', alt: 'RxDB logo' } }]),
    block('visual', 'replication diagram', { type: 'visual', visual: { type: 'replication-diagram' } }),
    block('code-diff', 'localStorage to RxDB', { type: 'code-diff', title: 'todos.ts', before: 'const raw = localStorage.getItem(\'todos\');\nconst todos = raw ? JSON.parse(raw) : [];\nrenderList(todos);', after: 'myDatabase.todos.find().$\n    .subscribe(todos => renderList(todos));' }),
    block('animation', 'ReactiveQuery', { type: 'animation', name: 'ReactiveQuery' }, [{ type: 'animation', name: 'OfflineQueue', caption: 'A custom caption' }]),
    block('animation', 'ConflictHandling and StorageSwap', { type: 'animation', name: 'ConflictHandling' }, [{ type: 'animation', name: 'StorageSwap' }]),
    block('video', 'default video', { type: 'video' }),
    block('demo', 'offline sync demo', { type: 'demo' }),
    block('sync-simulation', 'animated', { type: 'sync-simulation' }),
    block('benchmark-live', 'runs in the browser', { type: 'benchmark-live' }),
    block('latency-compare', 'local write vs server round trip', { type: 'latency-compare' }),
    block('offline-toggle', 'go offline, add, reload', { type: 'offline-toggle' }),
    block('request-counter', 'random clicks without end', { type: 'request-counter' }),
    block('cost-calculator', 'Firestore read pricing', { type: 'cost-calculator' }),
    block('data-flow-pipeline', 'default stages', { type: 'data-flow-pipeline' }),
    block('compat-grid', 'default groups', { type: 'compat-grid' }),
    block('metric-story-cards', 'two customers', {
        type: 'metric-story-cards',
        items: [
            { metric: '3M+', text: 'active users on one shared RxDB data layer for web and mobile.', label: 'Venice.ai', href: '/articles/case-studies/venice-ai.html' },
            { metric: '10,000s', text: 'of documents per user, offline on every platform.', label: 'Readwise', source: { href: 'https://readwise.io/', text: 'from their review' } }
        ]
    }),
    block('inline-proof', 'claim with quote excerpt', {
        type: 'inline-proof',
        title: 'Fast with **large datasets**',
        text: 'Queries run on the device, so the speed does not depend on the network.',
        label: 'Readwise',
        excerpt: 'RxDB was the only cross-platform, offline-first solution with good enough performance to meet our needs.'
    }),
    block('security-trust', 'default facts', { type: 'security-trust' }),
    block('book-a-call', 'request form in a modal', { type: 'book-a-call' }),
    block('migrate-from', 'default tools', { type: 'migrate-from' }),

    // Footer
    section('Footer', 'final-cta', 'style: dark (default)', { type: 'final-cta', style: 'dark', title: 'Footer **dark**', text: 'The default style.', install: true, agentPrompt: {}, ...CTAS }),
    section('Footer', 'final-cta', 'style: card', { type: 'final-cta', style: 'card', title: 'Footer **card**', text: 'A bordered card.', ...CTAS }),
    section('Footer', 'final-cta', 'style: split', { type: 'final-cta', style: 'split', title: 'Footer **split**', text: 'Title left, actions right.', agentPrompt: {}, ...CTAS }),
    section('Footer', 'final-cta', 'style: minimal', { type: 'final-cta', style: 'minimal', title: 'Footer minimal', text: 'Buttons as text links.', ...CTAS }),
    section('Footer', 'final-cta', 'style: gradient', { type: 'final-cta', style: 'gradient', title: 'Footer gradient', text: 'The old full-width gradient.', ...CTAS }),
    section('Footer', 'final-cta', 'with blocks', { type: 'final-cta', title: 'Footer **With Blocks**', blocks: [{ type: 'two-step-cta', label: 'Get Started', question: 'Where does your app run?', options: [{ label: 'Browser', href: '/quickstart.html' }, { label: 'React Native', href: '/react-native-database.html' }] }, { type: 'github-stars' }] }),
];
