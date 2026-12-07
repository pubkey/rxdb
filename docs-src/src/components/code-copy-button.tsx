import React from 'react';
import { CodeBlockContextProvider, type CodeBlockMetadata } from '@docusaurus/theme-common/internal';
import CopyButton from '@theme-original/CodeBlock/Buttons/CopyButton';
import buttonGroupStyles from '@docusaurus/theme-classic/lib/theme/CodeBlock/Buttons/styles.module.css';

/**
 * The copy button of the docs code blocks, for code that is not rendered
 * by the CodeBlock theme component. The parent needs `position: relative`
 * and the `theme-code-block` class, so the button shows on hover like
 * in the docs.
 */
export function CodeCopyButton(props: { code: string; onCopy?: () => void; }) {
    const metadata = {
        codeInput: props.code,
        code: props.code,
        className: 'language-ts',
        language: 'ts',
        title: undefined,
        lineNumbersStart: undefined,
        lineClassNames: {},
    } satisfies CodeBlockMetadata;
    const wordWrap = {
        codeBlockRef: { current: null },
        isEnabled: false,
        isCodeScrollable: false,
        toggle: () => { },
    };
    return <CodeBlockContextProvider metadata={metadata} wordWrap={wordWrap}>
        <div className={buttonGroupStyles.buttonGroup} style={{
            '--prism-background-color': 'var(--bg-color-code)',
            '--prism-color': 'var(--shiki-foreground)',
        } as React.CSSProperties}>
            <span onClick={() => props.onCopy?.()}>
                <CopyButton />
            </span>
        </div>
    </CodeBlockContextProvider>;
}
