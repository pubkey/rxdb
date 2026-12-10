const fs = require('fs');
const path = require('path');

/**
 * Checks the markdown files of the documentation:
 * - The frontmatter title must fit into the <title> tag limit of
 *   search engines. Docusaurus appends ' | RxDB' (7 characters),
 *   so with a limit of 70 the title can have at most 63 characters.
 * - A page must not have more than one h1 heading.
 */
const TITLE_SUFFIX = ' | RxDB';
const MAX_TITLE_TAG_LENGTH = 70;
const MAX_TITLE_LENGTH = MAX_TITLE_TAG_LENGTH - TITLE_SUFFIX.length;

const targetDir = path.join(__dirname, '../docs-src/docs');
let hasError = false;

function walkDir(dir) {
    if (!fs.existsSync(dir)) return;
    for (const file of fs.readdirSync(dir)) {
        const fullPath = path.join(dir, file);
        if (fs.statSync(fullPath).isDirectory()) {
            walkDir(fullPath);
        } else if (fullPath.endsWith('.md') || fullPath.endsWith('.mdx')) {
            checkFile(fullPath);
        }
    }
}

function stripQuotes(value) {
    const first = value.charAt(0);
    const last = value.charAt(value.length - 1);
    if (value.length > 1 && first === last && (first === '"' || first === '\'')) {
        return value.slice(1, -1);
    }
    return value;
}

function checkFile(filePath) {
    const lines = fs.readFileSync(filePath, 'utf-8').split('\n');
    let inFrontmatter = lines[0].trim() === '---';
    let inCodeBlock = false;
    const h1Lines = [];

    for (let i = inFrontmatter ? 1 : 0; i < lines.length; i++) {
        const line = lines[i];
        if (inFrontmatter) {
            if (line.trim() === '---') {
                inFrontmatter = false;
            } else if (line.startsWith('title:')) {
                const title = stripQuotes(line.slice('title:'.length).trim());
                if (title.length > MAX_TITLE_LENGTH) {
                    console.error(`Error: Title too long in ${filePath}:${i + 1}`);
                    console.error(`> ${title}`);
                    console.error(
                        `> ${title.length} characters, the maximum is ${MAX_TITLE_LENGTH}`
                    );
                    console.error('-'.repeat(100));
                    hasError = true;
                }
            }
            continue;
        }
        if (line.trim().startsWith('```')) {
            inCodeBlock = !inCodeBlock;
            continue;
        }
        if (!inCodeBlock && line.startsWith('# ')) {
            h1Lines.push(i + 1);
        }
    }

    if (h1Lines.length > 1) {
        console.error(`Error: More than one h1 heading in ${filePath}`);
        console.error(`> lines ${h1Lines.join(', ')}`);
        console.error('-'.repeat(100));
        hasError = true;
    }
}

console.log('Checking documentation titles and h1 headings...');
walkDir(targetDir);

if (hasError) {
    console.error(
        `\nA title can have at most ${MAX_TITLE_LENGTH} characters ` +
        `(${MAX_TITLE_TAG_LENGTH} with the '${TITLE_SUFFIX}' suffix) ` +
        'and a page can have only one h1 heading.'
    );
    process.exit(1);
} else {
    console.log('Success: All titles fit and each page has at most one h1.');
    process.exit(0);
}
