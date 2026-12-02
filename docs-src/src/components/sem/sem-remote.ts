import type { SemPageData, SemPageVariation } from './sem-page-types';
import { SEM_PAGE_TEMPLATES } from './pages';

/**
 * Format of a page that the events worker returns for /sem/t/?id=<slug>.
 */
export type SemRemotePage = {
    /**
     * (optional) Key of SEM_PAGE_TEMPLATES to start from.
     */
    template?: string;
    /**
     * (optional) Top-level fields that replace the ones of the template,
     * for example `sections` to define the whole page.
     */
    page?: Partial<SemPageData>;
    /**
     * (optional) Changes to sections of the template by section id.
     * `null` removes the section.
     */
    sections?: SemPageVariation['sections'];
    /**
     * (optional) Section ids in render order. Not listed sections are skipped.
     */
    order?: string[];
    variations?: SemPageData['variations'];
};

/**
 * Builds the final page from a remote page: template, then top-level
 * replacements, then section changes and order.
 */
export function resolveSemRemotePage(remote: SemRemotePage, slug?: string): SemPageData | undefined {
    const base = remote.template ? SEM_PAGE_TEMPLATES[remote.template] : undefined;
    if (remote.template && !base) {
        return undefined;
    }
    const merged = { ...(base ?? {}), ...(remote.page ?? {}) } as SemPageData;
    if (!Array.isArray(merged.sections)) {
        return undefined;
    }
    let sections = merged.sections
        .filter(s => !(remote.sections && remote.sections[s.id] === null))
        .map(s => {
            const override = remote.sections ? remote.sections[s.id] : undefined;
            return override ? { ...s, ...override } as typeof s : s;
        });
    if (remote.order) {
        const byId = new Map(sections.map(s => [s.id, s]));
        sections = remote.order.map(id => byId.get(id)).filter((s): s is typeof sections[number] => !!s);
    }
    return {
        ...merged,
        id: remote.page?.id ?? (slug ? slug.replace(/-/g, '_') : merged.id),
        sections,
        variations: remote.variations ?? merged.variations
    };
}
