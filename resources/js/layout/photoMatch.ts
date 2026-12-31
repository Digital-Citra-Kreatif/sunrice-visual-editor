// A photo of the design is matched with one of the site by what it shows, not by its place in a
// list or by its name alone: many designs have a hero.webp, and they are not the same photo.
import { t } from '../lib/i18n.ts';
import { pictureAt, type ResponsivePhoto } from './localDesign.ts';
import type { Loss } from './lossReport';

/** What a photo looks like at 12 × 12, with its shape. */
export type Look = { shape: number; colors: number[] };
const side = 12;

export async function look(url: string): Promise<Look | undefined> {
    const image = new Image();
    image.src = url;
    try { await image.decode(); } catch { return; }
    if (!image.naturalWidth || !image.naturalHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = side;
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.imageSmoothingQuality = 'high';
    context.fillStyle = '#fff';
    context.fillRect(0, 0, side, side);
    context.drawImage(image, 0, 0, side, side);
    try {
        const { data } = context.getImageData(0, 0, side, side);
        return { shape: image.naturalWidth / image.naturalHeight, colors: Array.from(data).filter((_, i) => i % 4 !== 3) };
    } catch { return; }
}

/** 0 is the same photo; a smaller or recompressed copy stays under 6, another photo is far above it. */
export function distance(a: Look, b: Look): number {
    if (Math.abs(a.shape / b.shape - 1) > 0.02 || a.colors.length !== b.colors.length) return Infinity;
    return a.colors.reduce((sum, value, i) => sum + Math.abs(value - b.colors[i]), 0) / a.colors.length;
}

/** The one photo that shows the same. Two that do are the same photo twice: the first will do. */
export function same(photo: Look, choices: [string, Look][]): string | undefined {
    let best: string | undefined, least = 6;
    for (const [key, choice] of choices) {
        const far = distance(photo, choice);
        if (far < least) [best, least] = [key, far];
    }
    return best;
}

/** hero-scaled.webp and Hero.jpg are looked up under the same words. */
export function searchName(path: string): string {
    return path.split('/').pop()!.replace(/\.[a-z0-9]+$/i, '').replace(/[-_](?:scaled|\d+x\d+)$/i, '');
}

/** Rows to show: one for each different photo, with every place that uses it. */
export function photoRows(images: { path: string; alt: string }[]): { path: string; alt: string; at: number[] }[] {
    const rows = new Map<string, { path: string; alt: string; at: number[] }>();
    images.forEach(({ path, alt }, i) => {
        const row = rows.get(path);
        if (row) {
            row.at.push(i);
            row.alt ||= alt;
        } else rows.set(path, { path, alt, at: [i] });
    });
    return [...rows.values()];
}

/**
 * The field of every place, by screen, from the field of every photo. A screen whose own photo was
 * left out shows another one of the same place, and that is said: a place goes only when all are out.
 */
export function photoPlaces(images: ResponsivePhoto[], fields: Record<string, string>): { places: Record<string, string>; notes: Loss[] } {
    const places: Record<string, string> = {};
    const notes: Loss[] = [];
    images.forEach((image, i) => {
        const [desktop, tablet, phone] = [1440, 768, 390].map(width => pictureAt(image, width));
        const own = [desktop, tablet, phone].map(photo => fields[photo.path]);
        const shown = own[0] || own[1] || own[2];
        if (!shown) return;
        places[i] = shown;
        if (own[1]) places[i + '-tablet'] = own[1];
        if (own[2]) places[i + '-phone'] = own[2];
        const instead = own[0] ? t('computers') : own[1] ? t('tablets') : t('phones');
        [desktop, tablet, phone].forEach((photo, at) => {
            if (own[at] || (at && photo.path === desktop.path)) return;
            const screens = [t('computers'), t('tablets'), t('phones')][at];
            notes.push({ status: 'todo', kind: 'photo', what: photo.alt || photo.path.split('/').pop()!, where: t('Page'),
                todo: t('Its photo for :screens was left out, so they show the one for :others. Replace it on the canvas if it should differ.', { screens, others: instead }) });
        });
    });
    return { places, notes };
}
