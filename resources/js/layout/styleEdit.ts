import { t } from '../lib/i18n.ts';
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

/** Whether an image is as high as what holds it, whatever height is set for it. */
export function fillsPlace(paint: Paint): boolean {
    return !!paint['min-height'] && cssValue(paint['min-height']) === '100%';
}

/** The device without its own say in what is now set for all screens, down to one side of a shorthand. */
function giveWay(edits: Section['edits'], device: PaintScope, keys: string[]): Section['edits'] {
    const now = edits?.[device];
    if (!now) return edits;
    const gone = new Set(keys.flatMap(key => [key, ...Object.keys(expandSpacing({ [key]: ['px', 0] }))]));
    const left: Paint = {};
    for (const [name, token] of Object.entries(now)) {
        const parts = expandSpacing({ [name]: token });
        for (const [key, value] of Object.entries(Object.keys(parts).some(part => gone.has(part)) ? parts : { [name]: token })) {
            delete left[key];
            left[key] = value;
        }
    }
    for (const key of gone) delete left[key];
    // A shorthand taken apart can be more than the server allows: then the device keeps what it has.
    if (Object.keys(left).length > limit) return edits;
    const { [device]: _, ...others } = edits;
    return Object.keys(left).length ? { ...others, [device]: left } : others;
}

/**
 * One value of a device or of all screens. With the device on the canvas given, a value for all
 * screens takes the place of the one that device had: what people look at follows what they choose.
 * The other devices keep theirs (see keeps()).
 */
export function setPaint(node: Section, scope: PaintScope, key?: string, value?: Paint[string], device?: PaintScope): Partial<Section> {
    const edits = editPaint(node, scope, key, value);
    return { edits: scope === 'all' && key && value && device ? giveWay(edits, device, [key]) : edits };
}

/** The other devices where a value set for all screens doesn't show, because they have one of their own. */
export function keeps(node: Section, device: PaintScope): PaintScope[] {
    const all = Object.keys(expandSpacing(node.edits?.all ?? {}));
    return (['desktop', 'tablet', 'phone'] as const).filter(other => {
        const own = expandSpacing(node.edits?.[other] ?? {});
        return other !== device && all.some(key => own[key]);
    });
}

/** How high a line is for its text, as the proportion that replaces a fixed height. */
function proportion(paint: Paint, measured?: number): number | undefined {
    const size = paint['font-size']?.[0] === 'px' ? Number(paint['font-size'][1]) : measured;
    const line = paint['line-height'];
    return size && line?.[0] === 'px' ? Math.max(0.8, Math.min(3, Math.round(Number(line[1]) / size * 100) / 100)) : undefined;
}

/**
 * Another text size. A line height in pixels grows and shrinks with it, or large text would run into
 * itself. The measured size counts where the page doesn't give one in pixels.
 */
export function setFontSize(node: Section, scope: PaintScope, width: number, device: PaintScope, measured: number | undefined, value?: number): Partial<Section> {
    const change = setPaint(node, scope, 'font-size', value === undefined ? undefined : ['px', value], device);
    const next = { ...node, ...change };
    if (value === undefined) {
        // The line height made to go with the size leaves with it. One of its own, as in a project style, stays.
        const own = node.edits?.[scope]?.['line-height'];
        const without = setPaint(next, scope, 'line-height');
        return own?.[0] === 'number' && own[1] === proportion(paintAt({ ...node, ...without }, width, scope)) ? without : change;
    }
    // What only this device has stays with it: a height for all screens comes from what all screens share.
    const own = scope === 'all' && node.edits?.[device]?.['line-height'];
    const shared = proportion(paintAt(node, width, scope), measured);
    // A size only this device has says nothing about the text on the others: then a height that is never too low.
    const ratio = shared && scope === 'all' && node.edits?.[device]?.['font-size'] && paintAt(node, width, scope)['font-size']?.[0] !== 'px' ? Math.max(1.2, shared) : shared;
    const all = ratio && settable(next, scope, 'line-height') ? setPaint(next, scope, 'line-height', ['number', ratio], own ? undefined : device) : change;
    const kept = own && proportion(paintAt(node, width, device), measured);
    return kept ? setPaint({ ...next, ...all }, device, 'line-height', ['number', kept]) : all;
}

/** A project style over what the device has, in the style's order. None when it does not fit. */
export function projectStyle(node: Section, scope: PaintScope, paint: Paint, device?: PaintScope): Partial<Section> | undefined {
    const merged = { ...node.edits?.[scope] };
    for (const [key, value] of Object.entries(paint)) {
        delete merged[key];
        merged[key] = value;
    }
    if (Object.keys(merged).length > limit) return;
    const edits = { ...node.edits, [scope]: merged };
    return { edits: scope === 'all' && device ? giveWay(edits, device, Object.keys(paint)) : edits };
}

export const tokens = {
    spacing: ['compact', 'normal', 'roomy'], align: ['start', 'center', 'end'], scale: ['small', 'medium', 'large'],
    columns: ['one', 'two', 'three'], gap: ['small', 'medium', 'large'], fit: ['cover', 'contain'],
};
/** The ready-made choices in words: the same beside the layer and in the side panel. */
export const words: Record<string, string> = { compact: t('Compact'), normal: t('Normal'), roomy: t('Roomy'), start: t('Left'), center: t('Center'), end: t('Right'),
    small: t('Small'), medium: t('Medium'), large: t('Large'), one: t('One'), two: t('Two'), three: t('Three'), cover: t('Fill the frame'), contain: t('Show all of it'), fill: t('Stretch'), theme: t('Default') };
export const tokenNames: Record<Token, string> = { scale: t('Heading size'), align: t('Alignment'), columns: t('Columns'), gap: t('Card gap'), fit: t('Image fit'), spacing: t('Spacing') };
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
