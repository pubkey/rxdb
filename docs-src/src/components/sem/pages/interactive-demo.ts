import type { SemPageData } from '../sem-page-types';

/**
 * Interactive Demo.
 * For curiosity keywords like "offline first demo".
 */
export const SEM_PAGE_INTERACTIVE_DEMO: SemPageData = {
    id: 'interactive_demo',
    metaTitle: 'Offline-First Sync Demo in Your Browser',
    metaDescription: 'Try offline-first sync in the browser. Go offline, write on two devices and watch RxDB sync the changes when the connection comes back.',
    sections: [
        {
            id: 'hero',
            type: 'hero-demo',
            eyebrow: 'Live Demo',
            title: 'Turn Off the Network and **Keep Writing**',
            text: 'This demo simulates two devices that each keep their data locally. Writes made while offline are kept, and both devices sync when the connection comes back. This is how an app built with RxDB behaves.',
            ctas: {
                primary: { label: 'Build This in the Quickstart', href: '/quickstart.html' },
                secondary: { label: 'How Sync Works', href: '/replication.html' }
            }
        },
        { id: 'logos', type: 'logo-wall' },
        {
            id: 'how',
            type: 'steps',
            bg: 'dark',
            eyebrow: 'How It Works',
            title: 'The Same Behavior in a Real App With **RxDB**',
            steps: [
                { title: 'Write locally', text: 'Every write goes into the local database on the device. No request has to finish first.', code: 'await myDatabase.messages.insert(msg);' },
                { title: 'Update the UI', text: 'The list is a reactive query. It re-renders on every insert, online or offline.', code: 'myDatabase.messages.find().$\n    .subscribe(renderChat);' },
                { title: 'Sync on reconnect', text: 'When the connection is back, the replication pushes the local writes and pulls the writes of other devices.', code: 'replicateRxCollection({\n    collection: myDatabase.messages,\n    /* ... */\n});' },
            ]
        },
        { id: 'trophy-github', type: 'trophy', name: 'github' },
        {
            id: 'beyond',
            type: 'features',
            eyebrow: 'Beyond the Demo',
            title: 'What You Get in a Real App',
            items: [
                { title: 'Any Backend', text: 'The demo simulates the sync inside your browser. Your app syncs over HTTP, WebSocket, GraphQL or WebRTC.' },
                { title: 'Conflict Handling', text: 'When both devices edit the same document offline, a conflict handler merges the two versions.' },
                { title: 'Every Runtime', text: 'The same code runs in the browser, Node.js, Electron, React Native, Capacitor, Deno and Bun.' },
            ]
        },
        { id: 'trophy-discord', type: 'trophy', name: 'discord' },
        {
            id: 'final',
            type: 'final-cta',
            title: 'Build the Same Sync in Your App',
            text: 'The Quickstart runs without a server.',
            install: true,
            primary: { label: 'Build This in the Quickstart', href: '/quickstart.html' }
        }
    ]
};
