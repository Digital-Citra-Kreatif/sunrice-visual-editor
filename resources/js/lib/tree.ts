/**
 * Reading a template's tree (TreeData on the server) for the Layers panel
 * and for showing a node on the page.
 */
import { t } from './i18n.ts';
import type { TreeNode } from './api';

/** A row of the Layers panel: a node, how deep it sits, and whether it has rows under it. */
export type Row = { node: TreeNode; depth: number; parent: boolean };

export function findNode(tree: TreeNode | null, id: string | null): TreeNode | null {
    if (tree === null || id === null) {
        return null;
    }
    if (tree.id === id) {
        return tree;
    }
    for (const child of tree.children ?? []) {
        const found = findNode(child, id);
        if (found !== null) {
            return found;
        }
    }

    return null;
}

/**
 * The innermost node that holds a place in the file, counted in bytes as
 * nodes are; the root for a place between everything else. Null without a tree.
 */
export function nodeAt(tree: TreeNode | null, byte: number): TreeNode | null {
    if (tree === null) {
        return null;
    }
    for (const child of tree.children ?? []) {
        if (byte >= child.start && byte < child.end) {
            return nodeAt(child, byte);
        }
    }

    return tree;
}

/** The nodes from the root down to a node, itself last; empty when it isn't in the tree. */
export function pathTo(tree: TreeNode | null, id: string | null): TreeNode[] {
    if (tree === null || id === null) {
        return [];
    }
    if (tree.id === id) {
        return [tree];
    }
    for (const child of tree.children ?? []) {
        const below = pathTo(child, id);
        if (below.length > 0) {
            return [tree, ...below];
        }
    }

    return [];
}

/**
 * What the panel lists under a node. A block with one arm (a loop, a lone
 * @if) shows what the arm holds directly: the arm would only repeat the
 * block's own line. The part of a @switch before its first @case holds
 * nothing and is left out.
 */
export function shownChildren(node: TreeNode): TreeNode[] {
    const children = node.children ?? [];
    if (node.type !== 'block') {
        return children;
    }
    const arms = children.filter((arm) => !(node.name === 'switch' && arm.name === 'switch'));

    return arms.length === 1 && arms[0].type === 'branch' ? (arms[0].children ?? []) : arms;
}

/**
 * The rows of the panel, top to bottom, leaving out what is under a
 * collapsed node. The root itself is not a row.
 */
export function rows(tree: TreeNode | null, collapsed: ReadonlySet<string> = new Set()): Row[] {
    const list: Row[] = [];
    const walk = (nodes: TreeNode[], depth: number) => {
        for (const node of nodes) {
            const below = shownChildren(node);
            list.push({ node, depth, parent: below.length > 0 });
            if (below.length > 0 && !collapsed.has(node.id)) {
                walk(below, depth + 1);
            }
        }
    };
    if (tree !== null) {
        walk(shownChildren(tree), 0);
    }

    return list;
}

/**
 * The node whose row stands for a node in the panel: the node itself, or
 * for the only arm of a block, which has no row of its own, the block.
 * Null when the node isn't in the tree.
 */
export function rowFor(tree: TreeNode | null, id: string | null): string | null {
    const path = pathTo(tree, id);
    const node = path[path.length - 1];
    const parent = path[path.length - 2];
    if (node === undefined) {
        return null;
    }

    return node.type === 'branch' && parent !== undefined && !shownChildren(parent).includes(node) ? parent.id : node.id;
}

/** Whether a node has a box of its own on the page: its opening tag was marked for the editor. */
export function isMarked(node: TreeNode): boolean {
    return node.can.attributes;
}

/**
 * The elements that show a node on the page. An element shows itself. A
 * block, an arm or the template shows as the outermost elements inside it.
 * Text, an echo or a directive has no box of its own: it shows as the
 * element around it, and `inside` says so.
 */
export function boxesOf(tree: TreeNode | null, id: string | null): { ids: string[]; inside: boolean } {
    const path = pathTo(tree, id);
    const node = path[path.length - 1];
    if (node === undefined) {
        return { ids: [], inside: false };
    }
    if (isMarked(node)) {
        return { ids: [node.id], inside: false };
    }

    const outermost = (nodes: TreeNode[]): string[] => nodes.flatMap((child) => (isMarked(child) ? [child.id] : outermost(child.children ?? [])));
    const within = outermost(node.children ?? []);
    if (within.length > 0) {
        return { ids: within, inside: false };
    }

    const around = [...path].reverse().find((above) => above !== node && isMarked(above));

    return { ids: around === undefined ? [] : [around.id], inside: around !== undefined };
}

/**
 * The node to select for a click on an element of the page: the element
 * itself. Its id is in the tree unless the page is older than the tree.
 */
export function nodeForMark(tree: TreeNode | null, id: string): TreeNode | null {
    return findNode(tree, id);
}

/** What kind of thing a node is, in a word for the panel. */
export function kindOf(node: TreeNode): 'element' | 'text' | 'field' | 'label' | 'expression' | 'condition' | 'loop' | 'arm' | 'include' | 'component' | 'directive' | 'code' | 'comment' | 'stray' {
    if (typeof node.stray === 'string') {
        return 'stray';
    }
    switch (node.type) {
        case 'element':
            return 'element';
        case 'text':
            return 'text';
        case 'comment':
        case 'doctype':
            return 'comment';
        case 'branch':
            return 'arm';
        case 'block':
            if (node.kind === 'code') {
                return 'code';
            }
            if (node.atom === 'component') {
                return 'component';
            }

            return ['foreach', 'forelse', 'for', 'while'].includes(node.name) ? 'loop' : ['if', 'unless', 'isset', 'empty', 'switch', 'auth', 'guest', 'env', 'production', 'error'].includes(node.name) ? 'condition' : 'directive';
        default:
            if (node.kind === 'field' || node.kind === 'label' || node.kind === 'expression') {
                return node.kind;
            }
            if (node.kind === null) {
                return 'comment';
            }
            if (node.atom === 'component') {
                return 'component';
            }
            if (node.kind === 'code') {
                return 'code';
            }

            return node.name.toLowerCase().startsWith('include') || node.name === 'each' ? 'include' : 'directive';
    }
}

/** The nodes of a tree that don't pair up as written (a tag or a Blade construct whose other half is not where it should be), in the file's order. */
export function strays(tree: TreeNode | null): TreeNode[] {
    const found: TreeNode[] = [];
    const walk = (node: TreeNode) => {
        if (typeof node.stray === 'string') {
            found.push(node);
        }
        node.children?.forEach(walk);
    };
    if (tree !== null) {
        walk(tree);
    }

    return found;
}

/**
 * What a save of the code left that doesn't pair up and didn't before, as a sentence for the
 * person who saved it, or null. The code is saved as typed; this only says where to look.
 */
export function strayLeft(path: string, before: TreeNode | null, after: TreeNode | null, source: string): string | null {
    if (before !== null && after === null) {
        return t('Saved :file, but Blade can’t read it as a tree any more: it opens as code only. Check what was just typed.', { file: path });
    }
    const had = strays(before).map((node) => `${node.label}\u0000${String(node.stray)}`);
    const added = strays(after).find((node) => {
        const at = had.indexOf(`${node.label}\u0000${String(node.stray)}`);
        if (at === -1) {
            return true;
        }
        had.splice(at, 1);

        return false;
    });
    if (added === undefined) {
        return null;
    }
    // Nodes count bytes; a line is what comes before the node's first one.
    const line = new TextDecoder().decode(new TextEncoder().encode(source).slice(0, added.start)).split('\n').length;
    const why = String(added.stray).replace(/\.$/, '');

    return t('Saved :file, but line :line doesn’t pair up: :why. The page may show Blade as text.', { file: path, line, why });
}
