/**
 * Notifies Bing IndexNow about changed documentation pages.
 * Gathers the docs pages from docs-src/ that changed since the docs
 * were published the last time and submits their URLs to the IndexNow API
 * so that Bing re-indexes them. When the last published commit cannot be
 * determined, all pages are submitted.
 *
 * Run with --dry-run to print the URLs without submitting them.
 * Run with --since <sha> to submit the pages that changed since that commit.
 *
 * @link https://www.bing.com/indexnow/getstarted
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const INDEXNOW_KEY = 'bc55ad38ac6d4cdfa33c3f7f8667999b';
const SITE_HOST = 'rxdb.info';
const SITE_URL = 'https://' + SITE_HOST;
const KEY_LOCATION = SITE_URL + '/' + INDEXNOW_KEY + '.txt';
const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';

const DOCS_DIR = path.join(__dirname, '..', 'docs-src', 'docs');
const PAGES_DIR = path.join(__dirname, '..', 'docs-src', 'src', 'pages');

const REPO_ROOT = path.join(__dirname, '..');
const DRY_RUN = process.argv.includes('--dry-run');
const SINCE_INDEX = process.argv.indexOf('--since');
const SINCE_SHA = SINCE_INDEX === -1 ? undefined : process.argv[SINCE_INDEX + 1];

/**
 * Pages in these folders of docs-src/src/pages are not submitted.
 * The sem/ pages are landing pages for ads and must not be indexed.
 */
const EXCLUDED_PAGE_FOLDERS = ['sem'];

const MAX_RETRIES = 5;

/**
 * Recursively walks a directory and calls the callback for each file.
 */
function walk(dir, callback) {
    const list = fs.readdirSync(dir);
    for (const file of list) {
        const filePath = path.join(dir, file);
        const stat = fs.statSync(filePath);
        if (stat.isDirectory()) {
            walk(filePath, callback);
        } else {
            callback(filePath);
        }
    }
}

/**
 * Extracts the slug from markdown frontmatter.
 * Falls back to the filename without extension.
 */
function getSlugFromMarkdown(filePath) {
    const content = fs.readFileSync(filePath, 'utf-8');
    const frontMatch = content.match(/^---\s*([\s\S]*?)\s*---/);
    if (!frontMatch) {
        return path.basename(filePath, '.md');
    }
    const frontmatter = frontMatch[1];
    const slugMatch = frontmatter.match(/slug:\s*(.*)/);
    if (slugMatch) {
        let slug = slugMatch[1].trim();
        slug = slug.replace(/\.html$/, '');
        return slug;
    }
    return path.basename(filePath, '.md');
}

/**
 * Returns the URL of a markdown docs page.
 * The slug of a page is relative to the folder of its file,
 * so docs/articles/localstorage.md is served at /articles/localstorage.html
 */
function getUrlOfMarkdownFile(filePath) {
    const folder = path.relative(DOCS_DIR, path.dirname(filePath)).split(path.sep).join('/');
    const slug = getSlugFromMarkdown(filePath);
    return SITE_URL + '/' + (folder ? folder + '/' : '') + slug + '.html';
}

/**
 * Returns the URL of a .tsx page or undefined when the page must not be submitted.
 * Docusaurus serves pages/chat.tsx at /chat/ and pages/name.html.tsx at /name.html
 */
function getUrlOfTsxPage(filePath) {
    const relativePath = path.relative(PAGES_DIR, filePath).split(path.sep).join('/');
    if (EXCLUDED_PAGE_FOLDERS.some(folder => relativePath.startsWith(folder + '/'))) {
        return undefined;
    }
    const slug = relativePath
        .replace(/\.tsx$/, '')
        .replace(/\/index$/, '');
    if (slug === 'index') {
        return SITE_URL + '/';
    }
    if (slug.endsWith('.html')) {
        return SITE_URL + '/' + slug;
    }
    return SITE_URL + '/' + slug + '/';
}

/**
 * Returns the URL of a file in docs-src or undefined when the file is not a page.
 */
function getUrlOfFile(filePath) {
    if (filePath.startsWith(DOCS_DIR + path.sep) && filePath.endsWith('.md')) {
        return getUrlOfMarkdownFile(filePath);
    }
    if (filePath.startsWith(PAGES_DIR + path.sep) && filePath.endsWith('.tsx')) {
        return getUrlOfTsxPage(filePath);
    }
    return undefined;
}

/**
 * Gathers all documentation page URLs from docs-src.
 */
function gatherAllPageUrls() {
    const urls = new Set();
    urls.add(SITE_URL + '/');
    [DOCS_DIR, PAGES_DIR].forEach(dir => {
        if (fs.existsSync(dir)) {
            walk(dir, (filePath) => {
                const url = getUrlOfFile(filePath);
                if (url) {
                    urls.add(url);
                }
            });
        }
    });
    return Array.from(urls);
}

function git(args) {
    return execFileSync('git', args, { cwd: REPO_ROOT, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

/**
 * The publish workflow commits the built docs to the docs branch
 * with the message "docs: publish from <sha>".
 * Returns the sha of the newest of these commits that is not the current HEAD,
 * or undefined when it cannot be determined.
 */
function getLastPublishedSha() {
    let head;
    try {
        head = git(['rev-parse', 'HEAD']);
    } catch (err) {
        return undefined;
    }
    for (const ref of ['docs', 'origin/docs']) {
        let subjects;
        try {
            subjects = git(['log', '-n', '20', '--format=%s', ref]);
        } catch (err) {
            continue;
        }
        for (const subject of subjects.split('\n')) {
            const match = subject.match(/^docs: publish from ([0-9a-f]{40})$/);
            if (match && match[1] !== head) {
                return match[1];
            }
        }
    }
    return undefined;
}

/**
 * Gathers the URLs of the pages whose source file was added
 * or modified since the given commit.
 * Returns undefined when the changed files cannot be determined.
 */
function gatherChangedPageUrls(sinceSha) {
    let changedFiles;
    try {
        changedFiles = git([
            'diff',
            '--name-only',
            '--diff-filter=AMR',
            sinceSha,
            'HEAD',
            '--',
            'docs-src/docs',
            'docs-src/src/pages'
        ]);
    } catch (err) {
        return undefined;
    }
    const urls = new Set();
    changedFiles.split('\n').filter(Boolean).forEach(file => {
        const filePath = path.join(REPO_ROOT, file);
        if (!fs.existsSync(filePath)) {
            return;
        }
        const url = getUrlOfFile(filePath);
        if (url) {
            urls.add(url);
        }
    });
    return Array.from(urls);
}

/**
 * Gathers the page URLs to submit.
 */
function gatherPageUrls() {
    const lastPublishedSha = SINCE_SHA || getLastPublishedSha();
    if (lastPublishedSha) {
        const changedUrls = gatherChangedPageUrls(lastPublishedSha);
        if (changedUrls) {
            console.log('Submitting the pages that changed since ' + lastPublishedSha);
            return changedUrls;
        }
    }
    console.log('Could not determine the last published commit, submitting all pages');
    return gatherAllPageUrls();
}

/**
 * Sleep for the given number of milliseconds.
 */
function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Submits URLs to the IndexNow API with retry logic.
 * Retries up to MAX_RETRIES times with exponential backoff.
 */
async function submitToIndexNow(urls) {
    const body = JSON.stringify({
        host: SITE_HOST,
        key: INDEXNOW_KEY,
        keyLocation: KEY_LOCATION,
        urlList: urls
    });

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        try {
            console.log('IndexNow submission attempt ' + attempt + '/' + MAX_RETRIES + '...');
            const response = await fetch(INDEXNOW_ENDPOINT, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json; charset=utf-8'
                },
                body
            });

            if (response.ok || response.status === 200 || response.status === 202) {
                console.log('IndexNow submission successful (HTTP ' + response.status + ')');
                return;
            }

            console.error('IndexNow returned HTTP ' + response.status + ': ' + response.statusText);
            const responseText = await response.text().catch(() => '');
            if (responseText) {
                console.error('Response body: ' + responseText);
            }
        } catch (err) {
            console.error('IndexNow request failed: ' + err.message);
        }

        if (attempt < MAX_RETRIES) {
            const waitSeconds = Math.pow(2, attempt);
            console.log('Retrying in ' + waitSeconds + ' seconds...');
            await sleep(waitSeconds * 1000);
        }
    }

    throw new Error('IndexNow submission failed after ' + MAX_RETRIES + ' attempts');
}

async function main() {
    console.log('Gathering documentation page URLs...');
    const urls = gatherPageUrls();
    console.log('Found ' + urls.length + ' pages to submit:\n');
    for (const url of urls) {
        console.log('  ' + url);
    }
    console.log('');

    if (urls.length === 0) {
        console.log('No page changed, nothing to submit.');
        return;
    }
    if (DRY_RUN) {
        console.log('Dry run, nothing was submitted.');
        return;
    }

    await submitToIndexNow(urls);
    console.log('Done. Bing IndexNow has been notified about ' + urls.length + ' pages.');
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
