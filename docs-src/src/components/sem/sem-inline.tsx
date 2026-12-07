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

/**
 * Paths on rxdb.info that only redirect to another site,
 * for example /code/ to GitHub.
 */
const REDIRECT_PATHS = ['/code', '/chat', '/meeting', '/meeting-paid', '/meeting-paid-starter', '/newsletter', '/survey'];

/**
 * True for links that leave rxdb.info. They open in a new tab, so the
 * landingpage stays open for the visitor.
 */
export function isOutboundHref(href: string | undefined): boolean {
    if (!href) {
        return false;
    }
    if (href.startsWith('https://') || href.startsWith('http://')) {
        return true;
    }
    const path = href.split(/[?#]/)[0].replace(/\/$/, '');
    return REDIRECT_PATHS.includes(path);
}

/**
 * Link attributes for every link that is not the primary call-to-action.
 * They open in a new tab so the landingpage stays open,
 * only anchors on the same page do not.
 */
export function linkProps(href: string | undefined): { target?: '_blank'; rel?: string; } {
    return href && !href.startsWith('#') ? { target: '_blank', rel: 'noopener' } : {};
}

/**
 * Link attributes for primary buttons. They open in the same tab,
 * unless they leave rxdb.info.
 */
export function primaryLinkProps(href: string | undefined): { target?: '_blank'; rel?: string; } {
    return isOutboundHref(href) ? { target: '_blank', rel: 'noopener' } : {};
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
            out.push(<a key={key++} href={href} {...linkProps(href)}>{linkText}</a>);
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
