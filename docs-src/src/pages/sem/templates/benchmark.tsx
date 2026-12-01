import {
    SemLayout, SplitHero, CtaRow, SemSection, BenchmarkBars, FeatureGrid,
    SemFaq, FinalCta, StickyMobileCta, SemResponsiveStyles, ProofBar
} from '../../../components/sem/sem-sections';
import { PerformanceChart } from '../../../components/performance-chart';
import {
    PERFORMANCE_DATA_BROWSER,
    PERFORMANCE_METRICS,
    PERFORMANCE_BROWSER_DEXIE,
    PERFORMANCE_BROWSER_INDEXEDDB,
    PERFORMANCE_OPFS_WORKER,
    PERFORMANCE_OPFS_MAIN_THREAD
} from '../../../components/performance-data';

/**
 * Template 10: Benchmark-Led.
 * For performance keywords like "fastest browser database",
 * "indexeddb performance" or "indexeddb slow". The data is the
 * hero. Every number links to the methodology so it can be verified.
 */
export default function Page() {
    const primary = { label: 'See All Benchmarks', href: '/rx-storage-performance.html', trackingId: 'sem_t10_benchmarks' };
    const metric = 'find-by-query' as const;
    return <SemLayout
        focused
        headerCta={{ label: 'Quickstart', href: '/quickstart.html' }}
        metaTitle="Fastest Browser Database Storage - RxDB Benchmarks"
        metaDescription="Compare browser database storages by measured time: IndexedDB, OPFS, Dexie.js and memory. Reproducible RxDB benchmarks with methodology."
    >
        <SemResponsiveStyles />
        <SplitHero
            eyebrow="Browser Database Performance"
            title={<>A <b>Fast Browser Database</b> Starts With the Storage</>}
            text={<>IndexedDB is slow for many small operations. RxDB lets you swap the storage under the same API, so you can move to OPFS or an optimized IndexedDB layer without rewriting queries. Measured in milliseconds, lower is better.</>}
            below={<CtaRow
                primary={primary}
                secondary={{ label: 'Quickstart', href: '/quickstart.html', trackingId: 'sem_t10_quickstart' }}
                note="You can reproduce all performance tests in the RxDB repository."
            />}
            visual={<BenchmarkBars
                title="Find 3000 documents by query"
                rows={[
                    { name: 'OPFS (Main-Thread)', value: PERFORMANCE_OPFS_MAIN_THREAD[metric], highlight: true },
                    { name: 'OPFS (Worker)', value: PERFORMANCE_OPFS_WORKER[metric] },
                    { name: 'IndexedDB (Premium)', value: PERFORMANCE_BROWSER_INDEXEDDB[metric] },
                    { name: 'Dexie.js storage', value: PERFORMANCE_BROWSER_DEXIE[metric] },
                ]}
                source={{ href: '/rx-storage-performance.html', label: 'Methodology and raw data' }}
            />}
        />
        <ProofBar items={[
            { value: `${PERFORMANCE_BROWSER_DEXIE['insert-documents-500']} ms`, label: 'insert 500 docs, Dexie.js storage' },
            { value: `${PERFORMANCE_BROWSER_INDEXEDDB['insert-documents-500']} ms`, label: 'insert 500 docs, IndexedDB Premium' },
            { value: `${PERFORMANCE_OPFS_MAIN_THREAD['insert-documents-500']} ms`, label: 'insert 500 docs, OPFS' },
            { value: '1 line', label: 'to switch the storage' },
        ]} />

        <SemSection eyebrow="All Metrics" title={<>Browser <b>Storages</b> Compared</>}
            lead="Eight operations that an app runs at startup and while the user works. Hover the bars for the exact values."
        >
            <PerformanceChart title="Browser Storages" data={PERFORMANCE_DATA_BROWSER} metrics={PERFORMANCE_METRICS} />
        </SemSection>

        <SemSection bg="dark" eyebrow="Why It Is Faster" title="Where the Time Goes">
            <FeatureGrid items={[
                { title: 'Fewer transactions', text: 'Bulk writes and reads are batched into one IndexedDB transaction instead of one per document.' },
                { title: 'Off the main thread', text: 'The OPFS storage can run in a Worker, so long queries do not block rendering.' },
                { title: 'Query planner', text: 'RxDB picks the best index for a query and only reads the matching key range.' },
            ]} />
        </SemSection>

        <SemSection eyebrow="FAQ" title="Browser Database Performance Questions">
            <SemFaq items={[
                { question: 'Which is the fastest storage for browser apps?', answer: <p>In the RxDB benchmarks the <a href="/rx-storage-opfs.html">OPFS storage</a> is the fastest persistent storage for most operations. Running it in a Worker keeps long queries off the main thread. The memory storage is faster but does not persist data.</p> },
                { question: 'Can I change the storage later?', answer: <p>Yes. The storage is one option of <code>createRxDatabase()</code>. Switching storages is a configuration change, not a rewrite.</p> },
                { question: 'Are the fast storages free?', answer: <p>No. The OPFS and IndexedDB storages are part of <a href="/premium/">RxDB Premium</a>. The free core has the localStorage, Dexie.js and memory storages.</p> },
            ]} />
        </SemSection>

        <FinalCta
            title="Measure It in Your Own App"
            text="Start with a free storage and switch when you need the speed."
            install
            primary={{ label: 'Start the Quickstart', href: '/quickstart.html', trackingId: 'sem_t10_quickstart_bottom' }}
        />
        <StickyMobileCta cta={primary} />
    </SemLayout>;
}
