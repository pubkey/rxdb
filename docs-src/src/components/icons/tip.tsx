import React from 'react';
import { IconProps } from './arrow-right';

/**
 * Pixel grid, one character per 4px cell like IconWarning.
 * 'X' is filled, '.' is empty.
 */
const TIP_PIXELS = [
    '..XXX..',
    '.XXXXX.',
    '.XXXXX.',
    '.XXXXX.',
    '..XXX..',
    '.......',
    '..XXX..',
];
const CELL = 4;

/**
 * Light bulb in the pixel style of IconWarning.
 * Used for tip boxes.
 */
export function IconTip({ className, style, color }: IconProps & { color?: string; }) {
    const size = TIP_PIXELS[0].length * CELL;
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            width={size}
            height={size}
            viewBox={'0 0 ' + size + ' ' + size}
            fill="none"
            shapeRendering="crispEdges"
            className={'rxui-icon-tip' + (className ? ' ' + className : '')}
            style={style}
        >
            {TIP_PIXELS.flatMap((row, y) => row.split('').map((cell, x) => cell === 'X'
                ? <rect key={x + '-' + y} x={x * CELL} y={y * CELL} width={CELL} height={CELL} fill={color ?? 'white'} />
                : null
            ))}
        </svg>
    );
}
