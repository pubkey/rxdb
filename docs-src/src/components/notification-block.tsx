import React, { CSSProperties, ReactNode } from 'react';

/**
 * Colored block with an icon, a title line and a body text.
 * Parent of <BetaBlock>, <DeprecatedBlock> and the SEM notice.
 */
export function NotificationBlock(props: {
    /**
     * Accent color as a 6 digit hex value, for example "#e6a700".
     * Used for the left border, the icon and a tinted background.
     */
    color: string;
    icon?: ReactNode;
    title: ReactNode;
    /**
     * (optional) Small text after the title, for example "(since version 17.0.0)".
     */
    meta?: ReactNode;
    children?: ReactNode;
    className?: string;
    style?: CSSProperties;
}) {
    return (
        <div
            className={'rxui-notification-block' + (props.className ? ' ' + props.className : '')}
            style={{
                borderLeft: '4px solid ' + props.color,
                backgroundColor: hexToRgba(props.color, 0.1),
                padding: '16px 20px',
                marginTop: 20,
                marginBottom: 20,
                ...props.style,
            }}
        >
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: props.children ? 8 : 0 }}>
                {props.icon && <span style={{ display: 'inline-flex', color: props.color }}>{props.icon}</span>}
                <strong style={{ fontSize: '1.05em' }}>{props.title}</strong>
                {props.meta && <span style={{ fontSize: '0.9em', opacity: 0.85 }}>{props.meta}</span>}
            </div>
            {props.children && <div style={{ fontSize: '0.95em' }}>{props.children}</div>}
        </div>
    );
}

function hexToRgba(hex: string, alpha: number): string {
    const value = parseInt(hex.replace('#', ''), 16);
    return 'rgba(' + ((value >> 16) & 255) + ', ' + ((value >> 8) & 255) + ', ' + (value & 255) + ', ' + alpha + ')';
}
