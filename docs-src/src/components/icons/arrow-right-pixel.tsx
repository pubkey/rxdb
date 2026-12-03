import React from 'react';
import { IconProps } from './arrow-right';

/**
 * Path data of the arrow on a 30x30 grid, exported so inline SVG
 * drawings like the animations can reuse the same arrow.
 */
export const ARROW_RIGHT_PIXEL_PATHS = [
    'M12 0H18V6H12V0Z',
    'M18 6H24V12H18V6Z',
    'M0 12H30V18H0V12Z',
    'M18 18H24V24H18V18Z',
    'M12 24H18V30H12V24Z',
];

/**
 * Right arrow with a shaft, drawn on the same
 * 6px square grid as IconArrowRight.
 */
export function IconArrowRightPixel({ style, className }: IconProps) {
    return (
        <div style={style} className={'rxui-icon-arrow-right-pixel' + (className ? ' ' + className : '')}>
            <svg
                xmlns="http://www.w3.org/2000/svg"
                width="11"
                height="11"
                viewBox="0 0 30 30"
                fill="none"
                style={{ display: 'block' }}
            >
                {ARROW_RIGHT_PIXEL_PATHS.map(d => <path key={d} d={d} fill="white" />)}
            </svg>
        </div>
    );
}
