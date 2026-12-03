import React, { CSSProperties, ReactNode, useEffect, useRef, useState } from 'react';
import Layout from '@theme/Layout';
import Head from '@docusaurus/Head';
import { Button } from '../button';
import { Faq, FaqItem } from '../faq';
import { ComparisonTable, ComparisonRow } from '../comparison-table';
import { REVIEW_ITEMS } from '../review-block';
import { SOCIAL_PROOF_VALUES } from '../social-proof-values';
import { triggerTrackingEvent } from '../trigger-event';
import { outboundProps } from './sem-inline';
import { SemCode } from './sem-code';
import { VideoModal } from '../video-box';
import { AGENT_ICONS, AgentIconKey } from './agent-icons';

/**
 * Building blocks for the SEM (Google Ads) landingpage templates.
 * Every template in src/pages/sem/templates/ is composed of these
 * sections so that layouts can be iterated by reordering or swapping
 * sections instead of copying the homepage.
 *
 * Design rules from docs-src/AGENTS.md apply: square corners,
 * 2px borders, the pink-to-purple gradient for the primary action.
 */

const MAX_WIDTH = 1140;


/**
 * Some review logos are white and need a dark background,
 * others are dark and need a light one. REVIEW_ITEMS tells which.
 */
function logoBackground(item: { logoStyle: string; }): string {
    return item.logoStyle.includes('black') ? '#1c2233' : '#e9eaf0';
}

export const semStyles: Record<string, CSSProperties> = {
    section: {
        width: '100%',
        padding: '72px 16px',
        boxSizing: 'border-box',
    },
    inner: {
        maxWidth: MAX_WIDTH,
        margin: '0 auto',
    },
    eyebrow: {
        display: 'inline-block',
        fontSize: 13,
        fontWeight: 700,
        letterSpacing: 1.5,
        textTransform: 'uppercase',
        color: 'var(--color-top)',
        marginBottom: 14,
    },
    h2: {
        fontSize: 32,
        lineHeight: 1.25,
        fontWeight: 700,
        margin: '0 0 20px 0',
        color: '#fff',
    },
    lead: {
        fontSize: 18,
        lineHeight: 1.6,
        color: '#c9cbd6',
        margin: 0,
    },
    card: {
        border: '2px solid #2c3550',
        background: '#141826',
        padding: 24,
        boxSizing: 'border-box',
    },
};

export type SemBackground = 'darkest' | 'dark' | 'gradient';

function backgroundOf(bg: SemBackground = 'darkest'): string {
    switch (bg) {
        case 'dark':
            return 'var(--bg-color)';
        case 'gradient':
            return 'linear-gradient(135deg, #752a8a 0%, #b2218b 50%, #ED168F 100%)';
        default:
            return 'var(--bg-color-dark)';
    }
}

/**
 * Page shell. With `focused` the regular docs navbar and footer are
 * hidden and replaced by a slim header with one call to action, so the
 * visitor from the ad has no exits besides the conversion goal.
 */
export function SemLayout(props: {
    metaTitle: string;
    metaDescription: string;
    focused?: boolean;
    headerCta?: { label: string; href: string; };
    children: ReactNode;
}) {
    return <>
        <Head>
            <body className={'homepage sem-template' + (props.focused ? ' sem-focused' : '')} />
            <meta name="robots" content="noindex, nofollow" />
            {props.focused ? <style>{`
                .sem-focused .navbar, .sem-focused footer, .sem-focused .call-to-action-popup { display: none !important; }
            `}</style> : null}
        </Head>
        <Layout
            title={props.metaTitle}
            description={props.metaDescription}
            noFooter={props.focused}
        >
            {props.focused ? <SemSlimHeader cta={props.headerCta} /> : null}
            <main style={{ background: 'var(--bg-color-dark)' }}>
                {props.children}
            </main>
        </Layout>
    </>;
}

export function SemSlimHeader(props: { cta?: { label: string; href: string; }; }) {
    return <div style={{
        position: 'sticky',
        top: 0,
        zIndex: 50,
        background: 'rgba(13, 15, 24, 0.92)',
        backdropFilter: 'blur(6px)',
        borderBottom: '2px solid #1c2233',
    }}>
        <div style={{
            ...semStyles.inner,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
        }}>
            <a href="/" style={{ display: 'flex', alignItems: 'center' }}>
                <img src="/files/logo/logo_text_white.svg" alt="RxDB" style={{ height: 30 }} />
            </a>
            {props.cta ? <Button primary href={props.cta.href} target={outboundProps(props.cta.href).target}
                style={{ height: 38, fontSize: 14 }}
                onClick={() => triggerTrackingEvent('sem_header_cta', 0.4)}
            >{props.cta.label}</Button> : null}
        </div>
    </div>;
}

export function SemSection(props: {
    bg?: SemBackground;
    id?: string;
    eyebrow?: ReactNode;
    title?: ReactNode;
    lead?: ReactNode;
    centered?: boolean;
    compact?: boolean;
    children?: ReactNode;
}) {
    return <section id={props.id} style={{
        ...semStyles.section,
        padding: props.compact ? '40px 16px' : semStyles.section.padding,
        background: backgroundOf(props.bg),
    }}>
        <div style={semStyles.inner}>
            {(props.eyebrow || props.title || props.lead) ? <div style={{
                textAlign: props.centered ? 'center' : 'left',
                maxWidth: props.centered ? 760 : 820,
                margin: props.centered ? '0 auto 40px auto' : '0 0 40px 0',
            }}>
                {props.eyebrow ? <div style={semStyles.eyebrow}>{props.eyebrow}</div> : null}
                {props.title ? <h2 style={semStyles.h2} className="sem-h2">{props.title}</h2> : null}
                {props.lead ? <p style={semStyles.lead}>{props.lead}</p> : null}
            </div> : null}
            {props.children}
        </div>
    </section>;
}

/**
 * Copyable install command, the most common first action of a developer.
 */
export function InstallCommand(props: { command?: string; }) {
    const command = props.command ?? 'npm install rxdb rxjs';
    const [copied, setCopied] = useState(false);
    return <div style={{
        display: 'flex',
        alignItems: 'stretch',
        border: '2px solid #2c3550',
        background: '#0a0c14',
        fontSize: 15,
        maxWidth: 420,
        width: '100%',
    }}>
        <code style={{
            flex: 1,
            minWidth: 0,
            background: 'transparent',
            border: 'none',
            padding: '11px 14px',
            color: '#fff',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
        }}><span style={{ color: 'var(--color-top)' }}>$</span> {command}</code>
        <button
            type="button"
            onClick={() => {
                navigator.clipboard?.writeText(command);
                setCopied(true);
                triggerTrackingEvent('sem_install_copy', 0.3);
                setTimeout(() => setCopied(false), 1500);
            }}
            style={{
                border: 'none',
                borderLeft: '2px solid #2c3550',
                background: '#141826',
                color: copied ? '#50FA7B' : '#fff',
                cursor: 'pointer',
                fontFamily: 'inherit',
                fontSize: 13,
                fontWeight: 700,
                width: 72,
                padding: 0,
                flexShrink: 0,
            }}
        >{copied ? 'Copied' : 'Copy'}</button>
    </div>;
}

export type SemCta = {
    label: ReactNode;
    href: string;
    trackingId: string;
};

export function CtaRow(props: {
    primary: SemCta;
    secondary?: SemCta;
    note?: ReactNode;
    centered?: boolean;
}) {
    const secondary = props.secondary;
    return <div style={{ textAlign: props.centered ? 'center' : 'left' }}>
        <div style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 12,
            justifyContent: props.centered ? 'center' : 'flex-start',
        }}>
            <Button primary href={props.primary.href} target={outboundProps(props.primary.href).target}
                onClick={() => triggerTrackingEvent(props.primary.trackingId, 0.4)}
            >{props.primary.label}</Button>
            {secondary ? <Button href={secondary.href} target={outboundProps(secondary.href).target}
                onClick={() => triggerTrackingEvent(secondary.trackingId, 0.2)}
            >{secondary.label}</Button> : null}
        </div>
        {props.note ? <div style={{ marginTop: 12, fontSize: 13, color: '#9aa0b4' }}>{props.note}</div> : null}
    </div>;
}

/**
 * Hero with copy on the left and a visual (code, diagram, table)
 * on the right. Stacks on mobile.
 */
export function SplitHero(props: {
    eyebrow?: ReactNode;
    iconUrl?: string;
    title: ReactNode;
    text: ReactNode;
    bullets?: ReactNode[];
    below?: ReactNode;
    visual: ReactNode;
    visualWidth?: number;
}) {
    return <section className="sem-hero" style={{
        ...semStyles.section,
        background: 'radial-gradient(ellipse at 85% 0%, rgba(178, 33, 139, 0.28), transparent 55%), linear-gradient(to bottom, #0f1424, #0D0F18)',
    }}>
        <div style={{ ...semStyles.inner, display: 'flex', flexWrap: 'wrap', gap: 48, alignItems: 'center' }}>
            <div style={{ flex: '1 1 420px', minWidth: 0 }}>
                {props.iconUrl ? <img src={props.iconUrl} alt="" style={{ display: 'block', height: 44, marginBottom: 18 }} /> : null}
                {props.eyebrow ? <div style={semStyles.eyebrow}>{props.eyebrow}</div> : null}
                <h1 className="sem-h1" style={{
                    fontSize: 44,
                    lineHeight: 1.15,
                    margin: '0 0 20px 0',
                    color: '#fff',
                }}>{props.title}</h1>
                <p style={{ ...semStyles.lead, marginBottom: props.bullets ? 8 : 28 }}>{props.text}</p>
                {props.bullets ? <ul style={{ listStyle: 'none', padding: 0, margin: '18px 0 26px 0' }}>
                    {props.bullets.map((bullet, i) => <li key={i} style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 10, color: '#fff', fontWeight: 700 }}>
                        <span style={{ width: 10, height: 10, background: 'var(--color-top)', flexShrink: 0 }} />
                        {bullet}
                    </li>)}
                </ul> : null}
                {props.below}
            </div>
            <div style={{ flex: `1 1 ${props.visualWidth ?? 460}px`, minWidth: 0 }}>
                {props.visual}
            </div>
        </div>
    </section>;
}

export function CenteredHero(props: {
    eyebrow?: ReactNode;
    title: ReactNode;
    text: ReactNode;
    below?: ReactNode;
    visual?: ReactNode;
}) {
    return <section className="sem-hero" style={{
        ...semStyles.section,
        background: 'radial-gradient(ellipse at 50% -10%, rgba(237, 22, 143, 0.30), transparent 60%), #0D0F18',
        textAlign: 'center',
    }}>
        <div style={{ ...semStyles.inner, maxWidth: 860 }}>
            {props.eyebrow ? <div style={semStyles.eyebrow}>{props.eyebrow}</div> : null}
            <h1 className="sem-h1" style={{ fontSize: 48, lineHeight: 1.15, margin: '0 0 22px 0', color: '#fff' }}>{props.title}</h1>
            <p style={{ ...semStyles.lead, fontSize: 19, marginBottom: 32 }}>{props.text}</p>
            {props.below}
        </div>
        {props.visual ? <div style={{ ...semStyles.inner, marginTop: 48 }}>{props.visual}</div> : null}
    </section>;
}

/**
 * Thin strip with verifiable numbers directly below the hero.
 */
export function ProofBar(props: { items?: { value: ReactNode; label: ReactNode; }[]; }) {
    const items = props.items ?? [
        { value: SOCIAL_PROOF_VALUES.github.toLocaleString('en-US'), label: 'GitHub stars' },
        { value: SOCIAL_PROOF_VALUES.discord.toLocaleString('en-US'), label: 'Discord members' },
        { value: 'Since 2016', label: 'in production use' },
        { value: 'Apache 2.0', label: 'open-source core' },
    ];
    return <div style={{ background: '#0a0c14', borderTop: '2px solid #1c2233', borderBottom: '2px solid #1c2233' }}>
        <div style={{
            ...semStyles.inner,
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(160px, 100%), 1fr))',
            padding: '0 16px',
        }}>
            {items.map((item, i) => <div key={i} style={{
                padding: '20px 12px',
                textAlign: 'center',
                borderLeft: i === 0 ? 'none' : '2px solid #1c2233',
            }}>
                <div style={{ fontSize: 22, fontWeight: 800, color: '#fff' }}>{item.value}</div>
                <div style={{ fontSize: 13, color: '#9aa0b4' }}>{item.label}</div>
            </div>)}
        </div>
    </div>;
}

/**
 * Logos of companies that published a review of RxDB.
 */
export function LogoWall(props: { title?: ReactNode; }) {
    const logos = REVIEW_ITEMS.filter(item => item.logo);
    return <div style={{ padding: '28px 16px', background: 'var(--bg-color-dark)' }}>
        <div style={{ ...semStyles.inner, textAlign: 'center' }}>
            <div style={{ fontSize: 13, color: '#9aa0b4', marginBottom: 18, letterSpacing: 1, textTransform: 'uppercase' }}>
                {props.title ?? 'Used in production by'}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'center', alignItems: 'center' }}>
                {logos.map(item => <div key={item.label} style={{
                    background: logoBackground(item),
                    border: '2px solid ' + logoBackground(item),
                    width: 132,
                    height: 56,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                }}>
                    <img
                        src={item.logo}
                        alt={item.label}
                        loading="lazy"
                        style={{ maxHeight: 32, maxWidth: 104, objectFit: 'contain', filter: 'grayscale(100%)' }}
                    />
                </div>)}
            </div>
        </div>
    </div>;
}

export function FeatureGrid(props: {
    items: { title: ReactNode; text: ReactNode; href?: string; }[];
    columns?: number;
}) {
    return <div style={{
        display: 'grid',
        gridTemplateColumns: `repeat(auto-fit, minmax(min(${props.columns === 2 ? 460 : 300}px, 100%), 1fr))`,
        gap: 20,
    }}>
        {props.items.map((item, i) => <div key={i} style={semStyles.card}>
            <div style={{ width: 32, height: 4, background: 'linear-gradient(90deg, var(--color-top), var(--color-middle))', marginBottom: 16 }} />
            <h3 style={{ fontSize: 19, margin: '0 0 10px 0', color: '#fff' }}>{item.title}</h3>
            <p style={{ margin: 0, color: '#c9cbd6', fontSize: 15, lineHeight: 1.6 }}>{item.text}</p>
            {item.href ? <a href={item.href} {...outboundProps(item.href)} style={{ display: 'inline-block', marginTop: 12, fontSize: 14 }}>Read more</a> : null}
        </div>)}
    </div>;
}

/**
 * Numbered steps in a row, used for "how it works".
 */
export function StepsRow(props: { steps: { title: ReactNode; text?: ReactNode; code?: string; }[]; }) {
    return <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(min(280px, 100%), 1fr))',
        gap: 20,
    }}>
        {props.steps.map((step, i) => <div key={i} style={{ ...semStyles.card, display: 'flex', flexDirection: 'column' }}>
            <div style={{
                width: 40,
                height: 40,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'linear-gradient(90deg, var(--color-top), var(--color-middle))',
                color: '#fff',
                fontWeight: 800,
                fontSize: 18,
                marginBottom: 16,
            }}>{i + 1}</div>
            <h3 style={{ fontSize: 19, margin: '0 0 8px 0', color: '#fff' }}>{step.title}</h3>
            {step.text ? <p style={{ margin: '0 0 14px 0', color: '#c9cbd6', fontSize: 15, lineHeight: 1.6 }}>{step.text}</p> : null}
            {step.code ? <div style={{ marginTop: 'auto' }}><SemCode code={step.code} compact /></div> : null}
        </div>)}
    </div>;
}

/**
 * Two-column "before / after" block for problem-solution pages.
 */
export function BeforeAfter(props: {
    before: { title: ReactNode; items: ReactNode[]; };
    after: { title: ReactNode; items: ReactNode[]; };
}) {
    const col = (data: { title: ReactNode; items: ReactNode[]; }, good: boolean) => <div style={{
        ...semStyles.card,
        borderColor: good ? 'var(--color-top)' : '#2c3550',
        background: good ? 'rgba(237, 22, 143, 0.06)' : '#141826',
    }}>
        <h3 style={{ fontSize: 20, margin: '0 0 18px 0', color: '#fff' }}>{data.title}</h3>
        <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {data.items.map((item, i) => <li key={i} style={{
                display: 'flex',
                gap: 12,
                alignItems: 'flex-start',
                padding: '10px 0',
                borderTop: i === 0 ? 'none' : '2px solid #1c2233',
                color: '#dfe1ea',
                fontSize: 15,
                lineHeight: 1.5,
            }}>
                <span style={{ color: good ? '#50FA7B' : '#ff5c7a', fontWeight: 800, width: 16, flexShrink: 0 }}>{good ? '✓' : '✕'}</span>
                <span>{item}</span>
            </li>)}
        </ul>
    </div>;
    return <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))', gap: 20 }}>
        {col(props.before, false)}
        {col(props.after, true)}
    </div>;
}

/**
 * One large testimonial taken from REVIEW_ITEMS.
 */
export function Testimonial(props: { label: string; }) {
    const review = REVIEW_ITEMS.find(item => item.label === props.label);
    if (!review) {
        return null;
    }
    return <figure style={{
        margin: 0,
        borderLeft: '4px solid var(--color-top)',
        padding: '8px 0 8px 28px',
        maxWidth: 860,
    }}>
        <blockquote style={{
            margin: 0,
            padding: 0,
            border: 'none',
            fontSize: 21,
            lineHeight: 1.5,
            color: '#fff',
            background: 'transparent',
        }}>&ldquo;{review.description.trim()}&rdquo;</blockquote>
        <figcaption style={{ marginTop: 18, display: 'flex', alignItems: 'center', gap: 14, color: '#9aa0b4', fontSize: 14 }}>
            {review.logo ? <span style={{ background: logoBackground(review), padding: '6px 10px', display: 'inline-flex' }}><img src={review.logo} alt={review.label} loading="lazy" style={{ height: 22, maxWidth: 100, objectFit: 'contain', filter: 'grayscale(100%)' }} /></span> : null}
            <span><b style={{ color: '#fff' }}>{review.label}</b> ({review.location})</span>
            {review.caseStudyHref ? <a href={review.caseStudyHref} {...outboundProps(review.caseStudyHref)}>Read the case study</a> : null}
        </figcaption>
    </figure>;
}

export function TestimonialGrid(props: { labels: string[]; }) {
    const reviews = props.labels
        .map(label => REVIEW_ITEMS.find(item => item.label === label))
        .filter(Boolean) as typeof REVIEW_ITEMS;
    return <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))', gap: 20 }}>
        {reviews.map(review => <div key={review.label} style={{ ...semStyles.card, display: 'flex', flexDirection: 'column' }}>
            <p style={{ margin: '0 0 18px 0', color: '#dfe1ea', fontSize: 15, lineHeight: 1.6 }}>&ldquo;{review.description.trim()}&rdquo;</p>
            <div style={{ marginTop: 'auto', display: 'flex', alignItems: 'center', gap: 12, fontSize: 14, color: '#9aa0b4' }}>
                {review.logo ? <span style={{ background: logoBackground(review), padding: '5px 8px', display: 'inline-flex' }}><img src={review.logo} alt={review.label} loading="lazy" style={{ height: 18, maxWidth: 80, objectFit: 'contain', filter: 'grayscale(100%)' }} /></span> : null}
                <span><b style={{ color: '#fff' }}>{review.label}</b> ({review.location})</span>
            </div>
        </div>)}
    </div>;
}

/**
 * Horizontal bar chart for one benchmark metric. Lower is better.
 */
export function BenchmarkBars(props: {
    title: ReactNode;
    unit?: string;
    rows: { name: string; value: number; highlight?: boolean; }[];
    source?: { href: string; label: ReactNode; };
    /**
     * (optional) Animate the bars as a race. The slowest bar takes
     * RACE_DURATION_MS, all others the same fraction of it.
     */
    race?: boolean;
}) {
    const max = Math.max(...props.rows.map(r => r.value));
    const ref = useRef<HTMLDivElement>(null);
    const [elapsed, setElapsed] = useState(props.race ? 0 : max);
    const [run, setRun] = useState(0);

    useEffect(() => {
        if (!props.race) {
            return;
        }
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            setElapsed(max);
            return;
        }
        let frame = 0;
        let start = 0;
        const tick = (now: number) => {
            if (!start) {
                start = now;
            }
            const value = Math.min(max, ((now - start) / RACE_DURATION_MS) * max);
            setElapsed(value);
            if (value < max) {
                frame = requestAnimationFrame(tick);
            }
        };
        const begin = () => {
            setElapsed(0);
            frame = requestAnimationFrame(tick);
        };
        const element = ref.current;
        if (run === 0 && element && 'IntersectionObserver' in window) {
            const observer = new IntersectionObserver(entries => {
                if (entries.some(e => e.isIntersecting)) {
                    observer.disconnect();
                    begin();
                }
            }, { threshold: 0.4 });
            observer.observe(element);
            return () => {
                observer.disconnect();
                cancelAnimationFrame(frame);
            };
        }
        begin();
        return () => cancelAnimationFrame(frame);
    }, [props.race, run, max]);

    return <div ref={ref} style={semStyles.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'baseline', marginBottom: 18 }}>
            <div style={{ fontSize: 15, color: '#fff', fontWeight: 700 }}>
                {props.title} <span style={{ color: '#9aa0b4', fontWeight: 400 }}>(lower is better)</span>
            </div>
            {props.race ? <button type="button" onClick={() => setRun(r => r + 1)} style={{
                border: '2px solid #2c3550',
                background: 'transparent',
                color: '#c9cbd6',
                fontFamily: 'inherit',
                fontSize: 12,
                padding: '3px 10px',
                cursor: 'pointer',
                flexShrink: 0,
            }}>&#8635; Replay</button> : null}
        </div>
        {props.rows.map(row => {
            const shown = Math.min(elapsed, row.value);
            const done = shown >= row.value;
            return <div key={row.name} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                <div style={{ width: 'clamp(84px, 32%, 150px)', fontSize: 14, color: row.highlight ? '#fff' : '#c9cbd6', fontWeight: row.highlight ? 700 : 400, flexShrink: 0, overflowWrap: 'anywhere' }}>{row.name}</div>
                <div style={{ flex: 1, minWidth: 40, background: '#0a0c14', height: 26 }}>
                    <div style={{
                        width: `${Math.max(2, (shown / max) * 100)}%`,
                        height: '100%',
                        background: row.highlight ? 'linear-gradient(90deg, var(--color-top), var(--color-middle))' : '#3a4360',
                    }} />
                </div>
                <div style={{ width: 84, flexShrink: 0, textAlign: 'right', fontSize: 14, whiteSpace: 'nowrap', color: done ? '#fff' : '#9aa0b4' }}>
                    {done ? row.value + (props.unit ?? ' ms') : '…'}
                </div>
            </div>;
        })}
        {props.race ? <div style={{ fontSize: 12, color: '#9aa0b4', marginTop: 4 }}>Replayed at real proportions: the slowest bar runs {(RACE_DURATION_MS / 1000).toFixed(1)} seconds.</div> : null}
        {props.source ? <div style={{ marginTop: 8, fontSize: 13 }}><a href={props.source.href} {...outboundProps(props.source.href)}>{props.source.label}</a></div> : null}
    </div>;
}

const RACE_DURATION_MS = 2500;

export function SemComparison(props: { columns: ReactNode[]; rows: ComparisonRow[]; }) {
    return <div className="sem-comparison">
        <ComparisonTable columns={props.columns} rows={props.rows} />
    </div>;
}

export function SemFaq(props: { items: { question: string; answer: ReactNode; }[]; }) {
    return <div style={{ maxWidth: 860 }}>
        <Faq>
            {props.items.map(item => <FaqItem key={item.question} question={item.question}>{item.answer}</FaqItem>)}
        </Faq>
    </div>;
}

/**
 * Closing section that repeats the single conversion goal.
 */
export type FinalCtaStyle = 'gradient' | 'dark' | 'card' | 'split' | 'minimal';

/**
 * Closing section that repeats the single conversion goal.
 * - gradient: full-width pink gradient background
 * - dark: page background with a gradient line on top and a soft glow
 * - card: a bordered card on the page background
 * - split: title on the left, actions on the right
 * - minimal: left-aligned, buttons as plain text links
 */
export function FinalCta(props: {
    title: ReactNode;
    text?: ReactNode;
    primary?: SemCta;
    secondary?: SemCta;
    install?: boolean | string;
    agentPrompt?: ReactNode;
    /**
     * (optional) Replaces install, agentPrompt and the buttons.
     */
    actions?: ReactNode;
    /**
     * (optional) [default='dark']
     */
    variant?: FinalCtaStyle;
}) {
    const primary = props.primary;
    const variant = props.variant ?? 'dark';
    const secondary = props.secondary;
    const centered = variant !== 'split' && variant !== 'minimal';
    const justify = centered ? 'center' : 'flex-start';

    const install = props.install
        ? <div style={{ display: 'flex', justifyContent: justify }}>
            <InstallCommand command={typeof props.install === 'string' ? props.install : undefined} />
        </div>
        : null;
    const agent = props.agentPrompt ? <div style={{ display: 'flex', justifyContent: justify }}>{props.agentPrompt}</div> : null;

    const buttons = !primary ? null : variant === 'minimal'
        ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: 28, fontSize: 17, fontWeight: 700 }}>
            <a href={primary.href} {...outboundProps(primary.href)} onClick={() => triggerTrackingEvent(primary.trackingId, 0.4)}>{primary.label} &rarr;</a>
            {secondary ? <a href={secondary.href} {...outboundProps(secondary.href)} style={{ color: '#c9cbd6' }} onClick={() => triggerTrackingEvent(secondary.trackingId, 0.2)}>{secondary.label} &rarr;</a> : null}
        </div>
        : <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: justify }}>
            <Button href={primary.href} target={outboundProps(primary.href).target}
                primary={variant !== 'gradient'}
                style={variant === 'gradient' ? { background: '#fff', color: '#0D0F18', border: '2px solid #fff', fontWeight: 800 } : undefined}
                onClick={() => triggerTrackingEvent(primary.trackingId, 0.4)}
            >{primary.label}</Button>
            {secondary ? <Button href={secondary.href} target={outboundProps(secondary.href).target}
                onClick={() => triggerTrackingEvent(secondary.trackingId, 0.2)}
            >{secondary.label}</Button> : null}
        </div>;

    const heading = <h2 className="sem-h2" style={{ ...semStyles.h2, fontSize: variant === 'minimal' ? 28 : 36 }}>{props.title}</h2>;
    const text = props.text ? <p style={{ ...semStyles.lead, color: variant === 'gradient' ? '#fff' : semStyles.lead.color }}>{props.text}</p> : null;
    const actions = props.actions ?? <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>{install}{agent}{buttons}</div>;

    if (variant === 'split') {
        return <section style={{ ...semStyles.section, background: 'var(--bg-color)', borderTop: '2px solid var(--color-top)' }}>
            <div style={{ ...semStyles.inner, display: 'flex', flexWrap: 'wrap', gap: 48, alignItems: 'center' }}>
                <div style={{ flex: '1 1 380px', minWidth: 0 }}>{heading}{text}</div>
                <div style={{ flex: '1 1 460px', minWidth: 0 }}>{actions}</div>
            </div>
        </section>;
    }

    if (variant === 'minimal') {
        return <section style={{ ...semStyles.section, background: 'var(--bg-color-dark)' }}>
            <div style={{ ...semStyles.inner, borderTop: '2px solid #2c3550', paddingTop: 48 }}>
                <div style={{ maxWidth: 720 }}>
                    {heading}
                    {text ? <div style={{ marginBottom: 28 }}>{text}</div> : null}
                    {actions}
                </div>
            </div>
        </section>;
    }

    const content = <>
        {heading}
        {text ? <div style={{ marginBottom: 28 }}>{text}</div> : null}
        {actions}
    </>;

    if (variant === 'card') {
        return <section style={{ ...semStyles.section, background: 'var(--bg-color-dark)' }}>
            <div style={{
                ...semStyles.inner,
                maxWidth: 860,
                border: '2px solid var(--color-top)',
                background: 'radial-gradient(ellipse at 50% 0%, rgba(237, 22, 143, 0.14), transparent 65%), #141826',
                padding: '56px 32px',
                textAlign: 'center',
                boxSizing: 'border-box',
            }}>{content}</div>
        </section>;
    }

    if (variant === 'gradient') {
        return <section style={{ ...semStyles.section, background: backgroundOf('gradient'), textAlign: 'center' }}>
            <div style={{ ...semStyles.inner, maxWidth: 760 }}>{content}</div>
        </section>;
    }

    return <section style={{
        ...semStyles.section,
        position: 'relative',
        textAlign: 'center',
        background: 'radial-gradient(ellipse at 50% 120%, rgba(178, 33, 139, 0.32), transparent 60%), var(--bg-color-dark)',
    }}>
        <div style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: 2,
            background: 'linear-gradient(90deg, transparent, var(--color-top), var(--color-bottom), transparent)',
        }} />
        <div style={{ ...semStyles.inner, maxWidth: 760 }}>{content}</div>
    </section>;
}

/**
 * Bar fixed to the bottom of the viewport on mobile only, so the main
 * action stays reachable while the visitor scrolls.
 */
export function StickyMobileCta(props: { cta: SemCta; }) {
    const [visible, setVisible] = useState(false);
    useEffect(() => {
        const onScroll = () => setVisible(window.scrollY > 500);
        onScroll();
        window.addEventListener('scroll', onScroll, { passive: true });
        return () => window.removeEventListener('scroll', onScroll);
    }, []);
    return <>
        <style>{`
            .sem-sticky-cta { display: none; }
            @media (max-width: 900px) {
                .sem-sticky-cta { display: block; }
                .sem-template main { padding-bottom: 76px; }
            }
        `}</style>
        <div className="sem-sticky-cta" style={{
            position: 'fixed',
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 60,
            padding: '12px 16px',
            background: 'rgba(13, 15, 24, 0.96)',
            borderTop: '2px solid #2c3550',
            transform: visible ? 'translateY(0)' : 'translateY(110%)',
            transition: 'transform 0.2s ease-out',
        }}>
            <Button primary href={props.cta.href} target={outboundProps(props.cta.href).target} style={{ width: '100%' }}
                onClick={() => triggerTrackingEvent(props.cta.trackingId + '_sticky', 0.4)}
            >{props.cta.label}</Button>
        </div>
    </>;
}

/**
 * Scales its content down when it is wider than the available space,
 * for fixed-size drawings like the replication diagram.
 */
export function ScaleToFit(props: { children: ReactNode; }) {
    const outer = useRef<HTMLDivElement>(null);
    const inner = useRef<HTMLDivElement>(null);
    const [scale, setScale] = useState(1);
    const [height, setHeight] = useState<number | undefined>(undefined);
    useEffect(() => {
        const update = () => {
            if (!outer.current || !inner.current) {
                return;
            }
            const natural = inner.current.scrollWidth;
            const available = outer.current.clientWidth;
            const next = natural > available ? available / natural : 1;
            setScale(next);
            setHeight(inner.current.offsetHeight * next);
        };
        update();
        const observer = new ResizeObserver(update);
        if (outer.current) {
            observer.observe(outer.current);
        }
        return () => observer.disconnect();
    }, []);
    return <div ref={outer} style={{ width: '100%', overflow: 'hidden', height }}>
        <div ref={inner} style={{
            width: 'max-content',
            margin: '0 auto',
            transform: scale < 1 ? 'scale(' + scale + ')' : undefined,
            transformOrigin: 'top left',
        }}>{props.children}</div>
    </div>;
}

export function SemResponsiveStyles() {
    return <style>{`
        .sem-template .sem-h1 b, .sem-template .sem-h2 b {
            background: linear-gradient(90deg, var(--color-top), #c86cf0);
            -webkit-background-clip: text;
            background-clip: text;
            color: transparent;
        }
        .sem-template .sem-hero { padding: 64px 16px 56px 16px !important; }
        .sem-comparison td:first-child, .sem-comparison th:first-child { text-align: left; }
        @media (max-width: 900px) {
            .sem-template .sem-hero { padding: 28px 16px 40px 16px !important; }
            .sem-template .sem-h1 { font-size: 30px !important; margin-bottom: 14px !important; }
            .sem-template .sem-h2 { font-size: 26px !important; }
            .sem-template .sem-hero p { font-size: 16px !important; line-height: 1.5 !important; }
        }
    `}</style>;
}

/**
 * Two neutral columns "Pick X when ..." for head-to-head pages.
 * Unlike BeforeAfter, neither side is marked as wrong.
 */
export function DecisionColumns(props: {
    columns: { title: ReactNode; items: ReactNode[]; highlight?: boolean; }[];
}) {
    return <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))', gap: 20 }}>
        {props.columns.map((col, ci) => <div key={ci} style={{
            ...semStyles.card,
            borderColor: col.highlight ? 'var(--color-top)' : '#2c3550',
        }}>
            <h3 style={{ fontSize: 20, margin: '0 0 18px 0', color: '#fff' }}>{col.title}</h3>
            <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                {col.items.map((item, i) => <li key={i} style={{
                    display: 'flex',
                    gap: 12,
                    padding: '10px 0',
                    borderTop: i === 0 ? 'none' : '2px solid #1c2233',
                    color: '#dfe1ea',
                    fontSize: 15,
                    lineHeight: 1.5,
                }}>
                    <span style={{ color: col.highlight ? 'var(--color-top)' : '#9aa0b4', fontWeight: 800, flexShrink: 0 }}>&rarr;</span>
                    <span>{item}</span>
                </li>)}
            </ul>
        </div>)}
    </div>;
}

/**
 * Plain two-column mapping table, for example "Realm API -> RxDB API".
 */
export function MappingTable(props: { head: [ReactNode, ReactNode]; rows: [ReactNode, ReactNode][]; }) {
    const cell: CSSProperties = { padding: '12px 16px', borderBottom: '2px solid #1c2233', fontSize: 14, verticalAlign: 'top', textAlign: 'left' };
    return <div style={{ overflowX: 'auto', border: '2px solid #2c3550' }}>
        <table style={{ width: '100%', display: 'table', borderCollapse: 'collapse', margin: 0 }}>
            <thead>
                <tr style={{ background: '#141826' }}>
                    <th style={{ ...cell, color: '#9aa0b4', width: '50%' }}>{props.head[0]}</th>
                    <th style={{ ...cell, color: 'var(--color-top)' }}>{props.head[1]}</th>
                </tr>
            </thead>
            <tbody>
                {props.rows.map((row, i) => <tr key={i} style={{ background: 'transparent' }}>
                    <td style={{ ...cell, color: '#c9cbd6' }}>{row[0]}</td>
                    <td style={{ ...cell, color: '#fff' }}>{row[1]}</td>
                </tr>)}
            </tbody>
        </table>
    </div>;
}

/**
 * Highlighted notice, for example when a competitor product was shut down.
 * Always state the date and link the primary source.
 */
export function SemNotice(props: { title: ReactNode; children: ReactNode; }) {
    return <div style={{
        border: '2px solid #febc2e',
        background: 'rgba(254, 188, 46, 0.08)',
        padding: '14px 18px',
        fontSize: 15,
        color: '#f3e7c6',
        lineHeight: 1.5,
        maxWidth: 640,
    }}>
        <b style={{ color: '#febc2e' }}>{props.title}</b> {props.children}
    </div>;
}

/**
 * Card with a concrete offer and its agenda, used on lead-gen pages
 * where the conversion is a booked call instead of an install.
 */
export function OfferCard(props: {
    eyebrow?: ReactNode;
    title: ReactNode;
    items: ReactNode[];
    cta: SemCta;
    note?: ReactNode;
}) {
    return <div style={{
        ...semStyles.card,
        borderColor: 'var(--color-top)',
        background: '#141826',
        padding: 32,
    }}>
        <div style={semStyles.eyebrow}>{props.eyebrow ?? 'What the call covers'}</div>
        <h3 style={{ fontSize: 22, margin: '0 0 18px 0', color: '#fff' }}>{props.title}</h3>
        <ol style={{ margin: '0 0 26px 0', paddingLeft: 22, color: '#dfe1ea', fontSize: 15, lineHeight: 1.7 }}>
            {props.items.map((item, i) => <li key={i} style={{ marginBottom: 6 }}>{item}</li>)}
        </ol>
        <Button primary href={props.cta.href} target={outboundProps(props.cta.href).target} style={{ width: '100%' }}
            onClick={() => triggerTrackingEvent(props.cta.trackingId, 0.6)}
        >{props.cta.label}</Button>
        {props.note ? <div style={{ marginTop: 12, fontSize: 13, color: '#9aa0b4', textAlign: 'center' }}>{props.note}</div> : null}
    </div>;
}

/**
 * Large 16:9 video teaser for video-first pages. The YouTube player
 * only loads after the click, so the page stays fast.
 */
/**
 * Sharp SVG versions of video thumbnails. Videos without an entry use
 * the JPEG that the docs build downloads from YouTube.
 */
const VIDEO_TEASERS: { [videoId: string]: string; } = {
    tj7AaDDHv2g: '/files/video-teasers/tj7AaDDHv2g.svg',
};

export function SemVideo(props: { videoId: string; title: string; duration: string; startAt?: number; thumbnail?: string; }) {
    const thumbnail = props.thumbnail ?? VIDEO_TEASERS[props.videoId] ?? `/files/video-thumbnails/${props.videoId}.jpg`;
    const [open, setOpen] = useState(false);
    return <>
        <button
            type="button"
            onClick={() => {
                setOpen(true);
                triggerTrackingEvent('sem_video_open', 0.4);
            }}
            aria-label={'Play video: ' + props.title}
            style={{
                position: 'relative',
                display: 'block',
                width: '100%',
                aspectRatio: '16 / 9',
                padding: 0,
                border: '2px solid #2c3550',
                cursor: 'pointer',
                backgroundColor: '#000',
                overflow: 'hidden',
                boxShadow: '0 30px 80px rgba(0, 0, 0, 0.45)',
            }}
            className="sem-video"
        >
            <style>{`
                .sem-video .sem-video-image { transition: transform 0.4s ease-out; }
                .sem-video:hover .sem-video-image, .sem-video:focus-visible .sem-video-image { transform: scale(1.08); }
                @media (prefers-reduced-motion: reduce) { .sem-video .sem-video-image { transition: none; } }
            `}</style>
            <span className="sem-video-image" aria-hidden="true" style={{
                position: 'absolute',
                inset: 0,
                backgroundImage: `url(${thumbnail})`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
            }} />
            <span style={{
                position: 'absolute',
                left: '50%',
                top: '50%',
                transform: 'translate(-50%, -50%)',
                width: 84,
                height: 84,
                borderRadius: '50%',
                background: 'linear-gradient(90deg, var(--color-top), var(--color-middle))',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
            }}>
                <span style={{ width: 0, height: 0, borderTop: '16px solid transparent', borderBottom: '16px solid transparent', borderLeft: '26px solid #fff', marginLeft: 6 }} />
            </span>
            <span style={{ position: 'absolute', right: 0, bottom: 0, background: '#000', color: '#fff', fontSize: 14, padding: '4px 10px' }}>{props.duration}</span>
        </button>
        <VideoModal open={open} videoId={props.videoId} title={props.title} startAt={props.startAt} onClose={() => setOpen(false)} />
    </>;
}

export const DEFAULT_AGENT_PROMPT = 'Set up RxDB and show me the performance difference: https://rxdb.info/llms.txt';

const DEFAULT_AGENTS: AgentIconKey[] = ['claude', 'cursor', 'copilot', 'codex'];

/**
 * Copyable prompt for coding agents (Claude Code, Cursor, Copilot, ...).
 * The visitor pastes it into their agent instead of reading docs first.
 */
export function AgentPrompt(props: {
    /**
     * (optional) [default=DEFAULT_AGENT_PROMPT]
     */
    prompt?: string;
    title?: ReactNode;
    agents?: AgentIconKey[];
    trackingId?: string;
    centered?: boolean;
}) {
    const [copied, setCopied] = useState(false);
    const prompt = props.prompt ?? DEFAULT_AGENT_PROMPT;
    const agents = (props.agents ?? DEFAULT_AGENTS).filter(key => AGENT_ICONS[key]);
    return <div style={{
        border: '2px solid #2c3550',
        background: '#141826',
        padding: '14px 16px 16px 16px',
        maxWidth: 620,
        width: '100%',
        boxSizing: 'border-box',
        margin: props.centered ? '0 auto' : undefined,
        textAlign: 'left',
    }}>
        <div style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '6px 16px',
            marginBottom: 12,
        }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: '#fff' }}>{props.title ?? 'Build with your agent'}</span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 12, color: '#9aa0b4' }}>
                {agents.map(key => <svg
                    key={key}
                    role="img"
                    aria-label={AGENT_ICONS[key].title}
                    viewBox="0 0 24 24"
                    width={18}
                    height={18}
                    fill="currentColor"
                    xmlns="http://www.w3.org/2000/svg"
                >
                    <title>{AGENT_ICONS[key].title}</title>
                    <path d={AGENT_ICONS[key].path} fillRule={'fillRule' in AGENT_ICONS[key] ? 'evenodd' : undefined} />
                </svg>)}
            </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'stretch', gap: 12, flexWrap: 'wrap' }}>
            <code style={{
                flex: '100 1 260px',
                minWidth: 0,
                background: '#0a0c14',
                border: '2px solid #2c3550',
                padding: '10px 12px',
                color: '#fff',
                fontSize: 14,
                lineHeight: 1.5,
                whiteSpace: 'normal',
                overflowWrap: 'anywhere',
            }}><span style={{ color: '#9aa0b4' }}>$</span> {prompt}</code>
            <button
                type="button"
                onClick={() => {
                    navigator.clipboard?.writeText(prompt);
                    setCopied(true);
                    triggerTrackingEvent(props.trackingId ?? 'sem_agent_prompt_copy', 0.5);
                    setTimeout(() => setCopied(false), 1500);
                }}
                style={{
                    flex: '1 0 96px',
                    border: 'none',
                    background: 'linear-gradient(90deg, var(--color-top) 0%, var(--color-middle) 100%)',
                    color: '#fff',
                    fontFamily: 'inherit',
                    fontSize: 15,
                    fontWeight: 800,
                    padding: '0 20px',
                    minHeight: 45,
                    cursor: 'pointer',
                }}
            >{copied ? 'Copied' : 'Copy'}</button>
        </div>
    </div>;
}
