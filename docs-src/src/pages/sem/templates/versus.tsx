import {
    SemLayout, CenteredHero, CtaRow, SemSection, DecisionColumns,
    SemComparison, SemFaq, FinalCta, StickyMobileCta, SemResponsiveStyles,
    ProofBar, semStyles
} from '../../../components/sem/sem-sections';
import { SemCode } from '../../../components/sem/sem-code';

/**
 * Template 8: Head-to-Head ("X vs RxDB").
 * For "dexie vs rxdb", "rxdb or dexie" keywords. The searcher has not
 * decided yet, so the page gives a verdict by use case instead of
 * a sales pitch, and shows that both can be combined.
 */

const DEXIE_QUERY = `// Dexie.js
const todos = await db.todos
  .where('priority').above(5)
  // non-indexed condition: JS filter
  .filter(t => t.done === false)
  .toArray();`;

const RXDB_QUERY = `// RxDB
const todos = await myDatabase.todos.find({
  selector: {
    priority: { $gt: 5 },
    done: false
  }
}).exec();`;

const COMBINED = `import { getRxStorageDexie } from 'rxdb/plugins/storage-dexie';

// RxDB on top of Dexie.js: queries, schemas
// and replication, stored through Dexie.
const myDatabase = await createRxDatabase({
  name: 'mydatabase',
  storage: getRxStorageDexie()
});`;

export default function Page() {
    const primary = { label: 'Try RxDB on Dexie Storage', href: '/rx-storage-dexie.html', trackingId: 'sem_t8_dexie_storage' };
    return <SemLayout
        focused
        headerCta={{ label: 'Quickstart', href: '/quickstart.html' }}
        metaTitle="Dexie.js vs RxDB - Which IndexedDB Library to Pick"
        metaDescription="Compare Dexie.js with RxDB. Pick by use case: a thin IndexedDB wrapper or a database with Mango queries, schemas and replication."
    >
        <SemResponsiveStyles />
        <CenteredHero
            eyebrow="Dexie.js vs RxDB"
            title={<><b>Dexie.js vs RxDB</b>: Pick by What Your App Needs</>}
            text={<>Dexie.js is a small, well-made wrapper around IndexedDB. RxDB is a database with Mango queries, schemas and replication that can use Dexie.js as its storage. The right choice depends on whether your data has to leave the browser.</>}
            below={<CtaRow centered
                primary={primary}
                secondary={{ label: 'Full Comparison', href: '/articles/alternatives/dexie-alternative.html', trackingId: 'sem_t8_article' }}
            />}
        />
        <ProofBar items={[
            { value: '14,507', label: 'Dexie.js GitHub stars (Jul 2026)' },
            { value: '23,296', label: 'RxDB GitHub stars (Jul 2026)' },
            { value: 'Apache 2.0', label: 'license of both' },
            { value: 'Yes', label: 'RxDB can run on Dexie.js' },
        ]} />

        <SemSection eyebrow="Verdict" title="Which One to Pick">
            <DecisionColumns columns={[
                {
                    title: 'Pick Dexie.js when',
                    items: [
                        'The data stays in one browser and never syncs',
                        'Your queries fit on indexed fields',
                        'Bundle size matters more than features',
                        'You want the hosted Dexie Cloud for sync',
                    ]
                },
                {
                    title: 'Pick RxDB when',
                    highlight: true,
                    items: [
                        'The data has to sync with your own backend',
                        'You need operators like $or, $in, $regex on any field',
                        'Stored data needs schema validation and migrations',
                        'The same code has to run on React Native, Electron or Node.js',
                    ]
                },
            ]} />
        </SemSection>

        <SemSection bg="dark" eyebrow="Queries" title={<>The Same Query in <b>Both</b></>}
            lead="Dexie.js queries one index range and filters the rest in JavaScript. RxDB takes a MongoDB-style selector and its query planner picks the index."
        >
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(340px, 100%), 1fr))', gap: 20 }}>
                <SemCode code={DEXIE_QUERY} title="dexie.ts" />
                <SemCode code={RXDB_QUERY} title="rxdb.ts" />
            </div>
        </SemSection>

        <SemSection eyebrow="Feature by Feature" title="Comparison Table">
            <SemComparison
                columns={['Feature', 'Dexie.js', 'RxDB']}
                rows={[
                    { feature: 'Query language', values: ['Index ranges + JS filter', 'Mango queries'] },
                    { feature: 'Observable queries', values: ['liveQuery', 'RxJS observables'] },
                    { feature: 'Schema validation', values: [false, true] },
                    { feature: 'Schema migrations', values: ['Version callbacks', 'Migration strategies'] },
                    { feature: 'Sync with own backend', values: [false, true] },
                    { feature: 'Hosted sync', values: ['Dexie Cloud (paid)', 'Not needed'] },
                    { feature: 'Conflict handler', values: ['App code', 'Per collection'] },
                    { feature: 'Runtimes', values: ['Browser', 'Browser, Node.js, React Native, Electron'] },
                ]}
            />
        </SemSection>

        <SemSection bg="dark" eyebrow="Use Both" title={<>Keep Dexie.js, Add <b>RxDB</b> on Top</>}
            lead="The Dexie.js RxStorage stores RxDB data through Dexie.js. You get queries, schemas and replication without dropping the storage you already trust."
        >
            <div style={{ maxWidth: 720 }}>
                <SemCode code={COMBINED} title="database.ts" />
            </div>
            <div style={{ ...semStyles.lead, marginTop: 20, fontSize: 15 }}>
                Notice that existing Dexie.js tables are not read by RxDB. Move the data once with <code>bulkInsert()</code>.
            </div>
        </SemSection>

        <SemSection eyebrow="FAQ" title="Dexie.js vs RxDB Questions">
            <SemFaq items={[
                { question: 'Is RxDB faster than Dexie.js?', answer: <p>Not on the same storage, because RxDB runs on top of it. With the Premium IndexedDB storage, inserting 500 documents takes 9.67 ms compared to 73.92 ms on the Dexie.js storage in the <a href="/rx-storage-performance.html">RxDB benchmarks</a>.</p> },
                { question: 'Can RxDB use Dexie.js under the hood?', answer: <p>Yes. The <a href="/rx-storage-dexie.html">Dexie.js RxStorage</a> is part of the free core.</p> },
                { question: 'Does Dexie.js support sync?', answer: <p>Yes, through Dexie Cloud, a hosted paid service. Syncing with your own backend needs your own sync code. <a href="/replication.html">RxDB replication</a> works with any backend.</p> },
            ]} />
        </SemSection>

        <FinalCta
            title="Run RxDB on the Storage You Know"
            primary={primary}
            secondary={{ label: 'Quickstart', href: '/quickstart.html', trackingId: 'sem_t8_quickstart' }}
        />
        <StickyMobileCta cta={primary} />
    </SemLayout>;
}
