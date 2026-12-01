import {
    SemLayout, CtaRow, SemSection, FeatureGrid, InstallCommand, LogoWall,
    FinalCta, StickyMobileCta, SemResponsiveStyles, ProofBar, semStyles, SemVideo
} from '../../../components/sem/sem-sections';
import { YOUTUBE_VIDEO_MAIN } from '../../../components/video-section';

/**
 * Template 11: Video-First.
 * For broad "what is" keywords like "local first database" or
 * "what is rxdb", and for YouTube or Discovery campaigns where the
 * visitor already expects a video. The video is the hero, the text
 * below summarizes it for visitors who do not press play.
 */
export default function Page() {
    const primary = { label: 'Start the Quickstart', href: '/quickstart.html', trackingId: 'sem_t11_quickstart' };
    return <SemLayout
        focused
        headerCta={{ label: 'Quickstart', href: '/quickstart.html' }}
        metaTitle="What Is a Local-First Database - RxDB in 100 Seconds"
        metaDescription="Learn what a local-first database is in under two minutes. RxDB stores data in your app, works offline and syncs with your backend."
    >
        <SemResponsiveStyles />
        <section className="sem-hero" style={{
            ...semStyles.section,
            textAlign: 'center',
            background: 'radial-gradient(ellipse at 50% -10%, rgba(237, 22, 143, 0.30), transparent 60%), #0D0F18',
        }}>
            <div style={{ ...semStyles.inner, maxWidth: 900 }}>
                <div style={semStyles.eyebrow}>Local-First Database</div>
                <h1 className="sem-h1" style={{ fontSize: 44, lineHeight: 1.15, margin: '0 0 16px 0', color: '#fff' }}>
                    What Is a <b>Local-First Database</b>? Watch It in Under Two Minutes
                </h1>
                <p style={{ ...semStyles.lead, marginBottom: 32 }}>
                    RxDB runs inside your app instead of on a server. Reads are instant, the app works offline, and changes sync with your backend in the background.
                </p>
                <div style={{ maxWidth: 760, margin: '0 auto 32px auto' }}>
                    <SemVideo videoId={YOUTUBE_VIDEO_MAIN.videoId} title={YOUTUBE_VIDEO_MAIN.title} duration={YOUTUBE_VIDEO_MAIN.duration} startAt={YOUTUBE_VIDEO_MAIN.startAt} />
                </div>
                <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 20 }}><InstallCommand /></div>
                <CtaRow centered
                    primary={primary}
                    secondary={{ label: 'Read: Why Local-First', href: '/articles/local-first-future.html', trackingId: 'sem_t11_article' }}
                />
            </div>
        </section>
        <ProofBar />

        <SemSection eyebrow="In the Video" title={<>The Three Ideas Behind <b>Local-First</b></>}>
            <FeatureGrid items={[
                { title: 'Data lives on the device', text: 'The app queries its own database. There is no loading spinner for reads, and no request fails because the network is gone.' },
                { title: 'Sync in the background', text: 'Changes are replicated to the server when a connection exists. Other devices receive them in realtime.' },
                { title: 'The UI follows the data', text: 'Queries are observable. When a document changes, locally or from the server, the UI updates.' },
            ]} />
        </SemSection>

        <LogoWall />

        <FinalCta
            title="Try Local-First in Your App"
            text="The Quickstart runs in the browser without a server."
            primary={primary}
            secondary={{ label: 'View on GitHub', href: '/code/', trackingId: 'sem_t11_github' }}
        />
        <StickyMobileCta cta={primary} />
    </SemLayout>;
}
