import type { SemPageData } from '../sem-page-types';

/**
 * Video-First.
 * For broad "what is" keywords and YouTube campaigns.
 */
export const SEM_PAGE_VIDEO_FIRST: SemPageData = {
    id: 'video_first',
    metaTitle: 'What Is a Local-First Database - Explained in Under 2 Minutes',
    metaDescription: 'Learn what a local-first database is in under two minutes. RxDB stores data in your app, works offline and syncs with your backend.',
    sections: [
        {
            id: 'hero',
            type: 'hero-video',
            eyebrow: 'Local-First Database',
            title: 'What Is a **Local-First Database**? Watch It in Under Two Minutes',
            text: 'RxDB runs inside your app instead of on a server. Reads are instant, the app works offline, and changes sync with your backend in the background.',
            install: true,
            ctas: {
                primary: { label: 'Start the Quickstart', href: '/quickstart.html' },
                secondary: { label: 'Read: Why Local-First', href: '/articles/local-first-future.html' }
            }
        },
        { id: 'proof', type: 'proof-bar' },
        {
            id: 'ideas',
            type: 'features',
            eyebrow: 'In the Video',
            title: 'The Three Ideas Behind **Local-First**',
            items: [
                { title: 'Data lives on the device', text: 'The app queries its own database. There is no loading spinner for reads, and no request fails because the network is gone.' },
                { title: 'Sync in the background', text: 'Changes are replicated to the server when a connection exists. Other devices receive them in realtime.' },
                { title: 'The UI follows the data', text: 'Queries are observable. When a document changes, locally or from the server, the UI updates.' },
            ]
        },
        { id: 'trophy-discord', type: 'trophy', name: 'discord' },
        { id: 'logos', type: 'logo-wall' },
        { id: 'trophy-github', type: 'trophy', name: 'github' },
        {
            id: 'final',
            type: 'final-cta',
            title: 'Try Local-First in Your App',
            text: 'The Quickstart runs in the browser without a server.',
            primary: { label: 'Start the Quickstart', href: '/quickstart.html' },
            secondary: { label: 'View on GitHub', href: '/code/' }
        }
    ]
};
