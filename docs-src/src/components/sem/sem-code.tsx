import React, { ReactNode, useState } from 'react';
import { triggerTrackingEvent } from '../trigger-event';
import { Tabs } from '../tabs';

/**
 * Small code window for the SEM templates. Shiki highlighting only runs
 * for MDX at build time, so this does a minimal regex-based highlighting
 * of TypeScript with the same color tokens as the docs code blocks.
 */

const KEYWORDS = new Set([
    'import', 'from', 'const', 'let', 'await', 'async', 'export', 'return',
    'new', 'function', 'true', 'false', 'type', 'if', 'else'
]);

const TOKEN_REGEX = /(\/\/[^\n]*)|('[^'\n]*'|"[^"\n]*"|`[^`]*`)|(\b\d+(?:\.\d+)?\b)|(\b[A-Za-z_$][\w$]*\b)(?=\s*\()|(\b[A-Za-z_$][\w$]*\b)/g;

export function highlightCode(code: string): ReactNode[] {
    const out: ReactNode[] = [];
    let last = 0;
    let match: RegExpExecArray | null;
    let key = 0;
    TOKEN_REGEX.lastIndex = 0;
    while ((match = TOKEN_REGEX.exec(code)) !== null) {
        if (match.index > last) {
            out.push(code.slice(last, match.index));
        }
        const [text, comment, str, num, fn, word] = match;
        let color: string | undefined;
        if (comment) {
            color = 'var(--shiki-token-comment)';
        } else if (str) {
            color = 'var(--shiki-token-string)';
        } else if (num) {
            color = 'var(--shiki-token-constant)';
        } else if (fn) {
            color = KEYWORDS.has(fn) ? 'var(--shiki-token-keyword)' : 'var(--shiki-token-function)';
        } else if (word && KEYWORDS.has(word)) {
            color = 'var(--shiki-token-keyword)';
        }
        out.push(color ? <span key={key++} style={{ color }}>{text}</span> : text);
        last = match.index + text.length;
    }
    if (last < code.length) {
        out.push(code.slice(last));
    }
    return out;
}

function CopyCodeButton(props: { code: string; style?: React.CSSProperties; }) {
    const [copied, setCopied] = useState(false);
    return <button type="button"
        className="rxui-code-copy"
        onClick={() => {
            navigator.clipboard?.writeText(props.code);
            setCopied(true);
            triggerTrackingEvent('sem_code_copy', 0.3);
            setTimeout(() => setCopied(false), 1500);
        }}
        style={{
            border: '2px solid #2c3550',
            background: 'var(--bg-color-code)',
            color: copied ? '#50FA7B' : '#9aa0b4',
            cursor: 'pointer',
            fontFamily: 'inherit',
            fontSize: 12,
            padding: '3px 0',
            width: 72,
            textAlign: 'center',
            flexShrink: 0,
            ...props.style,
        }}>{copied ? 'Copied' : 'Copy'}</button>;
}

/**
 * Code with tabs, rendered with the shared Tabs component. Every tab has
 * the height of the longest one, so switching tabs does not move the
 * content below.
 */
function SemCodeTabs(props: { tabs: { label: string; code: string; }[]; }) {
    const maxLines = Math.max(...props.tabs.map(tab => tab.code.split('\n').length));
    return <div className="rxui-code rxui-code-tabs" style={{
        width: '100%',
        boxShadow: '0 30px 80px rgba(0, 0, 0, 0.45)',
    }}>
        <Tabs
            small
            dark={false}
            onChange={key => triggerTrackingEvent('sem_code_tab_' + key.toLowerCase().replace(/\W+/g, '_'), 0.1)}
            items={props.tabs.map(tab => ({
                key: tab.label,
                label: tab.label,
                children: <div>
                    <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '10px 12px 0 12px' }}>
                        <CopyCodeButton code={tab.code} />
                    </div>
                    <pre style={{
                        margin: 0,
                        padding: '4px 20px 18px 20px',
                        height: 'calc(' + maxLines + ' * 1.6em + 38px)',
                        overflow: 'auto',
                        boxSizing: 'border-box',
                        background: 'transparent',
                        border: 'none',
                        fontSize: 14,
                        lineHeight: 1.6,
                        color: 'var(--shiki-foreground)',
                        whiteSpace: 'pre',
                    }}><code style={{ background: 'transparent', border: 'none', padding: 0, fontSize: 'inherit' }}>{highlightCode(tab.code)}</code></pre>
                </div>,
            }))}
        />
    </div>;
}

export function SemCode(props: {
    code: string;
    title?: ReactNode;
    compact?: boolean;
    tabs?: { label: string; code: string; }[];
    style?: React.CSSProperties;
}) {
    if (props.tabs) {
        return <SemCodeTabs tabs={props.tabs} />;
    }
    return <SemCodeSingle code={props.code} title={props.title} compact={props.compact} style={props.style} />;
}

/**
 * Splits a line after '.', '(' and ',' outside of strings and joins the
 * parts with <wbr>, so a long call chain wraps where a developer would
 * break it instead of inside a name.
 */
function withBreakPoints(line: string): ReactNode[] {
    const parts: string[] = [];
    let quote: string | undefined;
    let start = 0;
    for (let i = 0; i < line.length; i++) {
        const char = line[i];
        if (quote) {
            if (char === quote && line[i - 1] !== '\\') {
                quote = undefined;
            }
        } else if (char === '\'' || char === '"' || char === '`') {
            quote = char;
        } else if (char === '.' || char === '(' || char === ',') {
            parts.push(line.slice(start, i + 1));
            start = i + 1;
        }
    }
    parts.push(line.slice(start));
    return parts.map((part, i) => <React.Fragment key={i}>{i > 0 ? <wbr /> : null}{highlightCode(part)}</React.Fragment>);
}

/**
 * Code for narrow columns. It never scrolls: each line wraps at spaces,
 * and a wrapped line continues one indentation level deeper than the
 * line itself, like the soft wrap of a code editor.
 */
function CompactCode(props: { code: string; }) {
    return <pre style={{
        margin: 0,
        padding: '12px 14px',
        boxSizing: 'border-box',
        background: 'transparent',
        border: 'none',
        fontSize: 13,
        lineHeight: 1.6,
        color: 'var(--shiki-foreground)',
        whiteSpace: 'normal',
        overflow: 'visible',
        maxHeight: 'none',
    }}><code style={{ display: 'block', background: 'transparent', border: 'none', padding: 0, fontSize: 'inherit' }}>
        {props.code.split('\n').map((line, i) => {
            const indent = line.length - line.trimStart().length;
            return <span key={i} style={{
                display: 'block',
                minHeight: '1.6em',
                whiteSpace: 'pre-wrap',
                overflowWrap: 'break-word',
                paddingLeft: (indent + 4) + 'ch',
                textIndent: '-4ch',
            }}>{withBreakPoints(line.trimStart())}</span>;
        })}
    </code></pre>;
}

function SemCodeSingle(props: { code: string; title?: ReactNode; compact?: boolean; style?: React.CSSProperties; }) {
    return <div className="rxui-code" style={{
        border: '2px solid #2c3550',
        background: 'var(--bg-color-code)',
        boxShadow: props.compact ? 'none' : '0 30px 80px rgba(0, 0, 0, 0.45)',
        width: '100%',
        boxSizing: 'border-box',
        ...props.style,
    }}>
        {(props.title || !props.compact) ? <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            borderBottom: '2px solid #2c3550',
            background: '#1d1924',
            padding: '10px 14px',
            fontSize: 13,
            color: '#9aa0b4',
        }}>
            <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#ff5f57', display: 'inline-block' }} />
            <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#febc2e', display: 'inline-block' }} />
            <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#28c840', display: 'inline-block' }} />
            <span style={{ marginLeft: 10 }}>{props.title}</span>
            <CopyCodeButton code={props.code} style={{ marginLeft: 'auto' }} />
        </div> : null}
        {props.compact ? <CompactCode code={props.code} /> : <pre style={{
            margin: 0,
            padding: '18px 20px',
            boxSizing: 'border-box',
            background: 'transparent',
            border: 'none',
            fontSize: 14,
            lineHeight: 1.6,
            color: 'var(--shiki-foreground)',
            overflowX: 'auto',
            whiteSpace: 'pre',
        }}><code style={{ background: 'transparent', border: 'none', padding: 0, fontSize: 'inherit' }}>{highlightCode(props.code)}</code></pre>}
    </div>;
}
