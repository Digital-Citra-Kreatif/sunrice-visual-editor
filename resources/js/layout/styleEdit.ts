import { inherited, override, type Inline, type Paint, type PaintScope, type Section, type Size } from './model.ts';
import { libraryId } from './pictures.ts';
import { activePaint, cssValue, editPaint, expandSpacing } from './paint.ts';

// The one way a layer's style or image changes, from the canvas toolbar and
// from the side panel. Each function answers the change to patch the layer with.

/** The most values one device may have of its own on an imported element, as the server allows. */
export const limit = 32;

export function paintAt(node: Section, width: number, scope: PaintScope): Paint {
    return expandSpacing(activePaint(node, width, scope));
}

/** Whether this value can still be set for the device: one it already has always can. */
export function settable(node: Section, scope: PaintScope, key: string): boolean {
    const local = node.edits?.[scope] ?? {};
    return !!local[key] || Object.keys(local).length < limit;
}

export function setPaint(node: Section, scope: PaintScope, key?: string, value?: Paint[string]): Partial<Section> {
    return { edits: editPaint(node, scope, key, value) };
}

/** A project style over what the device has, in the style's order. None when it does not fit. */
export function projectStyle(node: Section, scope: PaintScope, paint: Paint): Partial<Section> | undefined {
    const merged = { ...node.edits?.[scope] };
    for (const [key, value] of Object.entries(paint)) {
        delete merged[key];
        merged[key] = value;
    }
    return Object.keys(merged).length > limit ? undefined : { edits: { ...node.edits, [scope]: merged } };
}

export const tokens = {
    spacing: ['compact', 'normal', 'roomy'], align: ['start', 'center', 'end'], scale: ['small', 'medium', 'large'],
    columns: ['one', 'two', 'three'], gap: ['small', 'medium', 'large'], fit: ['cover', 'contain'],
};
/** The ready-made choices in words: the same beside the layer and in the side panel. */
export const words: Record<string, string> = { compact: 'Compact', normal: 'Normal', roomy: 'Roomy', start: 'Left', center: 'Center', end: 'Right',
    small: 'Small', medium: 'Medium', large: 'Large', one: 'One', two: 'Two', three: 'Three', cover: 'Fill the frame', contain: 'Show all of it', fill: 'Stretch', theme: 'Default' };
export const tokenNames: Record<Token, string> = { scale: 'Heading size', align: 'Alignment', columns: 'Columns', gap: 'Card gap', fit: 'Image fit', spacing: 'Spacing' };
export type Token = keyof typeof tokens;

export function hasToken(node: Section, key: Token): boolean {
    return key === 'fit' ? node.type === 'image' : key === 'scale' ? node.type !== 'image'
        : ['gap', 'columns'].includes(key) ? node.type === 'card-group' : true;
}

/** The value a section has of its own on this device, and the one it shows. */
export function tokenAt(node: Section, size: Size, key: Token): { own: string; shown: string } {
    const own = key === 'spacing' && size === 'base' ? node.spacing : node.styles?.[size]?.[key] ?? '';
    return { own, shown: own || inherited(node, size, key) };
}

export function setToken(node: Section, size: Size, key: Token, value: string): Partial<Section> {
    return key === 'spacing' && size === 'base' ? { spacing: (value || 'normal') as Section['spacing'] }
        : { styles: override(node.styles, size, key, value) };
}

/** Whether tablets and phones may show another image than the desktop's. */
export function perDevice(node: Section, inline: Inline): boolean {
    return !!inline.pageRelease && node.element === 'img' && !node.bindings?.image;
}

/** Another image, published on the page or from the library, in this one's place, on every device that has none of its own. */
export function setImage(node: Section, inline: Inline, field: string): Partial<Section> | undefined {
    const mapped = node.bindings?.image;
    const chosen = libraryId(field);
    const id = chosen ?? inline.images[field].id;
    if (field === (mapped?.field ?? node.field) && id === (mapped?.id ?? node.media)) return;
    if (chosen) {
        // The old description is not this picture's: it starts with the library's own.
        const { image: _, ...bindings } = node.bindings ?? {};
        return { field, media: id, alt: undefined, decorative: undefined, ...(mapped && { bindings: Object.keys(bindings).length ? bindings : undefined }) };
    }
    if (node.element && inline.pageRelease && !mapped) return { field, media: id };
    if (inline.bindings && (mapped || inline.images[node.field ?? '']?.id === node.media)) return { bindings: { ...node.bindings, image: { field, id } } };
    return { field, media: id, alt: undefined, decorative: undefined };
}

/** The image of one smaller device. Without a field, the desktop's again. */
export function setSource(node: Section, inline: Inline, device: 'tablet' | 'phone', field?: string): Partial<Section> {
    const sources = { ...node.sources };
    if (field) sources[device] = { field, id: libraryId(field) ?? inline.images[field].id };
    else delete sources[device];
    return { sources: Object.keys(sources).length ? sources : undefined };
}

export function describeImage(node: Section, values: Pick<Section, 'alt' | 'decorative'>): Partial<Section> {
    const mapped = node.bindings?.image;
    return mapped ? { bindings: { ...node.bindings, image: { ...mapped, ...values } } } : values;
}

/** Colors to offer: those of the project's styles, by name, then those already on the page. */
export function palette(styles: Inline['projectStyles'], tree: Section[], max = 14): { hex: string; name: string }[] {
    const found = new Map<string, string>();
    const collect = (paint: Paint | undefined, name?: string) => {
        for (const key of ['color', 'background-color', 'border-color']) {
            const value = paint?.[key];
            if (value?.[0] !== 'hex' || !cssValue(value)) continue;
            const hex = full(String(value[1]));
            if (hex.length === 6 && !found.has(hex) && found.size < max) found.set(hex, name ?? '#' + hex);
        }
    };
    styles?.forEach(style => collect(style.paint, style.label));
    const visit = (node: Section) => {
        if (found.size >= max) return;
        node.cascade?.forEach(rule => collect(rule[2]));
        collect(node.paint);
        Object.values(node.edits ?? {}).forEach(paint => collect(paint));
        node.children.forEach(visit);
    };
    tree.forEach(visit);
    return [...found].map(([hex, name]) => ({ hex, name }));
}

/** #abc as aabbcc. Eight digits, the last two of them transparency, stay. */
export function full(hex: string): string {
    return hex.length === 3 ? hex.split('').map(digit => digit + digit).join('') : hex;
}

const paddings = [12, 24, 48];
/** The spacing choice whose space is nearest to a dragged one. */
export function nearestSpacing(px: number): Section['spacing'] {
    const distance = paddings.map(value => Math.abs(value - px));
    return tokens.spacing[distance.indexOf(Math.min(...distance))] as Section['spacing'];
}

/** The layer without its own values for these properties on this device: what it shows without them counts again. */
export function clearPaint(node: Section, scope: PaintScope, keys: string[]): Partial<Section> {
    return keys.reduce<Partial<Section>>((data, key) => setPaint({ ...node, ...data }, scope, key), { edits: node.edits });
}

/**
 * Whether a value set here does not show: a recognised page layout (a cover, a slide
 * row, a page header) sets some of its own over it.
 */
export function overruled(values: Paint, measured: Record<string, number>): boolean {
    return Object.entries(values).some(([key, [kind, value]]) => {
        const seen = measured[key];
        if (seen === undefined) return false;
        if (kind === 'px') return values[key].length === 2 && Math.abs(seen - Number(value)) > 1;
        return kind === 'hex' && full(String(value)).length === 6 && seen !== parseInt(full(String(value)), 16);
    });
}
