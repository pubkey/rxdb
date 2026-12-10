import React, { CSSProperties, ReactNode } from 'react';

/**
 * Colored block with a tinted header bar (icon and title)
 * and a body text below it.
 * Parent of <BetaBlock>, <DeprecatedBlock> and the SEM notice.
 */
export function NotificationBlock(props: {
    /**
     * Accent color as a 6 digit hex value, for example "#e6a700".
     * Used for the borders, the icon and the tinted backgrounds.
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
    const borderColor = hexToRgba(props.color, 0.35);
    return (
        <div
            className={'rxui-notification-block' + (props.className ? ' ' + props.className : '')}
            style={{
                borderLeft: '6px solid ' + props.color,
                backgroundColor: hexToRgba(props.color, 0.06),
                marginTop: 20,
                marginBottom: 20,
                ...props.style,
            }}
        >
            {/* The thin border is on an inner element, so that the left bar keeps square ends. */}
            <div style={{ border: '2px solid ' + borderColor, borderLeft: 'none' }}>
                <div
                    className="rxui-notification-block-header"
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '10px',
                        padding: '10px 18px',
                        backgroundColor: hexToRgba(props.color, 0.16),
                    }}
                >
                    {props.icon && <span style={{ display: 'inline-flex', color: props.color }}>{props.icon}</span>}
                    <strong style={{ fontSize: '1.05em' }}>{props.title}</strong>
                    {props.meta && <span style={{ fontSize: '0.9em', opacity: 0.85 }}>{props.meta}</span>}
                </div>
                {props.children && <div className="rxui-notification-block-body" style={{ fontSize: '0.95em', padding: '14px 18px' }}>{props.children}</div>}
            </div>
        </div>
    );
}

function hexToRgba(hex: string, alpha: number): string {
    const value = parseInt(hex.replace('#', ''), 16);
    return 'rgba(' + ((value >> 16) & 255) + ', ' + ((value >> 8) & 255) + ', ' + (value & 255) + ', ' + alpha + ')';
}
