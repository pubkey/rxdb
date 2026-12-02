import type { SemPageData, SemSectionType } from './sem-page-types';
import { isSafeHref } from './sem-inline';

/**
 * Checks SemPageData that comes from outside the code base, for example
 * from the events worker. Returns a list of problems, empty when the data
 * can be rendered. TypeScript already checks the pages in ./pages/.
 */

const SECTION_TYPES: SemSectionType[] = [
    'hero-split', 'hero-centered', 'hero-video', 'hero-demo', 'hero-offer',
    'proof-bar', 'logo-wall', 'features', 'steps', 'before-after', 'decision',
    'comparison', 'mapping', 'code', 'benchmark', 'benchmark-full',
    'testimonial', 'testimonials', 'agent-prompt', 'faq', 'final-cta'
];

const URL_KEYS = new Set(['href', 'src', 'iconUrl']);
const MAX_STRING_LENGTH = 4000;
const MAX_SECTIONS = 30;
const ID_REGEX = /^[a-z0-9][a-z0-9_-]{0,39}$/;

function checkValues(value: unknown, path: string, errors: string[], depth = 0) {
    if (depth > 8) {
        errors.push(path + ': nested too deep');
        return;
    }
    if (typeof value === 'string') {
        if (value.length > MAX_STRING_LENGTH) {
            errors.push(path + ': string longer than ' + MAX_STRING_LENGTH);
        }
        return;
    }
    if (Array.isArray(value)) {
        value.forEach((v, i) => checkValues(v, path + '[' + i + ']', errors, depth + 1));
        return;
    }
    if (value && typeof value === 'object') {
        for (const [key, v] of Object.entries(value)) {
            if (URL_KEYS.has(key) && !isSafeHref(v)) {
                errors.push(path + '.' + key + ': only /paths, #anchors and https URLs are allowed');
            }
            checkValues(v, path + '.' + key, errors, depth + 1);
        }
    }
}

export function validateSemPageData(data: unknown): string[] {
    const errors: string[] = [];
    if (!data || typeof data !== 'object') {
        return ['data is not an object'];
    }
    const page = data as SemPageData;
    if (typeof page.id !== 'string' || !ID_REGEX.test(page.id)) {
        errors.push('id: missing or invalid');
    }
    if (typeof page.metaTitle !== 'string' || page.metaTitle.length === 0) {
        errors.push('metaTitle: missing');
    }
    if (typeof page.metaDescription !== 'string' || page.metaDescription.length === 0) {
        errors.push('metaDescription: missing');
    }
    if (!Array.isArray(page.sections) || page.sections.length === 0) {
        errors.push('sections: missing');
        return errors;
    }
    if (page.sections.length > MAX_SECTIONS) {
        errors.push('sections: more than ' + MAX_SECTIONS);
    }
    const ids = new Set<string>();
    page.sections.forEach((section, i) => {
        if (!section || typeof section !== 'object') {
            errors.push('sections[' + i + ']: not an object');
            return;
        }
        if (typeof section.id !== 'string' || !ID_REGEX.test(section.id)) {
            errors.push('sections[' + i + '].id: missing or invalid');
        } else if (ids.has(section.id)) {
            errors.push('sections[' + i + '].id: duplicate "' + section.id + '"');
        } else {
            ids.add(section.id);
        }
        if (!SECTION_TYPES.includes(section.type)) {
            errors.push('sections[' + i + '].type: unknown "' + String(section.type) + '"');
        }
    });
    if (page.variations) {
        for (const [letter, variation] of Object.entries(page.variations)) {
            if (!/^[a-z]$/.test(letter)) {
                errors.push('variations.' + letter + ': letter must be a-z');
            }
            for (const id of Object.keys(variation.sections ?? {})) {
                if (!ids.has(id)) {
                    errors.push('variations.' + letter + '.sections.' + id + ': unknown section id');
                }
            }
            for (const id of variation.order ?? []) {
                if (!ids.has(id)) {
                    errors.push('variations.' + letter + '.order: unknown section id "' + id + '"');
                }
            }
        }
    }
    checkValues(page, 'page', errors);
    return errors;
}
