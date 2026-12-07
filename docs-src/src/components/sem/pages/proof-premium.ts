import type { SemPageData } from '../sem-page-types';

/**
 * Social Proof / Commercial Intent.
 * For buying-intent keywords and retargeting.
 */
export const SEM_PAGE_PROOF_PREMIUM: SemPageData = {
    id: 'proof_premium',
    metaTitle: 'Local-First Database for Production Apps',
    metaDescription: 'RxDB is the local-first database used in production by Readwise, Venice.ai and Nutrien. Open-source core, Premium storages and consulting.',
    sections: [
        {
            id: 'hero',
            type: 'hero-centered',
            eyebrow: 'Local-First Database for Production',
            title: 'The **Local-First Database** Teams Ship to Production',
            text: 'RxDB has been in production since 2016. Companies use it to keep their apps fast and working offline, on the web, on mobile and on the desktop. The core is free, Premium adds faster storages and direct support from the maintainer.',
            ctas: {
                primary: { label: 'See Premium Plans', href: '/premium/' },
                secondary: { label: 'Book a Consulting Call', href: '/consulting/' },
                note: 'Prices are listed on the Premium page. Unlimited developers per plan.'
            }
        },
        { id: 'logos', type: 'logo-wall' },
        { id: 'proof', type: 'proof-bar' },
        {
            id: 'customers',
            type: 'testimonials',
            eyebrow: 'Customers',
            title: 'What **Teams** Say About RxDB',
            centered: true,
            labels: ['Readwise', 'Nutrien', 'WooCommerce POS', 'MoreApp', 'WebWare', 'atroo GmbH']
        },
        { id: 'trophy-mongodb', type: 'trophy', name: 'mongodb' },
        {
            id: 'premium',
            type: 'features',
            bg: 'dark',
            eyebrow: 'Premium',
            title: 'What **Premium** Adds to the Open-Source Core',
            lead: 'The free core is enough to build and ship an app. Premium is for teams that need more performance, smaller bundles and a direct line to the maintainer.',
            columns: 2,
            items: [
                { title: 'Faster Storages', text: 'IndexedDB, OPFS, SQLite and Filesystem storages tuned for large datasets and fast startup.', href: '/rx-storage-performance.html' },
                { title: 'Workers and Sharding', text: 'Move the database into a Worker or SharedWorker and split big collections into shards.', href: '/rx-storage-worker.html' },
                { title: 'Encryption and Search', text: 'WebCrypto encryption for sensitive fields and fulltext search on the device.', href: '/encryption.html' },
                { title: 'Consulting', text: 'Architecture review, migration help and priority bug fixes from the RxDB maintainer.', href: '/consulting/' },
            ]
        },
        { id: 'quote', type: 'testimonial', label: 'Venice.ai' },
        { id: 'trophy-github', type: 'trophy', name: 'github' },
        {
            id: 'faq',
            type: 'faq',
            bg: 'dark',
            eyebrow: 'FAQ',
            title: 'Questions Before Buying',
            items: [
                { question: 'Can I try RxDB before buying Premium?', answer: 'Yes. The open-source core of [RxDB](/) has the full API. You can build your app with the free storages and switch to a Premium storage later with a configuration change.' },
                { question: 'Is the price per developer?', answer: 'No. All [Premium plans](/premium/) include unlimited developers.' },
                { question: 'Do you offer support with a migration from another database?', answer: 'Yes. Migration help is part of the [consulting](/consulting/) offer.' },
            ]
        },
        {
            id: 'final',
            type: 'final-cta',
            title: 'Ship Your App on RxDB',
            primary: { label: 'See Premium Plans', href: '/premium/' },
            secondary: { label: 'Start Free', href: '/quickstart.html' }
        }
    ]
};
