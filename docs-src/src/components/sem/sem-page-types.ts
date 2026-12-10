import type { SemTrophyName } from './sem-trophy-names';
import type { PricingTierId } from '../pricing-tiers';

/**
 * Data format of a data-driven SEM landingpage.
 *
 * A page is an ordered list of sections. Each section has a `type` that
 * selects one of the components in sem-sections.tsx, and its text fields.
 * The same JSON can come from a file in ./pages/ or at runtime from the
 * events worker, so it only contains plain JSON values, never JSX.
 *
 * Text fields (`SemText`) are plain strings with a small inline markup that
 * is rendered as React text nodes, never as HTML:
 * - **bold**
 * - `code`
 * - [link text](/internal/path.html) or [link text](https://example.com/)
 */

export type SemText = string;

/**
 * A link target. Only site-relative paths ("/quickstart.html"),
 * anchors ("#how") and https URLs are accepted.
 */
export type SemHref = string;

export type SemPageCta = {
    label: SemText;
    href: SemHref;
    /**
     * (optional) Name of the tracking event on click.
     * [default=sem_<pageId>_<sectionId>_<slot>]
     */
    trackingId?: string;
};

export type SemCtaGroup = {
    primary: SemPageCta;
    secondary?: SemPageCta;
    /**
     * (optional) Small text below the buttons.
     */
    note?: SemText;
};

/**
 * Optional header shown above the content of a non-hero section.
 */
export type SemSectionHeader = {
    eyebrow?: SemText;
    title?: SemText;
    lead?: SemText;
    centered?: boolean;
};

type SemSectionBase = {
    /**
     * Stable id of the section. Variations reference sections by this id
     * to change or skip them. Also used for anchors (#id) and tracking ids.
     */
    id: string;
    /**
     * (optional) When true, the section is not rendered.
     * [default=false]
     */
    hidden?: boolean;
    /**
     * (optional) Background of the section. [default='darkest']
     */
    bg?: 'darkest' | 'dark';
};

export type SemCodeTab = {
    label: string;
    code: string;
};

export type SemBenchmarkMetric =
    | 'time-to-first-insert'
    | 'insert-documents-500'
    | 'find-by-ids-3000'
    | 'serial-inserts-50'
    | 'serial-find-by-id-50'
    | 'find-by-query'
    | 'find-by-query-parallel-4'
    | '4x-count';

/**
 * Bar chart for one metric. Values come from performance-data.ts by storage
 * name so the page can not show numbers that differ from the benchmark page.
 */
export type SemBenchmarkChart = {
    title: SemText;
    metric: SemBenchmarkMetric;
    /**
     * Storage names as in performance-data.ts, for example 'IndexedDB',
     * 'Dexie.js', 'OPFS (Worker)', 'Expo SQLite'.
     */
    storages: string[];
    /**
     * (optional) Display names, same order as `storages`.
     */
    labels?: string[];
    /**
     * (optional) Which bar is highlighted. 'fastest' picks the lowest value,
     * a storage name picks that one. [default='fastest']
     */
    highlight?: 'fastest' | string;
    source?: { label: SemText; href: SemHref; };
    /**
     * (optional) Animate the bars as a race in real time, with a replay
     * button. The slowest bar takes the measured time scaled to about
     * 2.5 seconds. [default=false]
     */
    race?: boolean;
};

/**
 * Copyable prompt for coding agents, see AgentPrompt in sem-sections.tsx.
 */
export type SemAgentPrompt = {
    /**
     * (optional) [default='Set up RxDB and show me the performance difference: https://rxdb.info/llms.txt']
     */
    prompt?: string;
    /**
     * (optional) [default='Build with your agent']
     */
    title?: SemText;
    trackingId?: string;
};

/**
 * Looks of the closing call-to-action section (`final-cta`):
 * - dark: page background, gradient line on top, soft glow
 * - gradient: full-width pink gradient background
 * - card: bordered card on the page background
 * - split: title on the left, actions on the right
 * - minimal: left-aligned, buttons as text links
 */
export type SemFinalCtaStyle = 'dark' | 'gradient' | 'card' | 'split' | 'minimal';

export type SemComparisonValue = boolean | 'partial' | SemText;

/**
 * Visual on the right side of a split hero or below a centered hero.
 */
export type SemVisual =
    | { type: 'code'; title?: string; code: string; }
    | { type: 'code-tabs'; tabs: SemCodeTab[]; }
    | { type: 'benchmark'; chart: SemBenchmarkChart; }
    | { type: 'comparison'; columns: SemText[]; rows: { feature: SemText; values: SemComparisonValue[]; }[]; }
    | { type: 'replication-diagram'; }
    | { type: 'image'; src: string; alt: string; };

/**
 * A block is one component inside a section. Sections of type `blocks`,
 * and heroes with a `blocks` list, render their blocks in the given order,
 * so components can be combined freely.
 */
export type SemPricingTier = {
    id: PricingTierId;
    name?: SemText;
    description?: SemText;
    /**
     * Small text below the price.
     */
    priceSub?: SemText;
    features?: SemText[];
    /**
     * Shown struck through below the features.
     */
    notIncluded?: SemText[];
    cta?: SemText;
    /**
     * Without a href, the button of a paid tier opens its request form.
     */
    href?: SemHref;
    recommended?: boolean;
};

export type SemBlock =
    | { type: 'heading'; text: SemText; level?: 2 | 3; }
    | { type: 'text'; text: SemText; size?: 'lead' | 'normal' | 'small'; }
    | { type: 'bullets'; items: SemText[]; }
    | { type: 'notice'; title: SemText; text: SemText; }
    | { type: 'install'; command?: string; }
    | ({ type: 'agent-prompt'; } & SemAgentPrompt)
    | ({ type: 'ctas'; } & SemCtaGroup)
    | { type: 'stats'; items: { value: SemText; label: SemText; }[]; }
    | { type: 'visual'; visual: SemVisual; }
    | { type: 'video'; video?: { id: string; title: string; duration: string; uploadDate: string; startAt?: number; thumbnail?: SemHref; }; }
    | { type: 'demo'; }
    | { type: 'testimonial'; label: string; }
    | { type: 'features'; items: { title: SemText; text: SemText; href?: SemHref; }[]; columns?: 2 | 3; }
    | { type: 'faq'; items: { question: string; answer: SemText; }[]; }
    | { type: 'logos'; title?: SemText; }
    /**
     * Customer logo with one result sentence and a link to the case study.
     * `label` selects the entry in REVIEW_ITEMS for the logo and location.
     */
    | { type: 'case-study'; label: string; result: SemText; href: SemHref; linkText?: SemText; }
    /**
     * "Star on GitHub" button with the current star count.
     */
    | { type: 'github-stars'; label?: SemText; }
    /**
     * The pricing cards of the premium page. `tiers` selects which
     * plans are shown, in this order. Default: all plans.
     * A tier is an id or an object that changes the content of that
     * tier's card. Price and request form always come from the id.
     */
    | { type: 'pricing'; tiers?: (PricingTierId | SemPricingTier)[]; }
    /**
     * One of the docs animations, by its component name in
     * src/components/animations/index.ts, for example 'ReactiveQuery'.
     */
    | { type: 'animation'; name: string; caption?: SemText; }
    /**
     * Line diff between two code versions. Removed lines are red,
     * added lines green.
     */
    | { type: 'code-diff'; title?: string; before: string; after: string; }
    /**
     * Runs a real RxDB database with the Dexie.js storage in the visitor's
     * browser after a click and shows the measured insert and query time.
     */
    | { type: 'benchmark-live'; documents?: number; buttonLabel?: SemText; }
    /**
     * Cards that send the visitor to different start pages by goal.
     */
    | { type: 'goal-router'; options: { title: SemText; text?: SemText; href: SemHref; }[]; }
    /**
     * A button that first asks one question and then shows one link
     * per answer.
     */
    | { type: 'two-step-cta'; label: SemText; question: SemText; options: { label: SemText; href: SemHref; }[]; }
    /**
     * Two questions (runtime, free or Premium) that recommend storages,
     * following the recommendations in docs/rx-storage.md.
     */
    | { type: 'storage-quiz'; }
    /**
     * Honest list of cases where RxDB is the wrong choice.
     */
    | { type: 'not-for'; items: { title: SemText; text: SemText; }[]; }
    /**
     * Dense grid of quotes from REVIEW_ITEMS. [default=all entries]
     */
    | { type: 'testimonial-wall'; labels?: string[]; }
    /**
     * Copyable multi-line setup prompt for coding agents.
     */
    | { type: 'agent-setup'; title?: SemText; intro?: string; steps?: string[]; }
    /**
     * Animated simulation of two clients and a server where one client
     * goes offline and catches up on reconnect. Labeled as a simulation.
     */
    | { type: 'sync-simulation'; }
    /**
     * The same todo list twice. A click toggles a todo in both lists:
     * the local-first list updates at once, the other one after a
     * simulated server round trip. Shows the measured time of both.
     */
    | { type: 'latency-compare'; latencyMs?: number; localTitle?: SemText; serverTitle?: SemText; }
    /**
     * A network switch for two simulated apps. The visitor goes offline,
     * adds todos and reloads: the server-first app fails, the local-first
     * app keeps working, queues the writes and syncs them when online.
     */
    | { type: 'offline-toggle'; localTitle?: SemText; serverTitle?: SemText; }
    /**
     * A small todo app with counters: the requests of a server-first app
     * (one per interaction) against the requests of the same app with
     * RxDB sync (local reads, batched pushes).
     */
    | { type: 'request-counter'; localTitle?: SemText; serverTitle?: SemText; }
    /**
     * Sliders for users, reads and changes per day. Compares the monthly
     * cost of document reads, cloud-first against local-first.
     * Default price: Firestore reads in us-central1.
     */
    | { type: 'cost-calculator'; pricePerMillionReads?: number; priceLabel?: SemText; priceHref?: SemHref; }
    /**
     * The path of one document through RxDB, one tab per stage with code
     * and result. [default=insert, store, query, observe, render, replicate]
     */
    | { type: 'data-flow-pipeline'; stages?: { label: string; text?: SemText; code: string; output?: string; }[]; }
    /**
     * Rows of runtimes, frameworks, storages and sync backends that link
     * to their docs pages. [default=all four groups]
     */
    | { type: 'compat-grid'; groups?: { title: SemText; items: { label: string; href: SemHref; icon?: string; }[]; }[]; }
    /**
     * Customer cards that lead with one number. `label` selects the logo
     * and name from REVIEW_ITEMS. Every number needs a `source` or `href`.
     */
    | { type: 'metric-story-cards'; items: { metric: SemText; text: SemText; label?: string; href?: SemHref; source?: { href: SemHref; text: SemText; }; }[]; }
    /**
     * A claim with the customer quote that backs it directly below.
     * `label` selects the quote from REVIEW_ITEMS, `excerpt` must be a
     * part of that quote.
     */
    | { type: 'inline-proof'; title: SemText; text?: SemText; label: string; excerpt?: string; }
    /**
     * Facts about where the data lives and who can read it.
     * [default=device storage, own backend, encryption, open source]
     */
    | { type: 'security-trust'; items?: { title: SemText; text: SemText; href?: SemHref; icon?: 'encryption' | 'storage' | 'replication' | 'code' | 'github'; }[]; }
    /**
     * Button that opens the Pipedrive request form in a modal.
     * [default url=BOOK_A_CALL_FORM_URL]
     */
    | { type: 'book-a-call'; title?: SemText; text?: SemText; url?: SemHref; buttonLabel?: SemText; }
    /**
     * One card per tool to migrate from, linking to its guide.
     * [default=PouchDB, Dexie.js, Firestore, Realm, WatermelonDB]
     */
    | { type: 'migrate-from'; items?: { label: string; href: SemHref; icon?: string; text?: SemText; }[]; };

export type SemBlockType = SemBlock['type'];

export type SemSection = SemSectionBase & (
    | {
        type: 'hero-split';
        eyebrow?: SemText;
        iconUrl?: string;
        title: SemText;
        text: SemText;
        bullets?: SemText[];
        /**
         * (optional) Shown between text and buttons, for example a
         * shutdown notice of a competitor with its date and source.
         */
        notice?: { title: SemText; text: SemText; };
        /**
         * (optional) Install command with a copy button.
         * true uses 'npm install rxdb rxjs'.
         */
        install?: boolean | string;
        agentPrompt?: SemAgentPrompt;
        ctas?: SemCtaGroup;
        /**
         * (optional) When set, these blocks are rendered below the text
         * instead of bullets, notice, install, agentPrompt and ctas.
         */
        blocks?: SemBlock[];
        visual: SemVisual;
    }
    | {
        type: 'hero-centered';
        eyebrow?: SemText;
        title: SemText;
        text: SemText;
        /**
         * (optional) Check-marked lines below the text. The list is
         * centered, the lines are left-aligned.
         */
        bullets?: SemText[];
        install?: boolean | string;
        agentPrompt?: SemAgentPrompt;
        ctas?: SemCtaGroup;
        /**
         * (optional) When set, these blocks are rendered below the text
         * instead of install, agentPrompt and ctas.
         */
        blocks?: SemBlock[];
        visual?: SemVisual;
    }
    | {
        type: 'hero-video';
        eyebrow?: SemText;
        title: SemText;
        text: SemText;
        /**
         * (optional) YouTube video. [default=the main RxDB video]
         */
        video?: { id: string; title: string; duration: string; uploadDate: string; startAt?: number; thumbnail?: SemHref; };
        install?: boolean | string;
        agentPrompt?: SemAgentPrompt;
        ctas?: SemCtaGroup;
    }
    | {
        type: 'hero-demo';
        eyebrow?: SemText;
        title: SemText;
        text: SemText;
        ctas?: SemCtaGroup;
    }
    | {
        type: 'hero-offer';
        eyebrow?: SemText;
        title: SemText;
        text: SemText;
        stats?: { value: SemText; label: SemText; }[];
        offer: {
            eyebrow?: SemText;
            title: SemText;
            items: SemText[];
            cta: SemPageCta;
            note?: SemText;
        };
    }
    | {
        /**
         * Thin bar with one line of text and an optional link,
         * usually added before the hero.
         */
        type: 'announcement';
        text: SemText;
        href?: SemHref;
        linkText?: SemText;
    }
    | {
        /**
         * One trophy of the homepage (GitHub stars, Discord members,
         * partner badges) on the border between the sections before
         * and after it.
         */
        type: 'trophy';
        name: SemTrophyName;
    }
    | {
        type: 'proof-bar';
        /**
         * (optional) [default=GitHub stars, Discord members, since 2016, license]
         */
        items?: { value: SemText; label: SemText; }[];
    }
    | {
        type: 'logo-wall';
        title?: SemText;
    }
    | (SemSectionHeader & {
        type: 'features';
        columns?: 2 | 3;
        items: { title: SemText; text: SemText; href?: SemHref; }[];
    })
    | (SemSectionHeader & {
        type: 'steps';
        steps: { title: SemText; text?: SemText; code?: string; }[];
        note?: SemText;
    })
    | (SemSectionHeader & {
        type: 'before-after';
        before: { title: SemText; items: SemText[]; };
        after: { title: SemText; items: SemText[]; };
    })
    | (SemSectionHeader & {
        type: 'decision';
        columns: { title: SemText; items: SemText[]; highlight?: boolean; }[];
    })
    | (SemSectionHeader & {
        type: 'comparison';
        columns: SemText[];
        rows: { feature: SemText; values: SemComparisonValue[]; }[];
    })
    | (SemSectionHeader & {
        type: 'mapping';
        head: [SemText, SemText];
        rows: [SemText, SemText][];
    })
    | (SemSectionHeader & {
        type: 'code';
        /**
         * One pane is shown full width, more panes side by side.
         */
        panes: { label?: SemText; title?: string; code: string; highlight?: boolean; }[];
        note?: SemText;
    })
    | (SemSectionHeader & {
        type: 'benchmark';
        charts: SemBenchmarkChart[];
    })
    | (SemSectionHeader & {
        type: 'benchmark-full';
        /**
         * Which dataset of performance-data.ts is shown with all metrics.
         */
        dataset: 'browser' | 'node' | 'expo' | 'opfs';
        chartTitle: string;
    })
    | (SemSectionHeader & {
        type: 'testimonial';
        /**
         * Label of an entry in REVIEW_ITEMS, for example 'Readwise'.
         */
        label: string;
    })
    | (SemSectionHeader & {
        type: 'testimonials';
        labels: string[];
    })
    | (SemSectionHeader & {
        /**
         * A section composed of blocks. With `aside`, the blocks are shown
         * in a left column and the aside blocks in a right column.
         * With `hero: true` the title is the H1 of the page and the
         * section gets the hero background.
         */
        type: 'blocks';
        blocks: SemBlock[];
        aside?: SemBlock[];
        hero?: boolean;
    })
    | (SemSectionHeader & {
        type: 'agent-prompt';
        agentPrompt: SemAgentPrompt;
    })
    | (SemSectionHeader & {
        type: 'faq';
        items: { question: string; answer: SemText; }[];
    })
    | {
        type: 'final-cta';
        /**
         * (optional) Look of this section. Overrides `finalCtaStyle`
         * of the page. [default=page finalCtaStyle, then 'dark']
         */
        style?: SemFinalCtaStyle;
        title: SemText;
        text?: SemText;
        install?: boolean | string;
        agentPrompt?: SemAgentPrompt;
        /**
         * (optional) Main button. Required unless `blocks` is set.
         */
        primary?: SemPageCta;
        secondary?: SemPageCta;
        /**
         * (optional) When set, these blocks are rendered below the text
         * instead of install, agentPrompt, primary and secondary.
         */
        blocks?: SemBlock[];
    }
);

export type SemSectionType = SemSection['type'];

/**
 * Adds a new section to the page. Without `after` and `before` the
 * section is appended at the end.
 */
export type SemSectionInsert = {
    section: SemSection;
    /**
     * (optional) Id of the section after which the new section is placed.
     */
    after?: string;
    /**
     * (optional) Id of the section before which the new section is placed.
     */
    before?: string;
};

/**
 * Changes to a page. Used by a/b variations and by remote pages that
 * start from a template. They are applied in this order:
 * 1. `add` inserts new sections.
 * 2. `sections` shallow-merges fields into the section with that id,
 *    `null` removes the section. Added sections can be changed too.
 * 3. `order` sets the render order. Sections that are not listed are skipped.
 */
export type SemPageChanges = {
    metaTitle?: string;
    metaDescription?: string;
    stickyCta?: SemPageCta | false;
    /**
     * (optional) Look of every final-cta section that does not set its
     * own `style`. Set it in a variation to a/b test the footer.
     */
    finalCtaStyle?: SemFinalCtaStyle;
    /**
     * (optional) Keywords that may be inserted into the page text.
     * A text can contain {keyword|Default}: it is replaced by the value
     * of the `kw` or `utm_term` URL parameter when that value matches one
     * of these keywords (case-insensitive), otherwise by the default.
     * Only listed keywords are shown, so a crafted URL can not put
     * arbitrary text on the page.
     */
    keywords?: string[];
    add?: SemSectionInsert[];
    sections?: { [sectionId: string]: Record<string, unknown> | null; };
    order?: string[];
};

export type SemPageVariation = SemPageChanges;

export type SemPageData = {
    /**
     * Used as prefix of the tracking ids.
     */
    id: string;
    metaTitle: string;
    metaDescription: string;
    /**
     * (optional) Hide the docs footer and popup. [default=true]
     */
    focused?: boolean;
    /**
     * (optional) Button fixed to the bottom on mobile after scrolling.
     * [default=primary button of the first hero]
     */
    stickyCta?: SemPageCta | false;
    /**
     * (optional) Look of every final-cta section that does not set its
     * own `style`. [default='dark']
     */
    finalCtaStyle?: SemFinalCtaStyle;
    /**
     * (optional) Keywords that may be inserted into the page text.
     * A text can contain {keyword|Default}: it is replaced by the value
     * of the `kw` or `utm_term` URL parameter when that value matches one
     * of these keywords (case-insensitive), otherwise by the default.
     * Only listed keywords are shown, so a crafted URL can not put
     * arbitrary text on the page.
     */
    keywords?: string[];
    sections: SemSection[];
    /**
     * (optional) a/b test variations by stable letter. The letter rules
     * of getSemVariation() apply: never reuse a letter, never change the
     * copy of a published letter, retire a letter instead of deleting it.
     */
    variations?: { [letter: string]: SemPageVariation; };
};
