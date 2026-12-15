#!/usr/bin/env node
/**
 * Runs the checks that the WebDAV replication plugin depends on
 * against one WebDAV server and prints the results as JSON.
 *
 * Usage:
 *   node survey.mjs <name> <baseUrl> [user] [password]
 * Example:
 *   node survey.mjs apache http://localhost:8081
 *   node survey.mjs nextcloud http://localhost:8082/remote.php/dav/files/admin admin secret
 */
import { randomBytes } from 'node:crypto';

const [name, baseUrlRaw, user, password] = process.argv.slice(2);
if (!name || !baseUrlRaw) {
    console.error('usage: node survey.mjs <name> <baseUrl> [user] [password]');
    process.exit(1);
}
const baseUrl = baseUrlRaw.replace(/\/$/, '');
const authHeaders = user
    ? { Authorization: 'Basic ' + Buffer.from(user + ':' + password).toString('base64') }
    : {};
const folder = baseUrl + '/rxdb-survey-' + randomBytes(4).toString('hex');
const results = { name, baseUrl };

const PROPFIND_BODY = '<?xml version="1.0"?>' +
    '<d:propfind xmlns:d="DAV:"><d:prop>' +
    '<d:getetag/><d:getlastmodified/><d:resourcetype/>' +
    '</d:prop></d:propfind>';

async function req(method, url, options = {}) {
    const res = await fetch(url, {
        method,
        headers: Object.assign({}, authHeaders, options.headers),
        body: options.body
    });
    const body = options.binary
        ? Buffer.from(await res.arrayBuffer())
        : await res.text();
    return {
        status: res.status,
        etag: res.headers.get('etag'),
        lastModified: res.headers.get('last-modified'),
        date: res.headers.get('date'),
        contentType: res.headers.get('content-type'),
        headers: res.headers,
        body
    };
}
const ROUNDS = parseInt(process.env.ROUNDS || '5', 10);
const wait = ms => new Promise(r => setTimeout(r, ms));
const isWeak = etag => !!etag && etag.startsWith('W/');

async function check(key, fn) {
    try {
        results[key] = await fn();
    } catch (err) {
        results[key] = 'ERROR: ' + err.message;
    }
}

/**
 * Wait until the wall clock is at the start of a second,
 * so that the following requests happen inside the same second.
 */
async function waitForStartOfSecond() {
    await wait(1000 - (Date.now() % 1000) + 20);
}

await check('options', async () => {
    const res = await req('OPTIONS', baseUrl + '/');
    return {
        status: res.status,
        dav: res.headers.get('dav'),
        allow: res.headers.get('allow')
    };
});

await check('mkcol', async () => {
    const first = await req('MKCOL', folder);
    const second = await req('MKCOL', folder);
    const nested = await req('MKCOL', folder + '/a/b/c');
    return { first: first.status, again: second.status, nestedWithoutParent: nested.status };
});

/**
 * Create-if-not-exists: PUT with If-None-Match: *
 */
await check('createIfNotExists', async () => {
    const url = folder + '/create.json';
    const first = await req('PUT', url, { body: '{"a":1}', headers: { 'If-None-Match': '*' } });
    const second = await req('PUT', url, { body: '{"a":2}', headers: { 'If-None-Match': '*' } });
    const content = await req('GET', url);
    return {
        first: first.status,
        again: second.status,
        contentKept: content.body === '{"a":1}',
        etagInPutResponse: first.etag,
        lastModifiedInPutResponse: first.lastModified
    };
});

/**
 * Update-if-unchanged: PUT with If-Match
 * directly after a write (same second) and after a pause.
 */
await check('ifMatch', async () => {
    const url = folder + '/ifmatch.json';
    await waitForStartOfSecond();
    await req('PUT', url, { body: '{"v":1}' });
    const head1 = await req('HEAD', url);
    const direct = await req('PUT', url, { body: '{"v":2}', headers: { 'If-Match': head1.etag } });
    const stale = await req('PUT', url, { body: '{"v":3}', headers: { 'If-Match': head1.etag } });
    const afterStale = await req('GET', url);

    await wait(2100);
    const head2 = await req('HEAD', url);
    const afterPause = await req('PUT', url, { body: '{"v":4}', headers: { 'If-Match': head2.etag } });
    const bogus = await req('PUT', url, { body: '{"v":5}', headers: { 'If-Match': '"does-not-exist"' } });
    return {
        etagDirectlyAfterWrite: head1.etag,
        weakDirectlyAfterWrite: isWeak(head1.etag),
        writeWithFreshEtagSameSecond: direct.status,
        writeWithStaleEtag: stale.status,
        staleWriteRejected: afterStale.body === '{"v":2}',
        etagAfterPause: head2.etag,
        weakAfterPause: isWeak(head2.etag),
        writeWithEtagAfterPause: afterPause.status,
        writeWithBogusEtag: bogus.status
    };
});

/**
 * Does the ETag change on every write, even when
 * size and second are the same? The polling relies on this.
 */
await check('etagChanges', async () => {
    const url = folder + '/etag.json';
    await waitForStartOfSecond();
    await req('PUT', url, { body: 'aaaa' });
    const e1 = (await req('HEAD', url)).etag;
    await req('PUT', url, { body: 'bbbb' });
    const e2 = (await req('HEAD', url)).etag;
    await req('PUT', url, { body: 'aaaa' });
    const e3 = (await req('HEAD', url)).etag;
    await req('PUT', url, { body: '' });
    const e4 = (await req('HEAD', url)).etag;
    await req('PUT', url, { body: 'cccc' });
    await req('PUT', url, { body: '' });
    const e5 = (await req('HEAD', url)).etag;
    return {
        e1, e2, e3, e4, e5,
        sameSizeSameSecondChanges: e1 !== e2,
        sameContentAgainChanges: e1 !== e3,
        emptyAgainChanges: e4 !== e5
    };
});

await check('emptyFile', async () => {
    const url = folder + '/empty.json';
    const put = await req('PUT', url, { body: '' });
    const get = await req('GET', url);
    return { put: put.status, get: get.status, length: get.body.length };
});

await check('conditionalGet', async () => {
    const url = folder + '/condget.json';
    await req('PUT', url, { body: '{"x":1}' });
    await wait(1100);
    const head = await req('HEAD', url);
    const notModified = await req('GET', url, { headers: { 'If-None-Match': head.etag } });
    await req('PUT', url, { body: '{"x":2}' });
    const modified = await req('GET', url, { headers: { 'If-None-Match': head.etag } });
    return { unchanged: notModified.status, changed: modified.status };
});

/**
 * The lock of the plugin: many clients try the same
 * conditional write at the same time, exactly one may win.
 */
await check('raceCreate', async () => {
    const rounds = [];
    for (let round = 0; round < ROUNDS; round++) {
        const url = folder + '/race-create-' + round + '.json';
        const all = await Promise.all(
            new Array(10).fill(0).map((_, i) => req('PUT', url, {
                body: '{"client":' + i + '}',
                headers: { 'If-None-Match': '*' }
            }))
        );
        rounds.push(all.filter(r => r.status >= 200 && r.status < 300).length);
    }
    return { winnersPerRound: rounds, ok: rounds.every(w => w === 1) };
});
await check('raceIfMatch', async () => {
    const rounds = [];
    for (let round = 0; round < ROUNDS; round++) {
        const url = folder + '/race-match-' + round + '.json';
        await req('PUT', url, { body: '' });
        await wait(1100);
        const etag = (await req('HEAD', url)).etag;
        const all = await Promise.all(
            new Array(10).fill(0).map((_, i) => req('PUT', url, {
                body: '{"client":' + i + '}',
                headers: { 'If-Match': etag }
            }))
        );
        rounds.push(all.filter(r => r.status >= 200 && r.status < 300).length);
    }
    return { winnersPerRound: rounds, ok: rounds.every(w => w === 1) };
});

/**
 * Alternative lock primitives: MKCOL (mkdir), MOVE without overwrite, LOCK.
 */
await check('raceMkcol', async () => {
    const rounds = [];
    for (let round = 0; round < ROUNDS; round++) {
        const url = folder + '/race-mkcol-' + round;
        const all = await Promise.all(
            new Array(10).fill(0).map(() => req('MKCOL', url))
        );
        rounds.push(all.filter(r => r.status >= 200 && r.status < 300).length);
    }
    return { winnersPerRound: rounds, ok: rounds.every(w => w === 1) };
});
await check('raceMove', async () => {
    const rounds = [];
    let loserStatus;
    for (let round = 0; round < ROUNDS; round++) {
        const target = folder + '/race-move-target-' + round + '.json';
        const sources = [];
        for (let i = 0; i < 10; i++) {
            const source = folder + '/race-move-' + round + '-' + i + '.json';
            await req('PUT', source, { body: '{"client":' + i + '}' });
            sources.push(source);
        }
        const all = await Promise.all(
            sources.map(source => req('MOVE', source, {
                headers: { Destination: target, Overwrite: 'F' }
            }))
        );
        rounds.push(all.filter(r => r.status >= 200 && r.status < 300).length);
        const loser = all.find(r => r.status >= 300);
        loserStatus = loser ? loser.status : loserStatus;
    }
    return { winnersPerRound: rounds, loserStatus, ok: rounds.every(w => w === 1) };
});
await check('raceLock', async () => {
    const rounds = [];
    let loserStatus;
    let sample;
    const lockBody = '<?xml version="1.0"?><d:lockinfo xmlns:d="DAV:">' +
        '<d:lockscope><d:exclusive/></d:lockscope><d:locktype><d:write/></d:locktype>' +
        '<d:owner>rxdb-survey</d:owner></d:lockinfo>';
    for (let round = 0; round < ROUNDS; round++) {
        const url = folder + '/race-lock-' + round + '.json';
        await req('PUT', url, { body: '' });
        const all = await Promise.all(
            new Array(10).fill(0).map(() => req('LOCK', url, {
                body: lockBody,
                headers: { Timeout: 'Second-60', Depth: '0', 'Content-Type': 'application/xml' }
            }))
        );
        const winners = all.filter(r => r.status >= 200 && r.status < 300);
        rounds.push(winners.length);
        const loser = all.find(r => r.status >= 300);
        loserStatus = loser ? loser.status : loserStatus;
        if (winners[0]) {
            const token = winners[0].headers.get('lock-token');
            sample = sample || {
                lockToken: token,
                timeout: (winners[0].body.match(/timeout>([^<]*)</) || [])[1]
            };
            const withoutToken = await req('PUT', url, { body: 'x' });
            const withToken = await req('PUT', url, {
                body: 'y',
                headers: { If: '(' + token + ')' }
            });
            const unlock = await req('UNLOCK', url, { headers: { 'Lock-Token': token } });
            sample.putWithoutToken = withoutToken.status;
            sample.putWithToken = withToken.status;
            sample.unlock = unlock.status;
        }
    }
    return { winnersPerRound: rounds, loserStatus, sample, ok: rounds.every(w => w === 1) };
});

/**
 * Lock without any atomic server feature:
 * each client writes its own uniquely named file into a folder,
 * then lists the folder. It holds the lock only when it sees
 * no other file. Otherwise it deletes its own file and retries later.
 * Needs only PUT, PROPFIND, DELETE and a listing that
 * contains every file whose PUT has finished.
 */
await check('raceLockFiles', async () => {
    const rounds = [];
    for (let round = 0; round < ROUNDS; round++) {
        const dir = folder + '/race-lockfiles-' + round;
        await req('MKCOL', dir);
        const all = await Promise.all(
            new Array(10).fill(0).map(async (_, i) => {
                const own = 'client-' + i + '-' + randomBytes(4).toString('hex') + '.json';
                await req('PUT', dir + '/' + own, { body: '{}' });
                const list = await req('PROPFIND', dir, {
                    body: PROPFIND_BODY,
                    headers: { Depth: '1', 'Content-Type': 'application/xml' }
                });
                const others = (list.body.match(/client-[^<"]*\.json/g) || [])
                    .filter(n => n !== own);
                const sawOwn = list.body.includes(own);
                if (others.length === 0 && sawOwn) {
                    return 'won';
                }
                await req('DELETE', dir + '/' + own);
                return sawOwn ? 'lost' : 'own-file-missing';
            })
        );
        rounds.push(all.filter(r => r === 'won').length);
        if (all.includes('own-file-missing')) {
            rounds.push('own-file-missing');
        }
    }
    return { winnersPerRound: rounds, ok: rounds.every(w => w === 0 || w === 1) };
});

/**
 * Sequential writes with the same size, as fast as possible.
 * Shows if ETag and Last-Modified can tell two writes apart.
 */
await check('fastRewrites', async () => {
    const url = folder + '/fast.json';
    const seen = [];
    for (let i = 0; i < 8; i++) {
        await req('PUT', url, { body: 'val' + i });
        const head = await req('HEAD', url);
        seen.push({ etag: head.etag, lastModified: head.lastModified });
    }
    let sameEtagAsPrevious = 0;
    let sameSecondAsPrevious = 0;
    for (let i = 1; i < seen.length; i++) {
        if (seen[i].lastModified === seen[i - 1].lastModified) {
            sameSecondAsPrevious++;
            if (seen[i].etag === seen[i - 1].etag) {
                sameEtagAsPrevious++;
            }
        }
    }
    return { writes: seen.length, sameSecondAsPrevious, sameEtagAsPrevious };
});

await check('caseSensitive', async () => {
    await req('PUT', folder + '/case.json', { body: '1' });
    const upper = await req('GET', folder + '/CASE.JSON');
    return { upperCaseStatus: upper.status, caseSensitive: upper.status === 404 };
});

await check('fileNames', async () => {
    const out = {};
    const names = {
        space: 'a b',
        slash: 'a/b',
        unicode: 'ü-日本',
        percent: '100%',
        reserved: 'a?b#c&d',
        long200: 'x'.repeat(200),
        long300: 'x'.repeat(300)
    };
    for (const [key, id] of Object.entries(names)) {
        const url = folder + '/' + encodeURIComponent(id) + '.json';
        const put = await req('PUT', url, { body: '"' + key + '"' });
        const get = await req('GET', url);
        out[key] = { put: put.status, readBack: get.body === '"' + key + '"' };
    }
    return out;
});

await check('propfind', async () => {
    const sub = folder + '/list';
    await req('MKCOL', sub);
    const ids = ['plain', 'a b', 'a/b', 'ü-日本'];
    for (const id of ids) {
        await req('PUT', sub + '/' + encodeURIComponent(id) + '.json', { body: '{}' });
    }
    for (let i = 0; i < 46; i++) {
        await req('PUT', sub + '/doc-' + i + '.json', { body: '{}' });
    }
    const res = await req('PROPFIND', sub, {
        body: PROPFIND_BODY,
        headers: { Depth: '1', 'Content-Type': 'application/xml' }
    });
    if (res.status !== 207) {
        return { status: res.status };
    }
    const responses = res.body.split(/<[a-zA-Z0-9]*:?response[ >]/).slice(1);
    const hrefs = responses.map(r => (r.match(/<[a-zA-Z0-9]*:?href>([^<]*)</) || [])[1]);
    const head = await req('HEAD', sub + '/plain.json');
    const plain = responses.find(r => r.includes('plain.json')) || '';
    const propfindEtag = (plain.match(/getetag>([^<]*)</) || [])[1];
    return {
        status: res.status,
        entries: responses.length,
        includesFolderItself: hrefs.some(h => h && h.replace(/\/$/, '').endsWith('/list')),
        bytesPerEntry: Math.round(res.body.length / responses.length),
        namespacePrefix: (res.body.match(/<([a-zA-Z0-9]*):?multistatus/) || [])[1],
        hrefSample: hrefs.filter(h => h && !h.includes('doc-')),
        hrefAbsoluteUrl: hrefs.some(h => h && h.startsWith('http')),
        allHaveEtag: responses.filter(r => /getetag>[^<]+</.test(r)).length,
        allHaveLastModified: responses.filter(r => /getlastmodified>[^<]+</.test(r)).length,
        lastModifiedSample: (plain.match(/getlastmodified>([^<]*)</) || [])[1],
        etagSample: propfindEtag,
        etagEqualsHeadEtag: propfindEtag && propfindEtag.replace(/&quot;/g, '"') === head.etag
    };
});

await check('binary', async () => {
    const url = folder + '/binary';
    const data = randomBytes(5 * 1024 * 1024);
    const put = await req('PUT', url, {
        body: data,
        headers: { 'Content-Type': 'image/png', 'If-None-Match': '*' }
    });
    const get = await req('GET', url, { binary: true });
    return {
        put: put.status,
        sameBytes: Buffer.compare(data, get.body) === 0,
        contentTypeOnGet: get.contentType
    };
});

await check('serverClock', async () => {
    const url = folder + '/clock.json';
    await req('PUT', url, { body: '1' });
    const head = await req('HEAD', url);
    return {
        date: head.date,
        lastModified: head.lastModified,
        diffSeconds: (Date.parse(head.date) - Date.parse(head.lastModified)) / 1000
    };
});

await check('cors', async () => {
    const res = await req('OPTIONS', folder + '/', {
        headers: {
            Origin: 'https://app.example.com',
            'Access-Control-Request-Method': 'PROPFIND',
            'Access-Control-Request-Headers': 'authorization,depth,if-match'
        }
    });
    return {
        status: res.status,
        allowOrigin: res.headers.get('access-control-allow-origin'),
        allowMethods: res.headers.get('access-control-allow-methods')
    };
});

await check('deleteFolder', async () => {
    const res = await req('DELETE', folder);
    const after = await req('GET', folder + '/create.json');
    return { status: res.status, goneAfterwards: after.status === 404 };
});

console.log(JSON.stringify(results, null, 2));
