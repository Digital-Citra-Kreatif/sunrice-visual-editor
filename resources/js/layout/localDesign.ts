export type Typography = { color?: string; size?: number; weight?: number; line?: number };
export type Picture = { path: string; alt: string };
export type LocalDesign = { text: Record<number, Typography>; images: Record<number, Picture> };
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
        throw Error('Unsupported text style.');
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
        if (!map || typeof map !== 'object' || Array.isArray(map)) throw Error('Invalid design.');
        const ids = Object.keys(map);
        if (ids.length > 500 || ids.some((key) => !/^(0|[1-9][0-9]*)$/.test(key) || +key >= length))
            throw Error('Unknown or excessive design edits.');
        return ids.map(Number);
    }
    for (const i of keys(design.text, count)) typography(design.text[i]);
    for (const i of keys(design.images, images.length)) {
        const picture = design.images[i];
        if (
            !picture ||
            typeof picture.path !== 'string' ||
            !assets.has(picture.path) ||
            typeof picture.alt !== 'string' ||
            picture.alt.length > 500 ||
            Object.keys(picture).some((k) => k !== 'path' && k !== 'alt')
        )
            throw Error('Check local image paths and alt text.');
        budget += assets.get(images[i].path)!.length - assets.get(picture.path)!.length;
    }
    if (budget < 0) throw Error('Expanded assets exceed 24 MB.');
}
