import React, { ReactNode } from 'react';
import { NotificationBlock } from './notification-block';
import { IconWarning } from './icons/warning';
import { IconInfo } from './icons/info';
import { IconTip } from './icons/tip';

export type AdmonitionBlockType = 'note' | 'info' | 'tip' | 'warning';

const ADMONITION_STYLES: Record<AdmonitionBlockType, { color: string; title: string; icon: ReactNode; }> = {
    note: { color: '#9aa0b4', title: 'Note', icon: <IconInfo color="currentColor" /> },
    info: { color: '#4aa8ff', title: 'Info', icon: <IconInfo color="currentColor" /> },
    tip: { color: '#3fb950', title: 'Tip', icon: <IconTip color="currentColor" /> },
    warning: { color: '#febc2e', title: 'Warning', icon: <IconWarning color="currentColor" /> },
};

/**
 * The :::note, :::info, :::tip and :::warning boxes of the docs,
 * rendered with NotificationBlock like the rxui-notice block.
 */
export function AdmonitionBlock(props: {
    type: AdmonitionBlockType;
    title?: ReactNode;
    children?: ReactNode;
    className?: string;
}) {
    const style = ADMONITION_STYLES[props.type];
    return <NotificationBlock
        className={'rxui-admonition theme-admonition theme-admonition-' + props.type + (props.className ? ' ' + props.className : '')}
        color={style.color}
        icon={style.icon}
        title={props.title ?? style.title}
    >
        {props.children}
    </NotificationBlock>;
}
