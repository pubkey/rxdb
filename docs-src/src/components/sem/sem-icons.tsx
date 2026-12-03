import React from 'react';
import { IconCheck } from '../icons/check';
import { IconClose } from '../icons/close';
import { IconArrowRightPixel } from '../icons/arrow-right-pixel';

/**
 * Markers for lists on SEM pages, built from the shared icons in
 * src/components/icons so all pages use the same symbols.
 */

const markerBox: React.CSSProperties = {
    width: 22,
    height: 22,
    flexShrink: 0,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
};

export function SemCheckMarker(props: { muted?: boolean; }) {
    return <span className="rxui-check-marker" aria-hidden="true" style={{
        ...markerBox,
        background: props.muted ? '#3a4360' : 'linear-gradient(90deg, var(--color-top), var(--color-middle))',
    }}>
        <IconCheck style={{ width: 13, height: 10, display: 'block' }} />
    </span>;
}

export function SemCrossMarker() {
    return <span className="rxui-cross-marker" aria-hidden="true" style={{ ...markerBox, background: '#3a4360' }}>
        <IconClose style={{ width: 10, height: 10, display: 'block' }} />
    </span>;
}

/**
 * Arrow after a link text or as a list marker.
 */
export function SemArrow(props: { style?: React.CSSProperties; }) {
    return <IconArrowRightPixel style={{ display: 'inline-block', verticalAlign: 'middle', marginLeft: 8, lineHeight: 0, ...props.style }} />;
}
