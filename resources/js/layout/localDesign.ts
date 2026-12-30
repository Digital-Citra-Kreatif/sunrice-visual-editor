import { t } from '../lib/i18n.ts';
export type Typography = { color?: string; size?: number; weight?: number; line?: number };
export type Picture = { path: string; alt: string };
export const devices = ['Desktop', 'Tablet', 'Phone'] as const;
export type Device = (typeof devices)[number];
export type StyledText = Typography & { devices?: Partial<Record<Device, Typography>> };
export function device(width: number): Device {
    return width === 390 ? 'Phone' : width === 768 ? 'Tablet' : 'Desktop';
}
export function effective(style: StyledText, width: number): Typography {
    const { devices: overrides, ...base } = style;
    return { ...base, ...overrides?.[device(width)] };
}
export function changeStyle(style: StyledText, scope: Device | 'All', patch: Typography | null): StyledText | null {
    const { devices: old, ...base } = style;
    const next = { ...old };
    const clean = Object.fromEntries(Object.entries(patch ?? {}).filter(([, v]) => v !== undefined));
    if (scope !== 'All') {
        if (Object.keys(clean).length) next[scope] = clean;
        else delete next[scope];
    }
    const result: StyledText = scope === 'All' ? clean : base;
    if (Object.keys(next).length) result.devices = next;
    return Object.keys(result).length ? result : null;
}
export type ResponsivePhoto = Picture & { devices?: Partial<Record<Device, Picture>> };
export function pictureAt(image: ResponsivePhoto, width: number): Picture {
    return image.devices?.[device(width)] ?? { path: image.path, alt: image.alt };
}
export function changePicture(
    original: Picture,
    existing: ResponsivePhoto | undefined,
    scope: Device | 'All',
    patch: Picture | null,
): ResponsivePhoto | null {
    const { devices: prior, ...base } = existing ?? { ...original, devices: undefined };
    const next = { ...prior };
    if (scope !== 'All') {
        if (patch) next[scope] = patch;
        else delete next[scope];
    }
    const fallback = scope === 'All' ? (patch ?? original) : base;
    if (Object.keys(next).length) return { ...fallback, devices: next };
    return fallback.path === original.path && fallback.alt === original.alt ? null : fallback;
}
export type LocalDesign = { text: Record<number, StyledText>; images: Record<number, ResponsivePhoto> };
export const blankDesign = (): LocalDesign => ({ text: {}, images: {} });
export const sizes = [12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 56, 64, 72, 80, 96, 112, 128];
export const weights = [300, 400, 500, 600, 700, 800, 900];
export const leading = [1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8, 2];

// Always reconstruct CSS from checked primitives, including for restored drafts.
export function typography(style: Typography, standalone = false) {
    const { color, size, weight, line } = style;
    if (
        !style ||
        typeof style !== 'object' ||
        Array.isArray(style) ||
        Object.keys(style).some((k) => !['color', 'size', 'weight', 'line'].includes(k)) ||
        (color !== undefined && (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color))) ||
        (size !== undefined && !sizes.includes(size)) ||
        (weight !== undefined && !weights.includes(weight)) ||
        (line !== undefined && !leading.includes(line))
    )
        throw Error(t('This look of the text can’t be used. Choose another one.'));
    return [
        // Isolate a standalone paragraph from its parent's minimum line box.
        standalone && line && 'display:block',
        color && 'color:' + color,
        size && 'font-size:' + size + 'px',
        weight && 'font-weight:' + weight,
        line && 'line-height:' + line,
    ]
        .filter(Boolean)
        .map((x) => x + '!important;')
        .join('');
}
export function validateDesign(
    design: LocalDesign,
    count: number,
    images: Picture[],
    assets: Map<string, string>,
    budget: number,
) {
    function keys(map: object, length: number) {
        if (!map || typeof map !== 'object' || Array.isArray(map)) throw Error(t('The saved changes can’t be read. Start again from the website folder.'));
        const ids = Object.keys(map);
        if (ids.length > 500 || ids.some((key) => !/^(0|[1-9][0-9]*)$/.test(key) || +key >= length))
            throw Error(t('There are too many changes for this page, or they belong to another one. Start again from the website folder.'));
        return ids.map(Number);
    }
    for (const i of keys(design.text, count)) {
        const style = design.text[i];
        if (!style || typeof style !== 'object' || Array.isArray(style)) throw Error(t('This look of the text can’t be used. Choose another one.'));
        const { devices: overrides, ...base } = style;
        typography(base);
        if (overrides !== undefined) {
            if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) throw Error(t('The saved changes can’t be read. Start again from the website folder.'));
            for (const [name, entry] of Object.entries(overrides)) {
                if (!devices.includes(name as Device)) throw Error(t('The saved changes can’t be read. Start again from the website folder.'));
                typography(entry);
            }
        }
    }

    const totals = devices.map(() => budget);
    for (const i of keys(design.images, images.length)) {
        const { devices: overrides, ...base } = design.images[i];
        if (
            overrides !== undefined &&
            (!overrides ||
                typeof overrides !== 'object' ||
                Array.isArray(overrides) ||
                Object.keys(overrides).some((k) => !devices.includes(k as Device)))
        )
            throw Error(t('The saved changes can’t be read. Start again from the website folder.'));
        for (const picture of [base, ...Object.values(overrides ?? {})]) {
            if (
                !picture ||
                typeof picture.path !== 'string' ||
                !assets.has(picture.path) ||
                typeof picture.alt !== 'string' ||
                picture.alt.length > 500 ||
                Object.keys(picture).some((k) => k !== 'path' && k !== 'alt')
            )
                throw Error(t('One of the images can’t be found, or its alt text is too long. Check the images.'));
        }
        devices.forEach((name, index) => {
            const picture = overrides?.[name] ?? base;
            totals[index] += assets.get(images[i].path)!.length - assets.get(picture.path)!.length;
        });
    }
    if (totals.some((n) => n < 0)) throw Error(t('The images of this page are larger than 24 MB together. Use smaller ones.'));
}
