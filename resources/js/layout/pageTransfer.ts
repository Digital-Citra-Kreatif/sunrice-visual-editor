import { t } from '../lib/i18n.ts';
import { staticPage } from './staticPage';
import { effective, pictureAt, typography, type LocalDesign, type Picture } from './localDesign';
import type { Inline } from './model';
import type { measure } from './measure';

// Only serialize the static dialect. The isolated importer validates this again,
// resolves CMS fields and signs the resulting tree before any draft is written.
export type PageSelection = {
    adapt: boolean;
    values: string[];
    design: LocalDesign;
    fields: Record<string, string>;
    widths: Inline['widths'];
};

const escape = (s: string) =>
    s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export function pageBundle(
    root: DocumentFragment,
    indices: WeakMap<Node, number>,
    styles: string[],
    images: Picture[],
    selection: PageSelection,
    logos?: WeakMap<Element, string>,
    measured?: Awaited<ReturnType<typeof measure>>,
    known = measured,
    paint?: number,
) {
    const { values, design, fields, widths } = selection;
    const adapted = selection.adapt ? staticPage(root, indices, styles, selection, logos, measured, known, paint) : undefined;
    if (adapted) {
        root = adapted.root;
        styles = adapted.styles;
    }
    const rules: string[] = [];
    const phone = widths.phone!;
    const tablet = widths.tablet!;
    const ranges = [
        '(min-width:' + (tablet + 1) + 'px)',
        '(min-width:' + (phone + 1) + 'px) and (max-width:' + tablet + 'px)',
        '(max-width:' + phone + 'px)',
    ];
    function write(node: Node): string {
        const i = indices.get(node);
        if (node.nodeType === 3)
            return i === undefined
                ? adapted?.keep.has(node)
                    ? escape(node.textContent ?? '')
                    : ''
                : escape(values[i]);
        if (node.nodeType !== 1) return '';
        const el = node as Element;
        const tag = el.localName;
        if (['meta', 'title', 'script', 'link', 'style', 'template'].includes(tag)) return '';
        if (!/^(figure|figcaption|section|main|div|header|footer|aside|nav|article|h[1-6]|p|ul|ol|li|a|img)$/.test(tag))
            throw Error(t('The page has a part that can’t be used here: <:tag>. Take it out, or copy only the text you need.', { tag }));
        if (el.hasAttribute('hidden')) throw Error(t('The page has hidden parts. Take them out of the file first.'));
        const attributes = new Map<string, string>();
        for (const name of ['id', 'class', 'style'])
            if (el.hasAttribute(name)) attributes.set(name, el.getAttribute(name)!);
        if (adapted && el.hasAttribute('data-fonts')) attributes.set('data-fonts', el.getAttribute('data-fonts')!);
        if (adapted && el.hasAttribute('data-edition')) attributes.set('data-edition', el.getAttribute('data-edition')!);
        if (adapted && el.hasAttribute('data-skip')) attributes.set('data-skip', 'true');
        if (adapted && el.hasAttribute('data-emblem')) attributes.set('data-emblem', el.getAttribute('data-emblem')!);
        if (adapted && el.hasAttribute('data-flow')) attributes.set('data-flow', el.getAttribute('data-flow')!);
        if (adapted && el.hasAttribute('data-masthead'))
            attributes.set('data-masthead', el.getAttribute('data-masthead')!);
        if (adapted && el.hasAttribute('data-anchor')) attributes.set('data-anchor', el.getAttribute('data-anchor')!);
        if (adapted && el.hasAttribute('data-cover')) attributes.set('data-cover', el.getAttribute('data-cover')!);
        for (const name of ['data-menu', 'data-fold', 'data-shape', 'data-quiet']) if (adapted && el.hasAttribute(name)) attributes.set(name, el.getAttribute(name)!);
        if (tag === 'a') attributes.set('href', el.getAttribute('href') ?? '');
        if (tag === 'img') {
            if (i === undefined || !fields[i]) throw Error(t('Choose a published image of the page for every image first.'));
            const photo = design.images[i] ?? images[i];
            attributes.set('src', fields[i]);
            attributes.set('alt', pictureAt(photo, 1440).alt);
            for (const device of ['phone', 'tablet']) {
                const field = fields[i + '-' + device];
                if (field && field !== fields[i]) attributes.set('data-' + device, field);
            }
        }
        for (const child of el.childNodes) {
            const index = indices.get(child);
            if (child.nodeType !== 3 || index === undefined || !design.text[index]) continue;
            if (el.childNodes.length !== 1) throw Error(t('This text shares its line with other text, so its look can’t be changed on its own. Undo that change first.'));
            const name = 'svcopy' + index;
            attributes.set('class', ((attributes.get('class') ?? '') + ' ' + name).trim());
            [1440, 768, 390].forEach((w, d) => {
                const css = typography(effective(design.text[index], w)).replaceAll('!important', '');
                if (css) rules.push('@media ' + ranges[d] + '{.' + name + '{' + css + '}}');
            });
        }
        const attrs = Array.from(attributes, ([k, v]) => ' ' + k + '="' + escape(v) + '"').join('');
        return (
            '<' +
            tag +
            attrs +
            (tag === 'img' ? '/>' : '>' + Array.from(el.childNodes, write).join('') + '</' + tag + '>')
        );
    }
    const body = Array.from(root.childNodes, write).join('');
    const css = [...styles, ...rules].join('\n');
    if (css.length > 100000 || /url\s*\(|@import|@font-face|image-set\s*\(/i.test(css + body))
        throw Error(t('The styles of this page are too large, or name files of other sites. Make them smaller, and choose the images from the CMS.'));
    const html = '<link rel="stylesheet" href="page.css"/>' + body;
    return {
        fonts: adapted?.root.firstElementChild?.getAttribute('data-fonts')?.split(',') ?? [],
        warnings: adapted?.warnings ?? [],
        /** Whether there was no room for some of the looks of the file. */
        left: adapted?.left ?? false,
        report: adapted?.report ?? [],
        counts: adapted?.counts,
        /** How many popups stay behind, and how many words are in them. */
        popups: adapted?.popups,
        /** Where the parts of the file stand, to compare the new page with. */
        plan: adapted?.plan,
        body: JSON.stringify({ html, files: [{ name: 'page.css', css: css.trim() || 'main{display:block}' }] }),
    };
}
