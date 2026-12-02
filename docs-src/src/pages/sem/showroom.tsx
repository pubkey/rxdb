import React from 'react';
import { SemLayout, SemResponsiveStyles, semStyles } from '../../components/sem/sem-sections';
import { renderSemSection } from '../../components/sem/sem-page-renderer';
import { SHOWROOM_ENTRIES, ShowroomEntry } from '../../components/sem/showroom-entries';
import type { SemPageData } from '../../components/sem/sem-page-types';

/**
 * Internal showroom of all SEM page components: /sem/showroom
 * Every section and block type in one or more versions, each with the
 * data that produces it. Not linked from anywhere and set to noindex.
 * The entries are in src/components/sem/showroom-entries.ts.
 */

const SHOWROOM_PAGE: SemPageData = {
    id: 'showroom',
    metaTitle: 'SEM Component Showroom',
    metaDescription: 'All components of the data-driven SEM pages.',
    sections: SHOWROOM_ENTRIES.map(entry => entry.section)
};

function anchorOf(entry: ShowroomEntry): string {
    return 'show-' + entry.section.id;
}

function EntryLabel(props: { entry: ShowroomEntry; index: number; }) {
    const { entry, index } = props;
    const json = JSON.stringify(entry.section, null, 2);
    return <div id={anchorOf(entry)} style={{
        background: '#0a0c14',
        borderTop: '2px solid var(--color-top)',
        borderBottom: '2px solid #1c2233',
        padding: '10px 16px',
        scrollMarginTop: 70,
    }}>
        <div style={{ ...semStyles.inner, display: 'flex', flexWrap: 'wrap', gap: '6px 16px', alignItems: 'baseline' }}>
            <span style={{ color: '#9aa0b4', fontSize: 13 }}>#{index + 1} {entry.group}</span>
            <code style={{ color: 'var(--color-top)', fontWeight: 800, fontSize: 15, background: 'transparent', border: 'none', padding: 0 }}>{entry.type}</code>
            <span style={{ color: '#fff', fontSize: 14 }}>{entry.variant}</span>
            <details style={{ flexBasis: '100%', fontSize: 13, border: 'none', background: 'transparent', padding: 0, margin: 0 }}>
                <summary style={{ color: '#9aa0b4', cursor: 'pointer', maxWidth: 640 }}>Show data</summary>
                <pre style={{ margin: '8px 0 0 0', padding: 12, maxHeight: 360, overflow: 'auto', fontSize: 12, background: 'var(--bg-color-code)', border: '2px solid #2c3550', color: 'var(--shiki-foreground)', whiteSpace: 'pre' }}>
                    <code style={{ background: 'transparent', border: 'none', padding: 0 }}>{json}</code>
                </pre>
            </details>
        </div>
    </div>;
}

export default function Page() {
    const groups = Array.from(new Set(SHOWROOM_ENTRIES.map(entry => entry.group)));
    const sectionTypes = new Set(SHOWROOM_ENTRIES.filter(e => e.group !== 'Blocks').map(e => e.type));
    const blockTypes = new Set(SHOWROOM_ENTRIES.filter(e => e.group === 'Blocks').map(e => e.type));
    return <SemLayout
        focused
        metaTitle={SHOWROOM_PAGE.metaTitle}
        metaDescription={SHOWROOM_PAGE.metaDescription}
    >
        <SemResponsiveStyles />
        <section style={{ ...semStyles.section, padding: '48px 16px 32px 16px' }}>
            <div style={semStyles.inner}>
                <div style={semStyles.eyebrow}>Internal</div>
                <h1 className="sem-h1 sem-h2" style={{ ...semStyles.h2, fontSize: 40 }}>SEM Component <b>Showroom</b></h1>
                <p style={{ ...semStyles.lead, maxWidth: 820, marginBottom: 24 }}>
                    {SHOWROOM_ENTRIES.length} examples of {sectionTypes.size} section types and {blockTypes.size} block types. Each example shows its data under &quot;Show data&quot;. Copy it into a page JSON and check it with <code>npm run sem -- validate</code>. The format is described in <code>src/components/sem/README.md</code>.
                </p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: 16 }}>
                    {groups.map(group => <div key={group} style={{ ...semStyles.card, padding: 16 }}>
                        <div style={{ color: '#fff', fontWeight: 700, marginBottom: 8 }}>{group}</div>
                        <ul style={{ listStyle: 'none', margin: 0, padding: 0, fontSize: 13, lineHeight: 1.8 }}>
                            {SHOWROOM_ENTRIES.filter(e => e.group === group).map(entry => <li key={entry.section.id}>
                                <a href={'#' + anchorOf(entry)}>{entry.type}</a> <span style={{ color: '#9aa0b4' }}>{entry.variant}</span>
                            </li>)}
                        </ul>
                    </div>)}
                </div>
            </div>
        </section>
        {SHOWROOM_ENTRIES.map((entry, index) => <React.Fragment key={entry.section.id}>
            <EntryLabel entry={entry} index={index} />
            {renderSemSection(entry.section, SHOWROOM_PAGE)}
        </React.Fragment>)}
    </SemLayout>;
}
