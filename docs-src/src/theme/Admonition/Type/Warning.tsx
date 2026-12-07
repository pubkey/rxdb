import React, { ReactNode } from 'react';
import { AdmonitionBlock } from '@site/src/components/admonition-block';

export default function AdmonitionTypeWarning(props: { title?: ReactNode; children?: ReactNode; className?: string; }) {
    return <AdmonitionBlock type="warning" title={props.title} className={props.className}>{props.children}</AdmonitionBlock>;
}
