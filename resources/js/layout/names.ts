import type { Inline, PaintScope, Section, SectionType } from './model';
import { libraryId, pictureOf } from './pictures.ts';

/** What the editor calls things for people who don't write HTML. Stored values stay as they are. */
export const names: Record<SectionType, string> = {
    fragment: 'Imported block', cta: 'Call to action', 'article-header': 'Article header', hero: 'Hero', image: 'Image', 'card-group': 'Card group', card: 'Card',
};
const elements: Record<string, string> = {
    div: 'Block', section: 'Section', article: 'Article', main: 'Main content', aside: 'Side block', header: 'Header', footer: 'Footer', nav: 'Menu',
    figure: 'Figure', figcaption: 'Caption', p: 'Text', li: 'List item', ul: 'List', ol: 'Numbered list', img: 'Image', a: 'Link',
};

export function kind(node: Pick<Section, 'type' | 'element'>): string {
    if (!node.element) return names[node.type];
    return elements[node.element] ?? (/^h[1-6]$/.test(node.element) ? 'Heading ' + node.element[1] : names[node.type]);
}

/** The words a layer is recognised by on the page: what it says there, bound to the CMS or not, or what it is. */
export function layerName(node: Section, inline: Pick<Inline, 'published' | 'images' | 'pictures'>): string {
    const bound = (key: 'title' | 'label' | 'caption') => inline.published[node.bindings?.[key] ?? ''];
    if (node.type === 'image') {
        const source = node.bindings?.image;
        const field = source?.field ?? node.field ?? '';
        return (source ? source.alt : node.alt) || pictureOf(inline, field)?.alt || (libraryId(field) ? '' : field) || kind(node);
    }
    return bound('title') || (node.field && (inline.published[node.field] || node.field)) || node.title
        || (node.element ? bound('label') || node.label : '') || bound('caption') || node.caption || kind(node);
}

/** The devices this layer has values of its own for: what the same page looks like elsewhere depends on them. */
export function ownDevices(node?: Section): PaintScope[] {
    return (['desktop', 'tablet', 'phone'] as const).filter(device => Object.keys(node?.edits?.[device] ?? {}).length > 0
        || (device !== 'desktop' && (Object.keys(node?.styles?.[device] ?? {}).length > 0 || !!node?.sources?.[device])));
}

const clock = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** A time the server gives with its offset, in the reader's own: "25 Dec 2026, 09:12". */
export function moment(value?: string | null): string {
    const time = new Date(value ?? NaN);
    return Number.isNaN(time.getTime()) ? '' : clock.format(time);
}

export type Version = {
    savedAt: string;
    by: string;
    /** What its designer called it when sending it for review. */
    name: string | null;
    published: boolean;
    returned: { at: string; note: string } | null;
};

/** The one name a version has on every screen: what it was called, when it was saved and by whom. */
export function versionName(id: string | null | undefined, version?: Version): string {
    if (!id) return 'Original page';
    if (!version) return 'Version ' + id.slice(0, 6);
    return [version.name && '“' + version.name + '”', moment(version.savedAt), version.by,
        // Without a name, the short id tells two of the same minute apart.
        !version.name && id.slice(0, 6)].filter(Boolean).join(' · ');
}

/** What to say after publishing or restoring. */
export function published(fresh: boolean, result: { release: string | null; visible: boolean }): string {
    const what = fresh ? ['Published.', 'this version'] : ['Restored.', result.release ? 'the earlier version' : 'the original page'];
    return what[0] + (result.visible ? ' Visitors see ' + what[1] + ' now.'
        : ' Visitors may still see the page from before for a while. This screen has just tried again; if the page has not changed in a few minutes, ask your developer to clear the site’s page cache.');
}
