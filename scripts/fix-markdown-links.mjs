/**
 * docusaurus-plugin-llms writes a markdown version of each docs page
 * to the build folder, for example quickstart.html.md, and keeps the
 * relative links of the source files like [RxStorage](./rx-storage.md).
 * On the website the file of that page is rx-storage.html.md, so the
 * link as written ends in a 404.
 *
 * This script runs after the docusaurus build. In each *.html.md file
 * it rewrites relative links that end in .md to the .html.md file
 * when that file exists in the build folder.
 *
 * Usage: node ./scripts/fix-markdown-links.mjs [build-folder]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const buildDir = path.resolve(process.argv[2] || path.join(__dirname, '../docs-src/build'));

function listMarkdownFiles(dir) {
    const ret = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            ret.push(...listMarkdownFiles(full));
        } else if (entry.name.endsWith('.html.md')) {
            ret.push(full);
        }
    }
    return ret;
}

const LINK_REGEX = /\]\((\.{1,2}\/[^)#\s]+?)\.md(#[^)\s]*)?\)/g;

let rewritten = 0;
const unresolved = [];
for (const file of listMarkdownFiles(buildDir)) {
    const dir = path.dirname(file);
    const content = fs.readFileSync(file, 'utf-8');
    const fixed = content.replace(LINK_REGEX, (match, linkPath, anchor) => {
        const target = path.normalize(path.join(dir, linkPath)) + '.html.md';
        if (!fs.existsSync(target)) {
            unresolved.push(path.relative(buildDir, file) + ' -> ' + linkPath + '.md');
            return match;
        }
        rewritten = rewritten + 1;
        return '](' + linkPath + '.html.md' + (anchor || '') + ')';
    });
    if (fixed !== content) {
        fs.writeFileSync(file, fixed);
    }
}

console.log('fix-markdown-links: rewrote ' + rewritten + ' links in ' + buildDir);
if (unresolved.length > 0) {
    console.log('fix-markdown-links: ' + unresolved.length + ' links have no markdown page and stay as they are:');
    unresolved.forEach(line => console.log('  ' + line));
}
