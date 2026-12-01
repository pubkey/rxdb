import {
    SemLayout, SplitHero, CtaRow, SemNotice, SemSection, MappingTable,
    StepsRow, SemFaq, FinalCta, StickyMobileCta, SemResponsiveStyles,
    ProofBar, semStyles
} from '../../../components/sem/sem-sections';
import { SemCode } from '../../../components/sem/sem-code';

/**
 * Template 6: Migration.
 * For "migrate from X" keywords and for competitors that were shut
 * down or deprecated (here: Realm and Atlas Device Sync). States the
 * shutdown with its date and source, shows the API mapping, the
 * migration in steps and before/after code.
 */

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

export default function Page() {
    const primary = { label: 'Open the Migration Guide', href: '/articles/realm-to-rxdb-migration.html', trackingId: 'sem_t6_guide' };
    return <SemLayout
        focused
        headerCta={{ label: 'Migration Guide', href: '/articles/realm-to-rxdb-migration.html' }}
        metaTitle="Migrate From Realm to RxDB - Replace Atlas Device Sync"
        metaDescription="Learn how to migrate a Realm app to RxDB. Map schemas and queries, move existing data and replace Atlas Device Sync with replication to any backend."
    >
        <SemResponsiveStyles />
        <SplitHero
            eyebrow="Realm Migration"
            title={<>Migrate From <b>Realm</b> Before Your Sync Stops Working</>}
            text={<>Realm and RxDB follow the same local-first model, so the concepts map one to one. Keep your app offline-capable and replace Atlas Device Sync with replication to a backend you control.</>}
            below={<>
                <div style={{ marginBottom: 24 }}>
                    <SemNotice title="Atlas Device Sync was shut down.">
                        MongoDB deprecated the Atlas Device SDKs in September 2024 and ended Atlas Device Sync in September 2025 (<a href="https://www.mongodb.com/docs/atlas/device-sdks/">MongoDB docs</a>).
                    </SemNotice>
                </div>
                <CtaRow
                    primary={primary}
                    secondary={{ label: 'Book Migration Help', href: '/consulting/', trackingId: 'sem_t6_consulting' }}
                />
            </>}
            visual={<SemCode code="" tabs={[
                { label: 'Realm', code: REALM_QUERY },
                { label: 'RxDB', code: RXDB_QUERY },
            ]} />}
        />
        <ProofBar />

        <SemSection
            eyebrow="Concept Mapping"
            title={<>Every Realm Concept Has an <b>RxDB</b> Counterpart</>}
            lead="The migration is mechanical. Most of the work is renaming calls and translating query strings into selectors."
        >
            <MappingTable
                head={['Realm', 'RxDB']}
                rows={[
                    [<code>Realm.open()</code>, <>RxDatabase</>],
                    [<>Object class with <code>static schema</code></>, <>RxCollection with a JSON schema</>],
                    [<code>{'.filtered(\'done == false\')'}</code>, <code>{'find({ selector: { done: false } })'}</code>],
                    [<code>results.addListener()</code>, <code>query.$.subscribe()</code>],
                    [<code>{'realm.write(() => ...)'}</code>, <><code>insert()</code>, <code>incrementalPatch()</code>, <code>remove()</code></>],
                    [<><code>schemaVersion</code> + <code>onMigration</code></>, <>Schema <code>version</code> + migration strategies</>],
                    [<>Atlas Device Sync</>, <>Replication over HTTP, GraphQL, CouchDB, Firestore, Supabase and more</>],
                ]}
            />
        </SemSection>

        <SemSection bg="dark"
            eyebrow="Migration Steps"
            title={<>From Realm to RxDB in <b>Four Steps</b></>}
        >
            <StepsRow steps={[
                { title: 'Pick a storage', text: 'SQLite on React Native, IndexedDB or localStorage in the browser. Same application code on all of them.' },
                { title: 'Translate the schemas', text: 'Each Realm object class becomes a JSON schema. Embedded objects become nested objects.' },
                { title: 'Move the existing data', text: 'Read all objects from Realm once and write them with bulkInsert() on the first start of the new app version.' },
                { title: 'Replace the sync', text: 'Point the replication at your own backend. Pull and push handlers replace the Device Sync subscriptions.' },
            ]} />
            <div style={{ ...semStyles.lead, marginTop: 28, fontSize: 15 }}>
                Each step with full code is in the <a href="/articles/realm-to-rxdb-migration.html">Realm to RxDB migration guide</a>.
            </div>
        </SemSection>

        <SemSection eyebrow="FAQ" title="Realm Migration Questions">
            <SemFaq items={[
                { question: 'Can I migrate a Realm app step by step?', answer: <p>Yes. Move one collection at a time and keep Realm for the rest until the last collection is moved. The <a href="/articles/realm-to-rxdb-migration.html">migration guide</a> covers a staged rollout.</p> },
                { question: 'Does RxDB work with React Native like Realm?', answer: <p>Yes. <a href="/react-native-database.html">RxDB on React Native</a> uses the SQLite storage and works with Expo.</p> },
                { question: 'Which backend replaces Atlas Device Sync?', answer: <p>Any backend you control. RxDB has <a href="/replication.html">replication plugins</a> for HTTP, GraphQL, CouchDB, Firestore, Supabase and others. With the <a href="/replication-mongodb.html">MongoDB replication</a> you can keep MongoDB as the server database.</p> },
            ]} />
        </SemSection>

        <FinalCta
            title="Move Off Realm With a Working Sync"
            primary={primary}
            secondary={{ label: 'Book Migration Help', href: '/consulting/', trackingId: 'sem_t6_consulting_bottom' }}
        />
        <StickyMobileCta cta={primary} />
    </SemLayout>;
}
