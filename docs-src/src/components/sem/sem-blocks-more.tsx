import React, { ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { semStyles, ReviewLogo, SemOnDarkContext } from './sem-sections';
import { Button } from '../button';
import { IframeFormModal } from '../modal';
import { Tabs } from '../tabs';
import { Tag } from '../tag';
import { REVIEW_ITEMS } from '../review-block';
import { triggerTrackingEvent } from '../trigger-event';
import { IconQuoteStart } from '../icons/quote';
import { IconEncryption } from '../icons/encryption';
import { IconReplication } from '../icons/replication';
import { IconStorage } from '../icons/storage';
import { IconCode } from '../icons/code';
import { IconGithub } from '../icons/github';
import { linkProps } from './sem-inline';
import { SemArrow } from './sem-icons';
import { highlightCode } from './sem-code';

const LATENCY_TODOS = ['Learn RxDB', 'Buy groceries', 'Set up replication', 'Clean the kitchen'];

/**
 * The same todo list twice. A click on a todo in either list toggles it
 * in both: the local-first list writes to the local state at once, the
 * other list waits for a simulated server round trip. Both lists show
 * the measured time from the click until the change was rendered.
 */
export function LatencyCompare(props: {
    latencyMs?: number;
    localTitle?: ReactNode;
    serverTitle?: ReactNode;
    trackingId: string;
}) {
    const latency = props.latencyMs ?? 300;
    const [local, setLocal] = useState<boolean[]>(LATENCY_TODOS.map(() => false));
    const [server, setServer] = useState<boolean[]>(LATENCY_TODOS.map(() => false));
    const [pending, setPending] = useState<number[]>([]);
    const [localMs, setLocalMs] = useState<number | undefined>(undefined);
    const [serverMs, setServerMs] = useState<number | undefined>(undefined);
    const localStart = useRef<number | undefined>(undefined);
    const serverStart = useRef<number | undefined>(undefined);
    const tracked = useRef(false);

    useEffect(() => {
        if (localStart.current !== undefined) {
            const start = localStart.current;
            localStart.current = undefined;
            requestAnimationFrame(() => setLocalMs(performance.now() - start));
        }
    }, [local]);
    useEffect(() => {
        if (serverStart.current !== undefined) {
            const start = serverStart.current;
            serverStart.current = undefined;
            requestAnimationFrame(() => setServerMs(performance.now() - start));
        }
    }, [server]);

    function toggle(index: number) {
        if (!tracked.current) {
            tracked.current = true;
            triggerTrackingEvent(props.trackingId, 0.3);
        }
        const start = performance.now();
        localStart.current = start;
        setLocal(prev => prev.map((done, i) => i === index ? !done : done));
        setPending(prev => [...prev, index]);
        setTimeout(() => {
            serverStart.current = start;
            setServer(prev => prev.map((done, i) => i === index ? !done : done));
            setPending(prev => prev.filter(i => i !== index));
        }, latency);
    }

    const pane = (title: ReactNode, tag: string, states: boolean[], ms: number | undefined, isServer: boolean) => <div style={{
        flex: '1 1 260px',
        minWidth: 0,
        border: '2px solid ' + (isServer ? '#2c3550' : 'var(--color-top)'),
        background: '#0a0c14',
        padding: 16,
    }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, marginBottom: 12 }}>
            <b style={{ color: '#fff' }}>{title}</b>
            <span style={{ color: '#9aa0b4', fontSize: 12 }}>{tag}</span>
        </div>
        {LATENCY_TODOS.map((name, i) => {
            const isPending = isServer && pending.includes(i);
            return <button
                key={name}
                type="button"
                onClick={() => toggle(i)}
                style={{
                    display: 'flex',
                    width: '100%',
                    alignItems: 'center',
                    gap: 10,
                    padding: '8px 10px',
                    marginBottom: 6,
                    border: '2px solid #2c3550',
                    background: 'transparent',
                    color: states[i] ? '#9aa0b4' : '#dfe1ea',
                    textDecoration: states[i] ? 'line-through' : 'none',
                    fontFamily: 'inherit',
                    fontSize: 14,
                    textAlign: 'left',
                    cursor: 'pointer',
                }}
            >
                <span style={{
                    width: 14,
                    height: 14,
                    flexShrink: 0,
                    border: '2px solid ' + (states[i] ? 'var(--color-top)' : '#5b6380'),
                    background: states[i] ? 'var(--color-top)' : 'transparent',
                }} />
                <span style={{ flex: 1 }}>{name}</span>
                {isPending ? <span style={{ color: '#febc2e', fontSize: 12 }}>saving</span> : null}
            </button>;
        })}
        <div style={{ marginTop: 10, fontSize: 13, color: '#9aa0b4' }}>
            Last change: <b style={{ color: isServer ? '#febc2e' : '#50FA7B', fontVariantNumeric: 'tabular-nums' }}>{ms === undefined ? '-' : Math.round(ms) + ' ms'}</b>
        </div>
    </div>;

    return <div className="rxui-latency-compare" style={{ display: 'flex', flexWrap: 'wrap', gap: 16, maxWidth: 860, width: '100%' }}>
        {pane(props.localTitle ?? 'Local-first with RxDB', 'local write', local, localMs, false)}
        {pane(props.serverTitle ?? 'Server round trip', latency + ' ms network latency', server, serverMs, true)}
    </div>;
}

const OFFLINE_START_TODOS = ['Learn RxDB', 'Buy groceries'];
const OFFLINE_NEW_TODOS = ['Set up replication', 'Clean the kitchen', 'Pay the bills', 'Call the dentist', 'Water the plants', 'Book the train'];
const OFFLINE_SERVER_DELAY_MS = 300;

type OfflineLocalTodo = { name: string; synced: boolean; };

/**
 * One network switch for two apps. The visitor goes offline, adds todos
 * and reloads both apps. The server-first app fails without a connection.
 * The local-first app keeps working on the device, queues the writes and
 * syncs them when the visitor goes online again. Everything is simulated
 * in the browser, no request is sent.
 */
export function OfflineToggle(props: {
    localTitle?: ReactNode;
    serverTitle?: ReactNode;
    trackingId: string;
}) {
    const [online, setOnline] = useState(true);
    const [added, setAdded] = useState(0);
    const [local, setLocal] = useState<OfflineLocalTodo[]>(OFFLINE_START_TODOS.map(name => ({ name, synced: true })));
    const [serverStore, setServerStore] = useState<string[]>(OFFLINE_START_TODOS);
    const [serverView, setServerView] = useState<string[] | undefined>(OFFLINE_START_TODOS);
    const [serverMessage, setServerMessage] = useState<string | undefined>(undefined);
    const [serverSaving, setServerSaving] = useState(false);
    const [localMessage, setLocalMessage] = useState<string | undefined>(undefined);
    const tracked = useRef(false);
    const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

    useEffect(() => () => timers.current.forEach(t => clearTimeout(t)), []);

    function later(fn: () => void, ms: number) {
        timers.current.push(setTimeout(fn, ms));
    }
    function track() {
        if (!tracked.current) {
            tracked.current = true;
            triggerTrackingEvent(props.trackingId, 0.3);
        }
    }

    function toggleNetwork() {
        track();
        const next = !online;
        setOnline(next);
        setServerMessage(undefined);
        setLocalMessage(undefined);
        if (next) {
            const queued = local.filter(t => !t.synced).map(t => t.name);
            if (queued.length > 0) {
                setLocalMessage('Syncing ' + queued.length + ' queued ' + (queued.length === 1 ? 'change' : 'changes'));
                later(() => {
                    setLocal(prev => prev.map(t => ({ ...t, synced: true })));
                    setLocalMessage('All changes synced');
                }, OFFLINE_SERVER_DELAY_MS);
            }
            if (serverView === undefined) {
                setServerView(serverStore);
            }
        }
    }

    function addTodo() {
        track();
        const name = OFFLINE_NEW_TODOS[added % OFFLINE_NEW_TODOS.length];
        setAdded(added + 1);
        setLocal(prev => [...prev, { name, synced: online }]);
        setLocalMessage(online ? undefined : 'Saved on the device, queued for sync');
        if (online) {
            setServerStore(prev => [...prev, name]);
            setServerSaving(true);
            setServerMessage(undefined);
            later(() => {
                setServerView(prev => [...(prev ?? []), name]);
                setServerSaving(false);
            }, OFFLINE_SERVER_DELAY_MS);
        } else {
            setServerMessage('Failed to fetch. "' + name + '" was not saved.');
        }
    }

    function reload() {
        track();
        if (online) {
            setServerView(undefined);
            setServerMessage('Loading');
            later(() => {
                setServerView(serverStore);
                setServerMessage(undefined);
            }, OFFLINE_SERVER_DELAY_MS);
            setLocalMessage('Loaded from the local database');
        } else {
            setServerView(undefined);
            setServerMessage('Could not load the data. There is no connection.');
            setLocalMessage('Loaded from the local database');
        }
    }

    const controlStyle: React.CSSProperties = {
        border: '2px solid #2c3550',
        background: 'transparent',
        color: '#fff',
        fontFamily: 'inherit',
        fontSize: 14,
        fontWeight: 700,
        padding: '8px 14px',
        cursor: 'pointer',
    };

    const row = (name: string, tag?: ReactNode) => <div key={name} style={{
        display: 'flex',
        justifyContent: 'space-between',
        gap: 8,
        padding: '8px 10px',
        marginBottom: 6,
        border: '2px solid #2c3550',
        color: '#dfe1ea',
        fontSize: 14,
    }}>
        <span>{name}</span>
        {tag}
    </div>;

    const pane = (title: ReactNode, tag: string, highlight: boolean, body: ReactNode, message: string | undefined, messageColor: string) => <div style={{
        flex: '1 1 260px',
        minWidth: 0,
        border: '2px solid ' + (highlight ? 'var(--color-top)' : '#2c3550'),
        background: '#0a0c14',
        padding: 16,
    }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, marginBottom: 12 }}>
            <b style={{ color: '#fff' }}>{title}</b>
            <span style={{ color: '#9aa0b4', fontSize: 12 }}>{tag}</span>
        </div>
        {body}
        <div style={{ minHeight: 20, marginTop: 10, fontSize: 13, color: messageColor }}>{message ?? ''}</div>
    </div>;

    const localBody = local.map(t => row(t.name, <span style={{ color: t.synced ? '#50FA7B' : '#febc2e', fontSize: 11, fontWeight: 700 }}>{t.synced ? 'synced' : 'queued'}</span>));
    const serverBody = serverView === undefined
        ? null
        : [
            ...serverView.map(name => row(name)),
            serverSaving ? <div key="saving" style={{ color: '#febc2e', fontSize: 12 }}>saving</div> : null
        ];

    return <div className="rxui-offline-toggle" style={{ maxWidth: 860, width: '100%' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginBottom: 16 }}>
            <button type="button" onClick={toggleNetwork} style={{ ...controlStyle, borderColor: online ? '#50FA7B' : '#ff5c7a' }}>
                <span style={{ color: online ? '#50FA7B' : '#ff5c7a' }}>{'●'}</span> {online ? 'Online: go offline' : 'Offline: go online'}
            </button>
            <button type="button" onClick={addTodo} style={controlStyle}>Add a todo</button>
            <button type="button" onClick={reload} style={controlStyle}>Reload both apps</button>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
            {pane(props.localTitle ?? 'Offline-first with RxDB', 'reads and writes on the device', true, localBody, localMessage, '#50FA7B')}
            {pane(props.serverTitle ?? 'Server-first app', 'every read and write is a request', false, serverBody, serverMessage, serverMessage === 'Loading' ? '#9aa0b4' : '#ff5c7a')}
        </div>
    </div>;
}

type RequestAction = {
    label: string;
    serverRequests: string[];
    localText: string;
    write?: boolean;
};

const REQUEST_ACTIONS: RequestAction[] = [
    { label: 'Open the list', serverRequests: ['GET /todos'], localText: 'local query' },
    { label: 'Show open todos', serverRequests: ['GET /todos?done=false'], localText: 'local query' },
    { label: 'Sort by priority', serverRequests: ['GET /todos?sort=priority'], localText: 'local query' },
    { label: 'Toggle a todo', serverRequests: ['PATCH /todos/todo1', 'GET /todos'], localText: 'local write, queued', write: true },
];
const REQUEST_PUSH_DELAY_MS = 1000;
const REQUEST_LOG_LENGTH = 5;
const REQUEST_STEP_MS = 450;
/**
 * The session that is played: indexes into REQUEST_ACTIONS.
 * Fixed, so that every visitor sees the same numbers.
 */
const REQUEST_SESSION = [0, 1, 3, 2, 3, 3, 0, 1, 3, 2, 0, 3, 1, 3, 3, 2, 0, 1, 3, 0, 2, 3, 1, 3, 0, 2, 3, 3, 1, 0];

/**
 * A small todo app plays a fixed session of clicks when it scrolls into
 * view. Each click is counted twice: as the requests a server-first app
 * sends (one per read, a write plus a refetch per change) and as the
 * requests of the same app with RxDB sync (reads are local, writes are
 * pushed in batches). Everything is simulated in the browser, no request
 * is sent.
 */
export function RequestCounter(props: {
    serverTitle?: ReactNode;
    localTitle?: ReactNode;
    trackingId: string;
}) {
    const [serverCount, setServerCount] = useState(1);
    const [localCount, setLocalCount] = useState(1);
    const [step, setStep] = useState(0);
    const [serverLog, setServerLog] = useState<string[]>(['GET /todos']);
    const [localLog, setLocalLog] = useState<string[]>(['initial pull, 1 request']);
    const [current, setCurrent] = useState<string | undefined>(undefined);
    const [run, setRun] = useState(0);
    const containerRef = useRef<HTMLDivElement>(null);
    const pendingWrites = useRef(0);
    const pushTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const tracked = useRef(false);

    const addLog = (set: React.Dispatch<React.SetStateAction<string[]>>, lines: string[]) => set(prev => [...lines.slice().reverse(), ...prev].slice(0, REQUEST_LOG_LENGTH));

    function apply(action: RequestAction) {
        setCurrent(action.label);
        setServerCount(prev => prev + action.serverRequests.length);
        addLog(setServerLog, action.serverRequests);
        addLog(setLocalLog, [action.localText + ', 0 requests']);
        if (action.write) {
            pendingWrites.current++;
            if (!pushTimer.current) {
                pushTimer.current = setTimeout(() => {
                    const count = pendingWrites.current;
                    pendingWrites.current = 0;
                    pushTimer.current = undefined;
                    setLocalCount(prev => prev + 1);
                    addLog(setLocalLog, ['push ' + count + ' ' + (count === 1 ? 'change' : 'changes') + ', 1 request']);
                }, REQUEST_PUSH_DELAY_MS);
            }
        }
    }

    useEffect(() => {
        const element = containerRef.current;
        if (!element) {
            return;
        }
        let interval: ReturnType<typeof setInterval> | undefined;
        const start = () => {
            let done = 0;
            interval = setInterval(() => {
                apply(REQUEST_ACTIONS[REQUEST_SESSION[done]]);
                done++;
                setStep(done);
                if (done >= REQUEST_SESSION.length) {
                    clearInterval(interval);
                    setCurrent(undefined);
                }
            }, REQUEST_STEP_MS);
        };
        const observer = new IntersectionObserver(entries => {
            if (entries.some(entry => entry.isIntersecting)) {
                observer.disconnect();
                start();
            }
        }, { threshold: 0.4 });
        observer.observe(element);
        return () => {
            observer.disconnect();
            clearInterval(interval);
            clearTimeout(pushTimer.current);
            pushTimer.current = undefined;
            pendingWrites.current = 0;
        };
    }, [run]);

    function restart() {
        if (!tracked.current) {
            tracked.current = true;
            triggerTrackingEvent(props.trackingId, 0.3);
        }
        setServerCount(1);
        setLocalCount(1);
        setStep(0);
        setServerLog(['GET /todos']);
        setLocalLog(['initial pull, 1 request']);
        setCurrent(undefined);
        setRun(prev => prev + 1);
    }

    const pane = (title: ReactNode, count: number, log: string[], highlight: boolean) => <div style={{
        flex: '1 1 260px',
        minWidth: 0,
        border: '2px solid ' + (highlight ? 'var(--color-top)' : '#2c3550'),
        background: '#0a0c14',
        padding: 16,
    }}>
        <b style={{ color: '#fff' }}>{title}</b>
        <div style={{ margin: '8px 0 12px', color: '#fff', fontSize: 34, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
            {count.toLocaleString('en-US')}<span style={{ fontSize: 14, color: '#9aa0b4', fontWeight: 400 }}> {count === 1 ? 'request' : 'requests'}</span>
        </div>
        <div style={{ fontFamily: 'var(--ifm-font-family-monospace)', fontSize: 12, color: '#9aa0b4', minHeight: REQUEST_LOG_LENGTH * 20 }}>
            {log.map((line, i) => <div key={i + line} style={{ color: i === 0 ? '#dfe1ea' : '#9aa0b4', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: '20px' }}>{line}</div>)}
        </div>
    </div>;

    const ratio = localCount > 0 ? serverCount / localCount : 0;
    const finished = step >= REQUEST_SESSION.length;

    return <div ref={containerRef} className="rxui-request-counter" style={{ maxWidth: 860, width: '100%' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 16 }}>
            <div style={{ fontSize: 14, color: '#c9cbd6', minHeight: 22 }}>
                Click {step} of {REQUEST_SESSION.length}{current ? <>: <b style={{ color: '#fff' }}>{current}</b></> : null}
            </div>
            <button type="button" onClick={restart} style={{
                border: '2px solid #2c3550',
                background: 'transparent',
                color: '#fff',
                fontFamily: 'inherit',
                fontSize: 14,
                fontWeight: 700,
                padding: '8px 14px',
                cursor: 'pointer',
            }}>Restart</button>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
            {pane(props.serverTitle ?? 'One request per interaction', serverCount, serverLog, false)}
            {pane(props.localTitle ?? 'Sync with RxDB', localCount, localLog, true)}
        </div>
        <div style={{ marginTop: 12, fontSize: 14, color: '#c9cbd6', minHeight: 22 }}>
            {finished || ratio >= 1.5 ? <><b style={{ color: '#50FA7B' }}>{ratio.toFixed(1)}x fewer requests</b> with sync</> : null}
        </div>
        <div style={{ marginTop: 6, fontSize: 12, color: '#9aa0b4' }}>
            Simulated in this browser tab. The sync side counts the initial pull and one push per second with all changes of that second. Changes of other users arrive over the pull stream.
        </div>
    </div>;
}

const USER_STEPS = [1000, 5000, 10000, 50000, 100000, 500000, 1000000];

function formatUsd(value: number): string {
    if (value >= 100) {
        return '$' + Math.round(value).toLocaleString('en-US');
    }
    return '$' + value.toFixed(2);
}

/**
 * Firestore document reads in us-central1 cost $0.03 per 100,000 reads.
 * See https://cloud.google.com/firestore/pricing
 */
export const DEFAULT_PRICE_PER_MILLION_READS = 0.3;
export const DEFAULT_PRICE_LABEL = 'Firestore document reads in us-central1, $0.03 per 100,000 reads';
export const DEFAULT_PRICE_HREF = 'https://cloud.google.com/firestore/pricing';

/**
 * Estimates the monthly cost of document reads on a cloud database.
 * Cloud-first: every read goes to the server.
 * Local-first: reads run on the device, the server only sends the
 * changed documents to each user.
 */
export function CostCalculator(props: {
    pricePerMillionReads?: number;
    priceLabel?: ReactNode;
    priceHref?: string;
}) {
    const price = props.pricePerMillionReads ?? DEFAULT_PRICE_PER_MILLION_READS;
    const priceHref = props.priceHref ?? (props.pricePerMillionReads === undefined ? DEFAULT_PRICE_HREF : undefined);
    const [userStep, setUserStep] = useState(3);
    const [readsPerDay, setReadsPerDay] = useState(200);
    const [changesPerDay, setChangesPerDay] = useState(10);
    const users = USER_STEPS[userStep];
    const cloud = users * (readsPerDay + changesPerDay) * 30 / 1000000 * price;
    const local = users * changesPerDay * 30 / 1000000 * price;
    const saved = cloud > 0 ? Math.round((1 - local / cloud) * 100) : 0;

    const slider = (label: ReactNode, value: string, input: ReactNode) => <label style={{ display: 'block', marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 14, color: '#c9cbd6', marginBottom: 6 }}>
            <span>{label}</span>
            <b style={{ color: '#fff', fontVariantNumeric: 'tabular-nums' }}>{value}</b>
        </div>
        {input}
    </label>;
    const rangeStyle: React.CSSProperties = { width: '100%', accentColor: '#ED168F' };

    return <div className="rxui-cost-calculator" style={{ ...semStyles.card, maxWidth: 860, width: '100%' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))', gap: 24 }}>
            <div>
                {slider('Monthly active users', users.toLocaleString('en-US'),
                    <input type="range" min={0} max={USER_STEPS.length - 1} step={1} value={userStep} onChange={e => setUserStep(Number(e.target.value))} style={rangeStyle} />)}
                {slider('Documents read per user per day', readsPerDay.toLocaleString('en-US'),
                    <input type="range" min={10} max={2000} step={10} value={readsPerDay} onChange={e => setReadsPerDay(Number(e.target.value))} style={rangeStyle} />)}
                {slider('Documents changed per user per day', changesPerDay.toLocaleString('en-US'),
                    <input type="range" min={1} max={200} step={1} value={changesPerDay} onChange={e => setChangesPerDay(Number(e.target.value))} style={rangeStyle} />)}
            </div>
            <div style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
                <div style={{ border: '2px solid #2c3550', background: '#0a0c14', padding: 14 }}>
                    <div style={{ color: '#9aa0b4', fontSize: 13 }}>Cloud-first, every read hits the server</div>
                    <div style={{ color: '#fff', fontSize: 28, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{formatUsd(cloud)}<span style={{ fontSize: 14, color: '#9aa0b4', fontWeight: 400 }}> / month</span></div>
                </div>
                <div style={{ border: '2px solid var(--color-top)', background: '#0a0c14', padding: 14 }}>
                    <div style={{ color: '#9aa0b4', fontSize: 13 }}>Local-first with RxDB, only changes are synced</div>
                    <div style={{ color: '#fff', fontSize: 28, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{formatUsd(local)}<span style={{ fontSize: 14, color: '#9aa0b4', fontWeight: 400 }}> / month</span></div>
                    <div style={{ color: '#50FA7B', fontSize: 14, fontWeight: 700 }}>{saved}% fewer server reads</div>
                </div>
            </div>
        </div>
        <div style={{ marginTop: 8, fontSize: 12, color: '#9aa0b4' }}>
            Based on {props.priceLabel ?? (props.pricePerMillionReads === undefined ? DEFAULT_PRICE_LABEL : <>${price.toFixed(2)} per 1 million document reads</>)}
            {priceHref ? <> (<a href={priceHref} {...linkProps(priceHref)}>pricing</a>)</> : null}. Storage, writes and bandwidth are not included.
        </div>
    </div>;
}

export type PipelineStage = { label: string; text?: ReactNode; code: string; output?: string; };

export const DEFAULT_PIPELINE_STAGES: PipelineStage[] = [
    {
        label: 'Insert',
        text: 'The document is validated against the schema.',
        code: 'await myDatabase.todos.insert({\n    id: \'todo1\',\n    name: \'Learn RxDB\',\n    done: false\n});',
        output: '{ id: \'todo1\', name: \'Learn RxDB\', done: false }'
    },
    {
        label: 'Store',
        text: 'The RxStorage writes the document to the device.',
        code: 'const myDatabase = await createRxDatabase({\n    name: \'mydatabase\',\n    storage: getRxStorageLocalstorage()\n});',
        output: 'localStorage: mydatabase-todos -> [todo1]'
    },
    {
        label: 'Query',
        text: 'The query runs on the local data, without a network request.',
        code: 'const query = myDatabase.todos.find({\n    selector: { done: false }\n});',
        output: '[{ id: \'todo1\', name: \'Learn RxDB\', done: false }]'
    },
    {
        label: 'Observe',
        text: 'The $ observable emits the result and every later change.',
        code: 'query.$.subscribe(todos => {\n    renderList(todos);\n});',
        output: 'emit: 1 todo'
    },
    {
        label: 'Render',
        text: 'The UI renders from the emitted result.',
        code: 'function renderList(todos) {\n    list.innerHTML = todos\n        .map(todo => \'<li>\' + todo.name + \'</li>\')\n        .join(\'\');\n}',
        output: '<li>Learn RxDB</li>'
    },
    {
        label: 'Replicate',
        text: 'The replication pushes the change to your backend when the device is online.',
        code: 'replicateRxCollection({\n    collection: myDatabase.todos,\n    replicationIdentifier: \'todos-sync\',\n    push: { handler: pushHandler }\n});',
        output: 'push: [{ id: \'todo1\', ... }]'
    }
];

/**
 * The path of one document through RxDB, one tab per stage,
 * with the code of the stage and the data it produces.
 */
export function DataFlowPipeline(props: { stages?: PipelineStage[]; trackingId: string; }) {
    const stages = props.stages ?? DEFAULT_PIPELINE_STAGES;
    const preStyle: React.CSSProperties = {
        margin: 0,
        padding: '14px 16px',
        background: 'var(--bg-color-code)',
        border: '2px solid #2c3550',
        fontSize: 14,
        lineHeight: 1.6,
        color: 'var(--shiki-foreground)',
        whiteSpace: 'pre-wrap',
        overflowWrap: 'break-word',
        borderRadius: 0,
    };
    return <div className="rxui-data-flow-pipeline" style={{ maxWidth: 860, width: '100%' }}>
        <Tabs
            small
            dark={false}
            onChange={key => triggerTrackingEvent(props.trackingId + '_' + key, 0.1)}
            items={stages.map((stage, i) => ({
                key: String(i),
                label: (i + 1) + '. ' + stage.label,
                children: <div>
                    {stage.text ? <p style={{ margin: '0 0 14px 0', color: '#c9cbd6', fontSize: 15 }}>{stage.text}</p> : null}
                    <pre style={preStyle}><code style={{ background: 'transparent', border: 'none', padding: 0, fontSize: 'inherit' }}>{highlightCode(stage.code)}</code></pre>
                    {stage.output ? <>
                        <div style={{ margin: '14px 0 6px 0', color: '#9aa0b4', fontSize: 13, fontWeight: 700 }}>Result</div>
                        <pre style={{ ...preStyle, background: '#0a0c14', color: '#50FA7B' }}>{stage.output}</pre>
                    </> : null}
                </div>
            }))}
        />
    </div>;
}

export type CompatGroup = { title: ReactNode; items: { label: string; href: string; icon?: string; }[]; };

export const DEFAULT_COMPAT_GROUPS: CompatGroup[] = [
    {
        title: 'Runtimes',
        items: [
            { label: 'Browser', href: '/articles/browser-database.html', icon: '/files/icons/browser.svg' },
            { label: 'Node.js', href: '/nodejs-database.html', icon: '/files/icons/nodejs.svg' },
            { label: 'Electron', href: '/electron.html', icon: '/files/icons/electron.svg' },
            { label: 'React Native', href: '/react-native-database.html', icon: '/files/icons/react.svg' },
            { label: 'Capacitor', href: '/capacitor-database.html', icon: '/files/icons/capacitor.svg' },
            { label: 'Deno', href: '/rx-storage-denokv.html', icon: '/files/icons/deno.svg' },
        ]
    },
    {
        title: 'Frameworks',
        items: [
            { label: 'React', href: '/articles/react-database.html', icon: '/files/icons/react.svg' },
            { label: 'Angular', href: '/articles/angular-database.html', icon: '/files/icons/angular.svg' },
            { label: 'Vue', href: '/articles/vue-database.html', icon: '/files/icons/vuejs.svg' },
            { label: 'Ionic', href: '/articles/ionic-database.html', icon: '/files/icons/ionic.svg' },
            { label: 'Flutter', href: '/articles/flutter-database.html', icon: '/files/icons/flutter.svg' },
        ]
    },
    {
        title: 'Storages',
        items: [
            { label: 'localStorage', href: '/rx-storage-localstorage.html', icon: '/files/icons/browser.svg' },
            { label: 'IndexedDB', href: '/rx-storage-indexeddb.html', icon: '/files/icons/indexeddb.svg' },
            { label: 'Dexie.js', href: '/rx-storage-dexie.html', icon: '/files/icons/dexie.svg' },
            { label: 'OPFS', href: '/rx-storage-opfs.html', icon: '/files/icons/browser.svg' },
            { label: 'SQLite', href: '/rx-storage-sqlite.html', icon: '/files/icons/sqlite.svg' },
            { label: 'Memory', href: '/rx-storage-memory.html' },
        ]
    },
    {
        title: 'Sync backends',
        items: [
            { label: 'HTTP', href: '/replication-http.html', icon: '/files/icons/http.svg' },
            { label: 'GraphQL', href: '/replication-graphql.html', icon: '/files/icons/graphql.svg' },
            { label: 'CouchDB', href: '/replication-couchdb.html', icon: '/files/icons/couchdb.svg' },
            { label: 'Firestore', href: '/replication-firestore.html', icon: '/files/icons/firebase.svg' },
            { label: 'Supabase', href: '/replication-supabase.html', icon: '/files/icons/supabase.svg' },
            { label: 'MongoDB', href: '/replication-mongodb.html', icon: '/files/icons/mongodb-icon.svg' },
            { label: 'WebRTC', href: '/replication-webrtc.html', icon: '/files/icons/webrtc.svg' },
            { label: 'NATS', href: '/replication-nats.html', icon: '/files/icons/nats.svg' },
        ]
    }
];

/**
 * Rows of runtimes, frameworks, storages and sync backends,
 * each linking to its docs page.
 */
export function CompatGrid(props: { groups?: CompatGroup[]; }) {
    const groups = props.groups ?? DEFAULT_COMPAT_GROUPS;
    const onDark = useContext(SemOnDarkContext);
    return <div className="rxui-compat-grid" style={{ display: 'grid', gap: 20, width: '100%' }}>
        {groups.map((group, gi) => <div key={gi}>
            <div style={{ color: '#9aa0b4', fontSize: 13, fontWeight: 700, letterSpacing: 1, marginBottom: 10 }}>{group.title}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap' }}>
                {group.items.map(item => <a
                    key={item.label}
                    href={item.href}
                    {...linkProps(item.href)}
                    style={{ color: 'inherit', textDecoration: 'none' }}
                >
                    <Tag dark={onDark} img={item.icon}>{item.label}</Tag>
                </a>)}
            </div>
        </div>)}
    </div>;
}

export type MetricStory = { metric: ReactNode; text: ReactNode; label?: string; href?: string; source?: { href: string; text: ReactNode; }; };

/**
 * Short customer cards that lead with one number.
 * `label` selects the company logo and name from REVIEW_ITEMS.
 */
export function MetricStoryCards(props: { items: MetricStory[]; }) {
    return <div className="rxui-metric-story-cards" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(260px, 100%), 1fr))', gap: 20, width: '100%' }}>
        {props.items.map((item, i) => {
            const review = item.label ? REVIEW_ITEMS.find(r => r.label === item.label) : undefined;
            return <div key={i} style={{ ...semStyles.card, display: 'flex', flexDirection: 'column' }}>
                <div style={{
                    fontSize: 40,
                    fontWeight: 800,
                    lineHeight: 1.1,
                    background: 'linear-gradient(90deg, var(--color-top), var(--color-middle))',
                    WebkitBackgroundClip: 'text',
                    backgroundClip: 'text',
                    color: 'transparent',
                    marginBottom: 10,
                }}>{item.metric}</div>
                <p style={{ margin: '0 0 16px 0', color: '#dfe1ea', fontSize: 15, lineHeight: 1.6 }}>{item.text}</p>
                <div style={{ marginTop: 'auto', display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, color: '#9aa0b4', flexWrap: 'wrap' }}>
                    {review ? <><ReviewLogo review={review} /><b style={{ color: '#fff' }}>{review.label}</b></> : null}
                    {item.source ? <a href={item.source.href} {...linkProps(item.source.href)} style={{ fontSize: 13 }}>{item.source.text}</a> : null}
                    {item.href ? <a href={item.href} {...linkProps(item.href)} style={{ marginLeft: 'auto', fontWeight: 700 }}>Read more<SemArrow /></a> : null}
                </div>
            </div>;
        })}
    </div>;
}

/**
 * A claim with the customer quote that backs it directly below.
 * The quote comes from REVIEW_ITEMS. `excerpt` shows a part of it.
 */
export function InlineProof(props: { title: ReactNode; text?: ReactNode; label: string; excerpt?: string; }) {
    const review = REVIEW_ITEMS.find(r => r.label === props.label);
    return <div className="rxui-inline-proof" style={{ maxWidth: 720 }}>
        <h3 style={{ fontSize: 22, margin: '0 0 8px 0', color: '#fff' }}>{props.title}</h3>
        {props.text ? <p style={{ margin: '0 0 16px 0', color: '#c9cbd6', fontSize: 16, lineHeight: 1.6 }}>{props.text}</p> : null}
        {review ? <figure style={{ margin: 0, borderLeft: '4px solid var(--color-top)', background: '#141826', padding: '14px 18px' }}>
            <IconQuoteStart style={{ marginBottom: 8, width: 18, height: 18 }} />
            <blockquote style={{ margin: 0, padding: 0, border: 'none', background: 'transparent', color: '#dfe1ea', fontSize: 15, lineHeight: 1.6 }}>
                {props.excerpt ?? review.description.trim()}
            </blockquote>
            <figcaption style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 10, color: '#9aa0b4', fontSize: 13 }}>
                <ReviewLogo review={review} size={24} />
                <span><b style={{ color: '#fff' }}>{review.label}</b> ({review.location})</span>
            </figcaption>
        </figure> : null}
    </div>;
}

export type SecurityIcon = 'encryption' | 'storage' | 'replication' | 'code' | 'github';
export type SecurityFact = { title: ReactNode; text: ReactNode; href?: string; icon?: SecurityIcon; };

const SECURITY_ICONS: Record<SecurityIcon, () => React.JSX.Element> = {
    encryption: IconEncryption,
    storage: IconStorage,
    replication: IconReplication,
    code: IconCode,
    github: IconGithub,
};

export const DEFAULT_SECURITY_FACTS: SecurityFact[] = [
    { icon: 'storage', title: 'Data stays on the device', text: 'RxDB stores the data in a storage on the device. There is no RxDB cloud service that receives your data.', href: '/rx-storage.html' },
    { icon: 'replication', title: 'Your own backend', text: 'Documents are only sent to the backend you replicate with, for example your own HTTP server, CouchDB or Supabase.', href: '/replication.html' },
    { icon: 'encryption', title: 'Encryption at rest', text: 'The encryption plugin encrypts document fields before they are written to the storage.', href: '/encryption.html' },
    { icon: 'github', title: 'Open source core', text: 'The core is open source under the Apache 2.0 license, so you can audit the code.', href: '/code/' },
];

/**
 * Facts about where the data lives and who can read it.
 */
export function SecurityTrust(props: { items?: SecurityFact[]; }) {
    const items = props.items ?? DEFAULT_SECURITY_FACTS;
    return <div className="rxui-security-trust" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))', gap: 20, width: '100%' }}>
        {items.map((item, i) => {
            const Icon = item.icon ? SECURITY_ICONS[item.icon] : undefined;
            return <div key={i} style={{ ...semStyles.card, display: 'flex', flexDirection: 'column' }}>
                {Icon ? <div className="rxui-security-trust-icon" style={{
                    width: 44,
                    height: 44,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    border: '2px solid #2c3550',
                    marginBottom: 14,
                }}><Icon /></div> : null}
                <h3 style={{ fontSize: 18, margin: '0 0 8px 0', color: '#fff' }}>{item.title}</h3>
                <p style={{ margin: 0, color: '#c9cbd6', fontSize: 15, lineHeight: 1.6 }}>{item.text}</p>
                {item.href ? <a href={item.href} {...linkProps(item.href)} style={{ marginTop: 'auto', paddingTop: 12, fontWeight: 700, fontSize: 14 }}>Learn more<SemArrow /></a> : null}
            </div>;
        })}
    </div>;
}

/**
 * The Pipedrive web form "rxdb.info - Talk to the maintainer" where the
 * visitor describes the project before a call is planned.
 */
export const BOOK_A_CALL_FORM_URL = 'https://webforms.pipedrive.com/f/6rAwrLY1yPtmmfO5MYWfDsK5UqDBgFT7EA8fd9Fvnanhf2iWcQSLV5WrEkp64FJSwP';

/**
 * Opens the request form in the same modal as the request forms of the
 * premium page. The form is only loaded after the click.
 */
export function BookACall(props: { title?: ReactNode; text?: ReactNode; url?: string; buttonLabel?: ReactNode; trackingId: string; }) {
    const [open, setOpen] = useState(false);
    const url = props.url ?? BOOK_A_CALL_FORM_URL;
    if (!url) {
        return null;
    }
    return <div className="rxui-book-a-call" style={{ ...semStyles.card, maxWidth: 860, width: '100%' }}>
        <div style={{ color: '#fff', fontWeight: 700, fontSize: 20, marginBottom: 6 }}>{props.title ?? 'Talk to the maintainer'}</div>
        <p style={{ margin: '0 0 18px 0', color: '#c9cbd6', fontSize: 15, lineHeight: 1.6 }}>
            {props.text ?? 'Tell us what you want to build. We answer with the next steps for RxDB Premium, a support contract or an architecture review.'}
        </p>
        <Button primary onClick={() => {
            triggerTrackingEvent(props.trackingId, 0.5);
            setOpen(true);
        }}>{props.buttonLabel ?? 'Describe your project'}</Button>
        <IframeFormModal
            open={open}
            onClose={() => setOpen(false)}
            iframeUrl={url}
            eventId="book_a_call_form"
            focusEventType="book_a_call_form_focus_x_sec"
        />
    </div>;
}

export type MigrateFromItem = { label: string; href: string; icon?: string; text?: ReactNode; };

export const DEFAULT_MIGRATE_FROM: MigrateFromItem[] = [
    { label: 'PouchDB', href: '/articles/alternatives/pouchdb-alternative.html', icon: '/files/icons/pouchdb.svg', text: 'Keep the CouchDB replication.' },
    { label: 'Dexie.js', href: '/articles/alternatives/dexie-alternative.html', icon: '/files/icons/dexie.svg', text: 'Keep IndexedDB, add queries and sync.' },
    { label: 'Firestore', href: '/articles/firestore-alternative.html', icon: '/files/icons/firebase.svg', text: 'Keep Firestore as the backend.' },
    { label: 'Realm', href: '/articles/realm-to-rxdb-migration.html', icon: '/files/icons/mongodb-icon.svg', text: 'Move off the deprecated Realm sync.' },
    { label: 'WatermelonDB', href: '/articles/alternatives/watermelondb-alternative.html', icon: '/files/alternatives/watermelondb.svg', text: 'Use the same data layer on web and mobile.' },
];

/**
 * One card per tool the visitor might migrate from,
 * each linking to the comparison or migration guide.
 */
export function MigrateFrom(props: { items?: MigrateFromItem[]; trackingId: string; }) {
    const items = props.items ?? DEFAULT_MIGRATE_FROM;
    return <div className="rxui-migrate-from" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: 16, width: '100%' }}>
        {items.map(item => <a
            key={item.label}
            href={item.href}
            {...linkProps(item.href)}
            onClick={() => triggerTrackingEvent(props.trackingId, 0.3)}
            style={{ ...semStyles.card, display: 'flex', flexDirection: 'column', gap: 8, textDecoration: 'none', color: '#fff' }}
        >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {item.icon ? <img src={item.icon} alt="" loading="lazy" style={{ width: 28, height: 28, objectFit: 'contain' }} /> : null}
                <b style={{ fontSize: 17, color: '#fff' }}>From {item.label}</b>
            </div>
            {item.text ? <span style={{ color: '#c9cbd6', fontSize: 14, lineHeight: 1.5 }}>{item.text}</span> : null}
            <span style={{ marginTop: 'auto', color: 'var(--color-top)', fontWeight: 700, fontSize: 14 }}>Read the guide<SemArrow /></span>
        </a>)}
    </div>;
}
