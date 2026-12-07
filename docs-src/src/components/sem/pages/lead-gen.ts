import type { SemPageData } from '../sem-page-types';
import { SOCIAL_PROOF_VALUES } from '../../social-proof-values';

/**
 * Lead-Gen.
 * For mid-funnel and enterprise keywords. The conversion is a booked call.
 */
export const SEM_PAGE_LEAD_GEN: SemPageData = {
    id: 'lead_gen',
    metaTitle: 'Offline Sync Architecture Call With the Maintainers',
    metaDescription: 'Plan your offline sync architecture with the RxDB team. Get answers on storage, replication and conflict handling for your app before you build it.',
    sections: [
        {
            id: 'hero',
            type: 'hero-offer',
            eyebrow: 'Offline Sync Architecture',
            title: 'Plan Your **Offline Sync** Before You Build It',
            text: 'Offline sync decisions are expensive to change later: where the source of truth lives, how conflicts are merged and which storage fits your runtime. Talk them through with the team that builds RxDB.',
            stats: [
                { value: SOCIAL_PROOF_VALUES.github.toLocaleString('en-US'), label: 'GitHub stars' },
                { value: 'Since 2016', label: 'building RxDB' },
            ],
            offer: {
                eyebrow: 'What the call covers',
                title: 'Your app, your data model, your backend',
                items: [
                    'Your use case and how much data each client holds',
                    'Storage choice for your runtimes',
                    'Replication with your existing backend',
                    'Conflict handling and schema migrations',
                    'Whether RxDB is the right fit, or not',
                ],
                cta: { label: 'Book a Call', href: '/meeting/' }
            }
        },
        { id: 'logos', type: 'logo-wall', title: 'Teams that ship with RxDB' },
        {
            id: 'topics',
            type: 'features',
            bg: 'dark',
            eyebrow: 'Example Topics',
            title: 'Questions the Call **Answers**',
            items: [
                { title: 'Partial sync', text: 'How do I sync only the documents a user is allowed to see, without loading the whole server database?' },
                { title: 'Existing backend', text: 'We already have a REST API and a Postgres database. How much has to change for replication?' },
                { title: 'Large datasets', text: 'Some clients hold more than 100k documents. Which storage keeps startup and queries fast?' },
            ]
        },
        { id: 'trophy-mongodb', type: 'trophy', name: 'mongodb' },
        {
            id: 'customers',
            type: 'testimonials',
            eyebrow: 'Customers',
            title: 'From Teams Who Made the Decision',
            labels: ['SafeEx', 'MoreApp', 'myAgro']
        },
        { id: 'trophy-github', type: 'trophy', name: 'github' },
        {
            id: 'faq',
            type: 'faq',
            bg: 'dark',
            eyebrow: 'FAQ',
            title: 'Before You Book',
            items: [
                { question: 'Who will I talk to?', answer: 'To the team that develops [RxDB](/).' },
                { question: 'Do I need to use RxDB already?', answer: 'No. The call is meant for teams that are still deciding on an offline-first architecture.' },
                { question: 'Is there a paid option for deeper help?', answer: 'Yes. Architecture reviews, migration help and code review are part of the [consulting](/consulting/) offer.' },
            ]
        }
    ]
};
