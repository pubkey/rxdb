import React from 'react';
import { IconProps } from './arrow-right';

/**
 * Pixel grid, one character per 4px cell like IconWarning.
 * 'X' is filled, '.' is empty.
 */
const INFO_PIXELS = [
    'XXXXXXX',
    'XXX.XXX',
    'XXXXXXX',
    'XXX.XXX',
    'XXX.XXX',
    'XXX.XXX',
    'XXXXXXX',
];
const CELL = 4;

/**
 * Info square with a cut out "i" in the pixel style of IconWarning.
 * Used for note and info boxes.
 */
export function IconInfo({ className, style, color }: IconProps & { color?: string; }) {
    const size = INFO_PIXELS[0].length * CELL;
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            width={size}
            height={size}
            viewBox={'0 0 ' + size + ' ' + size}
            fill="none"
            shapeRendering="crispEdges"
            className={'rxui-icon-info' + (className ? ' ' + className : '')}
            style={style}
        >
            {INFO_PIXELS.flatMap((row, y) => row.split('').map((cell, x) => cell === 'X'
                ? <rect key={x + '-' + y} x={x * CELL} y={y * CELL} width={CELL} height={CELL} fill={color ?? 'white'} />
                : null
            ))}
        </svg>
    );
}
