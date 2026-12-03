import React from 'react';
import { IconProps } from './arrow-right';

/**
 * Warning triangle drawn with the same 4px round stroke as IconCheck.
 * Used for "partial" in comparison tables and for warnings.
 */
export function IconWarning({ className, style, color }: IconProps & { color?: string; }) {
    const stroke = color ?? 'white';
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            width="30"
            height="26"
            viewBox="0 0 30 26"
            fill="none"
            className={className}
            style={style}
        >
            <path
                d="M15 2.5L27.5 23.5H2.5L15 2.5Z"
                stroke={stroke}
                strokeWidth="4"
                strokeLinecap="round"
                strokeLinejoin="round"
            />
            <path d="M15 10V15" stroke={stroke} strokeWidth="3" strokeLinecap="round" />
            <circle cx="15" cy="19.5" r="1.6" fill={stroke} />
        </svg>
    );
}
