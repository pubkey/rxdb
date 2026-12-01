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
            lead="Each template matches one type of search intent. All of them are built from the sections in src/components/sem/sem-sections.tsx."
        >
            <FeatureGrid columns={2} items={[
                { title: '1. Code-First Click-Through', text: 'Generic and brand keywords like "javascript database". Code as hero visual, install box, one goal: Quickstart.', href: '/sem/templates/code-first' },
                { title: '2. Alternative / Comparison', text: 'Competitor keywords like "firestore alternative". Verdict and table first, honest pros and cons, migration code.', href: '/sem/templates/alternative' },
                { title: '3. Problem-Agitate-Solve', text: 'Symptom keywords like "offline sync javascript". Problem first, then the solution in three steps.', href: '/sem/templates/problem-solution' },
                { title: '4. Use-Case / Framework', text: 'Runtime keywords like "react native database". Only talks about that runtime, its storage and its hooks.', href: '/sem/templates/use-case' },
                { title: '5. Social Proof / Commercial', text: 'Buying-intent keywords and retargeting. Logos and testimonials first, pricing link above the fold.', href: '/sem/templates/proof-premium' },
            ]} />
        </SemSection>
    </SemLayout>;
}
