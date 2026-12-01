import {
    SemLayout, SplitHero, CtaRow, SemSection, BeforeAfter, StepsRow,
    Testimonial, SemFaq, FinalCta, StickyMobileCta, SemResponsiveStyles,
    LogoWall, semStyles
} from '../../../components/sem/sem-sections';
import { SNIPPET_SYNC } from '../../../components/sem/sem-snippets';
import { ReplicationDiagram } from '../../../components/replication-diagram';

/**
 * Template 3: Problem-Agitate-Solve.
 * For symptom and problem keywords like "offline sync javascript",
 * "sync indexeddb with server" or "conflict resolution offline".
 * Names the problem first, shows why the do-it-yourself path fails,
 * then presents RxDB as three steps.
 */
export default function Page() {
    const primary = { label: 'Build Offline Sync', href: '/replication.html', trackingId: 'sem_t3_replication' };
    return <SemLayout
        focused
        headerCta={{ label: 'Quickstart', href: '/quickstart.html' }}
        metaTitle="Offline Sync for JavaScript Apps - RxDB"
        metaDescription="Offline sync for JavaScript apps without writing your own sync engine. RxDB stores data locally, queues changes and resolves conflicts with your backend."
    >
        <SemResponsiveStyles />
        <SplitHero
            eyebrow="Offline Sync"
            title={<><b>Offline Sync</b> Is Harder Than It Looks</>}
            text={<>Storing data offline is easy. Keeping it in sync with a server is not: queued writes, retries, partial failures, conflicts and multiple browser tabs. RxDB ships a Sync Engine that handles all of these.</>}
            below={<CtaRow
                primary={primary}
                secondary={{ label: 'See How It Works', href: '#how', trackingId: 'sem_t3_how' }}
            />}
            visual={<div style={{ display: 'flex', justifyContent: 'center', overflow: 'hidden' }}>
                <ReplicationDiagram dark={true} hasIcon={false} demoOffline={true} />
            </div>}
        />
        <LogoWall title="Offline sync in production at" />

        <SemSection
            eyebrow="The Problem"
            title={<>A Do-It-Yourself Sync Breaks in <b>Production</b></>}
            lead="Most teams start with a fetch() call and a local cache. The trouble starts when users go offline for more than a few seconds."
        >
            <BeforeAfter
                before={{
                    title: 'Hand-written sync',
                    items: [
                        'Writes made offline get lost on reload',
                        'Two devices edit the same document, one change disappears',
                        'Each open tab runs its own sync loop',
                        'A failed request in the middle leaves half-synced data',
                        'Every new collection needs new sync code',
                    ]
                }}
                after={{
                    title: 'RxDB Sync Engine',
                    items: [
                        'Writes are stored locally first and pushed when online',
                        'A conflict handler decides how to merge both versions',
                        'Leader election runs one sync per browser',
                        'Checkpoints let the sync resume where it stopped',
                        'One replication call per collection',
                    ]
                }}
            />
        </SemSection>

        <SemSection bg="dark" id="how"
            eyebrow="The Solution"
            title={<>Offline Sync in <b>Three Steps</b></>}
        >
            <StepsRow steps={[
                {
                    title: 'Store data locally',
                    text: 'Create a database with a storage for your runtime. Reads and writes go to the device.',
                    code: 'await myDatabase.todos.insert({\n  id: \'todo1\',\n  name: \'Learn RxDB\'\n});'
                },
                {
                    title: 'Connect your backend',
                    text: 'Two endpoints, pull and push. Use HTTP, WebSocket, GraphQL or a ready-made plugin.',
                    code: SNIPPET_SYNC.split('\n').slice(3).join('\n')
                },
                {
                    title: 'Render from local data',
                    text: 'Subscribe to a query. The UI updates when local or remote changes arrive.',
                    code: 'myDatabase.todos\n  .find({ selector: { done: false } })\n  .$.subscribe(renderList);'
                },
            ]} />
        </SemSection>

        <SemSection>
            <div style={{ ...semStyles.eyebrow }}>Case Study</div>
            <Testimonial label="Venice.ai" />
        </SemSection>

        <SemSection bg="dark" eyebrow="FAQ" title="Offline Sync Questions">
            <SemFaq items={[
                { question: 'Which backends can RxDB sync with?', answer: <p>Any backend you can reach over HTTP, WebSocket or GraphQL. There are plugins for <a href="/replication-couchdb.html">CouchDB</a>, <a href="/replication-firestore.html">Firestore</a>, <a href="/replication-supabase.html">Supabase</a> and more.</p> },
                { question: 'How are sync conflicts resolved?', answer: <p>With a <a href="/transactions-conflicts-revisions.html">conflict handler</a> per collection. The default keeps the server state, you can replace it with your own merge function.</p> },
                { question: 'Do I need to change my database schema on the server?', answer: <p>No. The server needs a way to return changes since a checkpoint, for example an <code>updatedAt</code> field. See the <a href="/replication-http.html">HTTP replication</a> guide.</p> },
            ]} />
        </SemSection>

        <FinalCta
            title="Stop Writing Sync Code"
            text="Replication is part of the open-source core."
            primary={primary}
            secondary={{ label: 'Quickstart', href: '/quickstart.html', trackingId: 'sem_t3_quickstart' }}
        />
        <StickyMobileCta cta={primary} />
    </SemLayout>;
}
