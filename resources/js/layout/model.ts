import { t } from '../lib/i18n.ts';
import { kind } from './names.ts';

export function descendants(tree: Section[]): Section[] {
    const result: Section[] = [];
    function visit(node: Section) {
        result.push(node);
        node.children.forEach(visit);
    }
    tree.forEach(visit);
    return result;
}

export type SectionType = 'fragment' | 'cta' | 'article-header' | 'hero' | 'image' | 'card-group' | 'card';
export type Paint = Record<string, (string | number)[]>;
export type PaintScope = 'all' | 'desktop' | 'tablet' | 'phone';
export type Section = {
    id: string;
    type: SectionType;
    title: string;
    caption: string;
    field: string | null;
    /** How the presets of an imported page are drawn. Set once, on import. */
    edition?: 2 | 3;
    /** “Skip to content”: seen only with the keyboard. */
    skip?: true;
    /** A colour or a drawing without words. */
    shape?: true;
    /** The button that opens the links of the header on a small screen. */
    menu?: true;
    /** The first part shows, and folds the others open. */
    fold?: 'shut' | 'open';
    /** An icon to press: its words are for who can't see it. */
    quiet?: true;
    fonts?: string;
    emblem?: string;
    flow?: 'logos' | 'stories' | 'products' | 'slides' | 'steps' | 'metrics' | 'records' | 'facts' | 'feature' | 'stage' | 'services' | 'banner' | 'directory' | 'flush' | 'rail';
    masthead?: 'glass' | 'inset';
    anchor?: string;
    cover?: 'center' | 'bottom';
    sources?: Partial<Record<'phone' | 'tablet', { field: string; id: number }>>;
    media: number | null;
    spacing: 'compact' | 'normal' | 'roomy';
    children: Section[];
    bindings?: Partial<Record<'title' | 'caption' | 'label' | 'cards', string>> & { image?: { field: string; id: number; alt?: string; decorative?: boolean } };
    element?: string;
    cascade?: [number, number | null, Paint][];
    paint?: Paint;
    edits?: Partial<Record<PaintScope, Paint>>;
    version?: 1 | 2;
    label?: string;
    href?: string;
    styles?: Tokens;
    hidden?: boolean;
    alt?: string;
    decorative?: boolean;
};

export type Revision = { id: string | null; parent: string | null; savedAt: string | null; tree: Section[];
    /** The published version this was started from; null for the original page. */
    release?: string | null };
export type PendingSave = { workspace: string; base: string | null; /** The draft a new copy is a copy of, by its workspace. */ source?: string | null; operation: string; tree: Section[]; release?: string | null };

// Imported trees contain thousands of literal CSS tokens. Transport the same
// JSON bytes as an opaque body so generic form middleware need not rewrite each leaf.
export function draftPayload(save: PendingSave, scope?: string) {
    const payload = { ...save, scope };
    return save.workspace.startsWith('f5ed1700-') ? JSON.stringify(payload) : payload;
}

export class LayoutRequestError extends Error {
    readonly status: number;
    /** Looking at it again, with nothing changed, solves this. */
    readonly again: boolean;

    constructor(message: string, status: number, again = false) {
        super(message);
        this.status = status;
        this.again = again;
    }
}

/** What went wrong and what to do, where the server gives no words of its own. */
export function refusal(status: number): string {
    if (status === 401 || status === 419) return t('You are signed out. Your work is still here: sign in in another tab, then try again.');
    if (status === 403) return t('You may not do this. Ask an administrator for access.');
    if (status === 404) return t('This is no longer there, or you may not open it. Reload the page to see what is.');
    if (status === 413) return t('This is larger than the server takes. Remove something, then try again.');
    if (status === 429) return t('Too many requests in a short time. Wait a minute, then try again.');
    if (status >= 500) return t('The site had a problem. Your work is still here: try again in a minute, and tell an administrator if it stays.');
    return t('The server refused the request. Your work is still here: reload the page if trying again does not help.');
}

export async function layoutRequest<T>(url: string, body?: unknown, signal?: AbortSignal, importTicket?: string): Promise<T> {
    const token = document.cookie.split('; ').find(value => value.startsWith('XSRF-TOKEN='))?.slice(11) ?? '';
    const contentType = importTicket !== undefined ? 'text/plain' : typeof body === 'string' || body instanceof Blob ? 'application/octet-stream' : 'application/json';
    const response = await fetch(url, {
        credentials: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal,
        method: body === undefined ? 'GET' : 'POST',
        headers: {
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...(importTicket ? { 'X-Confirm-Import': importTicket } : {}),
            ...(body === undefined ? {} : { 'Content-Type': contentType, 'X-XSRF-TOKEN': decodeURIComponent(token) }),
        },
        body: typeof body === 'string' || body instanceof Blob ? body : JSON.stringify(body),
    });
    const data = await response.json().catch(reason => {
        // Cut off on the way: like any other lost connection.
        if (!(reason instanceof SyntaxError)) throw reason;
        // A page of a proxy, say. Whatever was asked for may not have happened.
        if (response.ok) throw new LayoutRequestError(t('The answer of the site could not be read, so this may not have been done. Your work is still here: reload the page to see, then try again.'), response.status);
        return {};
    });
    if (!response.ok && !(response.status === 409 && data.conflict)) {
        throw new LayoutRequestError(Object.values(data.errors ?? {}).flat().join(' ') || data.message || refusal(response.status), response.status, data.again === true);
    }
    return data as T;
}

export function moveSection(tree: Section[], index: number, shift: number): Section[] {
    const destination = index + shift;
    if (destination < 0 || destination >= tree.length) return tree;
    const result = tree.slice();
    [result[index], result[destination]] = [result[destination], result[index]];
    return result;
}

export function changes(before: Section[], after: Section[]): string[] {
    type Item = { label: string; position: string; values: Omit<Section, 'children'> };
    const flatten = (nodes: Section[], prefix = ''): Map<string, Item> => {
        const found = new Map<string, Item>();
        nodes.forEach(({ children, ...section }, index) => {
            found.set(section.id, { label: section.title || section.caption || section.label || kind(section), position: prefix + index, values: section });
            flatten(children, prefix + section.id + '/').forEach((value, id) => found.set(id, value));
        });
        return found;
    };
    const old = flatten(before);
    const next = flatten(after);
    const labels = { edition: t('look of the block'), skip: t('skip link'), shape: t('decoration'), menu: t('menu button'), fold: t('folding text'), quiet: t('icon button'), fonts: t('site fonts'), emblem: t('logo or icon'), flow: t('layout of the section'), masthead: t('layout of the menu'), anchor: t('place to jump to'), cover: t('layout of the cover'), sources: t('images per device'), bindings: t('content from the CMS'), element: t('kind of block'), paint: t('imported look'), edits: t('look'), cascade: t('imported look'), type: t('kind of section'), version: t('look of the block'), label: t('button text'), href: t('link'), title: t('heading'), caption: t('caption'), field: t('CMS field'), media: t('image'), spacing: t('spacing'), styles: t('look per device'), hidden: t('hidden'), alt: t('alt text'), decorative: t('decorative image') } as const;
    const display = (value: unknown) => {
        if (value === null || value === '') return t('empty');
        const text = value === undefined ? t('default') : value === true ? t('yes') : value === false ? t('no') : String(value);
        return '“' + (text.length > 100 ? text.slice(0, 100) + '…' : text) + '”';
    };
    /** The fields of the CMS it shows, by their names. */
    const sources = (bindings: Section['bindings']) => bindings && Object.values(bindings).map(source => typeof source === 'string' ? source : source.field).join(', ');
    const result: string[] = [];
    next.forEach((section, id) => {
        const previous = old.get(id);
        if (!previous) {
            result.push(t('Added: :name', { name: section.label }));
            if (section.values.bindings) result.push(section.label + ' · ' + t('Shows content from the CMS') + ': ' + display(sources(section.values.bindings)));
        } else {
            for (const field of Object.keys(labels) as (keyof typeof labels)[]) {
                const [prior, current] = [previous.values, section.values].map(values => field === 'bindings' ? sources(values.bindings) : values[field]);
                if (JSON.stringify(prior) !== JSON.stringify(current)) result.push(section.label + ' · '
                    // Sets of values (styles) mean nothing written out as data.
                    + ([prior, current].some(value => value !== null && typeof value === 'object') ? t(':setting changed', { setting: labels[field] })
                        : t(':setting changed from :before to :after', { setting: labels[field], before: display(prior), after: display(current) })));
            }
            if (section.position !== previous.position) result.push(t('Moved: :name', { name: section.label }));
        }
    });
    old.forEach((section, id) => {
        if (!next.has(id)) result.push(t('Removed: :name', { name: section.label }));
    });
    return result;
}

export type Size = 'base' | 'tablet' | 'phone';
export type Tokens = Partial<Record<Size, Record<string, string>>>;
export type EntryDraft = { title: string; version: number; review: string };
export type Picture = { id: number; url: string; alt: string; width: number | null; height: number | null; name?: string };
/** A change to one layer, or how to work it out from the layer as it is by then. */
export type Change = Partial<Section> | ((node: Section) => Partial<Section> | undefined);

export type Inline = {
    fontCss?: string;
    fontImport?: { url: string; faces: { family: string; sha256: string }[] } | null;
    library?: boolean;
    projectStyles?: { label:string; version:number; paint:Paint }[];
    pageRelease?: boolean;
    importRelease?: boolean;
    submitUrl?: string | null;
    canvasDraft?: string | null;
    mediaPicker?: string | null;
    importUrl?: string | null;
    kitUrl?: string | null;
    widths: Record<Size, number | null>;
    scope: string;
    locale: string;
    saveTitle: string;
    entry: EntryDraft | null;
    bindings?: {
        path: string;
        cards: Record<string, { id: string; title: string; caption: string }[]>;
    } | null;
    published: Record<string, string>;
    images: Record<string, Picture>;
    /** The panel's media library, for those who may see it. */
    mediaLibrary?: string | null;
    /** The library images in use, by reference: null for one that is gone. */
    pictures?: Record<string, Picture | null>;
    keep?(picture: Picture): void;
};

// Preserve the reserved import prefix across private workspaces and duplicated sections.
export function copyIdentity(source: string, fresh: string): string {
    const prefix = 'f5ed1700-';
    return source.startsWith(prefix) ? prefix + fresh.slice(prefix.length) : fresh;
}

export function duplicate(node: Section): Section {
    const { anchor, ...copy } = node;
    return { ...copy, id: copyIdentity(node.id, crypto.randomUUID()), children: node.children.map(duplicate) };
}

export function inherited(node: Section, size: Size, key: string): string {
    return (size === 'phone' ? node.styles?.tablet?.[key] : undefined)
        ?? (size !== 'base' ? node.styles?.base?.[key] : undefined)
        ?? (key === 'spacing' ? node.spacing : 'theme');
}

export function override(styles: Tokens = {}, size: Size, key: string, value: string): Tokens | undefined {
    const group = { ...styles[size], [key]: value };
    if (!value) delete group[key];
    const next = { ...styles, [size]: group };
    if (!Object.keys(group).length) delete next[size];
    return Object.keys(next).length ? next : undefined;
}

// The name and what it looks like are shown. The heading and the text are what a new section starts with, and are saved: the same in every language.
export const presets = {
    hero: [t('Hero'), 'Grow by the sea', 'Discover seeds that thrive in salt air.', t('Deep green background and cream text.')],
    'card-group': [t('Card grid'), 'From the nursery', '', t('Sand cards with terracotta lines.')],
    cta: [t('Call to action'), 'Visit the greenhouse', 'Plan a morning on the coast.', t('Apricot background.')],
    'article-header': [t('Article header'), 'A season in the dunes', 'Field notes from the spring trials', t('Terracotta letters and a heavier line on top.')],
};

export function preset(type: keyof typeof presets, version: 1 | 2): Section {
    const [, title, caption] = presets[type];
    const base = { field: null, media: null, spacing: 'normal' as const, children: [] };
    return {
        ...base, type, title, caption, version, id: crypto.randomUUID(),
        spacing: version === 1 ? 'normal' : 'roomy',
        ...(type === 'cta' && { label: 'Plan your visit', href: '/visit' }),
        children: type === 'card-group' ? ['Sea kale', 'Thrift', 'Fennel'].map((title, i) => ({
            ...base, type: 'card', id: crypto.randomUUID(), title, caption: ['Silver leaves', 'Pink blooms', 'Golden seeds'][i],
        })) : [],
    };
}

// Edition 2 changes the palette and one default only. Never replace instance content.
export function upgrade(node: Section, keepLocal = true): Section {
    return { ...node, version: 2, spacing: keepLocal && node.spacing === 'compact' ? 'compact' : 'roomy' };
}

export function withChildren(node: Section, children: Section[]): Section {
    const next = { ...node, children };
    if (node.cover && (children.length < 2 || children[0].element !== 'img')) delete next.cover;
    return next;
}

/** A new section goes under the top-level one that holds the selection, or last when nothing was chosen. */
export function insertSection(tree: Section[], selection: string, node: Section): Section[] {
    const at = tree.findIndex(item => descendants([item]).some(child => child.id === selection));
    return at < 0 ? [...tree, node] : [...tree.slice(0, at + 1), node, ...tree.slice(at + 1)];
}

/** The tree without a layer, and the layer to select after it: the next one, else the one before, else its group. */
export function removeSection(tree: Section[], id: string, parent?: Section): { tree: Section[]; next: string } | undefined {
    const at = tree.findIndex(node => node.id === id);
    if (at >= 0) return { tree: tree.filter(node => node.id !== id), next: (tree[at + 1] ?? tree[at - 1] ?? parent)?.id ?? '' };
    for (const [index, node] of tree.entries()) {
        const found = removeSection(node.children, id, node);
        if (found) return { tree: tree.map((item, i) => i === index ? withChildren(node, found.tree) : item), next: found.next };
    }
}

// A slot is the gap before an index in the original sibling list.
export function insertSibling(tree: Section[], siblings: Section[], source: number, slot: number): Section[] {
    if (!siblings[source] || !Number.isInteger(slot) || slot < 0 || slot > siblings.length
        || slot === source || slot === source + 1) return tree;
    if (tree === siblings) {
        const next = tree.slice();
        next.splice(source, 1);
        next.splice(slot > source ? slot - 1 : slot, 0, tree[source]);
        return next;
    }
    let changed = false;
    const next = tree.map(node => {
        if (!node.children.length) return node;
        const children = insertSibling(node.children, siblings, source, slot);
        if (children === node.children) return node;
        changed = true;
        return withChildren(node, children);
    });
    return changed ? next : tree;
}

export function resolved(node: Section, inline: Inline): Section {
    const map = node.bindings;
    if (!map) return node;
    const result = { ...node };
    for (const key of ['title','label','caption'] as const) {
        const field = map[key];
        if (field && Object.hasOwn(inline.published, field)) result[key] = inline.published[field];
    }
    if (map.image) {
        result.field = map.image.field;
        result.media = map.image.id;
        result.alt = map.image.alt;
        result.decorative = map.image.decorative;
    }
    return result;
}

export function publishedCards(node: Section, inline: Inline) {
    const key = node.bindings?.cards;
    const rows = key && inline.bindings?.cards[key];
    return Array.isArray(rows) ? rows : undefined;
}

export function mobileLinks(nodes: Section[], inline: Inline): Section[] {
    const links: Section[] = [];
    function visit(items: Section[]) {
        for (const item of items) {
            if (item.hidden) continue;
            if (item.element === 'a' && item.href) links.push(resolved(item, inline));
            visit(item.children);
        }
    }
    visit(nodes[0]?.element === 'a' ? nodes.slice(1) : nodes);
    return links;
}
