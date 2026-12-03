import React from 'react';
import { IconProps } from './arrow-right';

/**
 * Cross drawn with the same 4px round stroke as IconCheck.
 * Used for "no" in comparison tables and lists.
 */
export function IconCross({ className, style, color }: IconProps & { color?: string; }) {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            width="26"
            height="26"
            viewBox="0 0 26 26"
            fill="none"
            className={className}
            style={style}
        >
            <path
                d="M3 3L23 23M23 3L3 23"
                stroke={color ?? 'white'}
                strokeWidth="4"
                strokeLinecap="round"
                strokeLinejoin="round"
            />
        </svg>
    );
}
