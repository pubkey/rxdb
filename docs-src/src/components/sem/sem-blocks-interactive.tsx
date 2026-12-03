import React, { ReactNode, useEffect, useState } from 'react';
import { semStyles } from './sem-sections';
import { Button } from '../button';
import { Tabs } from '../tabs';
import { REVIEW_ITEMS } from '../review-block';
import { triggerTrackingEvent } from '../trigger-event';
import { outboundProps } from './sem-inline';
import { SemArrow } from './sem-icons';

/**
 * Interactive blocks for the data-driven SEM pages.
 */

/**
 * Renders all states of a block in the same grid cell and hides the
 * inactive ones, so the block always has the size of its largest state
 * and nothing below it moves when the state changes.
 */
function StateStack(props: { active: number; states: ReactNode[]; style?: React.CSSProperties; className?: string; }) {
    return <div className={props.className} style={{ display: 'grid', ...props.style }}>
        {props.states.map((state, i) => <div
            key={i}
            aria-hidden={i !== props.active}
            style={{
                gridArea: '1 / 1',
                visibility: i === props.active ? 'visible' : 'hidden',
                minWidth: 0,
            }}
        >{state}</div>)}
    </div>;
}

const smallButton: React.CSSProperties = {
    border: '2px solid #2c3550',
    background: '#141826',
    color: '#fff',
    fontFamily: 'inherit',
    fontSize: 15,
    fontWeight: 700,
    padding: '12px 18px',
    cursor: 'pointer',
    textAlign: 'left',
};

/**
 * Runs RxDB with the memory storage in the visitor's browser. RxDB is
 * only loaded after the click, so the block does not slow down the page.
 */
const REVEAL_MS = 2400;
/**
 * Part of the reveal animation that shows the inserts, the rest shows the query.
 */
const INSERT_SHARE = 0.7;

export function LiveBenchmark(props: { documents?: number; buttonLabel?: ReactNode; trackingId: string; }) {
    const count = Math.min(Math.max(props.documents ?? 10000, 100), 50000);
    const [state, setState] = useState<
        | { status: 'idle'; }
        | { status: 'running'; step: string; }
        /**
         * progress goes from 0 to 1 while the measured results are revealed.
         */
        | { status: 'done'; insertMs: number; queryMs: number; found: number; progress: number; }
        | { status: 'error'; message: string; }
    >({ status: 'idle' });

    async function run() {
        triggerTrackingEvent(props.trackingId, 0.5);
        setState({ status: 'running', step: 'Loading RxDB' });
        try {
            const [{ createRxDatabase }, { getRxStorageMemory }] = await Promise.all([
                import('../../../../plugins/core'),
                import('../../../../plugins/storage-memory')
            ]);
            const db = await createRxDatabase({
                name: 'sembenchmark' + Date.now(),
                storage: getRxStorageMemory(),
                multiInstance: false
            });
            await db.addCollections({
                todos: {
                    schema: {
                        version: 0,
                        primaryKey: 'id',
                        type: 'object',
                        properties: {
                            id: { type: 'string', maxLength: 100 },
                            name: { type: 'string' },
                            done: { type: 'boolean' },
                            priority: { type: 'number', minimum: 0, maximum: 10, multipleOf: 1 }
                        },
                        required: ['id', 'name', 'done', 'priority'],
                        indexes: ['priority']
                    }
                }
            });
            const docs = new Array(count).fill(0).map((_, i) => ({
                id: 'todo' + i,
                name: 'Todo number ' + i,
                done: i % 3 === 0,
                priority: i % 11
            }));
            setState({ status: 'running', step: 'Inserting ' + count.toLocaleString('en-US') + ' documents' });
            const t0 = performance.now();
            await db.todos.bulkInsert(docs);
            const t1 = performance.now();
            setState({ status: 'running', step: 'Running the query' });
            const result = await db.todos.find({
                selector: { done: false, priority: { $gt: 5 } },
                sort: [{ priority: 'desc' }]
            }).exec();
            const t2 = performance.now();
            await db.remove();
            const measured = { status: 'done' as const, insertMs: t1 - t0, queryMs: t2 - t1, found: result.length };
            /**
             * The operations take only milliseconds, which is too fast to
             * follow. The measured results are revealed over REVEAL_MS
             * so the visitor can see what happened.
             */
            const start = performance.now();
            await new Promise<void>(resolve => {
                const frame = () => {
                    const nextProgress = Math.min((performance.now() - start) / REVEAL_MS, 1);
                    setState({ ...measured, progress: nextProgress });
                    if (nextProgress < 1) {
                        requestAnimationFrame(frame);
                    } else {
                        resolve();
                    }
                };
                requestAnimationFrame(frame);
            });
        } catch (err) {
            setState({ status: 'error', message: String(err) });
        }
    }

    const done = state.status === 'done' ? state : undefined;
    const progress = done ? done.progress : 0;
    const insertShare = done ? Math.min(progress / INSERT_SHARE, 1) : 0;
    const queryShare = done ? Math.max(0, (progress - INSERT_SHARE) / (1 - INSERT_SHARE)) : 0;
    const inserted = Math.round(count * insertShare);
    const tiles: [string, string, boolean][] = [
        [done ? (done.insertMs * insertShare).toFixed(1) + ' ms' : '-', 'insert ' + count.toLocaleString('en-US') + ' documents', insertShare > 0],
        [done && queryShare > 0 ? (done.queryMs * queryShare).toFixed(1) + ' ms' : '-', done && queryShare >= 1 ? 'query, ' + done.found.toLocaleString('en-US') + ' results' : 'sorted query', queryShare > 0],
    ];
    const statusText = state.status === 'running'
        ? state.step + '…'
        : state.status === 'error'
            ? 'The benchmark could not run: ' + state.message
            : done
                ? progress < 1
                    ? insertShare < 1
                        ? 'Inserted ' + inserted.toLocaleString('en-US') + ' of ' + count.toLocaleString('en-US') + ' documents'
                        : 'Running the sorted query'
                    : 'Done. Measured on your device.'
                : '\u00a0';

    return <div className="rxui-live-benchmark" style={{ ...semStyles.card, maxWidth: 640, width: '100%' }}>
        <div style={{ color: '#fff', fontWeight: 700, marginBottom: 6 }}>Run RxDB on your device</div>
        <div style={{ color: '#9aa0b4', fontSize: 14, marginBottom: 18 }}>
            Creates a database with the memory storage in this browser tab, inserts {count.toLocaleString('en-US')} documents and runs a sorted query. Nothing is sent to a server.
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(160px, 100%), 1fr))', gap: 12, marginBottom: 12 }}>
            {tiles.map(([value, label, active], i) => <div key={i} style={{ background: '#0a0c14', border: '2px solid #2c3550', padding: 14 }}>
                <div style={{ color: active ? '#fff' : '#5b6380', fontSize: 24, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
                <div style={{ color: '#9aa0b4', fontSize: 13 }}>{label}</div>
            </div>)}
        </div>
        <div style={{ height: 6, background: '#2c3550', marginBottom: 10 }}>
            <div style={{ height: '100%', width: (progress * 100) + '%', background: 'linear-gradient(90deg, var(--color-top), var(--color-middle))' }} />
        </div>
        <div style={{ color: state.status === 'error' ? '#ff5c7a' : '#c9cbd6', fontSize: 14, minHeight: '3.2em', marginBottom: 12 }}>{statusText}</div>
        <Button primary style={{ minWidth: 220 }} onClick={() => {
 if (state.status !== 'running' && !(done && progress < 1)) {
 void run();
}
}}>
            {state.status === 'done' ? 'Run again' : (props.buttonLabel ?? 'Run the benchmark')}
        </Button>
        <div style={{ marginTop: 12, fontSize: 12, color: '#9aa0b4' }}>
            The memory storage keeps data in RAM, persistent storages are slower. See the <a href="/rx-storage-performance.html">storage benchmarks</a>.
        </div>
    </div>;
}

export function GoalRouter(props: { options: { title: ReactNode; text?: ReactNode; href: string; }[]; trackingId: string; }) {
    return <div className="rxui-goal-router" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(190px, 100%), 1fr))', gap: 16 }}>
        {props.options.map((option, i) => <a
            key={i}
            href={option.href} {...outboundProps(option.href)}
            onClick={() => triggerTrackingEvent(props.trackingId + '_' + i, 0.3)}
            className="sem-goal"
            style={{ ...semStyles.card, display: 'flex', flexDirection: 'column', textDecoration: 'none' }}
        >
            <span style={{ color: '#fff', fontWeight: 700, fontSize: 17, marginBottom: 6 }}>{option.title}</span>
            {option.text ? <span style={{ color: '#c9cbd6', fontSize: 14, lineHeight: 1.5, marginBottom: 12 }}>{option.text}</span> : null}
            <span style={{ marginTop: 'auto', lineHeight: 0 }}><SemArrow style={{ marginLeft: 0 }} /></span>
        </a>)}
        <style>{'.sem-goal:hover { border-color: var(--color-top) !important; }'}</style>
    </div>;
}

export function TwoStepCta(props: {
    label: ReactNode;
    question: ReactNode;
    options: { label: ReactNode; href: string; }[];
    trackingId: string;
    centered?: boolean;
}) {
    const [open, setOpen] = useState(false);
    const justify = props.centered ? 'center' : 'flex-start';
    return <StateStack className="rxui-two-step-cta" active={open ? 1 : 0} style={{ textAlign: props.centered ? 'center' : 'left' }} states={[
        <div key="closed" style={{ display: 'flex', justifyContent: justify, alignItems: 'center', height: '100%' }}>
            <Button primary onClick={() => {
                setOpen(true);
                triggerTrackingEvent(props.trackingId + '_open', 0.3);
            }}>{props.label}</Button>
        </div>,
        <div key="open">
            <div style={{ color: '#fff', fontWeight: 700, marginBottom: 12 }}>{props.question}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: justify }}>
                {props.options.map((option, i) => <a
                    key={i}
                    href={option.href} {...outboundProps(option.href)}
                    tabIndex={open ? 0 : -1}
                    onClick={() => triggerTrackingEvent(props.trackingId + '_' + i, 0.5)}
                    style={{ ...smallButton, textDecoration: 'none', borderColor: 'var(--color-top)' }}
                >{option.label}<SemArrow /></a>)}
            </div>
        </div>
    ]} />;
}

type Runtime = 'browser' | 'react-native' | 'electron' | 'capacitor' | 'node';
type Budget = 'free' | 'premium';
type Recommendation = { name: string; href: string; why: string; premium?: boolean; };

/**
 * Follows the recommendations in docs/rx-storage.md.
 */
const STORAGE_RECOMMENDATIONS: Record<Runtime, Record<Budget, Recommendation[]>> = {
    browser: {
        free: [
            { name: 'LocalStorage', href: '/rx-storage-localstorage.html', why: 'Simplest setup and smallest build size, for small datasets.' },
            { name: 'Dexie.js', href: '/rx-storage-dexie.html', why: 'IndexedDB through Dexie.js, for bigger datasets.' },
        ],
        premium: [
            { name: 'OPFS', href: '/rx-storage-opfs.html', why: 'The fastest persistent storage in the browser benchmarks.', premium: true },
            { name: 'IndexedDB', href: '/rx-storage-indexeddb.html', why: 'Faster than Dexie.js with a smaller build size.', premium: true },
        ],
    },
    'react-native': {
        free: [
            { name: 'SQLite (trial)', href: '/rx-storage-sqlite.html', why: 'The trial version of the SQLite storage, for tryouts. Production needs Premium.' },
        ],
        premium: [
            { name: 'Expo Filesystem', href: '/rx-storage-filesystem-expo.html', why: 'The best performance in Expo and React Native.', premium: true },
            { name: 'SQLite', href: '/rx-storage-sqlite.html', why: 'Durable storage on disk with expo-sqlite or react-native-nitro-sqlite.', premium: true },
        ],
    },
    electron: {
        free: [
            { name: 'SQLite (trial)', href: '/rx-storage-sqlite.html', why: 'The trial version of the SQLite storage, for tryouts. Production needs Premium.' },
        ],
        premium: [
            { name: 'SQLite', href: '/rx-storage-sqlite.html', why: 'Durable storage on disk in the main process.', premium: true },
            { name: 'Filesystem Node', href: '/rx-storage-filesystem-node.html', why: 'Stores data in plain JSON files, a bit faster than SQLite and simpler to set up.', premium: true },
        ],
    },
    capacitor: {
        free: [
            { name: 'LocalStorage', href: '/rx-storage-localstorage.html', why: 'Works in the Capacitor web view without a native plugin.' },
        ],
        premium: [
            { name: 'SQLite', href: '/rx-storage-sqlite.html', why: 'Native SQLite through the Capacitor SQLite plugin.', premium: true },
        ],
    },
    node: {
        free: [
            { name: 'SQLite (trial)', href: '/rx-storage-sqlite.html', why: 'The trial version of the SQLite storage, for tryouts. Production needs Premium.' },
            { name: 'Memory', href: '/rx-storage-memory.html', why: 'Keeps data in RAM only, for tests and caches.' },
        ],
        premium: [
            { name: 'SQLite', href: '/rx-storage-sqlite.html', why: 'Durable storage on disk, also with node:sqlite.', premium: true },
            { name: 'Filesystem Node', href: '/rx-storage-filesystem-node.html', why: 'Stores data in plain JSON files, a bit faster than SQLite and simpler to set up.', premium: true },
        ],
    },
};

const RUNTIME_LABELS: Record<Runtime, string> = {
    browser: 'Browser',
    'react-native': 'React Native / Expo',
    electron: 'Electron',
    capacitor: 'Capacitor',
    node: 'Node.js',
};

export function StorageQuiz(props: { trackingId: string; }) {
    const runtimes = Object.keys(RUNTIME_LABELS) as Runtime[];
    const [active, setActive] = useState<Runtime>(runtimes[0]);

    const column = (r: Runtime, bud: Budget, interactive: boolean) => <div style={{ flex: '1 1 240px', minWidth: 0 }}>
        <div style={{ color: '#9aa0b4', fontSize: 13, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 10 }}>
            {bud === 'free' ? 'Free' : 'With Premium'}
        </div>
        <div style={{ display: 'grid', gap: 12 }}>
            {STORAGE_RECOMMENDATIONS[r][bud].map(rec => <a key={rec.name} href={rec.href} {...outboundProps(rec.href)}
                tabIndex={interactive ? 0 : -1}
                onClick={() => triggerTrackingEvent(props.trackingId + '_result', 0.4)}
                style={{ display: 'block', background: '#0a0c14', border: '2px solid #2c3550', padding: 14, textDecoration: 'none' }}>
                <span style={{ color: '#fff', fontWeight: 700 }}>{rec.name} RxStorage</span>
                {rec.premium ? <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 800, color: 'var(--color-top)', border: '2px solid var(--color-top)', padding: '1px 6px' }}>PREMIUM</span> : null}
                <span style={{ display: 'block', color: '#c9cbd6', fontSize: 14, marginTop: 4 }}>{rec.why}</span>
            </a>)}
        </div>
    </div>;

    /**
     * Every tab renders the results of all runtimes in the same cell and
     * shows only its own, so all tabs have the same height and switching
     * tabs does not move the content below.
     */
    const panel = (r: Runtime) => <StateStack active={runtimes.indexOf(r)} states={runtimes.map(other => <div key={other} style={{ display: 'flex', flexWrap: 'wrap', gap: 20 }}>
        {column(other, 'free', other === r)}
        {column(other, 'premium', other === r)}
    </div>)} />;

    return <div className="rxui-storage-quiz" style={{ ...semStyles.card, maxWidth: 760, width: '100%' }}>
        <div style={{ color: '#fff', fontWeight: 700, marginBottom: 14 }}>Where does your app run?</div>
        <Tabs
            small
            activeKey={active}
            onChange={key => {
                setActive(key as Runtime);
                triggerTrackingEvent(props.trackingId + '_runtime_' + key, 0.1);
            }}
            items={runtimes.map(r => ({ key: r, label: RUNTIME_LABELS[r], children: panel(r) }))}
        />
    </div>;
}

export function NotForList(props: { items: { title: ReactNode; text: ReactNode; }[]; }) {
    return <div className="rxui-not-for" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))', gap: 16 }}>
        {props.items.map((item, i) => <div key={i} style={{ ...semStyles.card, display: 'flex', gap: 14 }}>
            <span style={{ color: '#ff5c7a', fontWeight: 800, fontSize: 18, lineHeight: 1.2 }}>&#10005;</span>
            <span>
                <span style={{ display: 'block', color: '#fff', fontWeight: 700, marginBottom: 6 }}>{item.title}</span>
                <span style={{ display: 'block', color: '#c9cbd6', fontSize: 14, lineHeight: 1.6 }}>{item.text}</span>
            </span>
        </div>)}
    </div>;
}

export function TestimonialWall(props: { labels?: string[]; }) {
    const reviews = props.labels
        ? props.labels.map(label => REVIEW_ITEMS.find(item => item.label === label)).filter(Boolean) as typeof REVIEW_ITEMS
        : REVIEW_ITEMS;
    return <div className="rxui-testimonial-wall sem-wall" style={{ columnGap: 16 }}>
        <style>{`
            .sem-wall { column-count: 3; }
            @media (max-width: 1000px) { .sem-wall { column-count: 2; } }
            @media (max-width: 640px) { .sem-wall { column-count: 1; } }
        `}</style>
        {reviews.map(review => <figure key={review.label} style={{
            ...semStyles.card,
            margin: '0 0 16px 0',
            breakInside: 'avoid',
            display: 'inline-block',
            width: '100%',
        }}>
            <blockquote style={{ margin: 0, padding: 0, border: 'none', background: 'transparent', color: '#dfe1ea', fontSize: 14, lineHeight: 1.6 }}>
                &ldquo;{review.description.trim()}&rdquo;
            </blockquote>
            <figcaption style={{ marginTop: 12, fontSize: 13, color: '#9aa0b4' }}>
                <b style={{ color: '#fff' }}>{review.label}</b> ({review.location})
            </figcaption>
        </figure>)}
    </div>;
}

export const DEFAULT_AGENT_SETUP_INTRO = 'Set up RxDB in this project. Read https://rxdb.info/llms.txt first.';
export const DEFAULT_AGENT_SETUP_STEPS = [
    'Install the rxdb and rxjs packages.',
    'Pick the RxStorage that fits this runtime and tell me why.',
    'Create a database with a todos collection and a JSON schema.',
    'Show a reactive query that updates the UI when data changes.',
    'Ask me which backend to sync with before you add replication.',
];

export function AgentSetupPrompt(props: { title?: ReactNode; intro?: string; steps?: string[]; trackingId: string; }) {
    const intro = props.intro ?? DEFAULT_AGENT_SETUP_INTRO;
    const steps = props.steps ?? DEFAULT_AGENT_SETUP_STEPS;
    const text = intro + '\n' + steps.map((step, i) => (i + 1) + '. ' + step).join('\n');
    const [copied, setCopied] = useState(false);
    return <div className="rxui-agent-setup" style={{ border: '2px solid #2c3550', background: '#141826', maxWidth: 720, width: '100%', boxSizing: 'border-box', textAlign: 'left' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '12px 16px', borderBottom: '2px solid #2c3550' }}>
            <span style={{ color: '#fff', fontWeight: 700, fontSize: 14 }}>{props.title ?? 'Setup prompt for your coding agent'}</span>
            <Button
                primary
                className="rxui-agent-setup-copy"
                onClick={() => {
                    navigator.clipboard?.writeText(text);
                    setCopied(true);
                    triggerTrackingEvent(props.trackingId, 0.5);
                    setTimeout(() => setCopied(false), 1500);
                }}
                style={{ fontSize: 14, height: 36, width: 132, padding: 0, flexShrink: 0 }}
            >{copied ? 'Copied' : 'Copy prompt'}</Button>
        </div>
        <pre style={{ margin: 0, padding: '14px 16px', background: '#0a0c14', border: 'none', color: '#fff', fontSize: 14, lineHeight: 1.7, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            <code style={{ background: 'transparent', border: 'none', padding: 0 }}>{text}</code>
        </pre>
    </div>;
}

type SimItem = { id: number; text: string; from: 'a' | 'b'; synced: boolean; };

const SIM_STEPS: { t: number; event: 'a-write' | 'b-write' | 'offline' | 'online'; text?: string; }[] = [
    { t: 1, event: 'a-write', text: 'Buy milk' },
    { t: 3, event: 'b-write', text: 'Call Bob' },
    { t: 5, event: 'offline' },
    { t: 6, event: 'b-write', text: 'Book flight' },
    { t: 7, event: 'a-write', text: 'Water plants' },
    { t: 8, event: 'b-write', text: 'Pay rent' },
    { t: 10, event: 'online' },
];
const SIM_LENGTH = 14;

/**
 * Two clients and a server. Client B goes offline, keeps writing locally
 * and catches up when it is back online. A simulation, no real database.
 */
function simulate(tick: number) {
    let online = true;
    let nextId = 0;
    const server: SimItem[] = [];
    const a: SimItem[] = [];
    const b: SimItem[] = [];
    let log = 'Both clients are online.';
    for (const step of SIM_STEPS.filter(s => s.t <= tick)) {
        if (step.event === 'offline') {
            online = false;
            log = 'Client B lost the connection. It keeps working on its local database.';
        } else if (step.event === 'online') {
            online = true;
            b.forEach(item => {
 item.synced = true;
});
            for (const item of b) {
                if (!server.some(s => s.id === item.id)) {
                    server.push({ ...item });
                    a.push({ ...item, synced: true });
                }
            }
            for (const item of server) {
                if (!b.some(x => x.id === item.id)) {
                    b.push({ ...item, synced: true });
                }
            }
            log = 'Client B is back online. Queued writes are pushed, missed writes are pulled.';
        } else {
            const item: SimItem = { id: nextId++, text: step.text ?? '', from: step.event === 'a-write' ? 'a' : 'b', synced: false };
            if (step.event === 'a-write') {
                a.push({ ...item, synced: true });
                server.push({ ...item, synced: true });
                if (online) {
                    b.push({ ...item, synced: true });
                }
                log = 'Client A writes "' + item.text + '"' + (online ? ' and it syncs to everyone.' : '. Client B does not see it yet.');
            } else {
                b.push({ ...item, synced: online });
                if (online) {
                    server.push({ ...item, synced: true });
                    a.push({ ...item, synced: true });
                    log = 'Client B writes "' + item.text + '" and it syncs to everyone.';
                } else {
                    log = 'Client B writes "' + item.text + '" offline. The write is queued locally.';
                }
            }
        }
    }

    return { online, server, a, b, log };
}

export function SyncSimulation() {
    const [tick, setTick] = useState(0);
    useEffect(() => {
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            setTick(SIM_LENGTH - 1);
            return;
        }
        const timer = setInterval(() => setTick(t => (t + 1) % SIM_LENGTH), 900);
        return () => clearInterval(timer);
    }, []);

    const column = (title: string, items: SimItem[], status?: ReactNode) => <div style={{ flex: '1 1 180px', minWidth: 0, border: '2px solid #2c3550', background: '#0a0c14', padding: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, fontSize: 13 }}>
            <b style={{ color: '#fff' }}>{title}</b>
            {status}
        </div>
        {items.map(item => <div key={item.id} style={{
            fontSize: 13,
            padding: '6px 8px',
            marginBottom: 6,
            border: '2px solid ' + (item.synced ? '#2c3550' : '#febc2e'),
            color: '#dfe1ea',
            display: 'flex',
            justifyContent: 'space-between',
            gap: 8,
        }}>
            <span>{item.text}</span>
            <span style={{ color: item.synced ? '#50FA7B' : '#febc2e', fontSize: 11, fontWeight: 700 }}>{item.synced ? 'synced' : 'queued'}</span>
        </div>)}
    </div>;
    const dot = (isOnline: boolean) => <span style={{ fontSize: 11, fontWeight: 700, color: isOnline ? '#50FA7B' : '#ff5c7a' }}>
        <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: isOnline ? '#50FA7B' : '#ff5c7a', marginRight: 6 }} />
        {isOnline ? 'online' : 'offline'}
    </span>;

    const body = (sim: ReturnType<typeof simulate>) => <>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
            {column('Client A', sim.a, dot(true))}
            {column('Server', sim.server)}
            {column('Client B', sim.b, dot(sim.online))}
        </div>
        <div style={{ marginTop: 14, minHeight: '4.8em', color: '#c9cbd6', fontSize: 14 }}>{sim.log}</div>
    </>;

    /**
     * The last state has the most items. It is rendered invisibly in the
     * same cell, so the block does not grow while the simulation runs.
     */
    return <div className="rxui-sync-simulation" style={{ ...semStyles.card, maxWidth: 860, width: '100%' }}>
        <StateStack active={0} states={[body(simulate(tick)), body(simulate(SIM_LENGTH - 1))]} />
        <div style={{ fontSize: 12, color: '#9aa0b4' }}>Simulation of the RxDB replication. The timing is slowed down.</div>
    </div>;
}
