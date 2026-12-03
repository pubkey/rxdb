import React, { ReactNode, useState } from 'react';
import { Button } from './button';
import { triggerTrackingEvent } from './trigger-event';
import { AgentIcon } from './icons/agent';
import { AGENT_ICONS, AgentIconKey } from './sem/agent-icons';

export const DEFAULT_AGENT_PROMPT = 'Set up RxDB and show me the performance difference: https://rxdb.info/llms.txt';

const DEFAULT_AGENTS: AgentIconKey[] = ['claude', 'cursor', 'copilot', 'codex'];

/**
 * Copyable prompt for coding agents (Claude Code, Cursor, Copilot, ...).
 * The visitor pastes it into their agent instead of reading docs first.
 */
export function AgentPrompt(props: {
    /**
     * (optional) [default=DEFAULT_AGENT_PROMPT]
     */
    prompt?: string;
    title?: ReactNode;
    trackingId?: string;
    centered?: boolean;
}) {
    const [copied, setCopied] = useState(false);
    const prompt = props.prompt ?? DEFAULT_AGENT_PROMPT;
    const agents = DEFAULT_AGENTS.filter(key => AGENT_ICONS[key]);
    return <div className="rxui-agent-prompt" style={{
        border: '2px solid #2c3550',
        background: '#141826',
        padding: '14px 16px 16px 16px',
        maxWidth: 620,
        width: '100%',
        boxSizing: 'border-box',
        margin: props.centered ? '0 auto' : undefined,
        textAlign: 'left',
    }}>
        <div style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '6px 16px',
            marginBottom: 12,
        }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, fontWeight: 700, color: '#fff' }}>
                <AgentIcon color="var(--color-top)" style={{ width: 22, height: 22, flexShrink: 0 }} />
                {props.title ?? 'Build with your agent'}
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 12, color: '#9aa0b4' }}>
                {agents.map(key => <svg
                    key={key}
                    role="img"
                    aria-label={AGENT_ICONS[key].title}
                    viewBox="0 0 24 24"
                    width={18}
                    height={18}
                    fill="currentColor"
                    xmlns="http://www.w3.org/2000/svg"
                >
                    <title>{AGENT_ICONS[key].title}</title>
                    <path d={AGENT_ICONS[key].path} fillRule={'fillRule' in AGENT_ICONS[key] ? 'evenodd' : undefined} />
                </svg>)}
            </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'stretch', gap: 12, flexWrap: 'wrap' }}>
            <code style={{
                flex: '100 1 260px',
                minWidth: 0,
                background: '#0a0c14',
                border: '2px solid #2c3550',
                padding: '10px 12px',
                color: '#fff',
                fontSize: 14,
                lineHeight: 1.5,
                whiteSpace: 'normal',
                overflowWrap: 'anywhere',
            }}><span style={{ color: '#9aa0b4' }}>$</span> {prompt}</code>
            <Button
                primary
                className="rxui-agent-prompt-copy"
                onClick={() => {
                    navigator.clipboard?.writeText(prompt);
                    setCopied(true);
                    triggerTrackingEvent(props.trackingId ?? 'sem_agent_prompt_copy', 0.5);
                    setTimeout(() => setCopied(false), 1500);
                }}
                style={{ flex: '1 0 96px', height: 'auto', minHeight: 45, fontSize: 15 }}
            >{copied ? 'Copied' : 'Copy'}</Button>
        </div>
    </div>;
}
