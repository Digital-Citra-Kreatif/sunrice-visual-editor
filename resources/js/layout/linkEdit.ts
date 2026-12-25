import { descendants, type Section } from './model.ts';
import { names } from './names.ts';

/** A plain line of an imported page as a link that keeps its look, or nothing where that can't be. */
export function asLink(node: Section, href: string): Partial<Section> | undefined {
    if (node.type !== 'fragment' || node.element !== 'p' || node.children.length || node.bindings || node.anchor || !node.caption.trim() || Array.from(node.caption).length > 180) return;
    return {
        type: 'cta', element: 'a', version: 2, label: node.caption, caption: '', href,
        // A paragraph fills its line, a link does not. Say so, so that nothing moves.
        paint: { display: ['choice', 'block'], 'text-decoration': ['choice', 'underline'], ...node.paint },
    };
}

/** An imported link as a plain line of text. */
export function asText(node: Section): Partial<Section> | undefined {
    if (node.type !== 'cta' || node.element !== 'a' || node.bindings || node.emblem) return;
    return { type: 'fragment', element: 'p', version: undefined, label: undefined, href: undefined, caption: node.label ?? '' };
}

/** What links on this page can jump to, named by the first words found there. */
export function places(tree: Section[]): [string, string][] {
    return descendants(tree).filter(node => node.anchor && !node.hidden).map(node => {
        const words = descendants([node]).map(item => item.title || item.caption).find(text => text.trim()) ?? names[node.type];
        return ['#' + node.anchor, 'This page · ' + (words.length > 48 ? words.slice(0, 47) + '…' : words)];
    });
}
