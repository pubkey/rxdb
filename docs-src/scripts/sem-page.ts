/**
 * Command line tool for data-driven SEM pages, made for coding agents
 * that create, change and a/b test landingpages.
 *
 * Run from docs-src/:
 *   npm run sem -- templates
 *       Lists the templates with their section ids and types.
 *   npm run sem -- show <template>
 *       Prints a template as JSON, as a starting point for a new page.
 *   npm run sem -- validate <file.json>
 *       Validates a page or remote page and prints the resolved outline
 *       of every variation. Exits with code 1 on errors.
 *   npm run sem -- resolve <file.json> [letter]
 *       Prints the final page JSON for one variation.
 *   npm run sem -- url <file.json> [letter] [port]
 *       Prints a localhost URL that renders the file on the docs dev
 *       server (npm run start), for screenshots and manual checks.
 *
 * The file can be a full SemPageData or a SemRemotePage
 * ({ template, page, add, sections, order, variations }).
 * The format is described in src/components/sem/README.md and typed in
 * src/components/sem/sem-page-types.ts.
 */
import { readFileSync } from 'node:fs';
import { SEM_PAGE_TEMPLATES } from '../src/components/sem/pages';
import { resolveSemRemotePage, SemRemotePage } from '../src/components/sem/sem-remote';
import { validateSemChanges, validateSemPageData } from '../src/components/sem/sem-page-validate';
import { applySemVariation } from '../src/components/sem/sem-page-changes';
import type { SemPageData } from '../src/components/sem/sem-page-types';

function readRemote(file: string): SemRemotePage {
    const json = JSON.parse(readFileSync(file, 'utf-8'));
    const isFullPage = Array.isArray(json.sections) && typeof json.metaTitle === 'string' && !json.template && !json.page;
    return isFullPage ? { page: json, variations: json.variations } : json;
}

function outline(page: SemPageData): string {
    return page.sections
        .filter(s => !s.hidden)
        .map(s => s.id + ':' + s.type + (s.type === 'final-cta' ? '(' + (s.style ?? page.finalCtaStyle ?? 'dark') + ')' : ''))
        .join(', ');
}

function validate(file: string): number {
    const remote = readRemote(file);
    const errors: string[] = [];
    if (remote.template && !SEM_PAGE_TEMPLATES[remote.template]) {
        errors.push('template: unknown "' + remote.template + '", use one of ' + Object.keys(SEM_PAGE_TEMPLATES).join(', '));
    } else {
        const base = { ...(remote.template ? SEM_PAGE_TEMPLATES[remote.template] : {}), ...(remote.page ?? {}) } as SemPageData;
        if (Array.isArray(base.sections)) {
            errors.push(...validateSemChanges(base, remote));
        }
        const page = resolveSemRemotePage(remote, 'cli-check');
        if (page) {
            errors.push(...validateSemPageData(page));
        } else if (errors.length === 0) {
            errors.push('page could not be resolved, a page without template needs page.sections');
        }
        if (errors.length === 0 && page) {
            const letters = Object.keys(page.variations ?? {});
            console.log('OK ' + file);
            if (letters.length === 0) {
                console.log('  ' + outline(page));
            }
            for (const letter of letters) {
                console.log('  ' + letter + ': ' + outline(applySemVariation(page, letter)));
            }
            return 0;
        }
    }
    console.error('INVALID ' + file);
    for (const error of errors) {
        console.error('  ' + error);
    }
    return 1;
}

function main(): number {
    const [command, arg, letter] = process.argv.slice(2);
    switch (command) {
        case 'templates':
            for (const [key, page] of Object.entries(SEM_PAGE_TEMPLATES)) {
                console.log(key + '\n  ' + outline(page));
            }
            return 0;
        case 'show': {
            const page = SEM_PAGE_TEMPLATES[arg];
            if (!page) {
                console.error('unknown template, use one of ' + Object.keys(SEM_PAGE_TEMPLATES).join(', '));
                return 1;
            }
            console.log(JSON.stringify(page, null, 4));
            return 0;
        }
        case 'validate':
            if (!arg) {
                console.error('usage: validate <file.json>');
                return 1;
            }
            return validate(arg);
        case 'resolve': {
            const page = arg ? resolveSemRemotePage(readRemote(arg), 'cli-check') : undefined;
            if (!page) {
                console.error('could not resolve, run validate for details');
                return 1;
            }
            console.log(JSON.stringify(applySemVariation(page, letter), null, 4));
            return 0;
        }
        case 'url': {
            if (!arg) {
                console.error('usage: url <file.json> [letter] [port]');
                return 1;
            }
            const port = process.argv[5] ?? '3000';
            const json = JSON.stringify(readRemote(arg));
            const encoded = Buffer.from(json, 'utf-8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
            console.log('http://localhost:' + port + '/sem/t/?preview=' + encoded + (letter ? '&variation=' + letter : ''));
            return 0;
        }
        default:
            console.error('commands: templates | show <template> | validate <file.json> | resolve <file.json> [letter] | url <file.json> [letter] [port]');
            return 1;
    }
}

process.exit(main());
