/**
 * Keyword insertion for SEM pages. A text like
 * "The {keyword|JavaScript} Database" shows the searched keyword when the
 * ad URL carries it in `kw` or `utm_term`, and "JavaScript" otherwise.
 *
 * The keyword is only shown when it is in the page's `keywords` list.
 * That list is part of the page data, so a crafted link can not put
 * arbitrary text on rxdb.info.
 */

const PLACEHOLDER_REGEX = /\{keyword(?:\|([^}]*))?\}/g;

/**
 * Returns the allowed keyword that matches the URL parameters,
 * in the spelling of the keywords list.
 */
export function pickSemKeyword(keywords: string[] | undefined, search: string): string | undefined {
    if (!keywords || keywords.length === 0) {
        return undefined;
    }
    const params = new URLSearchParams(search);
    const raw = params.get('kw') ?? params.get('utm_term');
    if (!raw) {
        return undefined;
    }
    const wanted = raw.replace(/\+/g, ' ').trim().toLowerCase();
    return keywords.find(keyword => keyword.toLowerCase() === wanted);
}

export function fillSemKeywordText(text: string, keyword: string | undefined): string {
    return text.replace(PLACEHOLDER_REGEX, (_match, fallback: string | undefined) => keyword ?? fallback ?? '');
}

/**
 * Replaces the placeholders in every string of a JSON value.
 */
export function fillSemKeyword<T>(value: T, keyword: string | undefined): T {
    if (typeof value === 'string') {
        return fillSemKeywordText(value, keyword) as unknown as T;
    }
    if (Array.isArray(value)) {
        return value.map(v => fillSemKeyword(v, keyword)) as unknown as T;
    }
    if (value && typeof value === 'object') {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(value)) {
            out[k] = fillSemKeyword(v, keyword);
        }
        return out as T;
    }
    return value;
}

/**
 * Paths of strings that contain a placeholder without a default.
 */
export function findPlaceholdersWithoutDefault(value: unknown, path = 'page'): string[] {
    if (typeof value === 'string') {
        const found: string[] = [];
        for (const match of value.matchAll(PLACEHOLDER_REGEX)) {
            if (match[1] === undefined || match[1].trim() === '') {
                found.push(path);
            }
        }
        return found;
    }
    if (Array.isArray(value)) {
        return value.flatMap((v, i) => findPlaceholdersWithoutDefault(v, path + '[' + i + ']'));
    }
    if (value && typeof value === 'object') {
        return Object.entries(value).flatMap(([k, v]) => findPlaceholdersWithoutDefault(v, path + '.' + k));
    }
    return [];
}
