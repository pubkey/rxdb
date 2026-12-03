/**
 * Remark plugin that replaces the ✅, ❌ and ⚠️ emoji in markdown table
 * cells with IconCheck, IconClose and IconWarning, so the docs tables use
 * the same icons as ComparisonTable and the other React components. The markdown source keeps the emoji, which reads
 * well in the source and in the plain markdown exports.
 */

type MdastNode = {
    type: string;
    value?: string;
    children?: MdastNode[];
    [key: string]: unknown;
};

/**
 * Emoji that are replaced, and the icon component that replaces each one.
 * The components are registered in src/theme/MDXComponents.
 */
const TABLE_ICONS: Record<string, { name: string; color: string; className: string; }> = {
    '\u2705': { name: 'IconCheck', color: '#ED168F', className: 'table-icon table-icon-check' },
    '\u274C': { name: 'IconClose', color: '#9aa0b4', className: 'table-icon table-icon-close' },
    '\u26A0': { name: 'IconWarning', color: '#febc2e', className: 'table-icon table-icon-warning' },
};

/**
 * Matches the emoji with an optional variation selector (U+FE0F).
 */
const ICON_REGEX = /(\u2705|\u274C|\u26A0)\uFE0F?/g;

function iconNode(emoji: string): MdastNode {
    const icon = TABLE_ICONS[emoji];
    return {
        type: 'mdxJsxTextElement',
        name: icon.name,
        attributes: [
            { type: 'mdxJsxAttribute', name: 'color', value: icon.color },
            { type: 'mdxJsxAttribute', name: 'className', value: icon.className },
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
        if (child.type === 'text' && typeof child.value === 'string' && child.value.match(ICON_REGEX)) {
            let last = 0;
            for (const match of child.value.matchAll(ICON_REGEX)) {
                const index = match.index ?? 0;
                if (index > last) {
                    next.push({ type: 'text', value: child.value.slice(last, index) });
                }
                next.push(iconNode(match[1]));
                last = index + match[0].length;
            }
            if (last < child.value.length) {
                next.push({ type: 'text', value: child.value.slice(last) });
            }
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
