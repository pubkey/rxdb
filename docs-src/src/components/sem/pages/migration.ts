import type { SemPageData } from '../sem-page-types';

const REALM_QUERY = `// Realm (before)
const results = realm.objects(Todo)
  .filtered('done == false SORT(dueAt DESC)');
results.addListener(collection => {
  renderList(Array.from(collection));
});`;

const RXDB_QUERY = `// RxDB (after)
myDatabase.todos.find({
  selector: { done: false },
  sort: [{ dueAt: 'desc' }]
}).$.subscribe(todos => {
  renderList(todos);
});`;

/**
 * Migration.
 * For "migrate from X" keywords and competitors that were shut down.
 */
export const SEM_PAGE_MIGRATION: SemPageData = {
    id: 'migration',
    metaTitle: 'Realm Migration Guide - Replace Atlas Device Sync',
    metaDescription: 'Learn how to migrate a Realm app to RxDB. Map schemas and queries, move existing data and replace Atlas Device Sync with replication to any backend.',
    sections: [
        {
            id: 'hero',
            type: 'hero-split',
            eyebrow: 'Realm Migration',
            title: 'Migrate From **Realm** Before Your Sync Stops Working',
            text: 'Realm and RxDB follow the same local-first model, so the concepts map one to one. Keep your app offline-capable and replace Atlas Device Sync with replication to a backend you control.',
            notice: {
                title: 'Atlas Device Sync was shut down.',
                text: 'MongoDB deprecated the Atlas Device SDKs in September 2024 and ended Atlas Device Sync in September 2025 ([MongoDB docs](https://www.mongodb.com/docs/atlas/device-sdks/)).'
            },
            ctas: {
                primary: { label: 'Open the Migration Guide', href: '/articles/realm-to-rxdb-migration.html' },
                secondary: { label: 'Book Migration Help', href: '/consulting/' }
            },
            visual: {
                type: 'code-tabs',
                tabs: [
                    { label: 'Realm', code: REALM_QUERY },
                    { label: 'RxDB', code: RXDB_QUERY },
                ]
            }
        },
        { id: 'proof', type: 'proof-bar' },
        {
            id: 'mapping',
            type: 'mapping',
            eyebrow: 'Concept Mapping',
            title: 'Every Realm Concept Has an **RxDB** Counterpart',
            lead: 'The migration is mechanical. Most of the work is renaming calls and translating query strings into selectors.',
            head: ['Realm', 'RxDB'],
            rows: [
                ['`Realm.open()`', 'RxDatabase'],
                ['Object class with `static schema`', 'RxCollection with a JSON schema'],
                ['`.filtered(\'done == false\')`', '`find({ selector: { done: false } })`'],
                ['`results.addListener()`', '`query.$.subscribe()`'],
                ['`realm.write(() => ...)`', '`insert()`, `incrementalPatch()`, `remove()`'],
                ['`schemaVersion` + `onMigration`', 'Schema `version` + migration strategies'],
                ['Atlas Device Sync', 'Replication over HTTP, GraphQL, CouchDB, Firestore, Supabase and more'],
            ]
        },
        { id: 'trophy-github', type: 'trophy', name: 'github' },
        {
            id: 'steps',
            type: 'steps',
            bg: 'dark',
            eyebrow: 'Migration Steps',
            title: 'From Realm to RxDB in **Four Steps**',
            steps: [
                { title: 'Pick a storage', text: 'SQLite on React Native, IndexedDB or localStorage in the browser. Same application code on all of them.' },
                { title: 'Translate the schemas', text: 'Each Realm object class becomes a JSON schema. Embedded objects become nested objects.' },
                { title: 'Move the existing data', text: 'Read all objects from Realm once and write them with `bulkInsert()` on the first start of the new app version.' },
                { title: 'Replace the sync', text: 'Point the replication at your own backend. Pull and push handlers replace the Device Sync subscriptions.' },
            ],
            note: 'Each step with full code is in the [Realm to RxDB migration guide](/articles/realm-to-rxdb-migration.html).'
        },
        { id: 'trophy-discord', type: 'trophy', name: 'discord' },
        {
            id: 'faq',
            type: 'faq',
            eyebrow: 'FAQ',
            title: 'Realm Migration Questions',
            items: [
                { question: 'Can I migrate a Realm app step by step?', answer: 'Yes. Move one collection at a time and keep Realm for the rest until the last collection is moved. The [migration guide](/articles/realm-to-rxdb-migration.html) covers a staged rollout.' },
                { question: 'Does RxDB work with React Native like Realm?', answer: 'Yes. [RxDB on React Native](/react-native-database.html) uses the SQLite storage and works with Expo.' },
                { question: 'Which backend replaces Atlas Device Sync?', answer: 'Any backend you control. RxDB has [replication plugins](/replication.html) for HTTP, GraphQL, CouchDB, Firestore, Supabase and others. With the [MongoDB replication](/replication-mongodb.html) you can keep MongoDB as the server database.' },
            ]
        },
        {
            id: 'final',
            type: 'final-cta',
            title: 'Move Off Realm With a Working Sync',
            primary: { label: 'Open the Migration Guide', href: '/articles/realm-to-rxdb-migration.html' },
            secondary: { label: 'Book Migration Help', href: '/consulting/' }
        }
    ]
};
