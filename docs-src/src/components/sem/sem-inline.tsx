import React, { ReactNode } from 'react';

/**
 * Renders the inline markup of SemText fields as React nodes:
 * **bold**, `code` and [text](href). Everything else stays plain text.
 * No string is ever passed to dangerouslySetInnerHTML, so markup that comes
 * from the events worker can not inject HTML or scripts.
 */

const TOKEN_REGEX = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)/g;

/**
 * Only site-relative paths, in-page anchors and https URLs are allowed.
 * Protocol-relative URLs ("//evil.com") and "javascript:" are rejected.
 */
export function isSafeHref(href: unknown): href is string {
    if (typeof href !== 'string' || href.length === 0 || href.length > 500) {
        return false;
    }
    if (href.startsWith('#')) {
        return true;
    }
    if (href.startsWith('/') && !href.startsWith('//')) {
        return true;
    }
    return href.startsWith('https://');
}

export function semInline(text: string | undefined | null): ReactNode {
    if (!text) {
        return null;
    }
    const out: ReactNode[] = [];
    let last = 0;
    let key = 0;
    let match: RegExpExecArray | null;
    TOKEN_REGEX.lastIndex = 0;
    while ((match = TOKEN_REGEX.exec(text)) !== null) {
        if (match.index > last) {
            out.push(text.slice(last, match.index));
        }
        const [full, bold, code, linkText, href] = match;
        if (bold !== undefined) {
            out.push(<b key={key++}>{bold}</b>);
        } else if (code !== undefined) {
            out.push(<code key={key++}>{code}</code>);
        } else if (isSafeHref(href)) {
            const external = href.startsWith('https://');
            out.push(<a key={key++} href={href} {...(external ? { rel: 'noopener' } : {})}>{linkText}</a>);
        } else {
            out.push(linkText);
        }
        last = match.index + full.length;
    }
    if (last < text.length) {
        out.push(text.slice(last));
    }
    return <>{out}</>;
}
