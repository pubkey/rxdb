import {
    SemLayout, SplitHero, InstallCommand, CtaRow, ProofBar, LogoWall,
    SemSection, FeatureGrid, BenchmarkBars, Testimonial, FinalCta,
    StickyMobileCta, SemResponsiveStyles
} from '../../../components/sem/sem-sections';
import { SemCode } from '../../../components/sem/sem-code';
import { SNIPPET_CREATE, SNIPPET_QUERY, SNIPPET_SYNC } from '../../../components/sem/sem-snippets';
import {
    PERFORMANCE_BROWSER_DEXIE,
    PERFORMANCE_BROWSER_INDEXEDDB
} from '../../../components/performance-data';

/**
 * Template 1: Code-First Click-Through.
 * For generic and brand keywords like "javascript database" or
 * "indexeddb database". The code is the hero visual, the only
 * conversion goal is the Quickstart, GitHub is the no-signup
 * secondary path. Navigation is removed.
 */
export default function Page() {
    const primary = { label: 'Start the Quickstart', href: '/quickstart.html', trackingId: 'sem_t1_quickstart' };
    return <SemLayout
        focused
        headerCta={{ label: 'Quickstart', href: '/quickstart.html' }}
        metaTitle="RxDB - JavaScript Database on Top of IndexedDB"
        metaDescription="RxDB is a NoSQL database for JavaScript that stores data in IndexedDB. Reactive queries, JSON schemas and sync to any backend."
    >
        <SemResponsiveStyles />
        <SplitHero
            eyebrow="JavaScript Database"
            title={<>A <b>JavaScript Database</b> With Queries, Schemas and Sync</>}
            text={<>RxDB stores your data on the device and adds what IndexedDB is missing: a NoSQL query API, JSON schemas, query results that update themselves and replication to your own backend.</>}
            below={<>
                <div style={{ marginBottom: 20 }}><InstallCommand /></div>
                <CtaRow
                    primary={primary}
                    secondary={{ label: 'View on GitHub', href: '/code/', trackingId: 'sem_t1_github' }}
                    note="Open-source core. No account, no API key."
                />
            </>}
            visual={<SemCode
                code=""
                tabs={[
                    { label: 'Create', code: SNIPPET_CREATE },
                    { label: 'Query', code: SNIPPET_QUERY },
                    { label: 'Sync', code: SNIPPET_SYNC },
                ]}
            />}
            visualWidth={520}
        />
        <ProofBar />
        <LogoWall />

        <SemSection
            eyebrow="Why RxDB"
            title={<>What You Get on Top of <b>IndexedDB</b></>}
            lead="Raw IndexedDB gives you a key-value store with transactions and cursors. RxDB turns it into a database you can build a product on."
        >
            <FeatureGrid items={[
                { title: 'Local Queries', text: 'Queries run on the device with MongoDB-style (Mango) selectors. No network round trip, also when the user is offline.' },
                { title: 'Reactive Results', text: 'Subscribe to a query with .$ and the UI updates when data changes, in every open browser tab.' },
                { title: 'Sync With Any Backend', text: 'Replicate over HTTP, WebSocket or GraphQL to your own server, or use the plugins for CouchDB, Firestore and Supabase.' },
                { title: 'JSON Schema', text: 'Every collection has a schema with validation and data migrations, so stored data keeps its shape across app versions.' },
                { title: 'Encryption and Compression', text: 'Encrypt sensitive fields and compress documents with plugins, without changing your queries.' },
                { title: 'Swap the Storage', text: 'Start with localStorage, move to IndexedDB, OPFS or SQLite later. Switching storages is a configuration change, not a rewrite.' },
            ]} />
        </SemSection>

        <SemSection bg="dark"
            eyebrow="Performance"
            title={<>Measured, Not Claimed</>}
            lead="Time in milliseconds for two common operations in the browser. You can reproduce all performance tests in the RxDB repository."
        >
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 20 }}>
                <BenchmarkBars
                    title="Insert 500 documents"
                    rows={[
                        { name: 'IndexedDB (Premium)', value: PERFORMANCE_BROWSER_INDEXEDDB['insert-documents-500'], highlight: true },
                        { name: 'Dexie.js storage', value: PERFORMANCE_BROWSER_DEXIE['insert-documents-500'] },
                    ]}
                />
                <BenchmarkBars
                    title="Find 3000 documents by query"
                    rows={[
                        { name: 'IndexedDB (Premium)', value: PERFORMANCE_BROWSER_INDEXEDDB['find-by-query'], highlight: true },
                        { name: 'Dexie.js storage', value: PERFORMANCE_BROWSER_DEXIE['find-by-query'] },
                    ]}
                    source={{ href: '/rx-storage-performance.html', label: 'See all storage benchmarks' }}
                />
            </div>
        </SemSection>

        <SemSection>
            <Testimonial label="Readwise" />
        </SemSection>

        <FinalCta
            title="Store Your First Document in 5 Minutes"
            text="The Quickstart runs in the browser without a server."
            install
            primary={primary}
        />
        <StickyMobileCta cta={primary} />
    </SemLayout>;
}
