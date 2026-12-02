import type { SemPageChanges, SemPageData } from './sem-page-types';
import { applySemChanges } from './sem-page-changes';
import { SEM_PAGE_TEMPLATES } from './pages';

/**
 * Format of a page that the events worker returns for /sem/t/?id=<slug>.
 */
export type SemRemotePage = SemPageChanges & {
    /**
     * (optional) Key of SEM_PAGE_TEMPLATES to start from.
     */
    template?: string;
    /**
     * (optional) Top-level fields that replace the ones of the template,
     * for example `sections` to define the whole page without a template.
     */
    page?: Partial<SemPageData>;
    variations?: SemPageData['variations'];
};

/**
 * Builds the final page from a remote page: template, then top-level
 * replacements, then the changes (add, change or remove, order).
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
    const changed = applySemChanges(merged, remote);
    return {
        ...changed,
        id: remote.page?.id ?? (slug ? slug.replace(/-/g, '_') : merged.id),
        variations: remote.variations ?? merged.variations
    };
}
