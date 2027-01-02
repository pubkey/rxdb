export type PropfindResponseEntry = {
    href: string;
    lastModified: number;
    isFolder: boolean;
};

const NS = '(?:[a-zA-Z0-9_-]+:)?';
const RESPONSE_REGEX = new RegExp(
    '<' + NS + 'response[\\s>][\\s\\S]*?</' + NS + 'response>',
    'g'
);

function tagContent(xml: string, tag: string): string | undefined {
    const match = xml.match(new RegExp(
        '<' + NS + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + NS + tag + '>'
    ));
    return match ? match[1] : undefined;
}

function decodeXmlEntities(str: string): string {
    return str
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, '\'')
        .replace(/&amp;/g, '&');
}

/**
 * Parses the 207 Multi-Status body of a PROPFIND request.
 * Only reads href, getlastmodified and resourcetype because
 * the namespace prefixes and all other parts differ between servers.
 */
export function parsePropfindResponse(xml: string): PropfindResponseEntry[] {
    const responses = xml.match(RESPONSE_REGEX) || [];
    const ret: PropfindResponseEntry[] = [];
    responses.forEach(response => {
        const href = tagContent(response, 'href');
        if (!href) {
            return;
        }
        const lastModifiedString = tagContent(response, 'getlastmodified');
        const lastModified = lastModifiedString ? Date.parse(lastModifiedString.trim()) : 0;
        const resourceType = tagContent(response, 'resourcetype');
        ret.push({
            href: decodeXmlEntities(href.trim()),
            lastModified: isNaN(lastModified) ? 0 : lastModified,
            isFolder: !!resourceType && new RegExp('<' + NS + 'collection[\\s/>]').test(resourceType)
        });
    });
    return ret;
}
