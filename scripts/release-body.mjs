/**
 * Writes the release-body.md file that the release workflows
 * use as body of the GitHub release.
 *
 * Run it with a version to read the changes of that version from the CHANGELOG.md:
 * node ./scripts/release-body.mjs 17.7.0
 */
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const rootPath = path.join(path.dirname(__filename), '../');

/**
 * GitHub rejects a release body with more than 125000 characters,
 * so a long changelog is cut and the release links to the full one.
 */
const MAX_CHANGELOG_LENGTH = 100000;

export async function writeReleaseBody(version, changelogRows) {
    const releaseChangelogRows = [];
    let changelogLength = 0;
    for (const row of changelogRows) {
        changelogLength += row.length + 1;
        if (changelogLength > MAX_CHANGELOG_LENGTH) {
            releaseChangelogRows.push(
                '',
                `This release has more changes than fit here. See all changes [in the changelog](https://github.com/pubkey/rxdb/blob/${version}/CHANGELOG.md).`
            );
            break;
        }
        releaseChangelogRows.push(row);
    }

    const releaseBodyRows = [
        // add this line for a backlink and to have a big image appear in peoples github newsfeed.
        `<p align="center">
            <a href="https://rxdb.info/">
                <img src="https://rxdb.info/files/logo/rxdb_javascript_database.svg" width="380px" alt="JavaScript Database" />
            </a>
        </p>`,
        '',
        ...releaseChangelogRows,
        '',
        '',
        '**NOTICE:** An overview about all releases can be found [at the changelog](https://github.com/pubkey/rxdb/blob/master/CHANGELOG.md)',
        '### Join RxDB:',
        '- 💬 [Join the RxDB Chat](https://rxdb.info/chat)',
        '- ⭐ [Star the RxDB Repo](https://github.com/pubkey/rxdb)',
        '- 📰 [Subscribe to the newsletter](https://rxdb.info/newsletter)',
        '- 🐦 [Follow at Twitter](https://twitter.com/intent/user?screen_name=rxdbjs)',
        '- 🔗 [Follow at LinkedIn](https://www.linkedin.com/company/rxdb)'
    ];

    await fs.promises.writeFile(
        path.join(rootPath, 'release-body.md'),
        releaseBodyRows.join('\n'),
        'utf-8'
    );
}

/**
 * Returns the rows below the "### <version> (<date>)" heading of the CHANGELOG.md
 * up to the heading of the previous version.
 */
export async function getChangelogRowsOfVersion(version) {
    const changelogContent = await fs.promises.readFile(
        path.join(rootPath, 'CHANGELOG.md'),
        'utf-8'
    );
    const rows = changelogContent.split('\n');
    const startIndex = rows.findIndex(row => row.startsWith(`### ${version} `));
    if (startIndex === -1) {
        throw new Error(`version ${version} not found in CHANGELOG.md`);
    }
    const versionRows = [];
    for (const row of rows.slice(startIndex + 1)) {
        if (/^### \d+\.\d+/.test(row) || row.startsWith('<!-- ')) {
            break;
        }
        versionRows.push(row);
    }
    return versionRows;
}

if (process.argv[1] === __filename) {
    const version = process.argv[2];
    if (!version) {
        throw new Error('version argument is missing');
    }
    await writeReleaseBody(version, await getChangelogRowsOfVersion(version));
}
