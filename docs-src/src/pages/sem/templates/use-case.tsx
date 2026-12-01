import {
    SemLayout, SplitHero, CtaRow, InstallCommand, ProofBar, SemSection,
    FeatureGrid, TestimonialGrid, BenchmarkBars, SemFaq, FinalCta,
    StickyMobileCta, SemResponsiveStyles
} from '../../../components/sem/sem-sections';
import { SemCode } from '../../../components/sem/sem-code';
import { PERFORMANCE_DATA_EXPO } from '../../../components/performance-data';
import { SNIPPET_REACT_HOOK, SNIPPET_REACT_NATIVE, SNIPPET_SYNC } from '../../../components/sem/sem-snippets';

/**
 * Template 4: Use-Case / Framework.
 * For keywords that name a runtime or framework, like
 * "react native database" or "expo offline database".
 * The page speaks only about that runtime: its storage,
 * its hooks, its customers.
 */
export default function Page() {
    const primary = { label: 'Start With React Native', href: '/react-native-database.html', trackingId: 'sem_t4_rn_guide' };
    return <SemLayout
        focused
        headerCta={{ label: 'React Native Guide', href: '/react-native-database.html' }}
        metaTitle="React Native Database With Offline Sync - RxDB"
        metaDescription="RxDB is a local database for React Native and Expo. Store data in SQLite, render it with live queries and sync it to any backend."
    >
        <SemResponsiveStyles />
        <SplitHero
            iconUrl="/files/icons/react.svg"
            eyebrow="React Native and Expo"
            title={<>The <b>React Native Database</b> for Offline Apps</>}
            text={<>RxDB stores data in SQLite on the phone, gives you hooks that re-render on every change and syncs with your backend when the connection is back.</>}
            bullets={[
                <>SQLite storage for Expo and bare React Native</>,
                <>Live queries with React hooks</>,
                <>Sync with any backend</>,
            ]}
            below={<>
                <div style={{ marginBottom: 20 }}><InstallCommand command="npx expo install rxdb rxjs expo-sqlite" /></div>
                <CtaRow
                    primary={primary}
                    secondary={{ label: 'Example App', href: 'https://github.com/pubkey/rxdb/tree/master/examples/react-native', trackingId: 'sem_t4_example' }}
                />
            </>}
            visual={<SemCode code="" tabs={[
                { label: 'database.ts', code: SNIPPET_REACT_NATIVE },
                { label: 'TodoList.tsx', code: SNIPPET_REACT_HOOK },
                { label: 'sync.ts', code: SNIPPET_SYNC },
            ]} />}
            visualWidth={520}
        />
        <ProofBar />

        <SemSection
            eyebrow="Built for Mobile"
            title={<>What a <b>Mobile Database</b> Has to Handle</>}
            lead="Phones lose the connection in elevators, trains and basements. The app has to keep working, and the data has to arrive at the server later."
        >
            <FeatureGrid items={[
                { title: 'Offline by Default', text: 'All reads and writes go to the local SQLite database. The network is only used to sync.' },
                { title: 'Live UI', text: 'useLiveRxQuery re-renders the component when a document changes, also when the change came from the server.' },
                { title: 'Resumable Sync', text: 'The replication uses checkpoints. When the app is killed in the middle of a sync, it continues where it stopped.' },
                { title: 'Schema Migrations', text: 'Ship a new app version with a changed schema. Stored documents are migrated on the device.' },
            ]} columns={2} />
        </SemSection>

        <SemSection bg="dark"
            eyebrow="Storage Performance"
            title="Expo Storages Compared"
            lead="RxDB has more than one storage for Expo. Pick the one that fits your write and query pattern. Times in milliseconds, measured on the same device."
        >
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 20 }}>
                {(['insert-documents-500', 'find-by-query'] as const).map(metric => {
                    const best = Math.min(...PERFORMANCE_DATA_EXPO.map(m => m[metric]));
                    return <BenchmarkBars
                        key={metric}
                        title={metric === 'find-by-query' ? 'Find 3000 documents by query' : 'Insert 500 documents'}
                        rows={PERFORMANCE_DATA_EXPO.map(m => ({ name: m.name, value: m[metric], highlight: m[metric] === best }))}
                        source={metric === 'find-by-query' ? { href: '/rx-storage-performance.html', label: 'Benchmark methodology' } : undefined}
                    />;
                })}
            </div>
        </SemSection>

        <SemSection eyebrow="In Production" title={<>Teams Shipping RxDB on <b>Mobile</b></>}>
            <TestimonialGrid labels={['Venice.ai', 'SafeEx', 'myAgro']} />
        </SemSection>

        <SemSection bg="dark" eyebrow="FAQ" title="React Native Database Questions">
            <SemFaq items={[
                { question: 'Does RxDB work with Expo?', answer: <p>Yes. RxDB runs on Expo with the <a href="/rx-storage-sqlite.html">SQLite storage</a> and <code>expo-sqlite</code>. No native module besides that is needed.</p> },
                { question: 'Is the SQLite storage free?', answer: <p>There is a free trial version of the <a href="/rx-storage-sqlite.html">SQLite storage</a> for development. The production version is part of <a href="/premium/">RxDB Premium</a>.</p> },
                { question: 'Can I share code between React Native and the web?', answer: <p>Yes. The schema, queries and replication code are the same. Only the storage changes, for example to IndexedDB in the browser.</p> },
            ]} />
        </SemSection>

        <FinalCta
            title="Ship an Offline React Native App"
            primary={primary}
            secondary={{ label: 'View on GitHub', href: '/code/', trackingId: 'sem_t4_github' }}
        />
        <StickyMobileCta cta={primary} />
    </SemLayout>;
}
