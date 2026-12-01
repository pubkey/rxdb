import {
    SemLayout, CenteredHero, CtaRow, ProofBar, SemSection, SemComparison,
    BeforeAfter, FeatureGrid, SemFaq, FinalCta, StickyMobileCta,
    SemResponsiveStyles, semStyles
} from '../../../components/sem/sem-sections';
import { SemCode } from '../../../components/sem/sem-code';
import { SNIPPET_FIRESTORE_AFTER, SNIPPET_FIRESTORE_BEFORE } from '../../../components/sem/sem-snippets';

/**
 * Template 2: Alternative / Comparison.
 * For competitor keywords like "firestore alternative" or
 * "firestore offline". Leads with the verdict and the comparison
 * table, credits the competitor, shows the migration path in code
 * and says when the competitor is still the better choice.
 */
export default function Page() {
    const primary = { label: 'Migrate Your First Collection', href: '/replication-firestore.html', trackingId: 'sem_t2_migrate' };
    return <SemLayout
        focused
        headerCta={{ label: 'Quickstart', href: '/quickstart.html' }}
        metaTitle="RxDB - The Local-First Firestore Alternative"
        metaDescription="Compare Firestore with RxDB. Keep Firestore as the backend or replace it, with local queries, offline start and no per-read billing on the client."
    >
        <SemResponsiveStyles />
        <CenteredHero
            eyebrow="Firestore Alternative"
            title={<>The <b>Firestore Alternative</b> That Runs on the Device</>}
            text={<>Firestore is a solid cloud database. But every query goes to Google Cloud, offline mode is a cache and every read is billed. RxDB keeps the data in the app and syncs it to Firestore or to your own backend.</>}
            below={<CtaRow centered
                primary={primary}
                secondary={{ label: 'Read the Comparison', href: '/articles/firestore-alternative.html', trackingId: 'sem_t2_article' }}
            />}
            visual={<div style={{ maxWidth: 860, margin: '0 auto' }}>
                <SemComparison
                    columns={['Feature', 'Firestore', 'RxDB']}
                    rows={[
                        { feature: 'Queries run on the device', values: ['partial', true] },
                        { feature: 'App starts and writes while offline', values: ['partial', true] },
                        { feature: 'Reactive queries', values: [true, true] },
                        { feature: 'Self-hosted backend', values: [false, true] },
                        { feature: 'Sync with Firestore', values: [true, true] },
                        { feature: 'Custom conflict handling', values: [false, true] },
                        { feature: 'Billing per document read', values: ['Yes', 'No'] },
                        { feature: 'Open-source', values: ['SDK only', 'Core (Apache 2.0)'] },
                    ]}
                />
            </div>}
        />
        <ProofBar />

        <SemSection
            eyebrow="Honest Comparison"
            title={<>What Firestore Does Well and Where It <b>Falls Short</b></>}
        >
            <BeforeAfter
                before={{
                    title: 'Firestore',
                    items: [
                        'Managed by Google, no server to operate',
                        'Every query result is billed per document read',
                        'Offline mode is a cache in front of the cloud',
                        'Conflicts are resolved with last-write-wins',
                        'Data lives in Google Cloud only',
                    ]
                }}
                after={{
                    title: 'RxDB',
                    items: [
                        'The local database is the source of truth',
                        'Local reads cost nothing, only changes are synced',
                        'The app starts and writes without a connection',
                        'You define the conflict handler per collection',
                        'Sync to Firestore, CouchDB, Supabase or your own API',
                    ]
                }}
            />
        </SemSection>

        <SemSection bg="dark"
            eyebrow="Migration"
            title={<>Keep Firestore, Move the Reads to the <b>Client</b></>}
            lead="You do not have to replace your backend. The Firestore replication plugin syncs an RxDB collection with a Firestore collection, so the UI reads local data and Firestore stays the server."
        >
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 20 }}>
                <div>
                    <div style={{ ...semStyles.eyebrow, color: '#9aa0b4' }}>Before: Firestore SDK</div>
                    <SemCode code={SNIPPET_FIRESTORE_BEFORE} title="todos.ts" />
                </div>
                <div>
                    <div style={semStyles.eyebrow}>After: RxDB with Firestore sync</div>
                    <SemCode code={SNIPPET_FIRESTORE_AFTER} title="todos.ts" />
                </div>
            </div>
        </SemSection>

        <SemSection
            eyebrow="Fair Play"
            title="When Firestore Still Makes Sense"
        >
            <FeatureGrid items={[
                { title: 'Server-only data', text: 'When the data is never needed on the device and every user always has a connection, a cloud database is simpler.' },
                { title: 'No sync logic wanted', text: 'When you want zero backend code and accept last-write-wins, Firestore with its security rules is less work.' },
                { title: 'Large shared datasets', text: 'When each client only touches a tiny slice of a huge dataset, replicating to the device adds no value.' },
            ]} />
        </SemSection>

        <SemSection bg="dark" eyebrow="FAQ" title="Firestore Alternative Questions">
            <SemFaq items={[
                { question: 'Can I use RxDB together with Firestore?', answer: <p>Yes. The <a href="/replication-firestore.html">Firestore replication plugin</a> syncs RxDB collections with Firestore collections, so you can migrate one collection at a time.</p> },
                { question: 'Is RxDB free?', answer: <p>Yes. The core of <a href="/">RxDB</a> is open source under the Apache 2.0 license. Some faster storages and plugins are part of <a href="/premium/">RxDB Premium</a>.</p> },
                { question: 'Does RxDB work offline from the first app start?', answer: <p>Yes. RxDB is an <a href="/offline-first.html">offline-first</a> database. The app can start, read and write without ever having been online.</p> },
            ]} />
        </SemSection>

        <FinalCta
            title="Sync Your First Firestore Collection"
            text="The Firestore plugin is part of the open-source core."
            primary={primary}
            secondary={{ label: 'Quickstart', href: '/quickstart.html', trackingId: 'sem_t2_quickstart' }}
        />
        <StickyMobileCta cta={primary} />
    </SemLayout>;
}
