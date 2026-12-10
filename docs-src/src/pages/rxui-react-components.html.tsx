import React, { ReactNode, useState } from 'react';
import Layout from '@theme/Layout';
import Head from '@docusaurus/Head';
import { Button } from '../components/button';
import { Tabs } from '../components/tabs';
import { CheckedList } from '../components/checked-list';
import { VideoBox } from '../components/video-box';
import { YOUTUBE_VIDEO_MAIN } from '../components/video-section';
import { Faq, FaqItem } from '../components/faq';
import { QuoteBlock } from '../components/quoteblock';
import { Steps } from '../components/steps';
import { Tag } from '../components/tag';
import { PixelToggle } from '../components/toggle';
import { PremiumBlock } from '../components/premium-block';
import { BetaBlock } from '../components/beta-block';
import { NotificationBlock } from '../components/notification-block';
import { SemNotice } from '../components/sem/sem-sections';
import { DeprecatedBlock } from '../components/deprecated-block';
import { HeadlineWithIcon } from '../components/headline-with-icon';
import { RxdbLogo } from '../components/rxdb-logo';
import { BrowserWindow } from '../components/browser-window';
import { CenteredImage } from '../components/centered-image';
import { ComparisonTable } from '../components/comparison-table';
import { PerformanceChart } from '../components/performance-chart';
import { PERFORMANCE_DATA_BROWSER, PERFORMANCE_METRICS } from '../components/performance-data';
import { DocsAnimation } from '../components/docs-animation';
import { ReplicationPushPull } from '../components/animations/replication-push-pull';
import { Trophy, PartnerTrophy } from '../components/trophy';
import { InstallTabs } from '../components/install-tabs';
import { Timeline } from '../components/timeline';
import { TimeSince } from '../components/time-since';
import { EmojiChatStateful } from '../components/emoji-chat';
import { ReplicationDiagram } from '../components/replication-diagram';
import { SyncDiagram } from '../components/sync-diagram';
import { PricingTiers } from '../components/pricing-tiers';
import { ReviewsBlock } from '../components/review-block';
import { SOCIAL_PROOF_VALUES } from '../components/social-proof-values';
import { IconArrowLeft } from '../components/icons/arrow-left';
import { IconArrowRightPixel } from '../components/icons/arrow-right-pixel';
import { IconArrowRight } from '../components/icons/arrow-right';
import { IconArrowUpRight } from '../components/icons/arrow-up-right';
import { IconAttachment } from '../components/icons/attachment';
import { IconCheck } from '../components/icons/check';
import { IconChevronsRight } from '../components/icons/chevrons-right';
import { IconClose } from '../components/icons/close';
import { IconCode } from '../components/icons/code';
import { IconCompression } from '../components/icons/compression';
import { IconDeprecated } from '../components/icons/deprecated';
import { IconDeviceDesktop } from '../components/icons/device-desktop';
import { IconDevicePhone } from '../components/icons/device-phone';
import { IconDeviceSmartwatch } from '../components/icons/device-smartwatch';
import { IconDeviceTablet } from '../components/icons/device-tablet';
import { IconDiscord } from '../components/icons/discord';
import { IconEncryption } from '../components/icons/encryption';
import { IconExperiment } from '../components/icons/experiment';
import { IconGear } from '../components/icons/gear';
import { IconGithub } from '../components/icons/github';
import { IconGoogle } from '../components/icons/google';
import { IconHamburger } from '../components/icons/hamburger';
import { IconJavascript } from '../components/icons/javascript';
import { IconLinkedIn } from '../components/icons/linkedin';
import { IconNewsletter } from '../components/icons/newsletter';
import { WifiOffIcon } from '../components/icons/offline';
import { IconPremium, PremiumIcon } from '../components/icons/premium';
import { IconQuickstart } from '../components/icons/quickstart';
import { IconQuoteEnd, IconQuoteEndSingle, IconQuoteStart, IconQuoteStartSingle } from '../components/icons/quote';
import { IconReplication } from '../components/icons/replication';
import { IconStorage } from '../components/icons/storage';
import { IconTwitter } from '../components/icons/twitter';
import { IconVibeCoding } from '../components/icons/vibe-coding';
import { IconWarning } from '../components/icons/warning';
import { IconInfo } from '../components/icons/info';
import { IconTip } from '../components/icons/tip';
import { AdmonitionBlock } from '../components/admonition-block';
import { AgentIcon } from '../components/icons/agent';
import { IconWifi } from '../components/icons/wifi';

/**
 * Internal overview of the general React components of the docs site:
 * /rxui-react-components.html
 * Every component is rendered with example props, next to its rxui-
 * class name and the code that produces it. Not linked from anywhere
 * and set to noindex. The SEM page components are in /sem/showroom.
 */

type ComponentEntry = {
    /**
     * The rxui- class name on the root element of the component.
     */
    className: string;
    name: string;
    file: string;
    code: string;
    /**
     * Rendered once on --bg-color and once on --bg-color-dark.
     * A function gets `onDark` to set the dark setting of the component.
     */
    demo: ReactNode | ((onDark: boolean) => ReactNode);
};

type ComponentGroup = { title: string; entries: ComponentEntry[]; };

function TabsDemo(props: { dark: boolean; }) {
    return <div style={{ display: 'grid', gap: 16 }}>
        <code style={{ justifySelf: 'start' }}>dark={props.dark ? '{true}' : '{false}'}</code>
        <Tabs small dark={props.dark} items={[
            { key: 'npm', label: 'npm', children: <code>npm install rxdb rxjs</code> },
            { key: 'yarn', label: 'yarn', children: <code>yarn add rxdb rxjs</code> },
        ]} />
        <Tabs dark={props.dark} items={[
            { key: 'browser', label: 'Browser', children: 'Use the localStorage or IndexedDB storage.' },
            { key: 'node', label: 'Node.js', children: 'Use the Filesystem or SQLite storage.' },
            { key: 'mobile', label: 'React Native', children: 'Use the SQLite storage.' },
        ]} />
    </div>;
}

function ToggleDemo() {
    const [checked, setChecked] = useState(true);
    return <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
        <PixelToggle checked={checked} onChange={setChecked} label="online/offline" />
        <span>{checked ? 'online' : 'offline'}</span>
    </div>;
}

function EmojiChatDemo() {
    const [online, setOnline] = useState(true);
    return <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'center', justifyContent: 'center' }}>
        <EmojiChatStateful dark={true} online={online} chatId="rxui_demo_left" simulateClicks={true} />
        <PixelToggle checked={online} onChange={setOnline} label="online/offline" />
        <EmojiChatStateful dark={true} online={online} chatId="rxui_demo_right" simulateClicks={false} />
    </div>;
}

const ICONS: [string, ReactNode][] = [
    ['IconArrowLeft', <IconArrowLeft />],
    ['IconArrowRight', <IconArrowRight />],
    ['IconArrowRightPixel', <IconArrowRightPixel />],
    ['IconArrowUpRight', <IconArrowUpRight />],
    ['IconChevronsRight', <IconChevronsRight />],
    ['IconCheck', <IconCheck />],
    ['IconClose', <IconClose />],
    ['IconWarning', <IconWarning />],
    ['IconInfo', <IconInfo />],
    ['IconTip', <IconTip />],
    ['AgentIcon', <AgentIcon />],
    ['IconAttachment', <IconAttachment />],
    ['IconCode', <IconCode />],
    ['IconCompression', <IconCompression />],
    ['IconDeprecated', <IconDeprecated />],
    ['IconEncryption', <IconEncryption />],
    ['IconExperiment', <IconExperiment />],
    ['IconGear', <IconGear />],
    ['IconReplication', <IconReplication />],
    ['IconStorage', <IconStorage />],
    ['IconQuickstart', <IconQuickstart />],
    ['IconVibeCoding', <IconVibeCoding />],
    ['IconWifi', <IconWifi />],
    ['WifiOffIcon', <WifiOffIcon />],
    ['IconDeviceDesktop', <IconDeviceDesktop />],
    ['IconDevicePhone', <IconDevicePhone />],
    ['IconDeviceTablet', <IconDeviceTablet />],
    ['IconDeviceSmartwatch', <IconDeviceSmartwatch />],
    ['IconJavascript', <IconJavascript />],
    ['IconGithub', <IconGithub />],
    ['IconDiscord', <IconDiscord />],
    ['IconTwitter', <IconTwitter />],
    ['IconLinkedIn', <IconLinkedIn />],
    ['IconGoogle', <IconGoogle />],
    ['IconNewsletter', <IconNewsletter />],
    ['IconHamburger', <IconHamburger />],
    ['IconPremium', <IconPremium />],
    ['PremiumIcon', <PremiumIcon />],
    ['IconQuoteStart', <IconQuoteStart />],
    ['IconQuoteEnd', <IconQuoteEnd />],
    ['IconQuoteStartSingle', <IconQuoteStartSingle />],
    ['IconQuoteEndSingle', <IconQuoteEndSingle />],
];

const ICON_CLASS_NAMES: { [name: string]: string; } = {
    WifiOffIcon: 'rxui-icon-offline',
    AgentIcon: 'rxui-icon-agent',
    IconLinkedIn: 'rxui-icon-linkedin',
};

function iconClassName(name: string): string {
    if (ICON_CLASS_NAMES[name]) {
        return ICON_CLASS_NAMES[name];
    }
    const base = name.replace(/^Icon/, '');
    return 'rxui-icon-' + base.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
}

const GROUPS: ComponentGroup[] = [
    {
        title: 'Buttons and Controls',
        entries: [
            {
                className: 'rxui-button',
                name: 'Button',
                file: 'button.tsx',
                code: '<Button primary icon={<IconChevronsRight />}>Get Started</Button>\n<Button href="/quickstart.html">Quickstart</Button>',
                demo: <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16 }}>
                    <Button primary icon={<IconChevronsRight />}>Get Started</Button>
                    <Button href="/quickstart.html">Quickstart</Button>
                </div>
            },
            {
                className: 'rxui-pixel-toggle',
                name: 'PixelToggle',
                file: 'toggle.tsx',
                code: '<PixelToggle checked={online} onChange={setOnline} label="online/offline" />',
                demo: <ToggleDemo />
            },
            {
                className: 'rxui-tag',
                name: 'Tag',
                file: 'tag.tsx',
                code: '<Tag img="/files/icons/react.svg">React</Tag>\n<Tag border>Local-First</Tag>\n\n// on --bg-color-dark\n<Tag dark img="/files/icons/react.svg">React</Tag>',
                demo: onDark => <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                    <code style={{ flexBasis: '100%' }}>dark={onDark ? '{true}' : '{false}'}</code>
                    <Tag dark={onDark} img="/files/icons/react.svg">React</Tag>
                    <Tag dark={onDark} img="/files/icons/vuejs.svg">Vue</Tag>
                    <Tag dark={onDark} border>Local-First</Tag>
                </div>
            },
        ]
    },
    {
        title: 'Navigation',
        entries: [
            {
                className: 'rxui-tabs',
                name: 'Tabs',
                file: 'tabs.tsx',
                code: '<Tabs small items={[\n    { key: \'npm\', label: \'npm\', children: <code>npm install rxdb rxjs</code> },\n    { key: \'yarn\', label: \'yarn\', children: <code>yarn add rxdb rxjs</code> }\n]} />\n\n<Tabs dark={false} items={[ /* ... */ ]} />',
                demo: onDark => <TabsDemo dark={!onDark} />
            },
            {
                className: 'rxui-steps',
                name: 'Steps',
                file: 'steps.tsx',
                code: '<Steps>\n    <h3 id="install">Install</h3>\n    <p>Install RxDB and RxJS.</p>\n    <h3 id="create">Create a database</h3>\n    <p>Call createRxDatabase().</p>\n</Steps>',
                demo: <Steps>
                    <h3 id="rxui-step-install">Install</h3>
                    <p>Install RxDB and RxJS.</p>
                    <h3 id="rxui-step-create">Create a database</h3>
                    <p>Call createRxDatabase() with a storage.</p>
                    <h3 id="rxui-step-query">Query</h3>
                    <p>Subscribe to a query with the $ observable.</p>
                </Steps>
            },
            {
                className: 'rxui-install-tabs',
                name: 'InstallTabs',
                file: 'install-tabs.tsx',
                code: '<InstallTabs packageName="rxdb" />',
                demo: <InstallTabs packageName="rxdb" />
            },
        ]
    },
    {
        title: 'Content',
        entries: [
            {
                className: 'rxui-checked-list',
                name: 'CheckedList',
                file: 'checked-list.tsx',
                code: '<CheckedList>\n    <span>Local queries</span>\n    <span>Reactive results</span>\n</CheckedList>',
                demo: <CheckedList>
                    <span>Local queries</span>
                    <span>Reactive results</span>
                    <span>Sync with any backend</span>
                </CheckedList>
            },
            {
                className: 'rxui-faq',
                name: 'Faq, FaqItem',
                file: 'faq.tsx',
                code: '<Faq>\n    <FaqItem question="Is RxDB free?">The core is open source.</FaqItem>\n</Faq>',
                demo: <Faq>
                    <FaqItem question="Is RxDB free?">Yes. The core is open source under the Apache 2.0 license.</FaqItem>
                    <FaqItem question="Does RxDB work offline?">Yes. All queries run on the local data.</FaqItem>
                </Faq>
            },
            {
                className: 'rxui-quote-block',
                name: 'QuoteBlock',
                file: 'quoteblock.tsx',
                code: '<QuoteBlock author="rand42" year="2026" sourceLink="https://news.ycombinator.com/item?id=47213538">\n    ...\n</QuoteBlock>',
                demo: <QuoteBlock author="rand42" year="2026" sourceLink="https://news.ycombinator.com/item?id=47213538">
                    I personally think these AI agents are inevitable. Like we adapted to Mobile from Desktop, its time to build websites and services for AI agents.
                </QuoteBlock>
            },
            {
                className: 'rxui-timeline',
                name: 'Timeline',
                file: 'timeline.tsx',
                code: '<Timeline items={[\n    { label: \'2016\', content: \'First release\' },\n    { label: \'17.0.0\', content: \'Major release\' }\n]} />',
                demo: <Timeline items={[
                    { label: '2016', content: 'First release' },
                    { label: '17.0.0', content: 'Major release' },
                ]} />
            },
            {
                className: 'rxui-time-since',
                name: 'TimeSince',
                file: 'time-since.tsx',
                code: 'Published <TimeSince date="2026-01-01" />',
                demo: <span>Published <TimeSince date="2026-01-01" /></span>
            },
            {
                className: 'rxui-comparison-table',
                name: 'ComparisonTable',
                file: 'comparison-table.tsx',
                code: '<ComparisonTable\n    columns={[\'Feature\', \'Other\', \'RxDB\']}\n    rows={[{ feature: \'Offline\', values: [\'partial\', true] }]}\n/>',
                demo: <ComparisonTable
                    columns={['Feature', 'Other', 'RxDB']}
                    rows={[
                        { feature: 'Offline queries', values: [false, true] },
                        { feature: 'Realtime replication', values: ['partial', true] },
                        { feature: 'Encryption', values: [true, true] },
                    ]}
                />
            },
            {
                className: 'rxui-headline-with-icon',
                name: 'HeadlineWithIcon',
                file: 'headline-with-icon.tsx',
                code: '<HeadlineWithIcon h2 icon={<IconReplication />} subtitle="Sync with any backend">\n    Replication\n</HeadlineWithIcon>',
                demo: <HeadlineWithIcon h2 icon={<IconReplication />} subtitle="Sync with any backend">Replication</HeadlineWithIcon>
            },
        ]
    },
    {
        title: 'Notices',
        entries: [
            {
                className: 'rxui-notification-block',
                name: 'NotificationBlock',
                file: 'notification-block.tsx',
                code: '<NotificationBlock color="#febc2e" icon={<IconWarning color="currentColor" />} title="Notice" meta="(optional meta text)">\n    Body text of the notification.\n</NotificationBlock>',
                demo: <NotificationBlock color="#febc2e" icon={<IconWarning color="currentColor" />} title="Notice" meta="(optional meta text)">
                    Body text of the notification.
                </NotificationBlock>
            },
            {
                className: 'rxui-admonition',
                name: 'AdmonitionBlock',
                file: 'admonition-block.tsx',
                code: ':::note\nText of the note.\n:::\n\n<AdmonitionBlock type="tip">Text of the tip.</AdmonitionBlock>',
                demo: <>
                    <AdmonitionBlock type="note">Rendered for :::note in markdown.</AdmonitionBlock>
                    <AdmonitionBlock type="info">Rendered for :::info in markdown.</AdmonitionBlock>
                    <AdmonitionBlock type="tip">Rendered for :::tip in markdown.</AdmonitionBlock>
                    <AdmonitionBlock type="warning">Rendered for :::warning in markdown.</AdmonitionBlock>
                </>
            },
            {
                className: 'rxui-notice',
                name: 'SemNotice',
                file: 'sem/sem-sections.tsx',
                code: '<SemNotice title="Atlas Device Sync was shut down.">MongoDB ended Atlas Device Sync in September 2025.</SemNotice>',
                demo: <SemNotice title="Atlas Device Sync was shut down.">MongoDB ended Atlas Device Sync in September 2025.</SemNotice>
            },
            {
                className: 'rxui-premium-block',
                name: 'PremiumBlock',
                file: 'premium-block.tsx',
                code: '<PremiumBlock />',
                demo: <PremiumBlock />
            },
            {
                className: 'rxui-beta-block',
                name: 'BetaBlock',
                file: 'beta-block.tsx',
                code: '<BetaBlock since="17.0.0" />',
                demo: <BetaBlock since="17.0.0" />
            },
            {
                className: 'rxui-deprecated-block',
                name: 'DeprecatedBlock',
                file: 'deprecated-block.tsx',
                code: '<DeprecatedBlock since="17.0.0" removedIn="18.0.0" replacement={<a href="/rx-storage-sqlite.html">SQLite RxStorage</a>} />',
                demo: <DeprecatedBlock since="17.0.0" removedIn="18.0.0" replacement={<a href="/rx-storage-sqlite.html">SQLite RxStorage</a>} />
            },
        ]
    },
    {
        title: 'Media',
        entries: [
            {
                className: 'rxui-video-box',
                name: 'VideoBox',
                file: 'video-box.tsx',
                code: '<VideoBox videoId="tj7AaDDHv2g" title="RxDB in 100 Seconds" duration="01:28" uploadDate="2026-05-04" dark />\n<VideoBox size="large" hideTitle ... />',
                demo: <div style={{ display: 'grid', gap: 24, justifyItems: 'center' }}>
                    <VideoBox {...YOUTUBE_VIDEO_MAIN} dark={true} />
                    <div style={{ width: '100%', maxWidth: 640 }}>
                        <VideoBox {...YOUTUBE_VIDEO_MAIN} dark={false} size="large" hideTitle />
                    </div>
                </div>
            },
            {
                className: 'rxui-docs-animation',
                name: 'DocsAnimation',
                file: 'docs-animation.tsx',
                code: '<DocsAnimation subtitle="Push and pull replication">\n    <ReplicationPushPull />\n</DocsAnimation>',
                demo: <DocsAnimation subtitle="Push and pull replication"><ReplicationPushPull /></DocsAnimation>
            },
            {
                className: 'rxui-centered-image',
                name: 'CenteredImage',
                file: 'centered-image.tsx',
                code: '<CenteredImage src="/files/logo/logo_text_white.svg" alt="RxDB logo" width={240} height={85} />',
                demo: <CenteredImage src="/files/logo/logo_text_white.svg" alt="RxDB logo" width={240} height={85} />
            },
            {
                className: 'rxui-rxdb-logo',
                name: 'RxdbLogo',
                file: 'rxdb-logo.tsx',
                code: '<RxdbLogo alt="RxDB JavaScript Database" />',
                demo: <RxdbLogo alt="RxDB JavaScript Database" />
            },
            {
                className: 'rxui-browser-window',
                name: 'BrowserWindow',
                file: 'browser-window.tsx',
                code: '<BrowserWindow>\n    ...\n</BrowserWindow>',
                demo: <div style={{ maxWidth: 480 }}>
                    <BrowserWindow>
                        <div style={{ padding: 24, color: '#fff' }}>Content of the window</div>
                    </BrowserWindow>
                </div>
            },
        ]
    },
    {
        title: 'Diagrams and Demos',
        entries: [
            {
                className: 'rxui-replication-diagram',
                name: 'ReplicationDiagram',
                file: 'replication-diagram.tsx',
                code: '<ReplicationDiagram dark={true} />',
                demo: <div style={{ maxWidth: 640, margin: '0 auto' }}><ReplicationDiagram dark={true} /></div>
            },
            {
                className: 'rxui-sync-diagram',
                name: 'SyncDiagram',
                file: 'sync-diagram.tsx',
                code: '<SyncDiagram />',
                demo: <SyncDiagram />
            },
            {
                className: 'rxui-emoji-chat',
                name: 'EmojiChatStateful',
                file: 'emoji-chat.tsx',
                code: '<EmojiChatStateful dark={true} online={online} chatId="left" simulateClicks={true} />',
                demo: <EmojiChatDemo />
            },
            {
                className: 'rxui-performance-chart',
                name: 'PerformanceChart',
                file: 'performance-chart.tsx',
                code: '<PerformanceChart title="Browser Storages" data={PERFORMANCE_DATA_BROWSER} metrics={PERFORMANCE_METRICS} />',
                demo: <PerformanceChart title="Browser Storages" data={PERFORMANCE_DATA_BROWSER} metrics={PERFORMANCE_METRICS} />
            },
        ]
    },
    {
        title: 'Social Proof and Pricing',
        entries: [
            {
                className: 'rxui-trophy',
                name: 'Trophy',
                file: 'trophy.tsx',
                code: '<Trophy href="/code/" title="GitHub" subTitle="Open Source" value={SOCIAL_PROOF_VALUES.github} icon="/files/icons/github-star-with-logo.svg" valueTitle="stars" />',
                demo: <Trophy href="/code/" title="GitHub" subTitle="Open Source" value={SOCIAL_PROOF_VALUES.github} icon="/files/icons/github-star-with-logo.svg" valueTitle="stars" />
            },
            {
                className: 'rxui-partner-trophy',
                name: 'PartnerTrophy',
                file: 'trophy.tsx',
                code: '<PartnerTrophy href="https://supabase.com/partners/integrations/rxdb" title="Supabase" imgUrl="/files/icons/supabase.svg" />',
                demo: <PartnerTrophy href="https://supabase.com/partners/integrations/rxdb" title="Supabase" imgUrl="/files/icons/supabase.svg" />
            },
            {
                className: 'rxui-reviews-block',
                name: 'ReviewsBlock',
                file: 'review-block.tsx',
                code: '<ReviewsBlock />',
                demo: <ReviewsBlock />
            },
            {
                className: 'rxui-pricing-tiers',
                name: 'PricingTiers',
                file: 'pricing-tiers.tsx',
                code: '<PricingTiers />\n<PricingTiers tiers={[\'free\', { id: \'pro\', name: \'Premium\' }]} />',
                demo: <PricingTiers />
            },
        ]
    },
];

function anchorOf(name: string): string {
    return 'rxui-component-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

function EntryView(props: { entry: ComponentEntry; }) {
    const { entry } = props;
    return <div id={anchorOf(entry.className)} style={{ marginBottom: 48, scrollMarginTop: 80 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '4px 16px', marginBottom: 12 }}>
            <code style={{ color: 'var(--color-top)', fontWeight: 800, fontSize: 16, background: 'transparent', border: 'none', padding: 0 }}>{entry.className}</code>
            <span style={{ color: '#fff', fontWeight: 700 }}>{entry.name}</span>
            <span style={{ color: '#9aa0b4', fontSize: 13 }}>src/components/{entry.file}</span>
        </div>
        <div style={{ display: 'grid', border: '2px solid #2c3550' }}>
            {[false, true].map(onDark => <div
                key={String(onDark)}
                className={onDark ? 'rxui-demo-on-dark' : 'rxui-demo-on-light'}
                style={{ background: onDark ? 'var(--bg-color-dark)' : 'var(--bg-color)', padding: 24, overflowX: 'auto', minWidth: 0 }}
            >
                <div style={{ color: '#9aa0b4', fontSize: 12, marginBottom: 12 }}>{onDark ? '--bg-color-dark' : '--bg-color'}</div>
                {typeof entry.demo === 'function' ? entry.demo(onDark) : entry.demo}
            </div>)}
        </div>
        <details style={{ marginTop: 8, border: 'none', background: 'transparent', padding: 0 }}>
            <summary style={{ color: '#9aa0b4', cursor: 'pointer', fontSize: 13 }}>Show code</summary>
            <pre style={{ marginTop: 8, borderRadius: 0, fontSize: 13 }}><code>{entry.code}</code></pre>
        </details>
    </div>;
}

export default function RxuiReactComponents() {
    return <Layout title="RxUI React Components" description="All general React components of the RxDB docs.">
        <Head>
            <meta name="robots" content="noindex, nofollow" />
        </Head>
        <main className="rxui-react-components" style={{ maxWidth: 1100, margin: '0 auto', padding: '40px 16px 80px 16px', width: '100%', boxSizing: 'border-box' }}>
            <h1>RxUI React Components</h1>
            <p style={{ color: '#c9cbd6' }}>
                The general React components in <code>src/components</code>. Each one is listed with the <code>rxui-</code> class name of its root element.
                The components of the SEM landing pages are in the <a href="/sem/showroom">SEM showroom</a>.
            </p>
            <nav style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px', margin: '24px 0 48px 0', fontSize: 14 }}>
                {GROUPS.flatMap(group => group.entries).map(entry => <a key={entry.className} href={'#' + anchorOf(entry.className)}>{entry.className}</a>)}
                <a href="#rxui-icons">rxui-icon-*</a>
            </nav>
            {GROUPS.map(group => <section key={group.title}>
                <h2 style={{ borderBottom: '2px solid #2c3550', paddingBottom: 8, marginBottom: 24 }}>{group.title}</h2>
                {group.entries.map(entry => <EntryView key={entry.className} entry={entry} />)}
            </section>)}
            <section id="rxui-icons" style={{ scrollMarginTop: 80 }}>
                <h2 style={{ borderBottom: '2px solid #2c3550', paddingBottom: 8, marginBottom: 24 }}>Icons</h2>
                <p style={{ color: '#9aa0b4', fontSize: 14 }}>From <code>src/components/icons</code>.</p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 12 }}>
                    {ICONS.map(([name, icon]) => <div key={name} style={{ border: '2px solid #2c3550', background: 'var(--bg-color)', padding: 14, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, minWidth: 0 }}>
                        <div style={{ height: 48, display: 'flex', alignItems: 'center', justifyContent: 'center', maxWidth: 48, overflow: 'hidden' }}>{icon}</div>
                        <span style={{ color: '#fff', fontSize: 13, fontWeight: 700 }}>{name}</span>
                        <code style={{ color: 'var(--color-top)', fontSize: 11, background: 'transparent', border: 'none', padding: 0, overflowWrap: 'anywhere', textAlign: 'center' }}>{iconClassName(name)}</code>
                    </div>)}
                </div>
            </section>
        </main>
    </Layout>;
}
