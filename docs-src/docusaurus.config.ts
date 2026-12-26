// @ts-check
// `@type` JSDoc annotations allow editor autocompletion and type checking
// (when paired with `@ts-check`).
// There are various equivalent ways to declare your Docusaurus config.
// See: https://docusaurus.io/docs/api/docusaurus-config

import { readFileSync } from 'node:fs';
import type { Config } from '@docusaurus/types';
import rehypePrettyCode from 'rehype-pretty-code';
import type { Options as RehypePrettyCodeOptions, Theme } from 'rehype-pretty-code';
import { createCssVariablesTheme, ThemeRegistrationAny } from 'shiki';
import { EU_EEA_REGION_CODES } from './src/theme/eu-consent';
import remarkArticleByline from './src/remark/article-byline';
import remarkTableIcons from './src/remark/table-icons';

/**
 * Query for CSS imports that are loaded on demand,
 * see the custom-webpack-tweaks plugin.
 */
const LAZY_CSS_QUERY = /lazy-css/;

/**
 * The RxDB version from the root package.json, used for the
 * softwareVersion field of the JSON-LD structured data so it
 * stays in sync with each release.
 */
const rxdbVersion: string = JSON.parse(
    readFileSync(new URL('../package.json', import.meta.url), 'utf8')
).version;

const rehypePrettyCodeOptions: RehypePrettyCodeOptions = {
    theme: createCssVariablesTheme({
        name: 'css-variables',
        variablePrefix: '--shiki-',
        fontStyle: true,
        // rehype-pretty-code expects "settings" to always be available,
        // but shiki doesn't always provide it.
    }) satisfies ThemeRegistrationAny as Theme,
    bypassInlineCode: true,
};

/** @type {import('@docusaurus/types').Config} */
const config: Config = {
    /**
     * Docusaurus appends this to every page title as `<page title> | <title>`
     * (see useTitleFormatter in @docusaurus/theme-common), so it doubles as the
     * sitewide title suffix. Keep it short: Google truncates titles around 60
     * characters and treats repeated boilerplate as a reason to rewrite the
     * title link, which loses us control of the search listing.
     * @link https://developers.google.com/search/docs/appearance/title-link
     *
     * Pages that need the longer descriptive form set it explicitly (the
     * homepage and /consulting/ pass HOME_TITLE below).
     */
    title: 'RxDB',
    tagline: 'Realtime JavaScript Database',
    favicon: '/files/logo/logo.svg',
    headTags: [
        /**
         * Google Consent Mode v2 default. For EU/EEA (and UK) regions the
         * analytics and ad storage is denied until the visitor accepts in the
         * client-side consent banner (see src/theme/consent-manager.ts).
         * Google detects the region server-side from the IP, so this stays
         * accurate independent of the timezone heuristic used to decide
         * whether the banner is shown. The commands are queued on dataLayer
         * before gtag.js boots, so the default applies to the very first hit.
         *
         * gtag.js itself is loaded by src/theme/Root.tsx after the analytics
         * consent was given, on the first interaction of the visitor or 3 seconds
         * after the page load. The config command then sends
         * the page_view of the first page. Page views of client-side navigations
         * are sent by the enhanced measurement of the GA4 data stream
         * (browser history events).
         */
        {
            tagName: 'script',
            attributes: { type: 'text/javascript' },
            innerHTML: `
                window.dataLayer = window.dataLayer || [];
                function gtag(){dataLayer.push(arguments);}
                gtag('consent', 'default', {
                    ad_storage: 'denied',
                    ad_user_data: 'denied',
                    ad_personalization: 'denied',
                    analytics_storage: 'denied',
                    wait_for_update: 500,
                    region: ${JSON.stringify(EU_EEA_REGION_CODES)}
                });
                gtag('set', 'ads_data_redaction', true);
                gtag('js', new Date());
                gtag('config', 'G-62D63SY3S0');
            `.replace(/\s+/g, ' ').trim(),
        },
        { tagName: 'meta', attributes: { name: 'theme-color', content: '#ed168f' } },
        // Provide the favicon as .ico in addition to the .svg set via the `favicon`
        // field above, so browsers that do not support SVG favicons fall back to the .ico.
        { tagName: 'link', attributes: { rel: 'icon', type: 'image/x-icon', href: '/files/logo/icon.ico' } },
        { tagName: 'link', attributes: { rel: 'apple-touch-icon', href: '/img/apple-touch-icon.png', sizes: '180x180' } },
        {
            tagName: 'script',
            attributes: { type: 'application/ld+json' },
            innerHTML: JSON.stringify({
                '@context': 'https://schema.org',
                '@type': 'SoftwareApplication',
                'name': 'RxDB',
                'applicationCategory': 'DeveloperApplication',
                'operatingSystem': 'Any',
                'description': 'A fast, local-first, reactive NoSQL database for JavaScript applications. Supports offline-first sync, real-time replication, and works across browsers, Node.js, Electron, React Native, and Flutter.',
                'url': 'https://rxdb.info',
                'softwareVersion': rxdbVersion,
                'license': 'https://github.com/pubkey/rxdb/blob/master/LICENSE.txt',
                'downloadUrl': 'https://www.npmjs.com/package/rxdb',
                'softwareHelp': {
                    '@type': 'CreativeWork',
                    'url': 'https://rxdb.info/quickstart.html',
                },
                'offers': {
                    '@type': 'Offer',
                    'price': '0',
                    'priceCurrency': 'USD',
                },
                'author': {
                    '@type': 'Organization',
                    'name': 'RxDB',
                    'url': 'https://rxdb.info',
                    'logo': 'https://rxdb.info/files/logo/logo.svg',
                    'sameAs': [
                        'https://github.com/pubkey/rxdb',
                        'https://twitter.com/rxdbjs',
                        'https://www.linkedin.com/company/rxdb',
                    ],
                },
            }),
        },
        {
            tagName: 'script',
            attributes: { type: 'application/ld+json' },
            innerHTML: JSON.stringify({
                '@context': 'https://schema.org',
                '@graph': [
                    {
                        '@type': 'Organization',
                        '@id': 'https://rxdb.info/#organization',
                        'name': 'RxDB',
                        'url': 'https://rxdb.info',
                        'logo': 'https://rxdb.info/files/logo/logo.svg',
                        'foundingDate': '2016',
                        'founder': {
                            '@type': 'Person',
                            'name': 'Daniel Meyer',
                            'url': 'https://github.com/pubkey',
                        },
                        'sameAs': [
                            'https://github.com/pubkey/rxdb',
                            'https://twitter.com/rxdbjs',
                            'https://www.linkedin.com/company/rxdb',
                            'https://www.npmjs.com/package/rxdb',
                        ],
                    },
                    {
                        '@type': 'WebSite',
                        '@id': 'https://rxdb.info/#website',
                        'name': 'RxDB',
                        'url': 'https://rxdb.info',
                        'inLanguage': 'en',
                        'publisher': { '@id': 'https://rxdb.info/#organization' },
                    },
                ],
            }),
        },
    ],

    // Set the production url of your site here
    url: 'https://rxdb.info',
    // Set the /<baseUrl>/ pathname under which your site is served
    // For GitHub pages deployment, it is often '/<projectName>/'
    baseUrl: '/',

    // GitHub pages deployment config.
    // If you aren't using GitHub pages, you don't need these.
    organizationName: 'pubkey', // Usually your GitHub org/user name.
    projectName: 'rxdb', // Usually your repo name.

    future: {
        /**
         * Docusaurus Faster: Rspack bundler, SWC loader and minifier,
         * Lightning CSS minifier and SSG worker threads.
         * @link https://docusaurus.io/blog/releases/3.6#docusaurus-faster
         */
        faster: {
            swcJsLoader: true,
            swcJsMinimizer: true,
            /**
             * The SWC HTML minifier also minifies the CSS inside inline <style> tags.
             * Components like the docs animations render <style>{`...`}</style>,
             * so the minified CSS in the HTML no longer matches the text that React
             * renders on the client. React then throws a hydration error (#418) and
             * renders the whole page content again, which delays the
             * Largest Contentful Paint. The Terser HTML minifier keeps the CSS as is.
             */
            swcHtmlMinimizer: false,
            lightningCssMinimizer: true,
            mdxCrossCompilerCache: true,
            rspackBundler: true,
            rspackPersistentCache: true,
            ssgWorkerThreads: true,
        },
        v4: {
            /**
             * Required by the ssgWorkerThreads option of experimental_faster.
             */
            removeLegacyPostBuildHeadAttribute: true,
        },
    },
    onBrokenLinks: 'throw',
    markdown: {
        hooks: {
            onBrokenMarkdownLinks: 'throw',
        },
    },

    // Even if you don't use internationalization, you can use this field to set
    // useful metadata like html lang. For example, if your site is Chinese, you
    // may want to replace "en" with "zh-Hans".
    i18n: {
        defaultLocale: 'en',
        locales: ['en'],
    },
    clientModules: [
        './src/client-modules/prefetch-on-hover.ts',
    ],
    plugins: [
        [
            'docusaurus-plugin-llms',
            {
                generateLLMsTxt: true,
                generateLLMsFullTxt: true,
                docsDir: 'docs',
                /**
                 * Add deprecated stuff here
                 */
                ignoreFiles: [
                    'docs/adapters.md',
                    'docs/rx-storage-lokijs.md'
                ],
                title: 'RxDB Documentation',
                description: 'Authoritative reference documentation for RxDB, a reactive, local-first NoSQL database for JavaScript with offline support and explicit replication.',
                rootContent: `RxDB (Reactive Database) is a local-first, NoSQL database for JavaScript applications.
It stores data on the client (browser, Node.js, React Native, Electron, Capacitor) and optionally replicates with a backend server.
Data is modeled as JSON documents inside collections, validated by JSON Schema, and queried with the Mango/MongoDB query syntax.
All data access is reactive through RxJS Observables so that UI components update automatically when data changes.

Source code: https://github.com/pubkey/rxdb
Website: https://rxdb.info
Community and support: For help beyond these docs, the RxDB Discord is the fastest place to reach maintainers: https://rxdb.info/chat/

Topic-specific documentation files:
- [Core API](https://rxdb.info/llms-api.txt): RxDatabase, RxSchema, RxCollection, RxDocument, RxQuery
- [Storages](https://rxdb.info/llms-storages.txt): RxStorage layer, all storage backends and wrappers
- [Storage per runtime](https://rxdb.info/storage-per-runtime.html.md): which storage is free, limited, or part of RxDB Premium on the browser, Node.js, React Native, Expo, Capacitor, Electron, and Tauri
- [Replication](https://rxdb.info/llms-replication.txt): Sync engine, HTTP, GraphQL, WebSocket, CouchDB, Firestore, Supabase, WebRTC P2P`,
                excludeImports: false,
                removeDuplicateHeadings: true,
                generateMarkdownFiles: true,
                /**
                 * Order docs by logical sections matching the sidebar structure
                 * so that foundational concepts come first.
                 */
                includeOrder: [
                    // Getting Started
                    'overview.md',
                    'quickstart.md',
                    'install.md',
                    'dev-mode.md',
                    'docs/tutorials/typescript.md',
                    // Core Entities
                    'rx-database.md',
                    'rx-schema.md',
                    'rx-collection.md',
                    'rx-document.md',
                    'rx-query.md',
                    // Storages
                    'rx-storage.md',
                    'storage-per-runtime.md',
                    'rx-storage-localstorage.md',
                    'rx-storage-indexeddb.md',
                    'rx-storage-opfs.md',
                    'rx-storage-memory.md',
                    'rx-storage-filesystem-node.md',
                    'rx-storage-filesystem-expo.md',
                    'rx-storage-sqlite.md',
                    'rx-storage-dexie.md',
                    'rx-storage-mongodb.md',
                    'rx-storage-denokv.md',
                    'rx-storage-foundationdb.md',
                    // Storage Wrappers
                    'schema-validation.md',
                    'encryption.md',
                    'key-compression.md',
                    'logger.md',
                    'rx-storage-remote.md',
                    'rx-storage-worker.md',
                    'rx-storage-shared-worker.md',
                    'rx-storage-memory-mapped.md',
                    'rx-storage-memory-synced.md',
                    'rx-storage-sharding.md',
                    'rx-storage-localstorage-meta-optimizer.md',
                    'electron.md',
                    'tauri-database.md',
                    // Replication
                    'replication.md',
                    'replication-http.md',
                    'replication-endpoint-tester.md',
                    'replication-server.md',
                    'replication-graphql.md',
                    'replication-websocket.md',
                    'replication-couchdb.md',
                    'replication-webrtc.md',
                    'replication-firestore.md',
                    'replication-mongodb.md',
                    'replication-supabase.md',
                    'replication-google-drive.md',
                    'replication-microsoft-onedrive.md',
                    'replication-webdav.md',
                    'replication-nats.md',
                    'replication-appwrite.md',
                    // Server
                    'rx-server.md',
                    'rx-server-scaling.md',
                    // How RxDB works
                    'transactions-conflicts-revisions.md',
                    'query-cache.md',
                    'plugins.md',
                    'errors.md',
                    // Advanced Features
                    'testing.md',
                    'migration-schema.md',
                    'migration-storage.md',
                    'rx-attachment.md',
                    'rx-pipeline.md',
                    'reactivity.md',
                    'rx-state.md',
                    'rx-local-document.md',
                    'cleanup.md',
                    'backup.md',
                    'leader-election.md',
                    'middleware.md',
                    'crdt.md',
                    'population.md',
                    'orm.md',
                    'fulltext-search.md',
                    'query-optimizer.md',
                    'webmcp.md',
                    'dbviewer.md',
                    'third-party-plugins.md',
                    // Performance
                    'rx-storage-performance.md',
                    'nosql-performance-tips.md',
                    'slow-indexeddb.md',
                ],
                includeUnmatchedLast: true,
                pathTransformation: {
                    ignorePaths: ['docs'],
                },
                customLLMFiles: [
                    {
                        filename: 'llms-api.txt',
                        includePatterns: [
                            'overview.md',
                            'quickstart.md',
                            'install.md',
                            'rx-database.md',
                            'rx-schema.md',
                            'rx-collection.md',
                            'rx-document.md',
                            'rx-query.md',
                            'rx-attachment.md',
                            'rx-local-document.md',
                            'rx-state.md',
                            'rx-pipeline.md',
                            'rx-storage.md',
                            'docs/tutorials/typescript.md',
                        ],
                        fullContent: true,
                        title: 'RxDB Core API Documentation',
                        description: 'Reference for the core RxDB API: RxDatabase, RxSchema, RxCollection, RxDocument, RxQuery, and related entities.',
                    },
                    {
                        filename: 'llms-storages.txt',
                        includePatterns: [
                            'rx-storage.md',
                            'storage-per-runtime.md',
                            'rx-storage-*.md',
                            'schema-validation.md',
                            'encryption.md',
                            'key-compression.md',
                            'logger.md',
                            'electron.md',
                        ],
                        fullContent: true,
                        title: 'RxDB Storage Documentation',
                        description: 'Complete reference for the RxDB RxStorage layer, all storage backends (LocalStorage, IndexedDB, OPFS, SQLite, Memory, Dexie.js, MongoDB, FoundationDB, DenoKV) and storage wrappers (encryption, compression, sharding, workers).',
                    },
                    {
                        filename: 'llms-replication.txt',
                        includePatterns: [
                            'replication.md',
                            'replication-*.md',
                        ],
                        fullContent: true,
                        title: 'RxDB Replication Documentation',
                        description: 'Complete reference for RxDB replication and data sync: HTTP, GraphQL, WebSocket, CouchDB, Firestore, Supabase, WebRTC P2P, and more.',
                    },
                ],
            },
        ],
        function myWebpackTweaks() {
            return {
                name: 'custom-webpack-tweaks',
                configureWebpack(webpackConfig, _isServer, _utils) {
                    /**
                     * Docusaurus merges all CSS into a single render-blocking
                     * styles.css, including the CSS of lazy loaded chunks.
                     * Stylesheets imported with the ?lazy-css query are excluded
                     * from that and emitted as their own hashed file instead.
                     * The import returns the URL of that file so the code can
                     * load it with loadStylesheet() when it is needed.
                     */
                    webpackConfig.module.rules.forEach((rule: any) => {
                        if (rule && rule.test instanceof RegExp && rule.test.test('x.css')) {
                            rule.resourceQuery = { not: LAZY_CSS_QUERY };
                        }
                    });
                    return {
                        // Emit source maps in the production build so tools like
                        // Lighthouse can map the minified bundle back to the source
                        // and give more detailed optimization tips.
                        devtool: 'source-map',
                        resolve: {
                            alias: {
                                // we no longer use prism, and highlight with Shiki on the server
                                // alias the built-in prism-react-renderer with empty stub to reduce bundle size
                                'prism-react-renderer': require.resolve('./src/prism-stub'),
                            },
                        },
                        module: {
                            /**
                             * Disable file hashing of fonts so we can
                             * use html-preload on them.
                             */
                            rules: [
                                {
                                    test: /\.css$/i,
                                    resourceQuery: LAZY_CSS_QUERY,
                                    type: 'asset/resource',
                                    generator: {
                                        filename: 'assets/css/[name].[contenthash:8][ext]',
                                    },
                                },
                                {
                                    test: /\.(woff(2)?|ttf|eot|otf)$/,
                                    type: 'asset/resource',
                                    generator: {
                                        // Remove hash from font filenames
                                        filename: 'static/fonts/[name][ext]',
                                    },
                                },
                            ],
                        },
                    };
                },
            };
        },
    ],
    scripts: [
        /*
         * Pipedrive embedded chat.
         * Disabled because people should fill out the premium form
         * and ask questions there so that we have more meta info.
         */
        // {
        //   src: 'https://leadbooster-chat.pipedrive.com/assets/loader.js',
        //   type: 'text/javascript',
        //   async: true
        // }
    ],

    presets: [
        [
            'classic',
            /** @type {import('@docusaurus/preset-classic').Options} */
            {
                /**
                 * Analytics is not loaded through the preset because the preset
                 * injects the script directly into the head. gtag.js is loaded
                 * by src/theme/Root.tsx after the consent, on the first interaction
                 * or 3 seconds after the page load.
                 */
                sitemap: {
                    lastmod: 'date',
                    changefreq: 'weekly',
                    priority: 0.5,
                    filename: 'sitemap.xml',
                    /**
                     * The pages in /sem/ are landing pages for ads,
                     * they must not be found via the search engines.
                     */
                    ignorePatterns: ['/sem/**'],
                },
                docs: {
                    sidebarPath: './sidebars.js',
                    routeBasePath: '',
                    path: './docs',
                    showLastUpdateTime: true,
                    breadcrumbs: false,
                    remarkPlugins: [remarkArticleByline, remarkTableIcons],
                    // I disabled the editUrl because it just confuses users and does not look professional
                    // editUrl: 'https://github.com/pubkey/rxdb/tree/master/docs-src/',
                    beforeDefaultRehypePlugins: [
                        [rehypePrettyCode, rehypePrettyCodeOptions],
                    ],
                },
                /**
                 * The docs have no blog. Without this, the preset
                 * generates an empty /blog/ page.
                 */
                blog: false,
                theme: {
                    customCss: './src/css/custom.css',
                },
            },
        ],
    ],

    themeConfig:
    /** @type {import('@docusaurus/preset-classic').ThemeConfig} */
    {
        // Replace with your project's social card
        image: 'img/rxdb_social_card.png',
        metadata: [
            { name: 'keywords', content: 'RxDB, JavaScript database, local-first, offline-first, reactive database, NoSQL, real-time sync, browser database, IndexedDB, TypeScript' },
            { property: 'og:type', content: 'website' },
            { name: 'twitter:site', content: '@rxdbjs' },
        ],
        colorMode: {
            defaultMode: 'dark',
            disableSwitch: true,
            respectPrefersColorScheme: false,
        },
        navbar: {
            title: '',
            logo: {
                alt: 'RxDB',
                src: 'files/logo/logo_text_white.svg',
                width: 107,
                height: 38,
            },
            items: [
                {
                    href: '/overview.html',
                    label: 'Docs',
                    position: 'left'
                },
                {
                    href: '/replication.html',
                    label: 'Sync',
                    position: 'left',
                    dropdown: 'sync'
                },
                {
                    href: '/rx-storage.html',
                    label: 'Storages',
                    position: 'left',
                    dropdown: 'storages'
                },
                {
                    href: '/premium/',
                    label: 'Pricing',
                    position: 'left',
                },
                {
                    href: '/consulting/',
                    label: 'Support',
                    position: 'left',
                },
                {
                    to: '/chat/',
                    target: '_blank',
                    label: ' ',
                    'aria-label': 'Discord',
                    position: 'right',
                    className: 'navbar-icon navbar__item navbar-icon-discord'
                },
                {
                    to: '/code/',
                    target: '_blank',
                    label: ' ',
                    'aria-label': 'GitHub',
                    position: 'right',
                    className: 'navbar-icon navbar__item navbar-icon-github'
                },
                // {
                //     to: '/chat',
                //     target: '_blank',
                //     label: 'Community',
                //     position: 'right',
                //     className: 'navbar-icon-discord'
                // },
                // {
                //   href: '/code/',
                //   target: '_blank',
                //   label: 'Code',
                //   position: 'right',
                // },
            ],
        },
        algolia: {
            appId: 'MFS60LRE5L',
            apiKey: '22d63ecafdabc681e5c59f767c4ceafa',
            indexName: 'RxDB Docs Crawler',
            contextualSearch: true,
        },
        footer: {
            style: 'dark',
            links: [],
            copyright: ' ',
        },
    },
};

export default config;
