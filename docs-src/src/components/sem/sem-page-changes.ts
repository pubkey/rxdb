import type { SemPageChanges, SemPageData, SemSection } from './sem-page-types';

/**
 * Applies SemPageChanges to a page: add, then change or remove, then order.
 * Used for a/b variations and for remote pages based on a template.
 * Returns a new object, the input is not modified.
 */
export function applySemChanges(data: SemPageData, changes: SemPageChanges | undefined): SemPageData {
    if (!changes) {
        return data;
    }
    let sections: SemSection[] = data.sections.slice();

    for (const insert of changes.add ?? []) {
        let index = sections.length;
        if (insert.after) {
            const at = sections.findIndex(s => s.id === insert.after);
            if (at >= 0) {
                index = at + 1;
            }
        } else if (insert.before) {
            const at = sections.findIndex(s => s.id === insert.before);
            if (at >= 0) {
                index = at;
            }
        }
        sections.splice(index, 0, insert.section);
    }

    if (changes.sections) {
        const map = changes.sections;
        sections = sections
            .filter(s => map[s.id] !== null)
            .map(s => map[s.id] ? { ...s, ...map[s.id], id: s.id } as SemSection : s);
    }

    if (changes.order) {
        const byId = new Map(sections.map(s => [s.id, s]));
        sections = changes.order
            .map(id => byId.get(id))
            .filter((s): s is SemSection => !!s);
    }

    return {
        ...data,
        metaTitle: changes.metaTitle ?? data.metaTitle,
        metaDescription: changes.metaDescription ?? data.metaDescription,
        headerCta: changes.headerCta ?? data.headerCta,
        stickyCta: changes.stickyCta ?? data.stickyCta,
        finalCtaStyle: changes.finalCtaStyle ?? data.finalCtaStyle,
        keywords: changes.keywords ?? data.keywords,
        sections
    };
}

/**
 * Applies the variation with the given letter, if the page has it.
 */
export function applySemVariation(data: SemPageData, letter?: string): SemPageData {
    const variation = letter && data.variations ? data.variations[letter] : undefined;
    return applySemChanges(data, variation);
}
