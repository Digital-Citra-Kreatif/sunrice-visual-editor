import { t } from '../lib/i18n.ts';
import type { Inline, Picture, Section } from './model';

// An image is either one of the page's published fields, by its name, or a file
// of the media library, by its record: "@media/12". The server looks the record up
// on every save, preview and publication; nothing here is taken for an address.

const reference = /^@media\/([1-9]\d{0,14})$/;

export function libraryField(id: number): string {
    return '@media/' + id;
}

export function libraryId(field: string | null | undefined): number | undefined {
    const match = reference.exec(field ?? '');
    return match ? Number(match[1]) : undefined;
}

/** The image to draw: undefined while a library image is being looked up, null when it is gone. */
export function pictureOf(inline: Pick<Inline, 'images' | 'pictures'>, field: string | null | undefined): Picture | null | undefined {
    if (!field) return undefined;
    return libraryId(field) ? inline.pictures?.[field] : inline.images[field];
}

/** The images to offer first: the page's fields, then the library images in use or just chosen. */
export function choices(inline: Pick<Inline, 'images' | 'pictures'>): [string, Picture][] {
    return [...Object.entries(inline.images), ...Object.entries(inline.pictures ?? {}).filter((entry): entry is [string, Picture] => !!entry[1])];
}

/** The library images a tree uses, on any device. */
export function libraryFields(tree: Section[]): string[] {
    const found = new Set<string>();
    function visit(node: Section) {
        if (node.type === 'image') for (const field of [node.field, node.sources?.tablet?.field, node.sources?.phone?.field]) {
            if (field && libraryId(field)) found.add(field);
        }
        node.children.forEach(visit);
    }
    tree.forEach(visit);
    return [...found];
}

export type LibraryItem = {
    id: number;
    filename: string;
    title?: string | null;
    alt?: string | null;
    translations?: Record<string, { alt?: string | null } | undefined>;
    mimeType: string;
    width: number | null;
    height: number | null;
    url: string | null;
};

/** A library file as the canvas draws it, or why a page can't show it. */
export function asPicture(item: LibraryItem | undefined, locale: string): Picture | string {
    if (!item?.url) return t('This image is no longer in the media library.');
    if (!/^image\/(?!svg|x-icon|vnd\.microsoft\.icon)/.test(item.mimeType)) return t('Choose a photo or picture (JPEG, PNG, WebP, GIF or AVIF). SVG files and icons can’t be used here.');
    return { id: item.id, url: item.url, name: item.title || item.filename, alt: item.translations?.[locale]?.alt || item.alt || '', width: item.width, height: item.height };
}

/** The files with these ids, from the panel's own picker, which checks who asks. */
export async function lookUp(endpoint: string, ids: number[], signal?: AbortSignal): Promise<LibraryItem[]> {
    const url = new URL(endpoint, location.origin);
    ids.forEach(id => url.searchParams.append('ids[]', String(id)));
    const response = await fetch(url, { signal, credentials: 'same-origin', cache: 'no-store', redirect: 'error', headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' } });
    if (!response.ok) throw new Error(response.status === 403 ? t('You don’t have access to the media library.') : t('The media library did not answer. Try again.'));
    const data = await response.json() as { items?: LibraryItem[] };
    return Array.isArray(data.items) ? data.items : [];
}
