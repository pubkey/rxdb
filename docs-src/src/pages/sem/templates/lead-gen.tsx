import {
    SemLayout, OfferCard, SemSection, LogoWall, TestimonialGrid, SemFaq,
    FeatureGrid, StickyMobileCta, SemResponsiveStyles, semStyles
} from '../../../components/sem/sem-sections';
import { SOCIAL_PROOF_VALUES } from '../../../components/trophy';

/**
 * Template 9: Lead-Gen.
 * For mid-funnel and enterprise keywords like "offline sync
 * architecture" or "local first consulting". The conversion is a
 * booked call, not an install. The offer and its agenda sit next to
 * the headline, there is only one action on the whole page.
 */
export default function Page() {
    const cta = { label: 'Book a Call', href: '/meeting/', trackingId: 'sem_t9_meeting' };
    return <SemLayout
        focused
        metaTitle="Offline Sync Architecture Call - Talk to the RxDB Team"
        metaDescription="Plan your offline sync architecture with the RxDB team. Get answers on storage, replication and conflict handling for your app before you build it."
    >
        <SemResponsiveStyles />
        <section className="sem-hero" style={{
            ...semStyles.section,
            background: 'radial-gradient(ellipse at 15% 0%, rgba(178, 33, 139, 0.28), transparent 55%), linear-gradient(to bottom, #0f1424, #0D0F18)',
        }}>
            <div style={{ ...semStyles.inner, display: 'flex', flexWrap: 'wrap', gap: 48, alignItems: 'center' }}>
                <div style={{ flex: '1 1 440px', minWidth: 0 }}>
                    <div style={semStyles.eyebrow}>Offline Sync Architecture</div>
                    <h1 className="sem-h1" style={{ fontSize: 44, lineHeight: 1.15, margin: '0 0 20px 0', color: '#fff' }}>
                        Plan Your <b>Offline Sync</b> Before You Build It
                    </h1>
                    <p style={{ ...semStyles.lead, marginBottom: 24 }}>
                        Offline sync decisions are expensive to change later: where the source of truth lives, how conflicts are merged and which storage fits your runtime. Talk them through with the team that builds RxDB.
                    </p>
                    <div style={{ display: 'flex', gap: 28, flexWrap: 'wrap', color: '#9aa0b4', fontSize: 14 }}>
                        <span><b style={{ color: '#fff', fontSize: 20 }}>{SOCIAL_PROOF_VALUES.github.toLocaleString('en-US')}</b><br />GitHub stars</span>
                        <span><b style={{ color: '#fff', fontSize: 20 }}>Since 2016</b><br />building RxDB</span>
                    </div>
                </div>
                <div style={{ flex: '1 1 380px', minWidth: 0 }}>
                    <OfferCard
                        title="Your app, your data model, your backend"
                        items={[
                            'Your use case and how much data each client holds',
                            'Storage choice for your runtimes',
                            'Replication with your existing backend',
                            'Conflict handling and schema migrations',
                            'Whether RxDB is the right fit, or not',
                        ]}
                        cta={cta}
                        note="You pick a time slot on the next page."
                    />
                </div>
            </div>
        </section>
        <LogoWall title="Teams that ship with RxDB" />

        <SemSection bg="dark" eyebrow="Example Topics" title={<>Questions the Call <b>Answers</b></>}>
            <FeatureGrid items={[
                { title: 'Partial sync', text: 'How do I sync only the documents a user is allowed to see, without loading the whole server database?' },
                { title: 'Existing backend', text: 'We already have a REST API and a Postgres database. How much has to change for replication?' },
                { title: 'Large datasets', text: 'Some clients hold more than 100k documents. Which storage keeps startup and queries fast?' },
            ]} />
        </SemSection>

        <SemSection eyebrow="Customers" title="From Teams Who Made the Decision">
            <TestimonialGrid labels={['SafeEx', 'MoreApp', 'myAgro']} />
        </SemSection>

        <SemSection bg="dark" eyebrow="FAQ" title="Before You Book">
            <SemFaq items={[
                { question: 'Who will I talk to?', answer: <p>To the team that develops <a href="/">RxDB</a>.</p> },
                { question: 'Do I need to use RxDB already?', answer: <p>No. The call is meant for teams that are still deciding on an offline-first architecture.</p> },
                { question: 'Is there a paid option for deeper help?', answer: <p>Yes. Architecture reviews, migration help and code review are part of the <a href="/consulting/">consulting</a> offer.</p> },
            ]} />
        </SemSection>
        <StickyMobileCta cta={cta} />
    </SemLayout>;
}
