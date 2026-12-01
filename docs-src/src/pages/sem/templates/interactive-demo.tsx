import { useState } from 'react';
import {
    SemLayout, CtaRow, SemSection, StepsRow, FeatureGrid, FinalCta,
    StickyMobileCta, SemResponsiveStyles, LogoWall, semStyles
} from '../../../components/sem/sem-sections';
import { EmojiChatStateful } from '../../../components/emoji-chat';
import { PixelToggle } from '../../../components/toggle';
import { IconWifi } from '../../../components/icons/wifi';
import { triggerTrackingEvent } from '../../../components/trigger-event';

/**
 * Template 7: Interactive Demo.
 * For low-friction, curiosity keywords like "offline first demo" or
 * "local first sync example". The visitor uses the product before
 * reading about it: two simulated devices, an online switch, and
 * the messages sync when the switch goes back on.
 */
export default function Page() {
    const [online, setOnline] = useState(true);
    const primary = { label: 'Build This in the Quickstart', href: '/quickstart.html', trackingId: 'sem_t7_quickstart' };

    return <SemLayout
        focused
        headerCta={{ label: 'Quickstart', href: '/quickstart.html' }}
        metaTitle="Offline-First Sync Demo - Try RxDB in the Browser"
        metaDescription="Try offline-first sync in the browser. Go offline, write on two devices and watch RxDB sync the changes when the connection comes back."
    >
        <SemResponsiveStyles />
        <section className="sem-hero" style={{
            ...semStyles.section,
            textAlign: 'center',
            background: 'radial-gradient(ellipse at 50% 30%, rgba(178, 33, 139, 0.30), transparent 60%), #0D0F18',
        }}>
            <div style={{ ...semStyles.inner, maxWidth: 900 }}>
                <div style={semStyles.eyebrow}>Live Demo</div>
                <h1 className="sem-h1" style={{ fontSize: 44, lineHeight: 1.15, margin: '0 0 16px 0', color: '#fff' }}>
                    Turn Off the Network and <b>Keep Writing</b>
                </h1>
                <p style={{ ...semStyles.lead, marginBottom: 36 }}>
                    This demo simulates two devices that each keep their data locally. Press the emojis, then switch the connection off and press more. When you switch it back on, both devices sync. This is how an app built with RxDB behaves.
                </p>

                <div style={{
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
                    <div style={{ textAlign: 'center', minWidth: 120 }}>
                        <IconWifi style={{ width: '100%', paddingBottom: 6 }} />
                        <PixelToggle checked={online} onChange={(value) => {
                            setOnline(value);
                            triggerTrackingEvent(value ? 'sem_t7_go_online' : 'sem_t7_go_offline', 0.3);
                        }} label="online/offline" />
                        <div style={{ marginTop: 10, fontSize: 14, fontWeight: 700, color: online ? '#50FA7B' : '#ff5c7a' }}>
                            {online ? 'Online: syncing' : 'Offline: local only'}
                        </div>
                    </div>
                    <EmojiChatStateful dark={true} online={online} chatId="sem_demo_right" buttonEmojis={['🧩', '👩🏼‍💻', '🔥']} simulateClicks={false} />
                </div>

                <div style={{ marginTop: 36 }}>
                    <CtaRow centered
                        primary={primary}
                        secondary={{ label: 'How Sync Works', href: '/replication.html', trackingId: 'sem_t7_replication' }}
                    />
                </div>
            </div>
        </section>
        <LogoWall />

        <SemSection bg="dark"
            eyebrow="How It Works"
            title={<>The Same Behavior in a Real App With <b>RxDB</b></>}
        >
            <StepsRow steps={[
                { title: 'Write locally', text: 'Every write goes into the local database on the device. No request has to finish first.', code: 'await myDatabase.messages.insert(msg);' },
                { title: 'Update the UI', text: 'The list is a reactive query. It re-renders on every insert, online or offline.', code: 'myDatabase.messages.find().$\n  .subscribe(renderChat);' },
                { title: 'Sync on reconnect', text: 'When the connection is back, the replication pushes the local writes and pulls the writes of other devices.', code: 'replicateRxCollection({\n  collection: myDatabase.messages,\n  /* ... */\n});' },
            ]} />
        </SemSection>

        <SemSection
            eyebrow="Beyond the Demo"
            title="What You Get in a Real App"
        >
            <FeatureGrid items={[
                { title: 'Any Backend', text: 'The demo simulates the sync inside your browser. Your app syncs over HTTP, WebSocket, GraphQL or WebRTC.' },
                { title: 'Conflict Handling', text: 'When both devices edit the same document offline, a conflict handler merges the two versions.' },
                { title: 'Every Runtime', text: 'The same code runs in the browser, Node.js, Electron, React Native, Capacitor, Deno and Bun.' },
            ]} />
        </SemSection>

        <FinalCta
            title="Build the Same Sync in Your App"
            text="The Quickstart runs without a server."
            install
            primary={primary}
        />
        <StickyMobileCta cta={primary} />
    </SemLayout>;
}
