import React from 'react';
import { IconProps } from './arrow-right';

/**
 * Robot head that stands for a coding agent.
 */
export function AgentIcon({ className, style, color }: IconProps & { color?: string; }) {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            width={24}
            height={24}
            viewBox="0 0 24 24"
            fill="none"
            stroke={color ?? 'currentColor'}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            className={'rxui-icon-agent' + (className ? ' ' + className : '')}
            style={style}
        >
            <path d="M12 8V4H8" />
            <rect width="16" height="12" x="4" y="8" />
            <path d="M2 14h2" />
            <path d="M20 14h2" />
            <path d="M15 13v2" />
            <path d="M9 13v2" />
        </svg>
    );
}
