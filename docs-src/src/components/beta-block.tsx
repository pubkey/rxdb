import React, { ReactNode } from 'react';
import { IconExperiment } from './icons/experiment';
import { NotificationBlock } from './notification-block';

export function BetaBlock(props: {
    /**
     * The RxDB version since which this feature is available.
     * Example: "17.0.0"
     */
    since: string;
    /**
     * Optional additional content to display below the default text.
     */
    children?: ReactNode;
}) {
    return (
        <NotificationBlock
            className="rxui-beta-block"
            color="#e6a700"
            icon={<IconExperiment />}
            title="Beta Feature"
            meta={<>(available since version {props.since})</>}
        >
            This feature is in <strong>beta</strong> and may have breaking changes without a major RxDB version release.
            {props.children && <div style={{ marginTop: 8 }}>{props.children}</div>}
        </NotificationBlock>
    );
}
