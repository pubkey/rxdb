import React, { ReactNode } from 'react';
import { semStyles } from './sem-sections';
import { highlightCode } from './sem-code';
import { GITHUB_ICON_PATH } from './agent-icons';
import { REVIEW_ITEMS } from '../review-block';
import { SOCIAL_PROOF_VALUES } from '../social-proof-values';
import { triggerTrackingEvent } from '../trigger-event';
import { outboundProps } from './sem-inline';
import { ANIMATION_GROUPS } from '../animations';
import { DocsAnimation } from '../docs-animation';
import {
    NON_PREMIUM_COLLECTION_LIMIT,
    PRICE_PRO_MONTHLY
} from '../../constants';
import { SemArrow, SemCheckMarker } from './sem-icons';

/**
 * Blocks for the data-driven SEM pages: case study card, GitHub star
 * button, pricing teaser, docs animation, code diff and announcement bar.
 */

export function CaseStudyCard(props: {
    label: string;
    result: ReactNode;
    href: string;
    linkText?: ReactNode;
    trackingId: string;
}) {
    const review = REVIEW_ITEMS.find(item => item.label === props.label);
    return <a className="rxui-case-study"
        href={props.href}
        {...outboundProps(props.href)}
        onClick={() => triggerTrackingEvent(props.trackingId, 0.3)}
        style={{
            ...semStyles.card,
            display: 'flex',
            flexWrap: 'wrap',
            gap: 24,
            alignItems: 'center',
            textDecoration: 'none',
            borderColor: 'var(--color-top)',
            maxWidth: 860,
        }}
    >
        {review?.logo ? <span style={{
            background: review.logoStyle.includes('black') ? '#1c2233' : '#e9eaf0',
            width: 120,
            height: 72,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
        }}>
            <img src={review.logo} alt={review.label} loading="lazy" style={{ maxWidth: 96, maxHeight: 44, objectFit: 'contain', filter: 'grayscale(100%)' }} />
        </span> : null}
        <span style={{ flex: '1 1 300px', minWidth: 0 }}>
            <span style={{ ...semStyles.eyebrow, display: 'block', marginBottom: 8 }}>
                Case Study{review ? ': ' + review.label + ' (' + review.location + ')' : ''}
            </span>
            <span style={{ display: 'block', color: '#fff', fontSize: 19, lineHeight: 1.45, fontWeight: 700 }}>{props.result}</span>
            <span style={{ display: 'block', marginTop: 10, color: 'var(--color-top)', fontSize: 15, fontWeight: 700 }}>
                {props.linkText ?? 'Read the case study'}<SemArrow />
            </span>
        </span>
    </a>;
}

export function GithubStarsButton(props: { label?: ReactNode; trackingId: string; }) {
    return <a className="rxui-github-stars"
        href="/code/"
        target="_blank"
        rel="noopener"
        onClick={() => triggerTrackingEvent(props.trackingId, 0.3)}
        style={{
            display: 'inline-flex',
            alignItems: 'stretch',
            border: '2px solid #fff',
            color: '#fff',
            textDecoration: 'none',
            fontWeight: 700,
            fontSize: 15,
        }}
    >
        <span style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px' }}>
            <svg viewBox="0 0 24 24" width={20} height={20} fill="currentColor" aria-hidden="true">
                <path d={GITHUB_ICON_PATH} />
            </svg>
            {props.label ?? 'Star on GitHub'}
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', borderLeft: '2px solid #fff', background: '#141826' }}>
            <img src="/files/icons/github-star-with-logo.svg" alt="GitHub stars" width={20} height={20} loading="lazy" style={{ display: 'block' }} />
            {SOCIAL_PROOF_VALUES.github.toLocaleString('en-US')}
        </span>
    </a>;
}

const DEFAULT_FREE_ITEMS = [
    'RxDB core, replication and schema migrations',
    'localStorage, Dexie.js and memory storages',
    'Up to ' + NON_PREMIUM_COLLECTION_LIMIT + ' open collections',
];
const DEFAULT_PREMIUM_ITEMS = [
    'IndexedDB, OPFS, SQLite and Filesystem storages',
    'WebCrypto encryption and fulltext search',
    'Unlimited developers',
];

export function PricingTeaser(props: {
    free?: { title?: ReactNode; items?: ReactNode[]; };
    premium?: { title?: ReactNode; items?: ReactNode[]; };
    href?: string;
    linkText?: ReactNode;
    trackingId: string;
}) {
    const column = (
        name: string,
        price: ReactNode,
        priceNote: string,
        title: ReactNode | undefined,
        items: ReactNode[],
        highlight: boolean
    ) => <div style={{
        ...semStyles.card,
        borderColor: highlight ? 'var(--color-top)' : '#2c3550',
        display: 'flex',
        flexDirection: 'column',
    }}>
        <div style={{ color: '#9aa0b4', fontSize: 14, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1 }}>{name}</div>
        <div style={{ color: '#fff', fontSize: 30, fontWeight: 800, margin: '8px 0 2px 0' }}>{price}</div>
        <div style={{ color: '#9aa0b4', fontSize: 13, marginBottom: 14 }}>{priceNote}</div>
        {title ? <div style={{ color: '#fff', fontWeight: 700, marginBottom: 10 }}>{title}</div> : null}
        <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {items.map((item, i) => <li key={i} style={{ display: 'flex', gap: 10, padding: '6px 0', color: '#dfe1ea', fontSize: 15 }}>
                <SemCheckMarker muted={!highlight} />
                <span>{item}</span>
            </li>)}
        </ul>
    </div>;
    return <div className="rxui-pricing-teaser">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))', gap: 20, maxWidth: 860 }}>
            {column('Free', '$0', 'Open-source core, Apache 2.0', props.free?.title, props.free?.items ?? DEFAULT_FREE_ITEMS, false)}
            {column('Premium', 'from $' + PRICE_PRO_MONTHLY, 'per month, billed annually', props.premium?.title, props.premium?.items ?? DEFAULT_PREMIUM_ITEMS, true)}
        </div>
        <a
            href={props.href ?? '/premium/'}
            {...outboundProps(props.href ?? '/premium/')}
            onClick={() => triggerTrackingEvent(props.trackingId, 0.4)}
            style={{ display: 'inline-block', marginTop: 16, fontWeight: 700 }}
        >{props.linkText ?? 'Compare all plans'}<SemArrow /></a>
    </div>;
}

const ANIMATIONS = new Map(
    ANIMATION_GROUPS.flatMap(group => group.animations).map(entry => [entry.name, entry])
);

export function SemAnimation(props: { name: string; caption?: ReactNode; }) {
    const entry = ANIMATIONS.get(props.name);
    if (!entry) {
        return null;
    }
    const Component = entry.component;
    return <div className="rxui-animation">
        <DocsAnimation subtitle={props.caption ?? entry.title} maxWidth={560} maxHeight={320}>
            <Component />
        </DocsAnimation>
    </div>;
}

type DiffLine = { kind: ' ' | '-' | '+'; text: string; };

/**
 * Line diff based on the longest common subsequence.
 * The inputs are short code samples, so O(n*m) is fine.
 */
export function diffLines(before: string, after: string): DiffLine[] {
    const a = before.split('\n');
    const b = after.split('\n');
    const lcs: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
    for (let x = a.length - 1; x >= 0; x--) {
        for (let y = b.length - 1; y >= 0; y--) {
            lcs[x][y] = a[x] === b[y] ? lcs[x + 1][y + 1] + 1 : Math.max(lcs[x + 1][y], lcs[x][y + 1]);
        }
    }
    const out: DiffLine[] = [];
    let i = 0;
    let j = 0;
    while (i < a.length && j < b.length) {
        if (a[i] === b[j]) {
            out.push({ kind: ' ', text: a[i] });
            i++;
            j++;
        } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
            out.push({ kind: '-', text: a[i++] });
        } else {
            out.push({ kind: '+', text: b[j++] });
        }
    }
    while (i < a.length) {
        out.push({ kind: '-', text: a[i++] });
    }
    while (j < b.length) {
        out.push({ kind: '+', text: b[j++] });
    }
    return out;
}

export function CodeDiff(props: { title?: string; before: string; after: string; }) {
    const lines = diffLines(props.before, props.after);
    const removed = lines.filter(l => l.kind === '-').length;
    const added = lines.filter(l => l.kind === '+').length;
    return <div className="rxui-code-diff" style={{ border: '2px solid #2c3550', background: 'var(--bg-color-code)', width: '100%', boxSizing: 'border-box' }}>
        <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            gap: 12,
            padding: '10px 14px',
            borderBottom: '2px solid #2c3550',
            background: '#1d1924',
            fontSize: 13,
            color: '#9aa0b4',
        }}>
            <span>{props.title ?? 'diff'}</span>
            <span><span style={{ color: '#ff5c7a' }}>-{removed}</span> <span style={{ color: '#50FA7B' }}>+{added}</span></span>
        </div>
        <pre style={{ margin: 0, padding: '12px 0', background: 'transparent', border: 'none', fontSize: 14, lineHeight: 1.6, overflowX: 'auto' }}>
            <code style={{ background: 'transparent', border: 'none', padding: 0, display: 'block', minWidth: 'fit-content' }}>
                {lines.map((line, i) => <div key={i} style={{
                    display: 'flex',
                    padding: '0 16px 0 0',
                    background: line.kind === '-' ? 'rgba(255, 92, 122, 0.14)' : line.kind === '+' ? 'rgba(80, 250, 123, 0.10)' : 'transparent',
                    borderLeft: '3px solid ' + (line.kind === '-' ? '#ff5c7a' : line.kind === '+' ? '#50FA7B' : 'transparent'),
                }}>
                    <span style={{
                        width: 28,
                        flexShrink: 0,
                        textAlign: 'center',
                        color: line.kind === '-' ? '#ff5c7a' : line.kind === '+' ? '#50FA7B' : '#5b6380',
                        userSelect: 'none',
                    }}>{line.kind}</span>
                    <span style={{ whiteSpace: 'pre', color: 'var(--shiki-foreground)' }}>{highlightCode(line.text)}</span>
                </div>)}
            </code>
        </pre>
    </div>;
}

export function AnnouncementBar(props: {
    text: ReactNode;
    href?: string;
    linkText?: ReactNode;
    trackingId: string;
}) {
    return <div className="rxui-announcement" style={{
        background: 'linear-gradient(90deg, rgba(237, 22, 143, 0.18), rgba(117, 42, 138, 0.18))',
        borderBottom: '2px solid #2c3550',
        padding: '10px 16px',
        textAlign: 'center',
        fontSize: 14,
        color: '#fff',
    }}>
        <span style={{
            display: 'inline-block',
            background: 'var(--color-top)',
            color: '#fff',
            fontSize: 11,
            fontWeight: 800,
            padding: '2px 8px',
            marginRight: 10,
            letterSpacing: 1,
        }}>NEW</span>
        {props.text}
        {props.href ? <a
            href={props.href}
            {...outboundProps(props.href)}
            onClick={() => triggerTrackingEvent(props.trackingId, 0.2)}
            style={{ marginLeft: 10, fontWeight: 700, whiteSpace: 'nowrap' }}
        >{props.linkText ?? 'Read more'}<SemArrow /></a> : null}
    </div>;
}
