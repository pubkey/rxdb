import React, { ReactNode } from 'react';

/**
 * Frame that looks like a browser window around its children.
 *
 * @link https://www.w3schools.com/howto/howto_css_browser_window.asp
 */
export function BrowserWindow(props: {
    opacity?: number;
    iconUrl?: string;
    iconAlt?: string;
    children?: ReactNode;
}) {
    const opacity = props.opacity ? props.opacity : 1;
    const dot = (color: string) => <span style={{
        height: 12,
        width: 12,
        flexShrink: 0,
        backgroundColor: props.iconUrl ? '#f1f1f1' : color,
        borderRadius: '50%',
        display: 'inline-block',
    }} />;
    const bar = <span style={{ width: 17, height: 3, backgroundColor: '#aaa', display: 'block' }} />;

    return <div className="rxui-browser-window" style={{
        border: '1px solid rgb(241 241 241 / ' + opacity * 100 + '%)',
        borderTopLeftRadius: 7,
        borderTopRightRadius: 7,
        borderBottomLeftRadius: 3,
        borderBottomRightRadius: 3,
        overflow: 'hidden',
        backgroundClip: 'padding-box',
        maxWidth: '100%',
        boxSizing: 'border-box',
    }}>
        <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: 10,
            background: '#f1f1f1',
            opacity,
        }}>
            <span style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
                {dot('#ED594A')}
                {dot('#FDD800')}
                {dot('#5AC05A')}
            </span>
            <input type="text" value="" disabled style={{
                flex: 1,
                minWidth: 0,
                height: 25,
                backgroundColor: 'white',
                borderRadius: 4,
                border: 'none',
            }} />
            <span style={{ display: 'flex', flexDirection: 'column', gap: 3, flexShrink: 0 }}>
                {bar}
                {bar}
                {bar}
            </span>
        </div>
        <div style={{ position: 'relative', padding: 10, backgroundColor: 'var(--bg-color)' }}>
            {
                props.iconUrl ? <img src={props.iconUrl} style={{ position: 'absolute', height: 35, left: 8, top: -42 }} alt={props.iconAlt} /> : null
            }
            <img
                src="/files/logo/logo_text.svg"
                className="hero-img"
                style={{ display: 'block', width: '100%', maxWidth: 360, boxSizing: 'border-box', padding: '40px 10%', margin: '0 auto' }}
                alt="RxDB logo"
            />
            {props.children}
        </div>
    </div>;
}
