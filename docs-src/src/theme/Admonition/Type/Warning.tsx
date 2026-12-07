import React, { ReactNode } from 'react';
import { NotificationBlock } from '@site/src/components/notification-block';
import { IconWarning } from '@site/src/components/icons/warning';

/**
 * Renders :::warning admonitions with the same component
 * and colors as the rxui-notice block.
 */
export default function AdmonitionTypeWarning(props: {
    title?: ReactNode;
    children?: ReactNode;
    className?: string;
}) {
    return <NotificationBlock
        className={'rxui-notice rxui-admonition theme-admonition theme-admonition-warning' + (props.className ? ' ' + props.className : '')}
        color="#febc2e"
        icon={<IconWarning color="currentColor" />}
        title={props.title ?? 'Warning'}
    >
        {props.children}
    </NotificationBlock>;
}
