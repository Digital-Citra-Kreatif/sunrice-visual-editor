import { t } from '../lib/i18n.ts';
import type { Inline, PaintScope, Section, SectionType } from './model';
import { libraryId, pictureOf } from './pictures.ts';

/** What the editor calls things for people who don't write HTML. Stored values stay as they are. */
export const names: Record<SectionType, string> = {
    fragment: t('Imported block'), cta: t('Call to action'), 'article-header': t('Article header'), hero: t('Hero'), image: t('Image'), 'card-group': t('Card group'), card: t('Card'),
};
const elements: Record<string, string> = {
    div: t('Block'), section: t('Section'), article: t('Article'), main: t('Main content'), aside: t('Side block'), header: t('Header'), footer: t('Footer'), nav: t('Menu'),
    figure: t('Figure'), figcaption: t('Caption'), p: t('Text'), li: t('List item'), ul: t('List'), ol: t('Numbered list'), img: t('Image'), a: t('Link'),
};
/** On the buttons that add one. */
export const addNames = { card: t('Add a card'), hero: t('Add a hero'), image: t('Add an image'), 'card-group': t('Add a card group') };
export const deviceNames = { all: t('All screens'), desktop: t('Desktop'), tablet: t('Tablet'), phone: t('Mobile') };
export const onlyNames = { all: t('All screens'), desktop: t('Desktop only'), tablet: t('Tablet only'), phone: t('Mobile only') };
export const sideNames = { top: t('Top'), right: t('Right'), bottom: t('Bottom'), left: t('Left') };
/** Where a draft stands, by the word the server uses for it. */
export const stageNames = { Draft: t('Draft'), 'In review': t('In review'), 'Changes asked for': t('Changes asked for'), Approved: t('Approved'), Active: t('Live') };

export function kind(node: Pick<Section, 'type' | 'element'> & Partial<Pick<Section, 'shape' | 'menu' | 'fold'>>): string {
    if (node.shape) return t('Decoration');
    if (node.menu) return t('Menu button');
    if (node.fold) return t('Folding text');
    if (!node.element) return names[node.type];
    return elements[node.element] ?? (/^h[1-6]$/.test(node.element) ? t('Heading :level', { level: node.element[1] }) : names[node.type]);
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

const parts = { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' } as const;
// In the language of the panel. Its English is written the way the rest of the panel writes dates.
const language = typeof document !== 'undefined' && !document.documentElement.lang.startsWith('en') && document.documentElement.lang || 'en-GB';
const clock = new Intl.DateTimeFormat(language, parts);
const stopwatch = new Intl.DateTimeFormat(language, { ...parts, second: '2-digit' });

/** A time the server gives with its offset, in the reader's own: "25 Dec 2026, 09:12". */
export function moment(value?: string | null, exact = false): string {
    const time = new Date(value ?? NaN);
    return Number.isNaN(time.getTime()) ? '' : (exact ? stopwatch : clock).format(time);
}

export type Version = {
    savedAt: string;
    by: string;
    /** What its designer called it when sending it for review. */
    name: string | null;
    published: boolean;
    returned: { at: string; note: string } | null;
    /** The other copy of the site it came from in a file, and when it was published there. */
    origin: { host: string; at: string } | null;
};

/** The one name a version has on every screen: what it was called, when it was saved and by whom. */
export function versionName(id: string | null | undefined, version?: Version): string {
    if (!id) return t('Original page');
    if (!version) return t('Version :id', { id: id.slice(0, 6) });
    return [version.name && '“' + version.name + '”', moment(version.savedAt), version.by, version.origin && t('from :host', { host: version.origin.host }),
        // Without a name, the short id tells two of the same minute apart.
        !version.name && id.slice(0, 6)].filter(Boolean).join(' · ');
}

/** What is lost by publishing a version while a newer one is live. `at`: when that one was published here. */
export function undoes(at: string, version?: Version, live?: Version): { title: string; text: string } {
    const [from, now] = [version?.origin, live?.origin];
    if (from && now && Date.parse(from.at) < Date.parse(now.at)) {
        // To the second where the minute is the same.
        const exact = moment(from.at) === moment(now.at);
        return {
            title: t('This version is older than the live page.'),
            text: now.host === from.host
                ? t('It was published on :host on :date, and the live one on :live. Publishing it takes the page back to the older version.', { host: from.host, date: moment(from.at, exact), live: moment(now.at, exact) })
                : t('It was published on :host on :date, and the live one on :other on :live. Publishing it takes the page back to the older version.', { host: from.host, date: moment(from.at, exact), other: now.host, live: moment(now.at, exact) }),
        };
    }
    return {
        title: t('The live page is newer than the start of this version.'),
        text: t('It was published :date. Publishing this version undoes what was changed there, unless this version has it too.', { date: moment(at) }),
    };
}

/** What to say after publishing or restoring. */
export function published(fresh: boolean, result: { release: string | null; visible: boolean }): string {
    if (result.visible) return fresh ? t('Published. Visitors see this version now.')
        : result.release ? t('Restored. Visitors see the earlier version now.') : t('Restored. Visitors see the original page now.');
    return (fresh ? t('Published.') : t('Restored.')) + ' '
        + t('Visitors may still see the page from before for a while. This screen has just tried again; if the page has not changed in a few minutes, ask your developer to clear the site’s page cache.');
}
