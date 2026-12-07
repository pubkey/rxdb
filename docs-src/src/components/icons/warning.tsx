import React from 'react';
import { IconProps } from './arrow-right';

/**
 * Pixel grid of the warning triangle, one character per 4px cell like
 * IconClose and IconArrowRightPixel. 'X' is filled, '.' is empty, so
 * the exclamation mark is cut out of the filled triangle.
 */
const WARNING_PIXELS = [
    '...X...',
    '..XXX..',
    '..X.X..',
    '.XX.XX.',
    '.XXXXX.',
    'XXX.XXX',
    'XXXXXXX',
];
const CELL = 4;

/**
 * Warning triangle in the pixel style of the other icons.
 * Used for "partial" in comparison tables and for warnings.
 */
export function IconWarning({ className, style, color }: IconProps & { color?: string; }) {
    const size = WARNING_PIXELS[0].length * CELL;
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            width={size}
            height={size}
            viewBox={'0 0 ' + size + ' ' + size}
            fill="none"
            shapeRendering="crispEdges"
            className={'rxui-icon-warning' + (className ? ' ' + className : '')}
            style={style}
        >
            {WARNING_PIXELS.flatMap((row, y) => row.split('').map((cell, x) => cell === 'X'
                ? <rect key={x + '-' + y} x={x * CELL} y={y * CELL} width={CELL} height={CELL} fill={color ?? 'white'} />
                : null
            ))}
        </svg>
    );
}
