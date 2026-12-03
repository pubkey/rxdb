/**
 * Remark plugin that replaces the ⚠️ emoji in markdown table cells with
 * the <IconWarning /> component, so the docs tables use the same icon as
 * the React components. The markdown source keeps the emoji, which reads
 * well in the source and in the plain markdown exports.
 */

type MdastNode = {
    type: string;
    value?: string;
    children?: MdastNode[];
    [key: string]: unknown;
};

const WARNING_REGEX = /⚠️?/g;

function warningIcon(): MdastNode {
    return {
        type: 'mdxJsxTextElement',
        name: 'IconWarning',
        attributes: [
            { type: 'mdxJsxAttribute', name: 'color', value: '#febc2e' },
            { type: 'mdxJsxAttribute', name: 'className', value: 'table-icon' },
        ],
        children: [],
    };
}

function replaceInChildren(node: MdastNode) {
    if (!node.children) {
        return;
    }
    const next: MdastNode[] = [];
    for (const child of node.children) {
        if (child.type === 'text' && typeof child.value === 'string' && WARNING_REGEX.test(child.value)) {
            WARNING_REGEX.lastIndex = 0;
            const parts = child.value.split(WARNING_REGEX);
            parts.forEach((part, i) => {
                if (i > 0) {
                    next.push(warningIcon());
                }
                if (part.length > 0) {
                    next.push({ type: 'text', value: part });
                }
            });
        } else {
            replaceInChildren(child);
            next.push(child);
        }
    }
    node.children = next;
}

function visitTables(node: MdastNode) {
    if (node.type === 'tableCell') {
        replaceInChildren(node);
        return;
    }
    node.children?.forEach(visitTables);
}

export default function remarkTableIcons() {
    return (tree: MdastNode) => {
        visitTables(tree);
    };
}
