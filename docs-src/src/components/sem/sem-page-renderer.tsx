import React, { ReactNode, useEffect, useState } from 'react';
import {
    SemLayout, SemSection as SemSectionBlock, SplitHero, CenteredHero, InstallCommand, CtaRow,
    ProofBar, LogoWall, FeatureGrid, StepsRow, BeforeAfter, Testimonial, TestimonialGrid,
    BenchmarkBars, SemComparison, SemFaq, FinalCta, StickyMobileCta, SemResponsiveStyles,
    DecisionColumns, MappingTable, SemNotice, OfferCard, SemVideo, SemCta, semStyles, AgentPrompt, ScaleToFit
} from './sem-sections';
import { PricingTiers } from '../pricing-tiers';
import { SemCode } from './sem-code';
import {
    BookACall,
    CompatGrid,
    CostCalculator,
    DataFlowPipeline,
    InlineProof,
    LatencyCompare,
    OfflineToggle,
    RequestCounter,
    MetricStoryCards,
    MigrateFrom,
    SecurityTrust
} from './sem-blocks-more';
import { semInline } from './sem-inline';
import { applySemVariation } from './sem-page-changes';
import { fillSemKeyword, pickSemKeyword } from './sem-keyword';
import {
    AnnouncementBar, CaseStudyCard, CodeDiff, GithubStarsButton, SemAnimation
} from './sem-blocks-extra';
import {
    AgentSetupPrompt, GoalRouter, LiveBenchmark, NotForList, StorageQuiz, SyncSimulation,
    TestimonialWall, TwoStepCta
} from './sem-blocks-interactive';
import {
    SemAgentPrompt, SemBenchmarkChart, SemBlock, SemCtaGroup, SemPageCta, SemPageData, SemSection, SemVisual
} from './sem-page-types';
import { ReplicationDiagram } from '../replication-diagram';
import { PerformanceChart } from '../performance-chart';
import {
    PERFORMANCE_DATA_BROWSER, PERFORMANCE_DATA_EXPO, PERFORMANCE_DATA_NODE,
    PERFORMANCE_DATA_OPFS, PERFORMANCE_DATA_SERVER, PERFORMANCE_METRICS,
    RxStoragePerformanceMeasurement
} from '../performance-data';
import { EmojiChatStateful } from '../emoji-chat';
import { PixelToggle } from '../toggle';
import { IconWifi } from '../icons/wifi';
import { triggerTrackingEvent } from '../trigger-event';
import { YOUTUBE_VIDEO_MAIN } from '../video-section';
import { getSemVariation } from '../a-b-tests';
import { CheckedList } from '../checked-list';
import { PartnerTrophy, SOCIAL_PROOF_VALUES, Trophy } from '../trophy';
import type { SemTrophyName } from './sem-trophy-names';

/**
 * Renders a SemPageData object. The data decides which sections are shown,
 * in which order and with which text. See sem-page-types.ts for the format.
 */

const DATASETS: { [k: string]: RxStoragePerformanceMeasurement[]; } = {
    browser: PERFORMANCE_DATA_BROWSER,
    opfs: PERFORMANCE_DATA_OPFS,
    expo: PERFORMANCE_DATA_EXPO,
    node: PERFORMANCE_DATA_NODE,
    server: PERFORMANCE_DATA_SERVER,
};

function findMeasurement(name: string): RxStoragePerformanceMeasurement | undefined {
    for (const dataset of Object.values(DATASETS)) {
        const found = dataset.find(m => m.name === name);
        if (found) {
            return found;
        }
    }
    return undefined;
}

function toCta(cta: SemPageCta, fallbackTrackingId: string): SemCta {
    return {
        label: semInline(cta.label),
        href: cta.href,
        trackingId: cta.trackingId ?? fallbackTrackingId
    };
}

function renderCtas(ctas: SemCtaGroup | undefined, prefix: string, centered?: boolean): ReactNode {
    if (!ctas) {
        return null;
    }
    return <CtaRow
        centered={centered}
        primary={toCta(ctas.primary, prefix + '_primary')}
        secondary={ctas.secondary ? toCta(ctas.secondary, prefix + '_secondary') : undefined}
        note={semInline(ctas.note)}
    />;
}

function renderInstall(install: boolean | string | undefined, centered?: boolean): ReactNode {
    if (!install) {
        return null;
    }
    return <div style={{ marginBottom: 20, display: 'flex', justifyContent: centered ? 'center' : 'flex-start' }}>
        <InstallCommand command={typeof install === 'string' ? install : undefined} />
    </div>;
}

function renderAgentPrompt(agentPrompt: SemAgentPrompt | undefined, prefix: string, centered?: boolean): ReactNode {
    if (!agentPrompt) {
        return null;
    }
    return <div style={{ marginBottom: 24, display: 'flex', justifyContent: centered ? 'center' : 'flex-start' }}>
        <AgentPrompt
            prompt={agentPrompt.prompt}
            title={semInline(agentPrompt.title) ?? undefined}
            trackingId={agentPrompt.trackingId ?? prefix + '_agent_prompt_copy'}
            centered={centered}
        />
    </div>;
}

function renderBenchmark(chart: SemBenchmarkChart): ReactNode {
    const rows = chart.storages
        .map((name, i) => {
            const measurement = findMeasurement(name);
            return measurement ? {
                name: chart.labels?.[i] ?? name,
                storage: name,
                value: measurement[chart.metric]
            } : undefined;
        })
        .filter((r): r is { name: string; storage: string; value: number; } => !!r);
    const highlight = !chart.highlight || chart.highlight === 'fastest'
        ? Math.min(...rows.map(r => r.value))
        : rows.find(r => r.storage === chart.highlight)?.value;
    return <BenchmarkBars
        title={semInline(chart.title)}
        rows={rows.map(r => ({ name: r.name, value: r.value, highlight: r.value === highlight }))}
        source={chart.source ? { href: chart.source.href, label: semInline(chart.source.label) } : undefined}
        race={chart.race}
    />;
}

function renderVisual(visual: SemVisual | undefined): ReactNode {
    if (!visual) {
        return null;
    }
    switch (visual.type) {
        case 'code':
            return <SemCode code={visual.code} title={visual.title} />;
        case 'code-tabs':
            return <SemCode code="" tabs={visual.tabs} />;
        case 'benchmark':
            return renderBenchmark(visual.chart);
        case 'comparison':
            return <div style={{ maxWidth: 860, margin: '0 auto' }}>
                <SemComparison
                    columns={visual.columns.map(c => semInline(c))}
                    rows={visual.rows.map(r => ({
                        feature: semInline(r.feature),
                        values: r.values.map(v => typeof v === 'string' && v !== 'partial' ? semInline(v) : v)
                    }))}
                />
            </div>;
        case 'replication-diagram':
            return <ScaleToFit>
                <ReplicationDiagram dark={true} hasIcon={false} demoOffline={true} />
            </ScaleToFit>;
        case 'image':
            return <img src={visual.src} alt={visual.alt} style={{ maxWidth: '100%', display: 'block', margin: '0 auto' }} />;
        default:
            return null;
    }
}

function DemoWidget(props: { prefix: string; }) {
    const [online, setOnline] = useState(true);
    return <div className="rxui-demo-widget" style={{
        border: '2px solid #2c3550',
        background: '#0a0c14',
        padding: '32px 16px',
        display: 'flex',
        flexWrap: 'wrap',
        gap: 28,
        alignItems: 'center',
        justifyContent: 'center',
    }}>
        <EmojiChatStateful dark={true} online={online} chatId="sem_demo_left" simulateClicks={true} />
        <div className="rxui-demo-widget-toggle" style={{ textAlign: 'center', flex: '0 0 120px', width: 120 }}>
            <IconWifi style={{ width: '100%', paddingBottom: 6 }} />
            <PixelToggle checked={online} onChange={(value) => {
                setOnline(value);
                triggerTrackingEvent(props.prefix + (value ? '_go_online' : '_go_offline'), 0.3);
            }} label="online/offline" />
            <div style={{ marginTop: 10, fontSize: 14, lineHeight: 1.4, fontWeight: 700, color: online ? '#50FA7B' : '#ff5c7a' }}>
                {online ? <>Online:<br />syncing</> : <>Offline:<br />local only</>}
            </div>
        </div>
        <EmojiChatStateful dark={true} online={online} chatId="sem_demo_right" buttonEmojis={['🧩', '👩🏼‍💻', '🔥']} simulateClicks={false} />
    </div>;
}

function DemoHero(props: { section: Extract<SemSection, { type: 'hero-demo'; }>; prefix: string; }) {
    const s = props.section;
    return <section className="rxui-hero-demo sem-hero" style={{
        ...semStyles.section,
        textAlign: 'center',
        background: 'radial-gradient(ellipse at 50% 30%, rgba(178, 33, 139, 0.30), transparent 60%), #0D0F18',
    }}>
        <div style={{ ...semStyles.inner, maxWidth: 900 }}>
            {s.eyebrow ? <div style={semStyles.eyebrow}>{semInline(s.eyebrow)}</div> : null}
            <h1 className="sem-h1" style={{ fontSize: 44, lineHeight: 1.15, margin: '0 0 16px 0', color: '#fff' }}>{semInline(s.title)}</h1>
            <p style={{ ...semStyles.lead, marginBottom: 36 }}>{semInline(s.text)}</p>
            <DemoWidget prefix={props.prefix} />
            <div style={{ marginTop: 36 }}>{renderCtas(s.ctas, props.prefix, true)}</div>
        </div>
    </section>;
}

function defaultVideo() {
    return {
        id: YOUTUBE_VIDEO_MAIN.videoId,
        title: YOUTUBE_VIDEO_MAIN.title,
        duration: YOUTUBE_VIDEO_MAIN.duration,
        uploadDate: YOUTUBE_VIDEO_MAIN.uploadDate,
        startAt: YOUTUBE_VIDEO_MAIN.startAt
    };
}

/**
 * Renders one block. `centered` aligns blocks in centered sections.
 */
function renderBlock(block: SemBlock, prefix: string, centered?: boolean): ReactNode {
    const align = centered ? 'center' : 'flex-start';
    switch (block.type) {
        case 'heading':
            return block.level === 3
                ? <h3 style={{ fontSize: 20, margin: '0 0 12px 0', color: '#fff' }}>{semInline(block.text)}</h3>
                : <h2 className="sem-h2" style={{ ...semStyles.h2 }}>{semInline(block.text)}</h2>;
        case 'text':
            return <p style={{
                ...semStyles.lead,
                fontSize: block.size === 'small' ? 14 : block.size === 'normal' ? 16 : 18,
                color: block.size === 'small' ? '#9aa0b4' : semStyles.lead.color,
            }}>{semInline(block.text)}</p>;
        case 'bullets':
            return <div style={{ display: 'flex', justifyContent: align, textAlign: 'left' }}>
                <CheckedList className="rxui-checked-list" style={{ padding: 0, margin: 0 }}>
                    {block.items.map((item, i) => <React.Fragment key={i}>{semInline(item)}</React.Fragment>)}
                </CheckedList>
            </div>;
        case 'notice':
            return <div style={{ display: 'flex', justifyContent: align }}>
                <SemNotice title={semInline(block.title)}>{semInline(block.text)}</SemNotice>
            </div>;
        case 'install':
            return <div style={{ display: 'flex', justifyContent: align }}><InstallCommand command={block.command} /></div>;
        case 'agent-prompt':
            return <div style={{ display: 'flex', justifyContent: align }}>
                <AgentPrompt
                    prompt={block.prompt}
                    title={semInline(block.title) ?? undefined}
                    trackingId={block.trackingId ?? prefix + '_agent_prompt_copy'}
                    centered={centered}
                />
            </div>;
        case 'ctas':
            return renderCtas(block, prefix, centered);
        case 'stats':
            return <div style={{ display: 'flex', gap: 28, flexWrap: 'wrap', justifyContent: align, color: '#9aa0b4', fontSize: 14 }}>
                {block.items.map((stat, i) => <span key={i}><b style={{ color: '#fff', fontSize: 20 }}>{semInline(stat.value)}</b><br />{semInline(stat.label)}</span>)}
            </div>;
        case 'visual':
            return renderVisual(block.visual);
        case 'video': {
            const video = block.video ?? defaultVideo();
            return <div style={{ maxWidth: 760, margin: centered ? '0 auto' : undefined }}>
                <SemVideo videoId={video.id} title={video.title} duration={video.duration} uploadDate={video.uploadDate} startAt={video.startAt} thumbnail={'thumbnail' in video ? video.thumbnail : undefined} />
            </div>;
        }
        case 'demo':
            return <DemoWidget prefix={prefix} />;
        case 'testimonial':
            return <Testimonial label={block.label} />;
        case 'features':
            return <FeatureGrid
                columns={block.columns}
                items={block.items.map(item => ({ title: semInline(item.title), text: semInline(item.text), href: item.href }))}
            />;
        case 'faq':
            return <SemFaq items={block.items.map(item => ({ question: item.question, answer: <p>{semInline(item.answer)}</p> }))} />;
        case 'logos':
            return <LogoWall title={semInline(block.title) ?? undefined} />;
        case 'case-study':
            return <CaseStudyCard
                label={block.label}
                result={semInline(block.result)}
                href={block.href}
                linkText={semInline(block.linkText) ?? undefined}
                trackingId={prefix + '_case_study'}
            />;
        case 'github-stars':
            return <div style={{ display: 'flex', justifyContent: align }}>
                <GithubStarsButton label={semInline(block.label) ?? undefined} trackingId={prefix + '_github_stars'} />
            </div>;
        case 'pricing':
            return <PricingTiers tiers={block.tiers?.map(tier => typeof tier === 'string' ? tier : {
                id: tier.id,
                name: semInline(tier.name) ?? undefined,
                description: semInline(tier.description) ?? undefined,
                priceSub: semInline(tier.priceSub) ?? undefined,
                features: tier.features?.map(feature => semInline(feature)),
                notIncluded: tier.notIncluded?.map(feature => semInline(feature)),
                cta: semInline(tier.cta) ?? undefined,
                href: tier.href,
                recommended: tier.recommended,
            })} />;
        case 'animation':
            return <SemAnimation name={block.name} caption={semInline(block.caption) ?? undefined} />;
        case 'code-diff':
            return <CodeDiff title={block.title} before={block.before} after={block.after} />;
        case 'benchmark-live':
            return <div style={{ display: 'flex', justifyContent: align }}>
                <LiveBenchmark documents={block.documents} buttonLabel={semInline(block.buttonLabel) ?? undefined} trackingId={prefix + '_live_benchmark'} />
            </div>;
        case 'goal-router':
            return <GoalRouter
                options={block.options.map(o => ({ title: semInline(o.title), text: semInline(o.text) ?? undefined, href: o.href }))}
                trackingId={prefix + '_goal'}
            />;
        case 'two-step-cta':
            return <TwoStepCta
                label={semInline(block.label)}
                question={semInline(block.question)}
                options={block.options.map(o => ({ label: semInline(o.label), href: o.href }))}
                trackingId={prefix + '_two_step'}
                centered={centered}
            />;
        case 'storage-quiz':
            return <div style={{ display: 'flex', justifyContent: align }}><StorageQuiz trackingId={prefix + '_storage_quiz'} /></div>;
        case 'not-for':
            return <NotForList items={block.items.map(item => ({ title: semInline(item.title), text: semInline(item.text) }))} />;
        case 'testimonial-wall':
            return <TestimonialWall labels={block.labels} />;
        case 'agent-setup':
            return <div style={{ display: 'flex', justifyContent: align }}>
                <AgentSetupPrompt title={semInline(block.title) ?? undefined} intro={block.intro} steps={block.steps} trackingId={prefix + '_agent_setup_copy'} />
            </div>;
        case 'sync-simulation':
            return <div style={{ display: 'flex', justifyContent: align }}><SyncSimulation /></div>;
        case 'latency-compare':
            return <div style={{ display: 'flex', justifyContent: align }}>
                <LatencyCompare
                    latencyMs={block.latencyMs}
                    localTitle={semInline(block.localTitle) ?? undefined}
                    serverTitle={semInline(block.serverTitle) ?? undefined}
                    trackingId={prefix + '_latency_compare'}
                />
            </div>;
        case 'offline-toggle':
            return <div style={{ display: 'flex', justifyContent: align }}>
                <OfflineToggle
                    localTitle={semInline(block.localTitle) ?? undefined}
                    serverTitle={semInline(block.serverTitle) ?? undefined}
                    trackingId={prefix + '_offline_toggle'}
                />
            </div>;
        case 'request-counter':
            return <div style={{ display: 'flex', justifyContent: align }}>
                <RequestCounter
                    localTitle={semInline(block.localTitle) ?? undefined}
                    serverTitle={semInline(block.serverTitle) ?? undefined}
                    trackingId={prefix + '_request_counter'}
                />
            </div>;
        case 'cost-calculator':
            return <div style={{ display: 'flex', justifyContent: align }}>
                <CostCalculator
                    pricePerMillionReads={block.pricePerMillionReads}
                    priceLabel={semInline(block.priceLabel) ?? undefined}
                    priceHref={block.priceHref}
                />
            </div>;
        case 'data-flow-pipeline':
            return <div style={{ display: 'flex', justifyContent: align }}>
                <DataFlowPipeline
                    stages={block.stages?.map(stage => ({ ...stage, text: semInline(stage.text) ?? undefined }))}
                    trackingId={prefix + '_pipeline'}
                />
            </div>;
        case 'compat-grid':
            return <CompatGrid groups={block.groups?.map(group => ({ title: semInline(group.title), items: group.items }))} />;
        case 'metric-story-cards':
            return <MetricStoryCards items={block.items.map(item => ({
                metric: semInline(item.metric),
                text: semInline(item.text),
                label: item.label,
                href: item.href,
                source: item.source ? { href: item.source.href, text: semInline(item.source.text) } : undefined,
            }))} />;
        case 'inline-proof':
            return <InlineProof title={semInline(block.title)} text={semInline(block.text) ?? undefined} label={block.label} excerpt={block.excerpt} />;
        case 'security-trust':
            return <SecurityTrust items={block.items?.map(item => ({ ...item, title: semInline(item.title), text: semInline(item.text) }))} />;
        case 'book-a-call':
            return <div style={{ display: 'flex', justifyContent: align }}>
                <BookACall
                    title={semInline(block.title) ?? undefined}
                    text={semInline(block.text) ?? undefined}
                    url={block.url}
                    buttonLabel={semInline(block.buttonLabel) ?? undefined}
                    trackingId={prefix + '_book_a_call'}
                />
            </div>;
        case 'migrate-from':
            return <MigrateFrom
                items={block.items?.map(item => ({ ...item, text: semInline(item.text) ?? undefined }))}
                trackingId={prefix + '_migrate_from'}
            />;
        default:
            return null;
    }
}

function renderBlocks(blocks: SemBlock[], prefix: string, centered?: boolean): ReactNode {
    return <div style={{ display: 'flex', flexDirection: 'column', gap: 24, alignItems: 'stretch', textAlign: centered ? 'center' : 'left' }}>
        {blocks.map((block, i) => <div key={i} className={'rxui-block-' + block.type}>{renderBlock(block, prefix + '_' + i, centered)}</div>)}
    </div>;
}

/**
 * Every section is wrapped in an element with the class
 * rxui-section-<type> and the section id, so a section on the rendered
 * page can be matched to its entry in the data.
 */
export function renderSemSection(section: SemSection, page: SemPageData): ReactNode {
    return <div key={section.id} className={'rxui-section-' + section.type} data-section-id={section.id}>
        {renderSemSectionContent(section, page)}
    </div>;
}

function renderSemSectionContent(section: SemSection, page: SemPageData): ReactNode {
    const pageId = page.id;
    const prefix = 'sem_' + pageId + '_' + section.id;
    const h = section as { eyebrow?: string; title?: string; lead?: string; centered?: boolean; };
    const header = {
        eyebrow: semInline(h.eyebrow),
        title: semInline(h.title),
        lead: semInline(h.lead),
        centered: h.centered,
    };
    const wrap = (children: ReactNode) => <SemSectionBlock key={section.id} id={section.id} bg={section.bg} {...header}>{children}</SemSectionBlock>;

    switch (section.type) {
        case 'hero-split':
            return <SplitHero
                key={section.id}
                eyebrow={semInline(section.eyebrow)}
                iconUrl={section.iconUrl}
                title={semInline(section.title)}
                text={semInline(section.text)}
                bullets={section.blocks ? undefined : section.bullets?.map(b => semInline(b))}
                below={section.blocks ? renderBlocks(section.blocks, prefix) : <>
                    {section.notice ? <div style={{ marginBottom: 24 }}>
                        <SemNotice title={semInline(section.notice.title)}>{semInline(section.notice.text)}</SemNotice>
                    </div> : null}
                    {renderInstall(section.install)}
                    {renderAgentPrompt(section.agentPrompt, prefix)}
                    {renderCtas(section.ctas, prefix)}
                </>}
                visual={renderVisual(section.visual)}
                visualWidth={section.visual.type === 'code-tabs' ? 520 : undefined}
            />;
        case 'hero-centered':
            return <CenteredHero
                key={section.id}
                eyebrow={semInline(section.eyebrow)}
                title={semInline(section.title)}
                text={semInline(section.text)}
                below={section.blocks ? renderBlocks(section.blocks, prefix, true) : <>
                    {section.bullets ? <div style={{ display: 'flex', justifyContent: 'center', textAlign: 'left', marginBottom: 12 }}>
                        <CheckedList className="rxui-checked-list" style={{ padding: 0, margin: 0 }}>
                            {section.bullets.map((bullet, i) => <React.Fragment key={i}>{semInline(bullet)}</React.Fragment>)}
                        </CheckedList>
                    </div> : null}
                    {renderInstall(section.install, true)}
                    {renderAgentPrompt(section.agentPrompt, prefix, true)}
                    {renderCtas(section.ctas, prefix, true)}
                </>}
                visual={renderVisual(section.visual)}
            />;
        case 'hero-video': {
            const video = section.video ?? defaultVideo();
            return <CenteredHero
                key={section.id}
                eyebrow={semInline(section.eyebrow)}
                title={semInline(section.title)}
                text={semInline(section.text)}
                below={<>
                    <div style={{ maxWidth: 760, margin: '0 auto 32px auto' }}>
                        <SemVideo videoId={video.id} title={video.title} duration={video.duration} uploadDate={video.uploadDate} startAt={video.startAt} thumbnail={'thumbnail' in video ? video.thumbnail : undefined} />
                    </div>
                    {renderInstall(section.install, true)}
                    {renderAgentPrompt(section.agentPrompt, prefix, true)}
                    {renderCtas(section.ctas, prefix, true)}
                </>}
            />;
        }
        case 'hero-demo':
            return <DemoHero key={section.id} section={section} prefix={prefix} />;
        case 'hero-offer':
            return <section key={section.id} className="sem-hero" style={{
                ...semStyles.section,
                background: 'radial-gradient(ellipse at 15% 0%, rgba(178, 33, 139, 0.28), transparent 55%), linear-gradient(to bottom, #0f1424, #0D0F18)',
            }}>
                <div style={{ ...semStyles.inner, display: 'flex', flexWrap: 'wrap', gap: 48, alignItems: 'center' }}>
                    <div style={{ flex: '1 1 440px', minWidth: 0 }}>
                        {section.eyebrow ? <div style={semStyles.eyebrow}>{semInline(section.eyebrow)}</div> : null}
                        <h1 className="sem-h1" style={{ fontSize: 44, lineHeight: 1.15, margin: '0 0 20px 0', color: '#fff' }}>{semInline(section.title)}</h1>
                        <p style={{ ...semStyles.lead, marginBottom: 24 }}>{semInline(section.text)}</p>
                        {section.stats ? <div style={{ display: 'flex', gap: 28, flexWrap: 'wrap', color: '#9aa0b4', fontSize: 14 }}>
                            {section.stats.map((stat, i) => <span key={i}><b style={{ color: '#fff', fontSize: 20 }}>{semInline(stat.value)}</b><br />{semInline(stat.label)}</span>)}
                        </div> : null}
                    </div>
                    <div style={{ flex: '1 1 380px', minWidth: 0 }}>
                        <OfferCard
                            eyebrow={semInline(section.offer.eyebrow)}
                            title={semInline(section.offer.title)}
                            items={section.offer.items.map(item => semInline(item))}
                            cta={toCta(section.offer.cta, prefix + '_offer')}
                            note={semInline(section.offer.note)}
                        />
                    </div>
                </div>
            </section>;
        case 'trophy':
            return <SemTrophy key={section.id} name={section.name} />;
        case 'announcement':
            return <AnnouncementBar
                key={section.id}
                text={semInline(section.text)}
                href={section.href}
                linkText={semInline(section.linkText) ?? undefined}
                trackingId={prefix + '_link'}
            />;
        case 'proof-bar':
            return <ProofBar key={section.id} items={section.items?.map(item => ({ value: semInline(item.value), label: semInline(item.label) }))} />;
        case 'logo-wall':
            return <LogoWall key={section.id} title={semInline(section.title) ?? undefined} />;
        case 'features':
            return wrap(<FeatureGrid
                columns={section.columns}
                items={section.items.map(item => ({ title: semInline(item.title), text: semInline(item.text), href: item.href }))}
            />);
        case 'steps':
            return wrap(<>
                <StepsRow steps={section.steps.map(step => ({ title: semInline(step.title), text: semInline(step.text), code: step.code }))} />
                {section.note ? <div style={{ ...semStyles.lead, marginTop: 28, fontSize: 15 }}>{semInline(section.note)}</div> : null}
            </>);
        case 'before-after':
            return wrap(<BeforeAfter
                before={{ title: semInline(section.before.title), items: section.before.items.map(i => semInline(i)) }}
                after={{ title: semInline(section.after.title), items: section.after.items.map(i => semInline(i)) }}
            />);
        case 'decision':
            return wrap(<DecisionColumns columns={section.columns.map(col => ({
                title: semInline(col.title),
                items: col.items.map(i => semInline(i)),
                highlight: col.highlight
            }))} />);
        case 'comparison':
            return wrap(renderVisual({ type: 'comparison', columns: section.columns, rows: section.rows }));
        case 'mapping':
            return wrap(<MappingTable
                head={[semInline(section.head[0]), semInline(section.head[1])]}
                rows={section.rows.map(r => [semInline(r[0]), semInline(r[1])] as [ReactNode, ReactNode])}
            />);
        case 'code':
            return wrap(<>
                <div style={{
                    display: 'grid',
                    gridTemplateColumns: section.panes.length > 1 ? 'repeat(auto-fit, minmax(min(340px, 100%), 1fr))' : 'minmax(0, 1fr)',
                    gap: 20,
                    maxWidth: section.panes.length > 1 ? undefined : 720,
                }}>
                    {section.panes.map((pane, i) => <div key={i} style={{ minWidth: 0 }}>
                        {pane.label ? <div style={{ ...semStyles.eyebrow, color: pane.highlight ? 'var(--color-top)' : '#9aa0b4' }}>{semInline(pane.label)}</div> : null}
                        <SemCode code={pane.code} title={pane.title} />
                    </div>)}
                </div>
                {section.note ? <div style={{ ...semStyles.lead, marginTop: 20, fontSize: 15 }}>{semInline(section.note)}</div> : null}
            </>);
        case 'benchmark':
            return wrap(<div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))', gap: 20 }}>
                {section.charts.map((chart, i) => <div key={i}>{renderBenchmark(chart)}</div>)}
            </div>);
        case 'benchmark-full':
            return wrap(<div style={{ position: 'relative', overflow: 'hidden' }}>
                <PerformanceChart title={section.chartTitle} data={DATASETS[section.dataset]} metrics={PERFORMANCE_METRICS} />
            </div>);
        case 'testimonial':
            return wrap(<Testimonial label={section.label} />);
        case 'testimonials':
            return wrap(<TestimonialGrid labels={section.labels} />);
        case 'blocks': {
            const heroHeader = section.hero ? <>
                {section.eyebrow ? <div style={semStyles.eyebrow}>{semInline(section.eyebrow)}</div> : null}
                {section.title ? <h1 className="sem-h1" style={{ fontSize: 44, lineHeight: 1.15, margin: section.centered ? '0 auto 20px auto' : '0 0 20px 0', maxWidth: 760, color: '#fff' }}>{semInline(section.title)}</h1> : null}
                {section.lead ? <p style={{ ...semStyles.lead, marginBottom: 28, maxWidth: 680, marginLeft: section.centered ? 'auto' : undefined, marginRight: section.centered ? 'auto' : undefined }}>{semInline(section.lead)}</p> : null}
            </> : null;
            const columns = section.aside
                ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: 48, alignItems: 'center' }}>
                    <div style={{ flex: '1 1 420px', minWidth: 0 }}>
                        {heroHeader}
                        {renderBlocks(section.blocks, prefix, section.centered)}
                    </div>
                    <div style={{ flex: '1 1 420px', minWidth: 0 }}>{renderBlocks(section.aside, prefix + '_aside', section.centered)}</div>
                </div>
                : <>
                    {heroHeader}
                    {renderBlocks(section.blocks, prefix, section.centered)}
                </>;
            if (!section.hero) {
                return wrap(columns);
            }
            return <section key={section.id} id={section.id} className="sem-hero" style={{
                ...semStyles.section,
                textAlign: section.centered ? 'center' : 'left',
                background: 'radial-gradient(ellipse at 85% 0%, rgba(178, 33, 139, 0.28), transparent 55%), linear-gradient(to bottom, #0f1424, #0D0F18)',
            }}>
                <div style={{ ...semStyles.inner, maxWidth: section.centered && !section.aside ? 900 : undefined }}>
                    {columns}
                </div>
            </section>;
        }
        case 'agent-prompt':
            return wrap(renderAgentPrompt(section.agentPrompt, prefix, (section as { centered?: boolean; }).centered));
        case 'faq':
            return wrap(<SemFaq items={section.items.map(item => ({ question: item.question, answer: <p>{semInline(item.answer)}</p> }))} />);
        case 'final-cta': {
            const style = section.style ?? page.finalCtaStyle ?? 'dark';
            return <FinalCta
                key={section.id}
                title={semInline(section.title)}
                text={semInline(section.text)}
                install={section.install}
                agentPrompt={renderAgentPrompt(section.agentPrompt, prefix, style !== 'split' && style !== 'minimal')}
                variant={style}
                actions={section.blocks ? renderBlocks(section.blocks, prefix, style !== 'split' && style !== 'minimal') : undefined}
                primary={section.primary ? toCta(section.primary, prefix + '_primary') : undefined}
                secondary={section.secondary ? toCta(section.secondary, prefix + '_secondary') : undefined}
            />;
        }
        default:
            return null;
    }
}

/**
 * The first primary button of a hero, used for the sticky mobile bar
 * when the page does not set stickyCta.
 */
function defaultStickyCta(data: SemPageData): SemPageCta | undefined {
    for (const section of data.sections) {
        if (section.hidden) {
            continue;
        }
        if ('ctas' in section && section.ctas) {
            return section.ctas.primary;
        }
        if (section.type === 'hero-offer') {
            return section.offer.cta;
        }
    }
    return undefined;
}

export function SemPage(props: { data: SemPageData; variation?: string; }) {
    const variationData = applySemVariation(props.data, props.variation);
    /**
     * The keyword is only known in the browser. The server and the first
     * client render use the defaults to avoid a hydration mismatch.
     */
    const [keyword, setKeyword] = useState<string | undefined>(undefined);
    useEffect(() => {
        setKeyword(pickSemKeyword(variationData.keywords, location.search));
    }, [variationData.keywords]);
    const data = fillSemKeyword(variationData, keyword);
    const sticky = data.stickyCta === false ? undefined : (data.stickyCta ?? defaultStickyCta(data));
    return <SemLayout
        focused={data.focused !== false}
        metaTitle={data.metaTitle}
        metaDescription={data.metaDescription}
    >
        <SemResponsiveStyles />
        {data.sections.filter(s => !s.hidden).map(section => renderSemSection(section, data))}
        {sticky ? <StickyMobileCta cta={toCta(sticky, 'sem_' + data.id + '_sticky')} /> : null}
    </SemLayout>;
}

const SEM_TROPHIES: Record<SemTrophyName, ReactNode> = {
    github: <Trophy href="/code/" title="GitHub" subTitle="Open Source" value={SOCIAL_PROOF_VALUES.github} icon="/files/icons/github-star-with-logo.svg" valueTitle="stars" />,
    discord: <Trophy href="/chat/" title="Discord" subTitle="Chat on" value={SOCIAL_PROOF_VALUES.discord} icon="/files/icons/discord.svg" valueTitle="members" black={true} />,
    twitter: <Trophy href="https://twitter.com/intent/user?screen_name=rxdbjs" title="Twitter" subTitle="Follow on" value={SOCIAL_PROOF_VALUES.twitter} icon="/files/icons/twitter-blue.svg" valueTitle="followers" />,
    mongodb: <PartnerTrophy href="https://www.mongodb.com/company/blog/innovation/from-local-global-scalable-edge-apps-rxdb" title="MongoDB" imgUrl="/files/icons/mongodb-icon.svg" />,
    supabase: <PartnerTrophy href="https://supabase.com/partners/integrations/rxdb" title="Supabase" imgUrl="/files/icons/supabase.svg" />,
    tanstack: <PartnerTrophy href="https://tanstack.com/db/latest/docs/collections/rxdb-collection" title="TanStack DB" slug="tanstack" subTitle="Integrates with" imgUrl="/files/icons/tanstack.svg" />,
};

/**
 * A trophy of the homepage. The wrapper has no height, so the trophy
 * sits on the border between the section before and the one after it.
 */
function SemTrophy(props: { name: SemTrophyName; }) {
    return <div className="rxui-sem-trophy" style={{ position: 'relative', height: 0, zIndex: 9 }}>
        {SEM_TROPHIES[props.name]}
    </div>;
}

/**
 * Renders a page that is defined in code. When the data has variations,
 * the first letter is rendered on the server and on the first client
 * render to avoid a hydration mismatch, then the assigned letter.
 * The URL parameter ?variation=<letter> shows that letter without
 * storing it as the visitor's assignment.
 */
export function SemPageWithVariations(props: { data: SemPageData; }) {
    const letters = Object.keys(props.data.variations ?? {});
    const [letter, setLetter] = useState<string | undefined>(letters[0]);
    useEffect(() => {
        if (letters.length === 0) {
            return;
        }
        const forced = new URLSearchParams(location.search).get('variation');
        setLetter(forced && letters.includes(forced) ? forced : getSemVariation(letters));
    }, []);
    return <SemPage data={props.data} variation={letter} />;
}
