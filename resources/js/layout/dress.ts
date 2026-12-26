import type { Box, Look, Looks, Measurement } from './measure';
import { area, bottom, drawn, kept, right, shared, type Shaped } from './structure.ts';

// Writes measured looks as rules of the closed style dialect, for the parts no section preset
// covers. Rows and columns come out as a grid, gaps as margins. Parts that lie over each other are
// placed on the lines of their own section, so that none of them can leave it.

type Rules = Map<string, string>;
const px = (value: number, most = 320) => Math.min(most, Math.max(0, Math.round(value))) + 'px';
/** A size of the wide screen, which gets smaller with the screens between it and a tablet. */
const fluid = (value: string, least: number): string => {
    const size = /^(\d+)px$/.exec(value);
    return size && +size[1] > least ? 'clamp(' + least + 'px,' + Math.round(+size[1] / 14.4 * 100) / 100 + 'vw,' + size[1] + 'px)' : value;
};
const number = (value: string | undefined) => parseFloat(value ?? '') || 0;

/** “#rrggbb” or “#rrggbbaa”, or nothing for a colour that shows nothing or isn't one. */
export function hex(value: string | undefined): string | undefined {
    const parts = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(value ?? '');
    if (!parts || parts[4] === '0') return;
    const two = (n: number) => Math.round(n).toString(16).padStart(2, '0');
    return '#' + parts.slice(1, 4).map(part => two(+part)).join('') + (parts[4] ? two(+parts[4] * 255) : '');
}
const channels = (color: string) => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
/** A colour with transparency, as it looks on what is behind it. */
export function over(color: string, back: string): string {
    if (color.length < 9) return color;
    const alpha = parseInt(color.slice(7), 16) / 255;
    const under = channels(back);
    return '#' + channels(color).map((c, i) => Math.round(c * alpha + under[i] * (1 - alpha)).toString(16).padStart(2, '0')).join('');
}
function light(color: string): number {
    const [r, g, b] = channels(color).map(c => (c /= 255, c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string): number {
    const [x, y] = [light(a), light(b)].sort((m, n) => n - m);
    return (x + 0.05) / (y + 0.05);
}

/** The same colour, made as much darker or lighter as it takes to be read on this ground. */
export function nudge(color: string | undefined, ground: string, least: number): string {
    if (!color || contrast(over(color, ground), ground) < 1.5) return readable(color, ground, least);
    const own = over(color, ground), to = light(ground) > 0.35 ? '00' : 'ff';
    for (let part = 0; part <= 20; part++) {
        const next = over('#' + to.repeat(3) + Math.round(part / 20 * 255).toString(16).padStart(2, '0'), own);
        if (contrast(next, ground) >= least) return part ? next : color;
    }
    return readable(undefined, ground, least);
}

/** The colour itself where it can be read on this ground, or else dark or white. */
export function readable(color: string | undefined, ground: string, least: number): string {
    return color && contrast(over(color, ground), ground) >= least ? color : light(ground) > 0.35 ? '#202933' : '#ffffff';
}

/** The first straight gradient of a drawing, with at most four of its colours, as the server takes it. */
function gradient(image: string, box: Box): { rule: string; colors: string[] } | undefined {
    const at = image.indexOf('linear-gradient(');
    if (at < 0 || image.startsWith('repeating', at - 10)) return;
    let depth = 0, end = at + 15;
    for (; end < image.length; end++) if (image[end] === '(') depth++; else if (image[end] === ')' && !--depth) break;
    const parts = image.slice(at + 16, end).split(/, (?![^(]*\))/);
    const way = /^(?:(-?[\d.]+)deg|to ([a-z ]+))$/.exec(parts[0]);
    if (way) parts.shift();
    const corners: Record<string, number> = { top: 0, right: 90, bottom: 180, left: 270, 'right top': 45, 'top right': 45, 'right bottom': 135, 'bottom right': 135, 'left bottom': 225, 'bottom left': 225, 'left top': 315, 'top left': 315 };
    const angle = way?.[1] ? ((Math.round(+way[1]) % 360) + 360) % 360 : corners[way?.[2] ?? 'bottom'] ?? 180;
    const long = angle % 180 === 0 ? box.height : angle % 180 === 90 ? box.width : Math.hypot(box.width, box.height);
    const spot = (text: string) => {
        const found = /^(?:calc\()?(-?[\d.]+)(%|px)(?: ([+-]) ([\d.]+)px\)?)?$/.exec(text.split(' ').slice(text.startsWith('calc') ? 0 : 0, text.startsWith('calc') ? 3 : 1).join(' '));
        return found ? Math.min(100, Math.max(0, Math.round((found[2] === '%' ? +found[1] : +found[1] / long * 100) + (found[4] ? (found[3] === '-' ? -1 : 1) * +found[4] / long * 100 : 0)))) : undefined;
    };
    const stops = parts.map(part => {
        const found = /^(rgba?\([^)]+\))(?: (.+))?$/.exec(part);
        const color = found && (hex(found[1]) ?? '#' + (/\d+, \d+, \d+/.exec(found[1])?.[0].split(', ').map(n => (+n).toString(16).padStart(2, '0')).join('') ?? '000000') + '00');
        return { color, at: found?.[2] ? spot(found[2]) : undefined as number | undefined };
    }).filter(stop => stop.color) as { color: string; at?: number }[];
    if (stops.length < 2 || stops.length !== parts.length) return;
    stops[0].at ??= 0;
    stops.at(-1)!.at ??= 100;
    for (let n = 1; n < stops.length - 1; n++) if (stops[n].at === undefined) {
        const next = stops.findIndex((stop, m) => m > n && stop.at !== undefined);
        stops[n].at = Math.round(stops[n - 1].at! + (stops[next].at! - stops[n - 1].at!) / (next - n + 1));
    }
    // Without a colour that shows, transparent is that of its neighbour: some browsers draw a grey between them.
    stops.forEach((stop, n) => { if (stop.color === '#00000000') stop.color = (stops[n + 1] ?? stops[n - 1]).color.slice(0, 7) + '00'; });
    const few = stops.length > 4 ? [0, 1, 2, 3].map(n => stops[Math.round(n * (stops.length - 1) / 3)]) : stops;
    const simple = few.length === 2 && few[0].at === 0 && few[1].at === 100;
    return { rule: 'linear-gradient(' + angle + 'deg,' + few.map(stop => stop.color + (simple ? '' : ' ' + stop.at + '%')).join(',') + ')', colors: few.map(stop => stop.color) };
}

/** The background of a look: one colour, or a gradient. */
function ground(look: Look): { rules: Rules; solid?: string; /** From light to dark: what is behind words depends on where they are. */ mixed?: true } {
    const rules: Rules = new Map();
    // Painted inside its letters, it is no ground.
    if (look.style['background-clip'] === 'text') return { rules };
    const image = gradient(look.style['background-image'], look);
    const plain = hex(look.style['background-color']);
    if (plain) rules.set('background-color', plain);
    if (image) rules.set('background-image', image.rule);
    if (image && image.colors.every(color => color.length === 7) && image.colors.some(color => contrast(color, image.colors[0]) > 2.5)) return { rules, mixed: true };
    // The colour words are read on: the one a gradient has most of where it is solid.
    const under = image && image.colors.every(color => color.length === 7) ? image.colors[0] : undefined;
    return { rules, solid: under ?? plain };
}

/** The colour of the letters. Of letters filled with a gradient, its first colour. */
function ink(look: Look): string | undefined {
    const filled = look.style['background-clip'] === 'text' && /rgba?\([^)]+\)/.exec(look.style['background-image']);
    return hex(filled ? filled[0] : look.style.color);
}

/** Lines and corners. */
function edges(look: Look): Rules {
    const rules: Rules = new Map();
    for (const side of ['top', 'right', 'bottom', 'left']) {
        const width = Math.round(number(look.style['border-' + side + '-width']));
        const style = look.style['border-' + side + '-style'];
        const color = hex(look.style['border-' + side + '-color']);
        if (width > 0 && width <= 16 && color && /^(solid|dashed|dotted)$/.test(style)) rules.set('border-' + side, width + 'px ' + style + ' ' + color);
    }
    const corners = ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map(corner => look.style['border-' + corner + '-radius']);
    if (corners.some(corner => number(corner) > 0)) {
        const round = corners.map(corner => corner.endsWith('%') ? px(number(corner) / 100 * look.width) : px(number(corner)));
        rules.set('border-radius', new Set(round).size === 1 ? round[0] : round.join(' '));
    }
    const shadow = /^(rgba?\([^)]+\)) (-?\d{1,2})px (-?\d{1,2})px (\d{1,2})px 0px$/.exec(look.style['box-shadow']);
    const color = shadow && hex(shadow[1]);
    if (color && +shadow[4] <= 48) rules.set('box-shadow', shadow.slice(2, 5).map(n => n + 'px').join(' ') + ' ' + color);
    return rules;
}

function letters(look: Look, size = look): Rules {
    const { style } = look;
    const rules: Rules = new Map();
    rules.set('font-size', Math.min(160, Math.max(8, Math.round(number(style['font-size'])))) + 'px');
    rules.set('font-weight', /^[1-9]00$/.test(style['font-weight']) ? style['font-weight'] : '400');
    const line = Math.round(number(style['line-height']));
    // As a share of the letters, so that it follows them.
    const share = Math.round(line / Math.round(number(style['font-size'])) * 1000) / 1000;
    rules.set('line-height', share >= 0.8 && share <= 3 ? String(share) : '1.25');
    const spacing = Math.round(number(style['letter-spacing']) * 100) / 100;
    rules.set('letter-spacing', Math.min(16, Math.max(-4, spacing)) + 'px');
    rules.set('text-transform', /^(uppercase|lowercase|capitalize)$/.test(style['text-transform']) ? style['text-transform'] : 'none');
    rules.set('font-style', style['font-style'] === 'italic' ? 'italic' : 'normal');
    rules.set('text-align', /^(center|right|end|justify)$/.test(size.style['text-align']) ? size.style['text-align'] : 'left');
    return rules;
}

export type Arrangement = { rules: Rules; kind: 'stack' | 'row' | 'grid'; /** What goes before each part of a row besides its gap, and after the last. */ pushed?: { before: (string | undefined)[]; after?: string }; /** Lines of equal parts under each other. */ cells?: boolean };

const besides = (own: Box, boxes: Look[]) => boxes.filter(box => box.y < own.y + own.height - 2 && box.y + box.height > own.y + 2);

/** Its part of a row, in whole percents: rounded up so that its words fit, unless the row would then be too full. */
function share(own: Look, boxes: Look[], inner: Box, gap: number, least?: number): string {
    const row = besides(own, boxes).map(box => Math.ceil(box.width / inner.width * 100));
    // What stood on one line may have all that the others leave, so that it never gets less than it needs.
    // They keep their size on the narrowest window this is for. There it goes on to a line of its own, not below them.
    if (least !== undefined) {
        const others = besides(own, boxes).reduce((sum, box) => sum + (box === own ? 0 : box.width), gap * (row.length - 1));
        const free = [least, inner.width].map(width => Math.floor((width - others) / width * 100)).find(part => part >= own.width / inner.width * 100);
        return Math.min(100, free ?? 100) + '%';
    }
    const full = row.reduce((sum, part) => sum + part, 0) / 100 * inner.width + gap * (row.length - 1) > inner.width;
    return Math.min(100, Math.max(1, Math[full ? 'floor' : 'ceil'](own.width / inner.width * 100))) + '%';
}

/** Where a box stands in a row that stretches, if it isn't as high as the row. A picture never fills it: it would be pulled out of shape. */
function upright(own: Look, boxes: Look[]): string | undefined {
    const row = besides(own, boxes);
    const above = own.y - Math.min(...row.map(box => box.y)), below = Math.max(...row.map(box => box.y + box.height)) - own.y - own.height;
    if (above + below <= 2) return own.ratio === undefined ? undefined : 'flex-start';
    return Math.abs(above - below) <= 4 ? 'center' : below <= 4 ? 'flex-end' : 'flex-start';
}

/** Room for the longest word, also in another font. A word broken in two can't be read. */
const longest = (el: Element, look: Look) => Math.max(0, ...(el.textContent ?? '').split(/[\s-]+/).map(word => word.length)) * (number(look.style['font-size']) * (/^[6-9]/.test(look.style['font-weight']) ? 0.66 : 0.6) + number(look.style['letter-spacing']));

/** How boxes stand together: one under the other, in a row, or in columns. Nothing when it is none of these. */
export function arrange(boxes: Box[], inner: Box, style: Record<string, string> = {}): Arrangement | undefined {
    // A track that runs out of its frame needs a script to slide. Its parts would only be squeezed.
    if (boxes.some(box => box.x < inner.x - inner.width * 0.05 || box.x + box.width > inner.x + inner.width * 1.05)) return;
    const rows: Box[][] = [];
    const wide = (box: Box) => box.width >= inner.width * 0.9;
    for (const box of boxes) {
        const row = rows.at(-1);
        const last = row?.at(-1);
        const beside = last && box.x >= last.x + last.width - 2 && box.y < last.y + last.height - 2 && box.y + box.height > last.y + 2;
        if (beside) row!.push(box);
        // Bands over the whole width may reach over each other a little; they are still a stack.
        else if (last && box.y < Math.max(...row!.map(item => item.y + item.height)) - 2 && !(wide(box) && row!.every(wide) && box.y > last.y + last.height / 2)) return;
        else rows.push([box]);
    }
    const columns = Math.max(...rows.map(row => row.length));
    if (columns < 2) return { kind: 'stack', rules: new Map([['display', 'block']]) };
    const align = /^(center|start|end|baseline|flex-start|flex-end)$/.test(style['align-items']) ? style['align-items'] : 'stretch';
    const first = rows.find(row => row.length === columns)!;
    const gaps = first.slice(1).map((box, i) => box.x - first[i].x - first[i].width);
    const between = rows.slice(1).map((row, i) => Math.min(...row.map(box => box.y)) - Math.max(...rows[i].map(box => box.y + box.height)));
    const rules: Rules = new Map();
    const used = first.at(-1)!.x + first.at(-1)!.width - first[0].x;
    const even = Math.max(...gaps) - Math.min(...gaps) <= 3;
    const same = Math.max(...first.map(box => box.width)) - Math.min(...first.map(box => box.width)) <= 0.03 * inner.width;
    const lined = rows.every(row => row.every((box, i) => Math.abs(box.x - first[i].x) <= 8));
    // Words set by hand in a grid also stand beside each other, but no row would wrap like that:
    // what comes first on the next line would still have fitted on this one.
    const gap = Math.max(0, Math.min(...gaps));
    const wraps = rows.every((row, i) => !rows[i + 1] || row.reduce((sum, box) => sum + box.width + gap, rows[i + 1][0].width) > inner.width - 4);
    if (!lined && !wraps) return;
    // A heading over all of the columns would be squeezed into the first of them.
    if (rows.some(row => row.length < columns && row.some((box, i) => box.width > first[i].width * 1.1 + 8))) return;
    // A narrow column that isn't like the others is as wide as its words; another font would break them.
    const roomy = Math.min(...first.map(box => box.width)) >= (same ? 90 : 120);
    if (even && lined && roomy && gaps[0] <= 160 && used >= inner.width * 0.9 && columns <= 6 && (same || columns <= 4)) {
        const most = Math.max(...first.map(box => box.width));
        const tracks = first.map(box => Math.max(0.1, Math.round(box.width / most * 100) / 100) + 'fr');
        rules.set('display', 'grid');
        rules.set('grid-template-columns', same ? 'repeat(' + columns + ',1fr)' : tracks.join(' '));
        rules.set('column-gap', px(Math.min(...gaps)));
        rules.set('row-gap', px(between.length ? Math.min(...between) : 0));
        rules.set('align-items', align);
        return { kind: 'grid', rules };
    }
    // Names with what they say beside them, line after line: each name keeps its width.
    if (lined && rows.length > 1 && columns <= 4 && !same && used >= inner.width * 0.9 && gaps.every(gap => gap <= 160) && rows.some(row => row.length === columns && row !== first)) {
        rules.set('display', 'grid').set('grid-template-columns', first.map((box, i) => Math.min(1920, Math.ceil(box.width + (box.width < 160 ? gaps[i] ?? 0 : 0))) + (box.width < 160 ? 'px' : 'fr')).join(' '));
        rules.set('column-gap', '0px').set('row-gap', px(Math.min(...between))).set('align-items', align);
        if (first.some(box => box.width >= 160)) return { kind: 'grid', rules };
    }
    rules.delete('grid-template-columns');
    rules.set('display', 'flex');
    // A few icons or short words side by side stay so.
    rules.set('flex-wrap', rows.length === 1 && boxes.every(box => box.width <= 64) && used <= inner.width + 4 ? 'nowrap' : 'wrap');
    const spread = first[0].x - inner.x <= 4 && inner.x + inner.width - first.at(-1)!.x - first.at(-1)!.width <= 4;
    const middle = Math.abs((first[0].x - inner.x) - (inner.x + inner.width - first.at(-1)!.x - first.at(-1)!.width)) <= 4;
    rules.set('justify-content', spread && used >= inner.width * 0.9 ? 'space-between' : middle ? 'center' : first[0].x - inner.x > inner.width * 0.4 ? 'flex-end' : 'flex-start');
    rules.set('column-gap', px(Math.min(...gaps), spread ? 16 : 320));
    const widest = Math.max(...gaps);
    let pushed: Arrangement['pushed'];
    // A logo, and all the rest at the other end: the widest gap takes what is left, the others stay as they were.
    // So does the one gap of two parts, when it is wider than a gap can be set.
    const lead = first[0].x - inner.x, tail = inner.x + inner.width - first.at(-1)!.x - first.at(-1)!.width;
    const far = gaps.length === 1 && !spread && widest > 320 && lead <= 320 && tail <= 320;
    if (rows.length === 1 && (widest - Math.min(...gaps) > 24 || far) && (spread || widest > inner.width * 0.25)) {
        const least = Math.min(...gaps, 16);
        rules.set('justify-content', 'flex-start').set('column-gap', px(least));
        pushed = { before: [lead > 4 ? px(lead, 320) : undefined, ...gaps.map((gap, i) => i === gaps.indexOf(widest) ? 'auto' : gap - least > 2 ? px(gap - least, 320) : undefined)], after: tail > 4 ? px(tail, 320) : undefined };
    }
    // Pieces of one line, with and without a space between them.
    else if (rows.length === 1 && !spread && gaps.some(gap => gap - Math.min(...gaps) > 2))
        pushed = { before: [undefined, ...gaps.map(gap => gap - Math.min(...gaps) > 2 ? px(gap - Math.min(...gaps), 320) : undefined)] };
    // One line that starts or ends away from its edge does so here too.
    if (rows.length === 1 && !pushed?.after) {
        const way = rules.get('justify-content');
        if (way === 'flex-start' && lead > 4 || way === 'flex-end' && tail > 4) {
            pushed ??= { before: first.map(() => undefined) };
            if (way === 'flex-start') pushed.before[0] ??= px(lead, 320); else pushed.after = px(tail, 320);
            // Large parts shrink a little, before the last of them would go below the first.
            if (boxes.some(box => box.width > 200)) rules.set('flex-wrap', 'nowrap');
        }
    }
    rules.set('row-gap', px(between.length ? Math.min(...between) : 8));
    rules.set('align-items', align);
    return { kind: 'row', rules, pushed, ...(rows.length > 1 && lined && same ? { cells: true } : {}) };
}

/** What every part of such a page starts from (resources/css/edition-3.css). It isn't said again. */
const start: Record<string, string> = {
    'letter-spacing': '0px', 'text-transform': 'none', 'font-style': 'normal', 'text-align': 'left', 'text-decoration': 'none', 'border-radius': '0px',
    'background-color': '#00000000', 'background-image': 'none', 'align-self': 'auto', 'justify-self': 'auto', 'max-width': '100%', width: 'auto', height: 'auto',
    'flex-direction': 'row', 'flex-wrap': 'nowrap', 'justify-content': 'start', 'align-items': 'stretch', 'column-gap': '0px', 'row-gap': '0px', 'min-height': '0px',
    'grid-column': 'auto', 'grid-row': 'auto', 'grid-template-columns': 'none', 'grid-template-rows': 'none',
    'z-index': '0', opacity: '1', 'white-space': 'normal', 'object-position': '50% 50%', 'object-fit': 'fill', 'box-shadow': '0px 0px 0px #00000000', 'overflow-wrap': 'break-word',
    ...Object.fromEntries(['top', 'right', 'bottom', 'left'].flatMap(side => [['padding-' + side, '0px'], ['margin-' + side, '0px'], ['border-' + side, '0px solid #00000000']])),
};

/** Where the edges of boxes fall, close ones together: at most so many, the first and last those of the whole. */
function lines(edges: number[], size: number, near: number, most: number): number[] {
    for (let tolerance = near; ; tolerance *= 1.4) {
        const found = [0];
        for (const edge of edges.map(Math.round).sort((a, b) => a - b)) {
            if (edge - found.at(-1)! > tolerance && size - edge > tolerance) found.push(edge);
        }
        found.push(Math.max(1, Math.round(size)));
        if (found.length <= most + 1) return found;
    }
}
const closest = (all: number[], edge: number) => all.reduce((best, line, n) => Math.abs(line - edge) < Math.abs(all[best] - edge) ? n : best, 0);

type Item = { child: HTMLElement; look: Look; n: number };
const words = (el: Element) => !el.childElementCount && !!el.textContent?.trim();

/** A part that only holds a drawing, like an arrow in a square. */
const mute = (el: Element) => !el.textContent?.trim() && !el.matches('img,[data-shape],[data-menu]') && !el.querySelector('img');

/** How wide its words make a part: a line can end before its box does, where the file broke it. */
const span = (look: Look) => look.ink && look.ink.width < look.width * 0.85 ? look.ink.width + number(look.style['padding-left']) + number(look.style['padding-right']) : look.width;

/** Gives every part on the lines of its container a place. Nothing in it can stand outside it. */
function place(box: Box, items: Item[], single: (look: Look) => boolean): { rules: Rules; places: Rules[] } {
    const boxes = items.map(({ look }) => {
        // A part that reaches out is cut off. Words move inside instead.
        const cut = shared(look, box);
        return cut.width >= 1 && cut.height >= 1 ? cut : { x: Math.min(Math.max(look.x, box.x), right(box) - 1), y: Math.min(Math.max(look.y, box.y), bottom(box) - 1), width: Math.min(look.width, box.width), height: Math.min(look.height, box.height) };
    });
    const across = lines(boxes.flatMap(item => [item.x - box.x, right(item) - box.x]), box.width, 6, 12);
    const down = lines(boxes.flatMap(item => [item.y - box.y, bottom(item) - box.y]), box.height, 4, 24);
    const spans = boxes.map(item => {
        const span = (all: number[], from: number, to: number) => {
            const a = Math.min(closest(all, from), all.length - 2);
            return [a, Math.max(a + 1, closest(all, to))];
        };
        return { x: span(across, item.x - box.x, right(item) - box.x), y: span(down, item.y - box.y, bottom(item) - box.y) };
    });
    // A line of words, or a part that says how high it is, makes its own row as high as it needs.
    const own = new Set(items.flatMap(({ child, look }, i) => !child.matches('img,[data-shape],[data-menu]') && !look.loose && spans[i].y[1] - spans[i].y[0] === 1 ? [spans[i].y[0]] : []));
    // Of a longer part its longest row grows, and what lies beside it stays where it was: a page under its header.
    const grows = new Set(items.flatMap(({ child }, i) => !child.matches('img,[data-shape],[data-menu]') && spans[i].y[1] - spans[i].y[0] === 1 ? [spans[i].y[0]] : []));
    const takes = new Set<number>();
    items.forEach(({ child }, i) => {
        const { y } = spans[i];
        if (y[1] - y[0] === 1 || child.matches('img,[data-shape],[data-menu]')) return;
        const rows = Array.from({ length: y[1] - y[0] }, (_, n) => y[0] + n).filter(row => !grows.has(row));
        if (rows.length) takes.add(rows.reduce((best, row) => down[row + 1] - down[row] > down[best + 1] - down[best] ? row : best));
    });
    // Several growing rows would all grow by the same measure when one needs more. So only the longest does.
    const most = takes.size ? [...takes].reduce((best, row) => down[row + 1] - down[row] > down[best + 1] - down[best] ? row : best) : -1;
    const rules: Rules = new Map([
        ['display', 'grid'],
        ['grid-template-columns', across.length === 2 ? '1fr' : across.slice(1).map((line, n) => Math.min(1920, line - across[n]) + 'fr').join(' ')],
        ['grid-template-rows', down.slice(1).map((line, n) => { const long = Math.min(20000, line - down[n]), size = own.has(n) || (takes.has(n) && long > 1920) ? 0 : long; return n === most ? 'minmax(' + size + 'px,' + long + 'fr)' : grows.has(n) || takes.has(n) ? 'minmax(' + size + 'px,auto)' : size + 'px'; }).join(' ')],
        ['align-items', 'start'],
    ]);
    // What lies on top, where that isn't what comes last.
    const over = items.some((a, i) => items.some((b, j) => i < j && a.look.z > b.look.z && area(shared(boxes[i], boxes[j])) > 4));
    const ranks = [...new Set(items.map(item => item.look.z))].sort((a, b) => a - b);
    const places = items.map(({ child, look }, i) => {
        const [x, y] = [spans[i].x, spans[i].y];
        const at: Rules = new Map();
        const image = child.localName === 'img' || !!child.dataset.emblem && !!child.dataset.shape, leaf = words(child);
        if (image) {
            const covers = boxes[i].height >= box.height * 0.95 && boxes[i].height > 200;
            at.set('width', '100%').set('object-fit', look.style['object-fit'] === 'contain' ? 'contain' : 'cover');
            const whole = !!child.dataset.shape || look.ratio !== undefined && Math.abs(boxes[i].height / boxes[i].width - look.ratio) < 0.03 * look.ratio;
            if (whole && (look.width < box.width * 0.9 || child.dataset.shape)) {
                // As it was, beside the edge it stood at.
                const gaps = [boxes[i].x - box.x - across[x[0]], across[x[1]] - (right(boxes[i]) - box.x)].map(Math.abs);
                at.set('height', 'auto').set('max-width', Math.min(1920, Math.round(boxes[i].width)) + 'px').set('justify-self', Math.abs(gaps[0] - gaps[1]) < 4 ? 'center' : gaps[0] < gaps[1] ? 'start' : 'end');
            } else if (covers) at.set('height', '0px').set('min-height', '100%');
            else at.set('height', Math.min(1920, Math.round(boxes[i].height)) + 'px');
            // Cut off by its section, it shows the same part of itself.
            const part = !whole && at.get('object-fit') === 'cover' && kept(look, boxes[i]);
            if (part) at.set('object-position', part);
        } else if (leaf || (child.childElementCount && !drawn(look) && look.width < box.width * 0.6)) {
            // Words of another font may be wider: they get the room that nothing else has.
            const free = (side: 'left' | 'right') => {
                let line = side === 'left' ? x[0] : x[1];
                for (;;) {
                    const next = line + (side === 'left' ? -1 : 1);
                    if (next < 0 || next >= across.length) return line;
                    const strip = { a: Math.min(line, next), b: Math.max(line, next) };
                    if (spans.some((other, j) => j !== i && !(items[j].child.matches('img,[data-shape]') && area(shared(boxes[i], boxes[j])) > area(boxes[i]) * 0.6)
                        && other.x[0] < strip.b && other.x[1] > strip.a && other.y[0] < y[1] && other.y[1] > y[0])) return line;
                    line = next;
                }
            };
            const align = look.style['text-align'];
            const seen = look.ink ?? boxes[i];
            const middle = Math.abs((boxes[i].x - box.x) - (right(box) - right(boxes[i]))) <= 6 && boxes[i].width < box.width * 0.96 && Math.abs((seen.x - box.x) - (right(box) - right(seen))) <= 6;
            const way = align === 'center' || middle ? 'center' : /right|end/.test(align) ? 'end' : 'start';
            if (way === 'center') {
                const [a, b] = [free('left'), free('right')];
                const room = Math.min(across[x[0]] - across[a], across[b] - across[x[1]]);
                // The same room on both sides, or it would no longer stand in the middle.
                for (const [from, to] of [[a, b]]) if (Math.abs((across[x[0]] - across[from]) - (across[to] - across[x[1]])) <= 8 && room > 0) { x[0] = from; x[1] = to; }
            } else if (way === 'end') x[0] = free('left');
            else x[1] = free('right');
            at.set('justify-self', way);
            if (leaf && drawn(look) && single(look) && look.ink && Math.abs((look.ink.x - look.x) - (right(look) - right(look.ink))) <= 3) at.set('text-align', 'center');
            // A number in a circle, a label on a photo: as wide as it is drawn.
            if (leaf && drawn(look) && single(look)) at.set('width', Math.min(1920, Math.ceil(boxes[i].width) + (look.width > look.height * 1.5 ? 2 : 0)) + 'px');
            at.set('max-width', leaf && single(look) ? '100%' : Math.min(1920, Math.ceil((leaf ? look.ink && span(look) < look.width ? Math.min(look.width, span(look) * 1.15) : look.width * 1.02 : look.width)) + 1) + 'px');
        } else if (mute(child) && drawn(look)) at.set('width', Math.min(1920, Math.round(boxes[i].width)) + 'px').set('align-self', 'stretch');
        else at.set('align-self', 'stretch');
        at.set('grid-column', x[0] + 1 + ' ' + (x[1] + 1)).set('grid-row', y[0] + 1 + ' ' + (y[1] + 1));
        if (over) at.set('z-index', String(Math.min(9, ranks.indexOf(look.z))));
        return at;
    });
    return { rules, places };
}

/** The page itself has no edges, and its ground is said apart. */
const blank = { 'background-color': 'rgba(0, 0, 0, 0)', 'background-image': 'none', 'box-shadow': 'none', ...Object.fromEntries(['top', 'right', 'bottom', 'left'].flatMap(side => [['padding-' + side, '0px'], ['border-' + side + '-width', '0px']])) };
const gone: Rules = new Map([['display', 'none']]);

/**
 * Gives every part of the new page the look and the place its source has.
 * Returns the rules; at most `room` selectors.
 */
export function dress(frame: HTMLElement, from: Map<Element, Element>, behind: Set<Element>, shaped: Shaped, measured: Measurement, widths: { phone: number | null; tablet: number | null }, room: number): { css: string[]; left: boolean } {
    const ranges = ['', '(max-width:' + (widths.tablet ?? 1023) + 'px)', '(max-width:' + (widths.phone ?? 767) + 'px)'];
    const narrowest = [(widths.tablet ?? 1023) + 1, (widths.phone ?? 767) + 1, 320];
    const names = new Map<string, string>();
    const css: string[] = [];
    let left = false;
    /** One class for one set of looks. What a smaller screen doesn't change isn't said again. */
    function wear(el: Element, group: string, all: (Rules | undefined)[]): boolean {
        const base = all.find(rules => rules && rules !== gone);
        if (!base) return true;
        const keys = new Set(all.flatMap(rules => [...(rules?.keys() ?? [])]));
        const own = (rules: Rules, key: string) => rules.get(key) ?? start[key] ?? (key === 'display' ? 'block' : '');
        const full = all.map((rules, i) => new Map(Array.from(keys, key => {
            const value = rules === gone ? (key === 'display' ? 'none' : own(all.slice(0, i).reverse().find(other => other && other !== gone) ?? base, key)) : own(rules ?? base, key);
            return [key, i ? value : key === 'font-size' ? fluid(value, Math.max(24, Math.round(parseInt(value) * 0.85))) : group === 'p' && /^(column-gap|padding-left|padding-right)$/.test(key) ? fluid(value, 16) : value] as const;
        }).filter(([, value]) => value)));
        const blocks = full.map((rules, i) => Array.from(rules).filter(([key, value]) => i === 0 ? value !== start[key] : full[i - 1].get(key) !== value));
        if (blocks.every(block => !block.length)) return true;
        const key = JSON.stringify([group, blocks]);
        let name = names.get(key);
        if (!name) {
            const cost = blocks.filter(block => block.length).length;
            // Without room for this look, those after it go without as well: words without their ground can't be read.
            if (left || room - cost < 24) return !(left = true);
            room -= cost;
            name = 'sv' + group + names.size;
            names.set(key, name);
            blocks.forEach((block, i) => {
                if (!block.length) return;
                const rule = '.' + name + '{' + block.map(([property, value]) => property + ':' + value).join(';') + '}';
                css.push(ranges[i] ? '@media ' + ranges[i] + '{' + rule + '}' : rule);
            });
        }
        el.classList.add(name);
        return true;
    }
    const looks = (el: Element): Looks | undefined => shaped.boxes.get(el);
    /** The element whose letters show: a link around one span looks like the span. */
    function voice(source: Element): Element {
        for (let at = source; ;) {
            // A drawing beside the words says nothing about their letters.
            const inside = Array.from(at.childNodes).filter(node => node.nodeType === 1 ? (node as Element).localName !== 'svg' : node.textContent?.trim());
            if (inside.length !== 1 || inside[0].nodeType !== 1 || !(inside[0] as Element).textContent?.trim()) return at;
            at = inside[0] as Element;
        }
    }
    // A line of more than three times its letters is a way to put them in the middle of a box, and no line height a site takes.
    const line = (look: Look) => { const own = number(look.style['line-height']), size = number(look.style['font-size']); return own && own <= 3 * size ? own : size * 1.25; };
    const frameOf = (look: Look) => ['padding-top', 'padding-bottom', 'border-top-width', 'border-bottom-width'].reduce((sum, name) => sum + number(look.style[name]), 0);
    /** A button can be made high without padding. Its words stand in the middle, so half of the rest goes on each side. */
    const spare = (look: Look): number => {
        const rest = look.height - Math.max(line(look), look.ink?.height ?? 0) - frameOf(look);
        return rest > 1 && rest < 80 && drawn(look) ? rest / 2 : 0;
    };
    /** What the words of a part leave free above and below them, when a height or a grid of the file says so and no padding. */
    const free = (look: Look): [number, number] => {
        if (!look.ink) return [0, 0];
        const size = line(look), high = Math.max(1, Math.round(look.ink.height / size)) * size, rest = look.height - frameOf(look) - high;
        if (rest <= size / 3) return [0, 0];
        const top = Math.min(rest, Math.max(0, look.ink.y + look.ink.height / 2 - high / 2 - look.y - border(look, 'top') - number(look.style['padding-top'])));
        return [top, rest - top];
    };
    const single = (look: Look): boolean => !!look.line || Math.min(look.ink?.height ?? Infinity, look.height - frameOf(look)) < line(look) * 1.5;
    const border = (look: Look, side: string) => number(look.style['border-' + side + '-width']);
    const within = (look: Look): Box => ({ x: look.x + border(look, 'left'), y: look.y + border(look, 'top'), width: look.width - border(look, 'left') - border(look, 'right'), height: look.height - border(look, 'top') - border(look, 'bottom') });
    const inside = (look: Look): Box => ({ ...within(look), x: look.x + number(look.style['padding-left']) + border(look, 'left'), y: look.y,
        width: look.width - ['padding-left', 'padding-right', 'border-left-width', 'border-right-width'].reduce((sum, name) => sum + number(look.style[name]), 0), height: look.height });

    /** Words that a row or a grid moved to the middle or the end of their box, without saying so of the text. */
    const leaning = (look: Look | undefined): string | undefined => {
        if (!look?.ink || !/flex|grid/.test(look.style.display) || !/^(start|left|-webkit-auto|auto)$/.test(look.style['text-align'])) return;
        const room = inside(look), before = look.ink.x - room.x, after = right(room) - right(look.ink), way = look.style['justify-content'];
        if (before < 4) return;
        return way === 'center' || Math.abs(before - after) <= 3 ? 'center' : /end/.test(way) && after < 4 ? 'right' : undefined;
    };

    /** How much a drawing lets through, by the strongest of its lines. */
    const faded = (look: Look): number => {
        const own = (look.painted ?? []).map(part => part.opacity * Math.min(...[part.fill, part.stroke].filter(color => color !== 'none').map(color => +(/^rgba\(.*, ([\d.]+)\)$/.exec(color)?.[1] ?? 1)), 1)).filter(n => n >= 0.08);
        const most = own.length ? Math.max(...own) : 1;
        return Math.min(1, Math.max(0.05, Math.round((look.opacity ?? 1) * most * 100) / 100));
    };

    /** What the words of each part stand on, or nothing when that is a photo. */
    type Back = string | undefined;

    /** Whether something seen between two parts stayed behind. */
    const stays = (one: Element, two: Element): boolean => {
        const end = from.get(two);
        for (let at = from.get(one)?.nextElementSibling; at && at !== end; at = at.nextElementSibling) if (at.matches('form,iframe,video,canvas,svg') || at.querySelector('form,iframe,video,canvas,svg')) return true;
        return false;
    };

    function visit(el: HTMLElement, back: Back[], where: (Rules | undefined)[]) {
        const all = looks(el);
        if (!all || all.every(look => !look)) {
            if (shaped.folded.includes(el)) wear(el, 'h', [new Map([['display', 'none']]), undefined, undefined]);
            else for (const child of Array.from(el.children)) visit(child as HTMLElement, back, []);
            return;
        }
        const image = el.localName === 'img', leaf = words(el);
        const skins = all.map(look => look && new Map([...ground(look).rules, ...edges(look), ...(look.opacity !== undefined && look.opacity >= 0.05 ? [['opacity', String(Math.round(look.opacity * 100) / 100)] as const] : [])]));
        const solid = back.map((under, i): Back => {
            const here = all[i] && ground(all[i]!), own = here && here.solid;
            // Like on a photo, they keep the colour of the file.
            if (here && here.mixed) return undefined;
            return own ? own.length === 7 ? own : under && over(own, under) : under;
        });
        if (image) {
            wear(el, 'p', all.map((look, i) => {
                if (!look) return gone;
                const rules: Rules = new Map([['display', 'block'], ...skins[i]!, ...(where[i] ?? [])]);
                rules.delete('background-color'); rules.delete('background-image');
                const cropped = look.ratio !== undefined && Math.abs(look.height / look.width - look.ratio) > 0.02 * look.ratio;
                if (rules.get('height') === 'auto') rules.delete('object-fit');
                if (!rules.has('height') && cropped) rules.set('height', px(look.height, 1920)).set('object-fit', look.style['object-fit'] === 'contain' ? 'contain' : 'cover');
                const focus = /^(\d{1,3})(?:\.\d+)?% (\d{1,3})(?:\.\d+)?%$/.exec(look.style['object-position']);
                if (focus && Math.max(+focus[1], +focus[2]) <= 100 && rules.has('height') && !rules.has('object-position')) rules.set('object-position', focus[1] + '% ' + focus[2] + '%');
                return rules;
            }));
            return;
        }
        if (el.dataset.shape && el.dataset.emblem) {
            wear(el, 'p', all.map((look, i) => look ? new Map([['display', 'block'], ...(where[i] ?? []), ['width', px(look.width, 1920)], ['height', px(look.height, 1920)], ['color', hex(look.style.color) ?? '#000000'], ['opacity', String(faded(look))]]) : gone));
            return;
        }
        if (el.dataset.shape) {
            wear(el, 'p', all.map((look, i) => look ? new Map([['display', 'block'], ...skins[i]!, ...(where[i] ?? []), ...(where[i]?.has('grid-row') ? [] : [['height', px(look.height, 1920)] as const])]) : gone));
            return;
        }
        if (el.dataset.menu) {
            wear(el, 'p', all.map((look, i) => look ? new Map([['display', 'block'], ...skins[i]!, ...(where[i] ?? []), ['width', px(Math.max(44, look.width), 200)], ['height', px(Math.max(44, look.height), 80)],
                ['color', nudge(ink(look), solid[i] ?? '#ffffff', solid[i] ? 3 : 1)]]) : gone));
            return;
        }
        const pieces = el.classList.contains('withlink');
        el.classList.remove('withlink');
        const source = from.get(el);
        const letter = (part: Element, own: Looks, link: boolean) => {
            const speaker = (source && (measured.looks.get(voice(from.get(part) ?? source)) ?? measured.opened.get(voice(from.get(part) ?? source)))) ?? own;
            const at = own.findIndex(Boolean);
            /** Words that waited for the pointer had a ground of their own then. On the photo they stand on now, they take the colour of the words that were always there. */
            const beside = (i: number): string | undefined => {
                for (let up = part.parentElement, n = 0; up && n < 2; up = up.parentElement, n++)
                    for (const other of up.children) { const look = other !== part && words(other) && looks(other)?.[i]; if (look && !look.faint) return ink(look); }
            };
            const worn = wear(part, 't', own.map((look, i) => {
                if (!look) return;
                const rules = letters(speaker[i] ?? look, look);
                const under = part === el ? solid[i] : back[i] && solid[i];
                const color = (!under && look.faint ? beside(i) : undefined) ?? ink(speaker[i] ?? look);
                const large = number(rules.get('font-size')) >= 24 || (number(rules.get('font-size')) >= 19 && number(rules.get('font-weight')) >= 700);
                rules.set('color', under ? nudge(color, under, large ? 3 : 4.5) : color ?? '#202933');
                // The letters of the site may be wider. A long word then stands out a little, and isn't broken.
                if (number(rules.get('font-size')) >= 26) rules.set('overflow-wrap', 'normal');
                if (link) rules.set('text-decoration', look.style['text-decoration-line'].includes('underline') ? 'underline' : 'none');
                return rules;
            }).map((rules, _, list) => rules ?? list[at]));
            if (worn) return;
            const light = own.map((look, i) => { const under = back[i]; return look && (!under || contrast('#ffffff', under) > contrast('#202933', under)) ? '#ffffff' : '#202933'; });
            const name = 'svl' + light.map(color => color === '#ffffff' ? 1 : 0).join('');
            if (!names.has(name)) {
                names.set(name, name);
                light.forEach((color, i) => { if (!i || color !== light[i - 1]) css.push(ranges[i] ? '@media ' + ranges[i] + '{.' + name + '{color:' + color + '}}' : '.' + name + '{color:' + color + '}'); });
            }
            part.classList.add(name);
        };
        if (leaf || pieces) {
            const link = el.localName === 'a';
            // A box of the file with nothing but words in it.
            const loose = !link && !pieces && source?.localName === 'div';
            // A line of its own in the file stays one line, whatever letters the site has.
            all.forEach((look, i) => { if (look && leaf && single(look) && look.width < measured.page[i]!.width * 0.6) where[i] = new Map([...(where[i] ?? []), ['white-space', 'nowrap']]); });
            // Where its words stand is said once, with their letters: a screen that says nothing keeps that of the file.
            const sides = all.map((look, i) => { const rules = where[i]; const side = rules?.get('text-align') ?? leaning(look); if (side && rules) { where[i] = new Map(rules); where[i]!.delete('text-align'); } return side; });
            letter(el, sides.some(Boolean) ? all.map((look, i) => look && sides[i] ? { ...look, style: { ...look.style, 'text-align': sides[i]! } } : look) as Looks : all, link);
            wear(el, 'p', all.map((look, i) => {
                if (!look) return gone;
                const rules: Rules = new Map([['display', link ? 'inline-block' : 'block'], ...skins[i]!,
                    ...['top', 'right', 'bottom', 'left'].map(side => ['padding-' + side, loose && /top|bottom/.test(side) ? px(number(look.style['padding-' + side]) + free(look)[side === 'top' ? 0 : 1])
                        : px(number(look.style['padding-' + side]) + (/top|bottom/.test(side) ? spare(look) : 0), 200)] as const),
                    ...(where[i] ?? [])]);
                // Its words can stand in the middle without padding, in a box of a size of its own.
                const gaps = look.ink && link && drawn(look) && (single(look) || el.dataset.emblem) ? [look.ink.x - look.x, right(look) - right(look.ink)] : [];
                if (gaps.length && gaps.every(gap => gap > 4 && gap <= 64) && Math.abs(gaps[0] - gaps[1]) < 6) rules.set('padding-left', px(gaps[0] - border(look, 'left'))).set('padding-right', px(gaps[1] - border(look, 'right')));
                if (el.dataset.emblem) {
                    rules.set('display', 'inline-flex').set('align-items', 'center').set('column-gap', '8px');
                    if (behind.has(el)) rules.set('flex-direction', 'row-reverse');
                    if (look.style['justify-content'] === 'center') rules.set('justify-content', 'center');
                    if (behind.has(el) || el.dataset.quiet) rules.set('justify-content', el.dataset.quiet ? 'center' : 'flex-end');
                    // In the middle of a box that is higher than its line.
                    else if ((single(look) || look.style['align-items'] === 'center') && look.height > line(look) + 4) rules.set('min-height', px(look.height, 200));
                    if (el.dataset.quiet) rules.set('width', px(look.width, 200)).set('height', px(look.height, 200));
                }
                if (pieces) rules.set('display', 'flex').set('flex-wrap', 'wrap').set('column-gap', '5px');
                return rules;
            }));
            if (pieces) for (const child of Array.from(el.children) as HTMLElement[]) {
                const own = looks(child) ?? all;
                letter(child, all.map((look, i) => own[i] ?? look) as Looks, child.localName === 'a');
            }
            return;
        }
        const children = Array.from(el.children) as HTMLElement[];
        if (el.dataset.spare) {
            delete el.dataset.spare;
            wear(el, 'p', all.map(look => look && new Map([['display', 'flex'], ['flex-wrap', 'wrap'], ['column-gap', '24px'], ['row-gap', '16px'], ['padding-top', '16px'], ['padding-bottom', '24px']])));
            for (const child of children) visit(child, back, all.map(() => new Map([['max-width', '360px']])));
            return;
        }
        const fold = el.dataset.fold !== undefined;
        const places = children.map(() => [] as (Rules | undefined)[]);
        const under = children.map(() => solid.slice());
        const layouts = all.map((look, i) => {
            if (!look) return gone;
            const items: Item[] = children.map((child, n) => ({ child, n, look: looks(child)?.[i]! })).filter(item => item.look);
            const none: Rules = new Map([['display', 'block']]);
            if (!items.length) return none.set('min-height', px(look.height, 1920));
            const box = inside(look), outer = within(look);
            const rail = el.dataset.flow === 'rail';
            const hits = (a: Look, b: Look) => { const both = shared(a, b); return both.width > 3 && both.height > 3; };
            /** Whether something in this part draws a photo or a colour where the other one is. */
            const paints = (part: Element, on: Look) => Array.from(part.querySelectorAll('*')).some(at => { const own = looks(at)?.[i]; return own && (at.localName === 'img' || ground(own).rules.size > 0) && area(shared(own, on)) > area(on) * 0.3; });
            const crowd = items.some((a, x) => items.some((b, y) => x < y && hits(a.look, b.look)));
            const beyond = items.some(({ look: own }) => own.x < look.x - 3 || right(own) > right(look) + 3 || own.y < look.y - 6 || bottom(own) > bottom(look) + 6);
            const side = items.length > 1 && items.every((item, n) => !n || (item.look.x >= right(items[n - 1].look) - 3 && item.look.y < bottom(items[n - 1].look) - 3 && bottom(item.look) > items[n - 1].look.y + 3));
            // A few words in a section as high as the screen: more room above or below them than a padding can hold.
            const [head, tail] = [items.reduce((a, b) => b.look.y < a.look.y ? b : a), items.reduce((a, b) => bottom(b.look) > bottom(a.look) ? b : a)];
            const alone = (part: Element, side: 'previousElementSibling' | 'nextElementSibling') => !!from.get(part) && !from.get(part)![side];
            const rows = [...items].sort((a, b) => a.look.y - b.look.y);
            // The first at the top and the last at the bottom: the room between them is meant.
            const apart = rows.some((item, n) => n > 0 && item.look.y - Math.max(...rows.slice(0, n).map(other => bottom(other.look))) > 320 && !!from.get(item.child) && from.get(item.child)!.previousElementSibling === from.get(rows[n - 1].child));
            const roomy = items.length < 12 && (apart || ((head.look.y - look.y > 320 && alone(head.child, 'previousElementSibling')) || (bottom(look) - bottom(tail.look) > 320 && alone(tail.child, 'nextElementSibling'))));
            const flat = !fold && !crowd && !beyond && !roomy ? arrange(items.map(item => item.look), box, look.style) : undefined;
            // Panels that took turns can lie below each other when they are opened: past the strip, which is as high as one.
            if (rail && items.length > 1 && (side || crowd || beyond)) {
                const gap = side ? items[1].look.x - right(items[0].look) : 0;
                for (const { n, child, look: own } of items) places[n][i] = new Map([['width', px(own.width, 1920)], ...(child.localName === 'img' ? [['height', px(own.height, 1920)] as const] : [])]);
                return new Map([['display', 'flex'], ['column-gap', px(gap)], ['align-items', 'flex-start'], ['padding-left', px(side ? items[0].look.x - look.x : 0, 200)], ['padding-top', px(crowd ? 0 : Math.min(...items.map(item => item.look.y)) - look.y, 200)], ['padding-bottom', px(crowd ? 0 : bottom(look) - Math.max(...items.map(item => bottom(item.look))), 200)]]);
            }
            if (!flat && !fold) {
                const { rules, places: spots } = place(outer, items, single);
                items.forEach((item, m) => {
                    places[item.n][i] = spots[m];
                    // Words over a photo keep their colour. Over a plain colour they are read on that.
                    items.forEach((other, k) => {
                        if (other === item || words(other.child) || (k > m && other.look.z >= item.look.z) || other.look.z > item.look.z) return;
                        if (area(shared(other.look, item.look)) < area(item.look) * 0.3) return;
                        // Over another section with a photo in it, nobody can say what is behind the words.
                        if (!other.child.matches('img,[data-shape]') && !paints(other.child, item.look) && !ground(other.look).solid && !ground(other.look).mixed) return;
                        const veil = other.child.localName === 'img' || (!other.child.dataset.shape && paints(other.child, item.look)) ? undefined : ground(other.look).solid;
                        const now = under[item.n][i];
                        under[item.n][i] = veil ? veil.length === 7 ? veil : now && over(veil, now) : undefined;
                    });
                });
                return rules;
            }
            // A small line of an icon and words stays one line, whatever its letters.
            if (flat?.kind === 'row' && (box.width < 320 || items.length === 2 && !!items[1].child.dataset.shape) && items.every((item, n) => !n || item.look.x > items[n - 1].look.x) && items.some(item => mute(item.child) || item.child.dataset.shape)) flat.rules.set('flex-wrap', 'nowrap');
            const layout = flat ?? { kind: 'stack', rules: new Map([['display', 'block']]) } as Arrangement;
            const top = Math.min(...items.map(item => item.look.y)) - look.y - border(look, 'top');
            const low = bottom(look) - border(look, 'bottom') - Math.max(...items.map(item => bottom(item.look)));
            const lead = from.get(items[0].child)?.previousElementSibling;
            const hole = !!lead && !items.some(item => from.get(item.child) === lead);
            layout.rules.set('padding-top', px(fold ? items[0].child === children[0] ? items[0].look.y - look.y - border(look, 'top') : number(look.style['padding-top']) : top, 320));
            layout.rules.set('padding-bottom', px(fold ? number(look.style['padding-bottom']) : low, 320));
            layout.rules.set('padding-left', px(number(look.style['padding-left']), 320));
            layout.rules.set('padding-right', px(number(look.style['padding-right']), 320));
            // The sign beside its words is drawn in their colour.
            const label = fold && items[0].child === children[0] ? items[0].look : undefined;
            if (label) layout.rules.set('color', ink((from.has(children[0]) && (measured.looks.get(voice(from.get(children[0])!)) ?? measured.opened.get(voice(from.get(children[0])!)))?.[i]) || label) ?? '#202933');
            // A button keeps its own width, and its side.
            if (layout.kind === 'stack' && items.some(item => item.child.localName === 'a')) layout.rules.set('display', 'flex').set('flex-direction', 'column');
            let before: Look | undefined, last: Element | undefined;
            for (const { n, child, look: own } of items) {
                const rules: Rules = new Map();
                if (layout.kind === 'stack') {
                    // Something between them that stayed behind, like a drawing, leaves no hole.
                    const near = !last || from.get(last)?.nextElementSibling === from.get(child);
                    if (before && !(fold && n === 1)) rules.set('margin-top', px(own.y - bottom(before), near || !stays(last!, child) ? 320 : 40));
                    const start = own.x - box.x, end = right(box) - right(own);
                    // What stood left of it stayed behind. It moves there, as far from the edge as on its other side.
                    const lead = hole && child === items[0].child ? Math.min(start, Math.max(0, end)) : start;
                    const limit = number(own.style['max-width']);
                    if (child.localName === 'a' && own.width < box.width - 8) {
                        rules.set('align-self', Math.abs(start - end) <= 4 ? 'center' : end < 4 && start > 8 ? 'flex-end' : 'flex-start');
                    if (rules.get('align-self') === 'flex-start' && lead > 4) rules.set('margin-left', px(lead));
                    } else if (!(fold && n) && (start > 4 || end > 4 || (own.style['max-width'].endsWith('px') && limit >= own.width && limit <= 1920))) {
                        if (!(words(child) && single(own))) rules.set('max-width', px(Math.max(own.style['max-width'].endsWith('px') && limit >= own.width ? limit : own.width + 1, words(child) ? Math.min(box.width, longest(child, own)) : 0), 1920));
                        if (Math.abs(start - end) <= 4 && (start > 4 || !words(child) || /center/.test(own.style['text-align']))) {
                            for (const side of ['left', 'right']) rules.set('margin-' + side, 'auto');
                            if (words(child) && single(own) && !drawn(own)) rules.set('text-align', 'center');
                        } else if (end < 4 && start > box.width * 0.3) rules.set('margin-left', 'auto');
                        else if (lead > 4) rules.set('margin-left', lead > 40 ? Math.min(100, Math.round(lead / box.width * 100)) + '%' : px(lead));
                        // Drawn as wide as its words, like a label: it doesn't fill the line.
                        if (words(child) && single(own) && drawn(own)) rules.set('width', px(own.width + 2, 1920));
                    }
                }
                if (layout.kind === 'stack' && words(child) && !drawn(own) && !single(own) && span(own) < own.width) {
                    // Broken where the file breaks them. The narrower box stays where the words are.
                    const align = own.style['text-align'], set = rules.has('margin-left');
                    const middle = rules.get('margin-left') === 'auto';
                    const from = own.x - box.x <= 4;
                    // Words from the left in a box as wide as the page would go to the middle with it.
                    if (middle && from && !/center|right|end/.test(align)) for (const side of ['left', 'right']) rules.delete('margin-' + side);
                    if (/center|right|end/.test(align) ? !set || middle : !middle || from) {
                        rules.set('max-width', px(Math.min(own.width, Math.max(span(own) * 1.15, longest(child, own))), 1920));
                        if (align === 'center') rules.set('margin-left', 'auto').set('margin-right', 'auto');
                        else if (/right|end/.test(align)) rules.set('margin-left', 'auto');
                    }
                }
                const self = layout.kind !== 'stack' && layout.rules.get('align-items') === 'stretch' && upright(own, items.map(item => item.look));
                if (self) rules.set('align-self', self);
                // Neither at the top of its row nor in the middle: it keeps its room above.
                const above = own.y - Math.min(...besides(own, items.map(item => item.look)).map(box => box.y));
                if (layout.kind !== 'stack' && above > 2 && /^(flex-)?start$/.test(self || (layout.rules.get('align-items') ?? ''))) rules.set('margin-top', px(above, 320));
                if (layout.kind === 'row' && (child.localName === 'img' || child.querySelector('img'))) rules.set('max-width', px(own.width + 1, 1920));
                else if (layout.kind === 'row' && layout.cells) rules.set('width', px(own.width, 1920));
                // Narrow, with words on several lines in it: it doesn't ask for more room than it had.
                else if (layout.kind === 'row' && child.childElementCount && own.width <= 200 && Array.from(child.querySelectorAll('*')).some(part => { const look = words(part) && looks(part)?.[i]; return look && !single(look); })) rules.set('max-width', px(own.width + 1));
                // A number in a circle or a square: as wide as it is drawn.
                else if (layout.kind === 'row' && words(child) && drawn(own) && single(own) && own.width <= own.height * 1.5) {
                    rules.set('width', px(own.width, 1920));
                    if (own.ink && Math.abs((own.ink.x - own.x) - (right(own) - right(own.ink))) <= 3) rules.set('text-align', 'center').set('padding-left', '0px').set('padding-right', '0px');
                }
                // Words would ask for one whole line, and push what stands beside them down.
                else if (layout.kind === 'row' && own.width > 200) {
                    const part = share(own, items.map(item => item.look), box, number(layout.rules.get('column-gap')), words(child) && single(own) ? box.width * narrowest[i] * 0.97 / (measured.page[i]?.width ?? narrowest[i]) : undefined);
                    rules.set('max-width', part);
                    // What stands in a row of its own, like the links of a header, keeps its room.
                    if (child.childElementCount) rules.set('width', part);
                }
                // Short words in a wide box, like a number before a text, keep the room beside them.
                if (layout.kind === 'row' && words(child) && single(own) && own.width <= 200 && own.ink && own.width > own.ink.width + 8 && !drawn(own)) rules.set('width', px(own.width));
                // Those that fill what is left of their line start where they started.
                else if (layout.kind === 'row' && words(child) && own.width > 200 && own.ink && own.ink.width + 8 < own.width && own.ink.x - own.x <= 4 && !drawn(own) && last && n === items.at(-1)!.n && layout.rules.get('justify-content') === 'space-between') {
                    const room = own.x - right(before!) - number(layout.rules.get('column-gap'));
                    rules.set('margin-right', 'auto');
                    if (room > 2) rules.set('margin-left', px(room));
                }
                const push = layout.pushed?.before[items.findIndex(item => item.n === n)];
                if (push) rules.set('margin-left', push);
                if (layout.pushed?.after && n === items.at(-1)!.n) rules.set('margin-right', layout.pushed.after);
                if (child.localName === 'img' || (layout.kind !== 'grid' && mute(child) && drawn(own))) rules.set('width', px(own.width, 1920));
                places[n][i] = rules;
                before = own;
                last = child;
            }
            return layout.rules;
        });
        const worn = wear(el, 'p', layouts.map((rules, i) => rules === gone ? gone : new Map([...rules, ...skins[i]!, ...(where[i] ?? [])])));
        // Without its own ground, its words stand on what is behind it.
        children.forEach((child, n) => visit(child, worn ? under[n] : back, places[n]));
    }
    const page = measured.page.map(look => over((look && ground(look).solid) ?? '#ffffff', '#ffffff'));
    wear(frame, 'f', measured.page.map((look, i) => look && new Map([['background-color', page[i]], ['color', readable(hex(look.style.color), page[i], 4.5)]])));
    // As long as its last part, which a line to press can have moved down.
    const ends = (i: number) => Math.max(0, ...Array.from(frame.children, child => shaped.boxes.get(child)?.[i]).map(look => look && !look.loose ? bottom(look) : 0));
    shaped.boxes.set(frame, measured.page.map((look, i) => look && { ...look, x: 0, y: 0, width: look.width + 2 * look.x, height: Math.max(look.height + look.y, ends(i)), style: { ...look.style, ...blank } }) as Looks);
    visit(frame, page, []);
    return { css, left };
}
