import type { SemPageData } from '../sem-page-types';
import { SNIPPET_REACT_HOOK, SNIPPET_REACT_NATIVE, SNIPPET_SYNC } from '../sem-snippets';

const EXPO_STORAGES = ['Expo Fs (Async)', 'Expo Fs (Sync)', 'Expo SQLite'];

/**
 * Use-Case / Framework.
 * For runtime keywords like "react native database".
 */
export const SEM_PAGE_USE_CASE: SemPageData = {
    id: 'use_case',
    metaTitle: 'React Native Database With Offline Sync',
    metaDescription: 'RxDB is a local database for React Native and Expo. Store data in SQLite, render it with live queries and sync it to any backend.',
    sections: [
        {
            id: 'hero',
            type: 'hero-split',
            iconUrl: '/files/icons/react.svg',
            eyebrow: 'React Native and Expo',
            title: 'The **React Native Database** for Offline Apps',
            text: 'RxDB stores data in SQLite on the phone, gives you hooks that re-render on every change and syncs with your backend when the connection is back.',
            bullets: [
                'SQLite storage for Expo and bare React Native',
                'Live queries with React hooks',
                'Sync with any backend',
            ],
            install: 'npx expo install rxdb rxjs expo-sqlite',
            ctas: {
                primary: { label: 'Start With React Native', href: '/react-native-database.html' },
                secondary: { label: 'Example App', href: 'https://github.com/pubkey/rxdb/tree/master/examples/react-native' }
            },
            visual: {
                type: 'code-tabs',
                tabs: [
                    { label: 'database.ts', code: SNIPPET_REACT_NATIVE },
                    { label: 'TodoList.tsx', code: SNIPPET_REACT_HOOK },
                    { label: 'sync.ts', code: SNIPPET_SYNC },
                ]
            }
        },
        { id: 'proof', type: 'proof-bar' },
        {
            id: 'features',
            type: 'features',
            eyebrow: 'Built for Mobile',
            title: 'What a **Mobile Database** Has to Handle',
            lead: 'Phones lose the connection in elevators, trains and basements. The app has to keep working, and the data has to arrive at the server later.',
            columns: 2,
            items: [
                { title: 'Offline by Default', text: 'All reads and writes go to the local SQLite database. The network is only used to sync.' },
                { title: 'Live UI', text: '`useLiveRxQuery` re-renders the component when a document changes, also when the change came from the server.' },
                { title: 'Resumable Sync', text: 'The replication uses checkpoints. When the app is killed in the middle of a sync, it continues where it stopped.' },
                { title: 'Schema Migrations', text: 'Ship a new app version with a changed schema. Stored documents are migrated on the device.' },
            ]
        },
        { id: 'trophy-github', type: 'trophy', name: 'github' },
        {
            id: 'performance',
            type: 'benchmark',
            bg: 'dark',
            eyebrow: 'Storage Performance',
            title: 'Expo Storages Compared',
            lead: 'RxDB has more than one storage for Expo. Pick the one that fits your write and query pattern. Times in milliseconds, measured on the same device.',
            charts: [
                { title: 'Insert 500 documents', metric: 'insert-documents-500', storages: EXPO_STORAGES },
                {
                    title: 'Find 3000 documents by query',
                    metric: 'find-by-query',
                    storages: EXPO_STORAGES,
                    source: { label: 'Benchmark methodology', href: '/rx-storage-performance.html' }
                },
            ]
        },
        {
            id: 'customers',
            type: 'testimonials',
            eyebrow: 'In Production',
            title: 'Teams Shipping RxDB on **Mobile**',
            labels: ['Venice.ai', 'SafeEx', 'myAgro']
        },
        { id: 'trophy-discord', type: 'trophy', name: 'discord' },
        {
            id: 'faq',
            type: 'faq',
            bg: 'dark',
            eyebrow: 'FAQ',
            title: 'React Native Database Questions',
            items: [
                { question: 'Does RxDB work with Expo?', answer: 'Yes. RxDB runs on Expo with the [SQLite storage](/rx-storage-sqlite.html) and `expo-sqlite`. No native module besides that is needed.' },
                { question: 'Is the SQLite storage free?', answer: 'There is a free trial version of the [SQLite storage](/rx-storage-sqlite.html) for development. The production version is part of [RxDB Premium](/premium/).' },
                { question: 'Can I share code between React Native and the web?', answer: 'Yes. The schema, queries and replication code are the same. Only the storage changes, for example to IndexedDB in the browser.' },
            ]
        },
        {
            id: 'final',
            type: 'final-cta',
            title: 'Ship an Offline React Native App',
            primary: { label: 'Start With React Native', href: '/react-native-database.html' },
            secondary: { label: 'View on GitHub', href: '/code/' }
        }
    ]
};
