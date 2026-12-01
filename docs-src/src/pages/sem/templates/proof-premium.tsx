import {
    SemLayout, CenteredHero, CtaRow, LogoWall, ProofBar, SemSection,
    TestimonialGrid, FeatureGrid, SemFaq, FinalCta, StickyMobileCta,
    SemResponsiveStyles, Testimonial
} from '../../../components/sem/sem-sections';

/**
 * Template 5: Social Proof / Commercial Intent.
 * For keywords with buying intent like "offline first database for
 * enterprise", "local first sdk" or retargeting campaigns. Proof comes
 * first, then what the paid plans add, then a pricing link that is
 * visible above the fold so the page is transparent about cost.
 */
export default function Page() {
    const primary = { label: 'See Premium Plans', href: '/premium/', trackingId: 'sem_t5_premium' };
    return <SemLayout
        focused
        headerCta={{ label: 'Pricing', href: '/premium/' }}
        metaTitle="Local-First Database for Production Apps - RxDB"
        metaDescription="RxDB is the local-first database used in production by Readwise, Venice.ai and Nutrien. Open-source core, Premium storages and consulting."
    >
        <SemResponsiveStyles />
        <CenteredHero
            eyebrow="Local-First Database for Production"
            title={<>The <b>Local-First Database</b> Teams Ship to Production</>}
            text={<>RxDB has been in production since 2016. Companies use it to keep their apps fast and working offline, on the web, on mobile and on the desktop. The core is free, Premium adds faster storages and direct support from the maintainer.</>}
            below={<CtaRow centered
                primary={primary}
                secondary={{ label: 'Book a Consulting Call', href: '/consulting/', trackingId: 'sem_t5_consulting' }}
                note="Prices are listed on the Premium page. Unlimited developers per plan."
            />}
        />
        <LogoWall />
        <ProofBar />

        <SemSection eyebrow="Customers" title={<>What <b>Teams</b> Say About RxDB</>} centered>
            <TestimonialGrid labels={['Readwise', 'Nutrien', 'WooCommerce POS', 'MoreApp', 'WebWare', 'atroo GmbH']} />
        </SemSection>

        <SemSection bg="dark"
            eyebrow="Premium"
            title={<>What <b>Premium</b> Adds to the Open-Source Core</>}
            lead="The free core is enough to build and ship an app. Premium is for teams that need more performance, smaller bundles and a direct line to the maintainer."
        >
            <FeatureGrid items={[
                { title: 'Faster Storages', text: 'IndexedDB, OPFS, SQLite and Filesystem storages tuned for large datasets and fast startup.', href: '/rx-storage-performance.html' },
                { title: 'Workers and Sharding', text: 'Move the database into a Worker or SharedWorker and split big collections into shards.', href: '/rx-storage-worker.html' },
                { title: 'Encryption and Search', text: 'WebCrypto encryption for sensitive fields and fulltext search on the device.', href: '/encryption.html' },
                { title: 'Consulting', text: 'Architecture review, migration help and priority bug fixes from the RxDB maintainer.', href: '/consulting/' },
            ]} columns={2} />
        </SemSection>

        <SemSection>
            <Testimonial label="Venice.ai" />
        </SemSection>

        <SemSection bg="dark" eyebrow="FAQ" title="Questions Before Buying">
            <SemFaq items={[
                { question: 'Can I try RxDB before buying Premium?', answer: <p>Yes. The open-source core of <a href="/">RxDB</a> has the full API. You can build your app with the free storages and switch to a Premium storage later with a configuration change.</p> },
                { question: 'Is the price per developer?', answer: <p>No. All <a href="/premium/">Premium plans</a> include unlimited developers.</p> },
                { question: 'Do you offer support with a migration from another database?', answer: <p>Yes. Migration help is part of the <a href="/consulting/">consulting</a> offer.</p> },
            ]} />
        </SemSection>

        <FinalCta
            title="Ship Your App on RxDB"
            primary={primary}
            secondary={{ label: 'Start Free', href: '/quickstart.html', trackingId: 'sem_t5_quickstart' }}
        />
        <StickyMobileCta cta={primary} />
    </SemLayout>;
}
