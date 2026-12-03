import React, { ReactNode, useState } from 'react';
import { triggerTrackingEvent } from '../trigger-event';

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

export function SemCode(props: {
    code: string;
    title?: ReactNode;
    compact?: boolean;
    tabs?: { label: string; code: string; }[];
}) {
    const [active, setActive] = useState(0);
    const code = props.tabs ? props.tabs[active].code : props.code;
    /**
     * With tabs, the code area always has the height of the longest tab
     * plus room for a horizontal scrollbar, so switching tabs does not
     * move the content below.
     */
    const maxLines = props.tabs ? Math.max(...props.tabs.map(tab => tab.code.split('\n').length)) : 0;
    const [copied, setCopied] = useState(false);

    return <div className="rxui-code" style={{
        border: '2px solid #2c3550',
        background: 'var(--bg-color-code)',
        boxShadow: props.compact ? 'none' : '0 30px 80px rgba(0, 0, 0, 0.45)',
        width: '100%',
        boxSizing: 'border-box',
    }}>
        {(props.title || props.tabs || !props.compact) ? <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            borderBottom: '2px solid #2c3550',
            background: '#1d1924',
            overflowX: 'auto',
            padding: props.tabs ? '0 12px 0 0' : '10px 14px',
            fontSize: 13,
            color: '#9aa0b4',
        }}>
            {props.tabs ? props.tabs.map((tab, i) => <button
                key={tab.label}
                type="button"
                onClick={() => {
                    setActive(i);
                    triggerTrackingEvent('sem_code_tab_' + tab.label.toLowerCase().replace(/\W+/g, '_'), 0.1);
                }}
                style={{
                    border: 'none',
                    borderRight: '2px solid #2c3550',
                    borderBottom: i === active ? '2px solid var(--color-top)' : '2px solid transparent',
                    marginBottom: -2,
                    background: i === active ? 'var(--bg-color-code)' : 'transparent',
                    color: i === active ? '#fff' : '#9aa0b4',
                    padding: '10px 16px',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    fontSize: 13,
                    fontWeight: 700,
                }}
            >{tab.label}</button>) : <>
                <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#ff5f57', display: 'inline-block' }} />
                <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#febc2e', display: 'inline-block' }} />
                <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#28c840', display: 'inline-block' }} />
                <span style={{ marginLeft: 10 }}>{props.title}</span>
            </>}
            <button type="button"
                onClick={() => {
                    navigator.clipboard?.writeText(code);
                    setCopied(true);
                    triggerTrackingEvent('sem_code_copy', 0.3);
                    setTimeout(() => setCopied(false), 1500);
                }}
                style={{
                    marginLeft: 'auto',
                    border: '2px solid #2c3550',
                    background: 'transparent',
                    color: copied ? '#50FA7B' : '#9aa0b4',
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    fontSize: 12,
                    padding: '3px 0',
                    width: 72,
                    textAlign: 'center',
                    flexShrink: 0,
                }}>{copied ? 'Copied' : 'Copy'}</button>
        </div> : null}
        <pre style={{
            margin: 0,
            padding: props.compact ? '12px 14px' : '18px 20px',
            height: maxLines ? 'calc(' + maxLines + ' * 1.6em + ' + ((props.compact ? 24 : 36) + 16) + 'px)' : undefined,
            overflowY: maxLines ? 'auto' : undefined,
            boxSizing: 'border-box',
            background: 'transparent',
            border: 'none',
            fontSize: props.compact ? 13 : 14,
            lineHeight: 1.6,
            color: 'var(--shiki-foreground)',
            /**
             * Compact code is shown in narrow columns, so it wraps
             * instead of showing scrollbars.
             */
            overflowX: props.compact ? 'visible' : 'auto',
            whiteSpace: props.compact ? 'pre-wrap' : 'pre',
            overflowWrap: props.compact ? 'anywhere' : undefined,
            maxHeight: props.compact ? 'none' : undefined,
        }}><code style={{ background: 'transparent', border: 'none', padding: 0, fontSize: 'inherit' }}>{highlightCode(code)}</code></pre>
    </div>;
}
