import { SEM_CODE_TAB_MAX_LINE_LENGTH, findTooLongCodeLines } from './sem-code-limits';
import { REVIEW_ITEMS } from '../review-block';
import type { SemBlock, SemBlockType, SemFinalCtaStyle, SemPageChanges, SemPageData, SemSection, SemSectionType } from './sem-page-types';
import { applySemChanges } from './sem-page-changes';
import { isSemAnimationName } from './sem-animation-names';
import { findPlaceholdersWithoutDefault } from './sem-keyword';
import { isSafeHref } from './sem-inline';
import { isSemTrophyName, SEM_TROPHY_NAMES } from './sem-trophy-names';

/**
 * Checks SemPageData that comes from outside the code base, for example
 * from the events worker. Returns a list of problems, empty when the data
 * can be rendered. TypeScript already checks the pages in ./pages/.
 */

/**
 * A Record over the union, so TypeScript fails when a new section type
 * is added to sem-page-types.ts but not here.
 */
const SECTION_TYPE_MAP: Record<SemSectionType, true> = {
    'hero-split': true, 'hero-centered': true, 'hero-video': true, 'hero-demo': true, 'hero-offer': true,
    'proof-bar': true, 'logo-wall': true, 'features': true, 'steps': true, 'before-after': true,
    'decision': true, 'comparison': true, 'mapping': true, 'code': true, 'benchmark': true,
    'benchmark-full': true, 'testimonial': true, 'testimonials': true, 'blocks': true, 'announcement': true,
    'trophy': true, 'agent-prompt': true, 'faq': true, 'final-cta': true
};
const SECTION_TYPES = Object.keys(SECTION_TYPE_MAP) as SemSectionType[];

const URL_KEYS = new Set(['href', 'src', 'iconUrl', 'thumbnail']);
const MAX_STRING_LENGTH = 4000;
const MAX_SECTIONS = 30;
const ID_REGEX = /^[a-z0-9][a-z0-9_-]{0,39}$/;

function checkValues(value: unknown, path: string, errors: string[], depth = 0) {
    if (depth > 16) {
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

const BLOCK_TYPE_MAP: Record<SemBlockType, true> = {
    'heading': true, 'text': true, 'bullets': true, 'notice': true, 'install': true,
    'agent-prompt': true, 'ctas': true, 'stats': true, 'visual': true, 'video': true,
    'demo': true, 'testimonial': true, 'features': true, 'faq': true, 'logos': true,
    'case-study': true, 'github-stars': true, 'pricing': true, 'animation': true, 'code-diff': true,
    'benchmark-live': true, 'goal-router': true, 'two-step-cta': true, 'storage-quiz': true,
    'not-for': true, 'testimonial-wall': true, 'agent-setup': true, 'sync-simulation': true,
    'latency-compare': true, 'cost-calculator': true, 'data-flow-pipeline': true, 'compat-grid': true,
    'metric-story-cards': true, 'inline-proof': true, 'security-trust': true, 'book-a-call': true,
    'migrate-from': true, 'offline-toggle': true,
    'request-counter': true
};
const BLOCK_TYPES = Object.keys(BLOCK_TYPE_MAP) as SemBlockType[];

const FINAL_CTA_STYLE_MAP: Record<SemFinalCtaStyle, true> = {
    dark: true, gradient: true, card: true, split: true, minimal: true
};

/**
 * The docs site appends " | RxDB" to every page title, so a title that
 * starts or ends with the brand would show it twice.
 */
const BRAND_IN_TITLE_REGEX = /^\s*rxdb\s*[:\-|]|[:\-|]\s*rxdb\s*$/i;

function checkMetaTitle(title: unknown, path: string, errors: string[]) {
    if (typeof title === 'string' && BRAND_IN_TITLE_REGEX.test(title)) {
        errors.push(path + ': do not start or end with "RxDB", the site appends " | RxDB" to every title');
    }
}

function checkKeywords(keywords: unknown, path: string, errors: string[]) {
    if (keywords === undefined) {
        return;
    }
    if (!Array.isArray(keywords) || keywords.some(k => typeof k !== 'string' || k.length === 0 || k.length > 40)) {
        errors.push(path + ': must be a list of keywords with 1 to 40 characters');
    }
}

function checkFinalCtaStyle(value: unknown, path: string, errors: string[]) {
    if (value !== undefined && !(typeof value === 'string' && value in FINAL_CTA_STYLE_MAP)) {
        errors.push(path + ': unknown style ' + JSON.stringify(value) + ', use one of ' + Object.keys(FINAL_CTA_STYLE_MAP).join(', '));
    }
}

function checkSections(sections: SemSection[], path: string, errors: string[]) {
    if (!Array.isArray(sections) || sections.length === 0) {
        errors.push(path + ': missing');
        return;
    }
    if (sections.length > MAX_SECTIONS) {
        errors.push(path + ': more than ' + MAX_SECTIONS);
    }
    const ids = new Set<string>();
    sections.forEach((section, i) => {
        const at = path + '[' + i + ']';
        if (!section || typeof section !== 'object') {
            errors.push(at + ': not an object');
            return;
        }
        if (typeof section.id !== 'string' || !ID_REGEX.test(section.id)) {
            errors.push(at + '.id: missing or invalid');
        } else if (ids.has(section.id)) {
            errors.push(at + '.id: duplicate "' + section.id + '"');
        } else {
            ids.add(section.id);
        }
        if (!SECTION_TYPES.includes(section.type)) {
            errors.push(at + '.type: unknown "' + String(section.type) + '"');
        }
        if (section.type === 'trophy' && !isSemTrophyName(section.name)) {
            errors.push(at + '.name: unknown trophy "' + String(section.name) + '", use one of ' + SEM_TROPHY_NAMES.join(', '));
        }
        if (section.type === 'final-cta') {
            checkFinalCtaStyle(section.style, at + '.style', errors);
            if (!section.primary && !section.blocks) {
                errors.push(at + ': a final-cta needs `primary` or `blocks`');
            }
        }
        for (const key of ['blocks', 'aside'] as const) {
            const blocks = (section as { [k: string]: unknown; })[key];
            if (blocks === undefined) {
                continue;
            }
            if (!Array.isArray(blocks)) {
                errors.push(at + '.' + key + ': not an array');
                continue;
            }
            blocks.forEach((block: SemBlock, bi: number) => {
                const blockPath = at + '.' + key + '[' + bi + ']';
                if (!block || !BLOCK_TYPES.includes(block.type)) {
                    errors.push(blockPath + '.type: unknown ' + JSON.stringify(block && block.type));
                    return;
                }
                if (block.type === 'animation' && !isSemAnimationName(block.name)) {
                    errors.push(blockPath + '.name: unknown animation ' + JSON.stringify(block.name) + ', see src/components/animations/index.ts');
                }
                if (block.type === 'code-diff' && (typeof block.before !== 'string' || typeof block.after !== 'string')) {
                    errors.push(blockPath + ': code-diff needs `before` and `after`');
                }
                if ((block.type === 'goal-router' || block.type === 'two-step-cta') && (!Array.isArray(block.options) || block.options.length < 2 || block.options.length > 6)) {
                    errors.push(blockPath + ': ' + block.type + ' needs 2 to 6 options');
                }
                if (block.type === 'inline-proof') {
                    const review = REVIEW_ITEMS.find(item => item.label === block.label);
                    if (!review) {
                        errors.push(blockPath + '.label: unknown review ' + JSON.stringify(block.label) + ', see REVIEW_ITEMS in src/components/review-block.tsx');
                    } else if (block.excerpt !== undefined && !review.description.includes(block.excerpt)) {
                        errors.push(blockPath + '.excerpt: must be a part of the quote of ' + JSON.stringify(block.label));
                    }
                }
                if (block.type === 'metric-story-cards') {
                    if (!Array.isArray(block.items) || block.items.length === 0) {
                        errors.push(blockPath + '.items: missing');
                    } else {
                        block.items.forEach((item, ii) => {
                            if (!item.source && !item.href) {
                                errors.push(blockPath + '.items[' + ii + ']: a metric needs a `source` or `href`');
                            }
                            if (item.label !== undefined && !REVIEW_ITEMS.some(review => review.label === item.label)) {
                                errors.push(blockPath + '.items[' + ii + '].label: unknown review ' + JSON.stringify(item.label));
                            }
                        });
                    }
                }
                if (block.type === 'latency-compare' && block.latencyMs !== undefined && (typeof block.latencyMs !== 'number' || block.latencyMs < 50 || block.latencyMs > 3000)) {
                    errors.push(blockPath + '.latencyMs: must be a number from 50 to 3000');
                }
                if (block.type === 'cost-calculator' && block.pricePerMillionReads !== undefined && (typeof block.pricePerMillionReads !== 'number' || block.pricePerMillionReads <= 0 || !block.priceHref)) {
                    errors.push(blockPath + '.pricePerMillionReads: must be a positive number and needs a `priceHref` to its source');
                }
                if (block.type === 'benchmark-live' && block.documents !== undefined && (typeof block.documents !== 'number' || block.documents < 100 || block.documents > 50000)) {
                    errors.push(blockPath + '.documents: must be a number from 100 to 50000');
                }
            });
        }
    });
}

/**
 * Checks that the changes only reference sections that exist.
 */
function checkChangeReferences(page: SemPageData, changes: SemPageChanges, path: string, errors: string[]) {
    const ids = new Set(page.sections.map(s => s.id));
    for (const [i, insert] of (changes.add ?? []).entries()) {
        for (const ref of [insert.after, insert.before]) {
            if (ref !== undefined && !ids.has(ref)) {
                errors.push(path + '.add[' + i + ']: unknown section id "' + ref + '"');
            }
        }
        if (insert.section && typeof insert.section.id === 'string') {
            if (ids.has(insert.section.id)) {
                errors.push(path + '.add[' + i + ']: section id "' + insert.section.id + '" exists already');
            }
            ids.add(insert.section.id);
        }
    }
    for (const id of Object.keys(changes.sections ?? {})) {
        if (!ids.has(id)) {
            errors.push(path + '.sections.' + id + ': unknown section id');
        }
    }
    for (const id of changes.order ?? []) {
        if (!ids.has(id)) {
            errors.push(path + '.order: unknown section id "' + id + '"');
        }
    }
}

function checkCodeTabLineLength(value: unknown, path: string, errors: string[]) {
    if (!value || typeof value !== 'object') {
        return;
    }
    const obj = value as { type?: unknown; tabs?: unknown; };
    if (obj.type === 'code-tabs' && Array.isArray(obj.tabs)) {
        obj.tabs.forEach((tab: { code?: unknown; }, i: number) => {
            if (typeof tab?.code === 'string' && findTooLongCodeLines(tab.code).length > 0) {
                errors.push(path + '.tabs.' + i + '.code: lines must not be longer than ' + SEM_CODE_TAB_MAX_LINE_LENGTH + ' characters');
            }
        });
    }
    for (const [key, child] of Object.entries(obj)) {
        checkCodeTabLineLength(child, path + '.' + key, errors);
    }
}

/**
 * Validates the page and every variation applied to it.
 */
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
    checkFinalCtaStyle(page.finalCtaStyle, 'finalCtaStyle', errors);
    checkMetaTitle(page.metaTitle, 'metaTitle', errors);
    for (const path of findPlaceholdersWithoutDefault(page)) {
        errors.push(path + ': {keyword} needs a default, for example {keyword|JavaScript}');
    }
    checkKeywords(page.keywords, 'keywords', errors);
    checkSections(page.sections, 'sections', errors);
    if (!Array.isArray(page.sections)) {
        return errors;
    }
    for (const [letter, variation] of Object.entries(page.variations ?? {})) {
        const path = 'variations.' + letter;
        if (!/^[a-z]$/.test(letter)) {
            errors.push(path + ': letter must be a-z');
        }
        if (!variation || typeof variation !== 'object') {
            errors.push(path + ': not an object');
            continue;
        }
        checkChangeReferences(page, variation, path, errors);
        checkFinalCtaStyle(variation.finalCtaStyle, path + '.finalCtaStyle', errors);
        checkMetaTitle(variation.metaTitle, path + '.metaTitle', errors);
        checkKeywords(variation.keywords, path + '.keywords', errors);
        checkSections(applySemChanges(page, variation).sections, path + ' (applied).sections', errors);
    }
    checkValues(page, 'page', errors);
    checkCodeTabLineLength(page, 'page', errors);
    return errors;
}

/**
 * Validates the changes of a remote page against its base page.
 */
export function validateSemChanges(base: SemPageData, changes: SemPageChanges, path = 'changes'): string[] {
    const errors: string[] = [];
    checkFinalCtaStyle(changes.finalCtaStyle, path + '.finalCtaStyle', errors);
    checkMetaTitle(changes.metaTitle, path + '.metaTitle', errors);
    checkChangeReferences(base, changes, path, errors);
    return errors;
}
