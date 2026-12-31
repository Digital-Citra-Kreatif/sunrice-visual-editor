import { t } from '../lib/i18n.ts';
import type { Paint, Section } from './model.ts';
import { names } from './names.ts';

/**
 * What the browser would give the element, under everything the page says itself: a stylesheet's
 * margin or the line's own still wins, in the order it was written. Nothing when there is no
 * room for it: the server takes 32 layers of 32 properties.
 */
function under(node: Section, defaults: Paint): Section['cascade'] {
    const [first, ...rest] = node.cascade ?? [];
    if (first && first[0] === 0 && first[1] === null) {
        const open = Object.entries(defaults).filter(([name]) => !Object.hasOwn(first[2], name));
        if (open.length + Object.keys(first[2]).length <= 32) return [[0, null, { ...Object.fromEntries(open), ...first[2] }], ...rest];
    }
    return rest.length < 31 ? [[0, null, defaults], ...(node.cascade ?? [])] : undefined;
}

/** A plain line of an imported page as a link that keeps its look, or nothing where that can't be. */
export function asLink(node: Section, href: string): Partial<Section> | undefined {
    if (node.type !== 'fragment' || node.element !== 'p' || node.children.length || node.bindings || node.anchor || !node.caption.trim() || Array.from(node.caption).length > 180) return;
    // A paragraph fills its line and stands apart, a link does neither. Say so, so that nothing moves.
    const cascade = under(node, { 'margin-top': ['em', 1], 'margin-bottom': ['em', 1], display: ['choice', 'block'], 'text-decoration': ['choice', 'underline'] });
    return cascade && { type: 'cta', element: 'a', version: 2, label: node.caption, caption: '', href, cascade };
}

/** An imported link as a plain line of text. */
export function asText(node: Section): Partial<Section> | undefined {
    if (node.type !== 'cta' || node.element !== 'a' || node.bindings || node.emblem) return;
    const cascade = under(node, { 'margin-top': ['px', 0], 'margin-bottom': ['px', 0] });
    return cascade && { type: 'fragment', element: 'p', version: undefined, label: undefined, href: undefined, skip: undefined, caption: node.label ?? '', cascade };
}

/** What links on this page can jump to, named by the first words found there. */
export function places(tree: Section[]): [string, string][] {
    // A place inside something hidden isn't on the page either.
    const shown = (nodes: Section[]): Section[] => nodes.filter(node => !node.hidden).flatMap(node => [node, ...shown(node.children)]);
    return shown(tree).filter(node => node.anchor).map(node => {
        const words = shown([node]).map(item => item.title || item.caption).find(text => text.trim()) ?? names[node.type];
        return ['#' + node.anchor, t('This page') + ' · ' + (words.length > 48 ? words.slice(0, 47) + '…' : words)];
    });
}
