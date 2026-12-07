import { SemLayout, SemSection, FeatureGrid, SemResponsiveStyles } from '../../../components/sem/sem-sections';

/**
 * Internal overview of the SEM landingpage templates.
 * Not linked from anywhere and set to noindex.
 */
export default function Page() {
    return <SemLayout
        metaTitle="SEM Landingpage Templates"
        metaDescription="Internal overview of the SEM landingpage templates."
    >
        <SemResponsiveStyles />
        <SemSection
            eyebrow="Internal"
            title={<>SEM Landingpage <b>Templates</b></>}
            lead="Each template matches one type of search intent. Each one is defined as data in src/components/sem/pages/ and can be changed, reordered or loaded at runtime via /sem/t/. See src/components/sem/README.md."
        >
            <FeatureGrid columns={2} items={[
                { title: '1. Code-First Click-Through', text: 'Generic and brand keywords like "javascript database". Code as hero visual, install box, one goal: Quickstart.', href: '/sem/templates/code-first' },
                { title: '2. Alternative / Comparison', text: 'Competitor keywords like "firestore alternative". Verdict and table first, honest pros and cons, migration code.', href: '/sem/templates/alternative' },
                { title: '3. Problem-Agitate-Solve', text: 'Symptom keywords like "offline sync javascript". Problem first, then the solution in three steps.', href: '/sem/templates/problem-solution' },
                { title: '4. Use-Case / Framework', text: 'Runtime keywords like "react native database". Only talks about that runtime, its storage and its hooks.', href: '/sem/templates/use-case' },
                { title: '5. Social Proof / Commercial', text: 'Buying-intent keywords and retargeting. Logos and testimonials first, pricing link above the fold.', href: '/sem/templates/proof-premium' },
                { title: '6. Migration', text: 'Migrate-from and shut-down competitor keywords like "realm migration". Shutdown notice with source, API mapping, steps.', href: '/sem/templates/migration' },
                { title: '7. Interactive Demo', text: 'Curiosity keywords like "offline first demo". The visitor uses a live offline-sync demo before reading anything.', href: '/sem/templates/interactive-demo' },
                { title: '8. Head-to-Head', text: '"dexie vs rxdb" keywords from undecided searchers. Verdict by use case, same query in both, how to combine them.', href: '/sem/templates/versus' },
                { title: '9. Lead-Gen', text: 'Mid-funnel and enterprise keywords. Offer card with the call agenda next to the headline, one action: book a call.', href: '/sem/templates/lead-gen' },
                { title: '10. Benchmark-Led', text: 'Performance keywords like "fastest browser database". Measured data is the hero, every number links to the methodology.', href: '/sem/templates/benchmark' },
                { title: '11. Video-First', text: 'Broad "what is" keywords and YouTube campaigns. The video is the hero, the text below summarizes it.', href: '/sem/templates/video-first' },
            ]} />
        </SemSection>
    </SemLayout>;
}
