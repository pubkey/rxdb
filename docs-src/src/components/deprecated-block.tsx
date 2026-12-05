import React, { ReactNode } from 'react';
import { IconDeprecated } from './icons/deprecated';
import { NotificationBlock } from './notification-block';

/**
 * Marks a feature or plugin as deprecated. Counterpart to
 * <BetaBlock> and <PremiumBlock>, rendered with <NotificationBlock>.
 *
 * Usage in .md/.mdx files:
 *
 * <DeprecatedBlock since="16.0.0" removedIn="17.0.0" replacement={<a href="./rx-storage-indexeddb.html">IndexedDB RxStorage</a>} />
 */
export function DeprecatedBlock(props: {
    /**
     * (optional) The RxDB version since which this feature is deprecated.
     */
    since?: string;
    /**
     * (optional) The RxDB version in which this feature will be or was removed.
     */
    removedIn?: string;
    /**
     * (optional) Link or name of the replacement to use instead.
     */
    replacement?: ReactNode;
    /**
     * (optional) Additional content below the default text.
     */
    children?: ReactNode;
}) {
    return (
        <NotificationBlock
            className="rxui-deprecated-block"
            color="#eb3d51"
            icon={<IconDeprecated />}
            title="Deprecated"
            meta={props.since ? <>(since version {props.since})</> : undefined}
        >
            This feature is <strong>deprecated</strong> and should no longer be used in new projects.
            {props.removedIn && <> It will be removed in version <strong>{props.removedIn}</strong>.</>}
            {props.replacement && <> Use {props.replacement} instead.</>}
            {props.children && <div style={{ marginTop: 8 }}>{props.children}</div>}
        </NotificationBlock>
    );
}
