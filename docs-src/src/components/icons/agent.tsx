import React from 'react';
import { IconProps } from './arrow-right';

/**
 * Pixel grid of the robot head, one character per 4px cell like
 * IconWarning. 'X' is filled, '.' is empty, so the eyes and the
 * mouth are cut out of the filled head.
 */
const AGENT_PIXELS = [
    '....X....',
    '...XXX...',
    '.XXXXXXX.',
    '.X.XXX.X.',
    'XX.XXX.XX',
    'XXXXXXXXX',
    '.XX...XX.',
    '.XXXXXXX.',
    '.........',
];
const CELL = 4;

/**
 * Pixelated robot head that stands for a coding agent.
 */
export function AgentIcon({ className, style, color }: IconProps & { color?: string; }) {
    const size = AGENT_PIXELS[0].length * CELL;
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            width={size}
            height={size}
            viewBox={'0 0 ' + size + ' ' + size}
            fill="none"
            shapeRendering="crispEdges"
            className={'rxui-icon-agent' + (className ? ' ' + className : '')}
            style={style}
        >
            {AGENT_PIXELS.flatMap((row, y) => row.split('').map((cell, x) => cell === 'X'
                ? <rect key={x + '-' + y} x={x * CELL} y={y * CELL} width={CELL} height={CELL} fill={color ?? 'white'} />
                : null
            ))}
        </svg>
    );
}
