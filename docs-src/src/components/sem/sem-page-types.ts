import type { AgentIconKey } from './agent-icons';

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
    /**
     * (optional) Keys of AGENT_ICONS in agent-icons.ts, shown as icons
     * in the header. [default=all icons]
     */
    agents?: AgentIconKey[];
    trackingId?: string;
};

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
        visual: SemVisual;
    }
    | {
        type: 'hero-centered';
        eyebrow?: SemText;
        title: SemText;
        text: SemText;
        install?: boolean | string;
        agentPrompt?: SemAgentPrompt;
        ctas?: SemCtaGroup;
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
        video?: { id: string; title: string; duration: string; startAt?: number; };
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
        type: 'agent-prompt';
        agentPrompt: SemAgentPrompt;
    })
    | (SemSectionHeader & {
        type: 'faq';
        items: { question: string; answer: SemText; }[];
    })
    | {
        type: 'final-cta';
        title: SemText;
        text?: SemText;
        install?: boolean | string;
        agentPrompt?: SemAgentPrompt;
        primary: SemPageCta;
        secondary?: SemPageCta;
    }
);

export type SemSectionType = SemSection['type'];

/**
 * Changes one variation makes to the base page. Values are shallow-merged
 * into the section with the same id. `null` removes the section.
 */
export type SemPageVariation = {
    metaTitle?: string;
    metaDescription?: string;
    /**
     * (optional) Section ids in the order they are rendered.
     * Sections that are not listed are skipped.
     */
    order?: string[];
    sections?: { [sectionId: string]: Record<string, unknown> | null; };
};

export type SemPageData = {
    /**
     * Used as prefix of the tracking ids.
     */
    id: string;
    metaTitle: string;
    metaDescription: string;
    /**
     * (optional) Hide the docs navbar, footer and popup and show a slim
     * header instead. [default=true]
     */
    focused?: boolean;
    /**
     * (optional) Button in the slim header. Not shown when missing.
     */
    headerCta?: SemPageCta;
    /**
     * (optional) Button fixed to the bottom on mobile after scrolling.
     * [default=primary button of the first hero]
     */
    stickyCta?: SemPageCta | false;
    sections: SemSection[];
    /**
     * (optional) a/b test variations by stable letter. The letter rules
     * of getSemVariation() apply: never reuse a letter, never change the
     * copy of a published letter, retire a letter instead of deleting it.
     */
    variations?: { [letter: string]: SemPageVariation; };
};
