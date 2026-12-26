import { newRxFetchError } from '../../rx-error.ts';
import { promiseWait } from '../utils/index.ts';
import { parsePropfindResponse } from './propfind-parser.ts';
import type {
    WebDAVFolderListing,
    WebDAVHeaders,
    WebDAVJsonFile,
    WebDAVOptionsWithDefaults
} from './webdav-types.ts';

export const WEBDAV_REQUEST_CONCURRENCY = 6;
export const DOCS_FOLDER_NAME = 'docs';
export const LOCKS_FOLDER_NAME = 'locks';
export const ATTACHMENTS_FOLDER_NAME = 'attachments';
export const SIGNALING_FOLDER_NAME = 'signaling';

const PROPFIND_BODY = '<?xml version="1.0"?>' +
    '<d:propfind xmlns:d="DAV:"><d:prop>' +
    '<d:getlastmodified/><d:resourcetype/>' +
    '</d:prop></d:propfind>';

/**
 * The name of a document file on the server is the encoded document id.
 * A slash in the id is stored as the three characters "%2F" because
 * WebDAV servers reject an encoded slash inside of a path segment.
 */
export function docFileName(docId: string): string {
    return encodeURIComponent(docId) + '.json';
}
export function docIdFromFileName(fileName: string): string {
    return decodeURIComponent(fileName.slice(0, -5));
}

function folderPathSegments(options: WebDAVOptionsWithDefaults): string[] {
    return options.folderPath.split('/').filter(segment => segment.length > 0);
}

/**
 * @param path names of the files or folders below the folderPath, as stored on the server.
 */
export function webdavUrl(
    options: WebDAVOptionsWithDefaults,
    path: string[]
): string {
    return options.url + '/' + folderPathSegments(options)
        .concat(path)
        .map(segment => encodeURIComponent(segment))
        .join('/');
}

export async function webdavRequest(
    options: WebDAVOptionsWithDefaults,
    method: string,
    url: string,
    headers?: WebDAVHeaders,
    body?: BodyInit
): Promise<Response> {
    const authHeaders = typeof options.headers === 'function' ? await options.headers() : options.headers;
    const fetchFn = options.fetch ? options.fetch : fetch;
    return fetchFn(url, {
        method,
        headers: Object.assign({}, authHeaders, headers),
        body,
        cache: 'no-store'
    });
}

function headerTime(response: Response, headerName: string): number {
    const value = response.headers.get(headerName);
    const time = value ? Date.parse(value) : 0;
    return isNaN(time) ? 0 : time;
}

/**
 * Runs the function on all items but never
 * more than WEBDAV_REQUEST_CONCURRENCY at the same time.
 */
export async function runWithConcurrency<T, R>(
    items: T[],
    fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
    const results: R[] = new Array(items.length);
    let nextIndex = 0;
    async function worker() {
        while (nextIndex < items.length) {
            const index = nextIndex++;
            results[index] = await fn(items[index], index);
        }
    }
    const workers: Promise<void>[] = [];
    for (let i = 0; i < Math.min(WEBDAV_REQUEST_CONCURRENCY, items.length); i++) {
        workers.push(worker());
    }
    await Promise.all(workers);
    return results;
}

const MAX_MKCOL_ATTEMPTS = 5;

/**
 * Creates the folder with one MKCOL per path segment
 * because servers answer with 409 when the parent is missing.
 * With an empty path, the folderPath itself is created.
 */
export async function ensureFolderExists(
    options: WebDAVOptionsWithDefaults,
    path: string[]
): Promise<void> {
    const segments = folderPathSegments(options).concat(path);
    for (let depth = 1; depth <= segments.length; depth++) {
        const url = options.url + '/' + segments
            .slice(0, depth)
            .map(segment => encodeURIComponent(segment))
            .join('/');
        let attempts = 0;
        while (true) {
            attempts++;
            const response = await webdavRequest(options, 'MKCOL', url);
            /**
             * 405 is returned when the folder already exists.
             * When two clients create the same folder at the same time,
             * servers answer the slower one with other error codes,
             * so the request only failed when the folder does not exist afterwards.
             */
            if (response.ok || response.status === 405) {
                break;
            }
            const check = await webdavRequest(options, 'PROPFIND', url, { Depth: '0' });
            if (check.status === 207) {
                break;
            }
            /**
             * Nextcloud answers with 423 while the MKCOL of another client
             * is still running, so the folder does not exist yet.
             */
            if (response.status !== 423 || attempts >= MAX_MKCOL_ATTEMPTS) {
                throw await newRxFetchError(response);
            }
            await promiseWait(100 * attempts);
        }
    }
}

export async function listFolder(
    options: WebDAVOptionsWithDefaults,
    path: string[]
): Promise<WebDAVFolderListing> {
    const url = webdavUrl(options, path);
    const response = await webdavRequest(
        options,
        'PROPFIND',
        url,
        {
            Depth: '1',
            'Content-Type': 'application/xml'
        },
        PROPFIND_BODY
    );
    if (response.status !== 207) {
        throw await newRxFetchError(response);
    }
    const xml = await response.text();
    const folderUrlPath = normalizeUrlPath(new URL(url).pathname);
    const entries = parsePropfindResponse(xml)
        .map(entry => {
            const entryPath = normalizeUrlPath(new URL(entry.href, url).pathname);
            return {
                entryPath,
                name: decodeURIComponent(entryPath.slice(entryPath.lastIndexOf('/') + 1)),
                lastModified: entry.lastModified,
                isFolder: entry.isFolder
            };
        })
        .filter(entry => entry.entryPath !== folderUrlPath)
        .map(entry => ({
            name: entry.name,
            lastModified: entry.lastModified,
            isFolder: entry.isFolder
        }));
    return {
        entries,
        serverTime: headerTime(response, 'date')
    };
}

/**
 * Servers differ in the letter case of the percent-encoding
 * and in the trailing slash of folders.
 */
function normalizeUrlPath(pathname: string): string {
    const withoutTrailingSlash = pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
    return withoutTrailingSlash
        .split('/')
        .map(segment => encodeURIComponent(decodeURIComponent(segment)))
        .join('/');
}

/**
 * @returns undefined when the file does not exist
 */
export async function readJsonFile<T>(
    options: WebDAVOptionsWithDefaults,
    path: string[]
): Promise<WebDAVJsonFile<T> | undefined> {
    const response = await webdavRequest(options, 'GET', webdavUrl(options, path));
    if (response.status === 404) {
        return undefined;
    }
    if (!response.ok) {
        throw await newRxFetchError(response);
    }
    const text = await response.text();
    return {
        content: text.trim().length === 0 ? undefined : JSON.parse(text),
        lastModified: headerTime(response, 'last-modified'),
        serverTime: headerTime(response, 'date')
    };
}

/**
 * @param content when undefined, an empty file is written
 */
export async function writeJsonFile(
    options: WebDAVOptionsWithDefaults,
    path: string[],
    content: any
): Promise<void> {
    const response = await webdavRequest(
        options,
        'PUT',
        webdavUrl(options, path),
        { 'Content-Type': 'application/json' },
        typeof content === 'undefined' ? '' : JSON.stringify(content)
    );
    if (!response.ok) {
        throw await newRxFetchError(response);
    }
}

/**
 * @returns false when the file or folder did not exist
 */
export async function deletePath(
    options: WebDAVOptionsWithDefaults,
    path: string[]
): Promise<boolean> {
    const response = await webdavRequest(options, 'DELETE', webdavUrl(options, path));
    if (response.status === 404) {
        return false;
    }
    if (!response.ok) {
        throw await newRxFetchError(response);
    }
    return true;
}

export async function writeBinaryFile(
    options: WebDAVOptionsWithDefaults,
    path: string[],
    data: Blob,
    type: string
): Promise<void> {
    const response = await webdavRequest(
        options,
        'PUT',
        webdavUrl(options, path),
        { 'Content-Type': type ? type : 'application/octet-stream' },
        data
    );
    if (!response.ok) {
        throw await newRxFetchError(response);
    }
}

/**
 * @returns undefined when the file does not exist
 */
export async function readBinaryFile(
    options: WebDAVOptionsWithDefaults,
    path: string[],
    type: string
): Promise<Blob | undefined> {
    const response = await webdavRequest(options, 'GET', webdavUrl(options, path));
    if (response.status === 404) {
        return undefined;
    }
    if (!response.ok) {
        throw await newRxFetchError(response);
    }
    const buffer = await response.arrayBuffer();
    return new Blob([buffer], { type });
}
