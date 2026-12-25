import type { Look, Looks } from './measure';

// Writes measured looks as rules of the closed style dialect, for the parts no section preset
// covers. Positions are never copied: rows and columns come out as a grid, gaps as margins.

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

/** The colour itself where it can be read on this ground, or else dark or white. */
export function readable(color: string | undefined, ground: string, least: number): string {
    return color && contrast(over(color, ground), ground) >= least ? color : light(ground) > 0.35 ? '#202933' : '#ffffff';
}

/** The background of a look: one colour, or a gradient of two. Of any other drawing, its first colour. */
function ground(look: Look): { rules: Rules; solid?: string } {
    const rules: Rules = new Map();
    // Painted inside its letters, it is no ground.
    if (look.style['background-clip'] === 'text') return { rules };
    const image = look.style['background-image'];
    const colors = Array.from(image.matchAll(/rgba?\([^)]+\)/g), found => hex(found[0]));
    const plain = hex(look.style['background-color']);
    if (/^linear-gradient\(/.test(image) && colors[0]?.length === 7) {
        const angle = /^linear-gradient\((\d{1,3})deg, rgba?\([^)]+\), rgba?\([^)]+\)\)$/.exec(image);
        const down = /^linear-gradient\(rgba?\([^)]+\), rgba?\([^)]+\)\)$/.test(image);
        if ((angle || down) && colors[1]) rules.set('background-image', 'linear-gradient(' + (angle ? +angle[1] % 361 : 180) + 'deg,' + colors[0] + ',' + colors[1] + ')');
        else rules.set('background-color', colors[0]);
        return { rules, solid: colors[0] };
    }
    if (plain) rules.set('background-color', plain);
    return { rules, solid: plain };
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

export type Arrangement = { rules: Rules; kind: 'stack' | 'row' | 'grid' };
type Box = Pick<Look, 'x' | 'y' | 'width' | 'height'>;

const apart = (a: Box, b: Box) => a.x + a.width <= b.x + 2 || b.x + b.width <= a.x + 2 || a.y + a.height <= b.y + 2 || b.y + b.height <= a.y + 2;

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
        else if (last && box.y < Math.max(...row!.map(item => item.y + item.height)) - 2 && !(wide(box) && row!.every(wide))) return;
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
    rules.set('display', 'flex');
    rules.set('flex-wrap', 'wrap');
    const spread = first[0].x - inner.x <= 4 && inner.x + inner.width - first.at(-1)!.x - first.at(-1)!.width <= 4;
    const middle = Math.abs((first[0].x - inner.x) - (inner.x + inner.width - first.at(-1)!.x - first.at(-1)!.width)) <= 4;
    rules.set('justify-content', spread && used >= inner.width * 0.9 ? 'space-between' : middle ? 'center' : first[0].x - inner.x > inner.width * 0.4 ? 'flex-end' : 'flex-start');
    rules.set('column-gap', px(Math.min(...gaps), spread ? 16 : 320));
    rules.set('row-gap', px(between.length ? Math.min(...between) : 8));
    rules.set('align-items', align);
    return { kind: 'row', rules };
}

/** Measured on a wider screen than this one: without the room it had at its sides there. */
function modest(rules: Rules): Rules {
    return new Map(Array.from(rules, ([key, value]) => [key,
        /^padding-(left|right)$/.test(key) ? px(number(value), 20)
            : /^padding-(top|bottom)$/.test(key) ? px(number(value), 48)
                : /^margin-(left|right)$/.test(key) && value !== 'auto' ? '0px'
                    : key === 'align-self' ? 'flex-start'
                        : key === 'max-width' && value.endsWith('%') ? '100%' : value] as const));
}

const presets = '[data-cover],[data-flow],[data-masthead]';
const written = /^(split|items|grid|withlink|tone\d+|detail\d+)$/;

/**
 * Gives every part of the new page the look its source has, except inside section presets.
 * `from` names the source of each new element. Returns the rules; at most `room` selectors.
 */
/** A colour of the general rules, by its class: a ground with white words, or words alone. */
export type Tone = { ground?: string; ink?: string };
/** Presets that draw a ground of their own. */
const grounded = '[data-cover],[data-masthead],[data-flow=stage],[data-flow=banner]';

/** The most selectors that keep words readable once there is no room for looks. */
const spareRoom = 16;

export function dress(frame: HTMLElement, from: Map<Element, Element>, measured: { looks: Map<Element, Looks>; page: Looks }, widths: { phone: number | null; tablet: number | null }, room: number, tones = new Map<string, Tone>()): { css: string[]; left: boolean } {
    const ranges = ['', '(max-width:' + (widths.tablet ?? 1023) + 'px)', '(max-width:' + (widths.phone ?? 767) + 'px)'];
    if (room < spareRoom) return { css: [], left: true };
    let left = false;
    room -= spareRoom;
    const narrowest = [(widths.tablet ?? 1023) + 1, (widths.phone ?? 767) + 1, 320];
    const names = new Map<string, string>();
    const css: string[] = [];
    /** One class for one set of looks. What a smaller screen doesn't change isn't said again. */
    function wear(el: Element, group: string, all: (Rules | undefined)[], back: Record<string, string> = {}): boolean {
        const base = all[0] ?? all[1] ?? all[2];
        if (!base) return true;
        const keys = new Set(all.flatMap(rules => [...(rules?.keys() ?? [])]));
        const full = all.map((rules, i) => new Map(Array.from(keys, key => {
            const value = (rules ?? base).get(key) ?? back[key] ?? '';
            return [key, i ? value : key === 'font-size' ? fluid(value, Math.max(24, Math.round(parseInt(value) * 0.85))) : /[lw]/.test(group) && /^(column-gap|padding-left|padding-right)$/.test(key) ? fluid(value, 16) : value] as const;
        }).filter(([, value]) => value)));
        const blocks = full.map((rules, i) => Array.from(rules).filter(([key, value]) => i === 0 || full[i - 1].get(key) !== value));
        if (blocks.every(block => !block.length)) return true;
        const key = JSON.stringify([group, blocks]);
        let name = names.get(key);
        if (!name) {
            const cost = blocks.filter(block => block.length).length;
            if (group !== 'c') {
                if (room < cost) return !(left = true);
                room -= cost;
            }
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
    /** Only dark or white, whichever can be read here. There are few of these, so there is always room for them. */
    const legible = (el: Element, grounds: string[]) => wear(el, 'c', grounds.map(ground => new Map([['color', readable(undefined, ground, 3)]])));
    // A menu that a small screen keeps in a drawer has the look of the drawer, not of a line in the bar.
    for (const [source, all] of measured.looks) if (source.closest('header') && source.querySelectorAll('a,button').length > 1) for (const i of [1, 2]) if (all[i]?.loose) {
        for (const part of [source, ...source.querySelectorAll('*')]) {
            const own = measured.looks.get(part);
            if (own) own[i] = undefined;
        }
    }
    /** What is behind the words of a part that keeps the general rules. */
    function plainly(el: Element, back: string[]): string[] {
        const own = Array.from(el.classList, name => tones.get(name)?.ground).find(Boolean) ?? (el.matches('header,footer') ? '#182532' : undefined);
        return own ? back.map(() => own) : back;
    }
    /** Words of a preset have colours for a light page. Where this one is dark, they get the colour of the page. */
    function settle(el: Element, back: string[]) {
        if (el.matches(grounded)) return;
        back = plainly(el, back);
        for (const name of Array.from(el.classList)) {
            const ink = tones.get(name)?.ink;
            if (ink && back.some(under => contrast(ink, under) < 3)) el.classList.remove(name);
        }
        for (const child of Array.from(el.children)) settle(child, back);
    }
    const looks = (el: Element): Looks | undefined => measured.looks.get(from.get(el)!);
    /** The element whose letters show: a link around one span looks like the span. */
    function voice(source: Element): Element {
        for (let at = source; ;) {
            const inside = Array.from(at.childNodes).filter(node => node.nodeType === 1 || node.textContent?.trim());
            if (inside.length !== 1 || inside[0].nodeType !== 1 || !(inside[0] as Element).textContent?.trim()) return at;
            at = inside[0] as Element;
        }
    }
    /** A button can be made high without padding. Its words stand in the middle, so half of the rest goes on each side. */
    const spare = (look: Look, link: boolean): number => {
        const line = number(look.style['line-height']) || number(look.style['font-size']) * 1.25;
        const rest = look.height - line - ['padding-top', 'padding-bottom', 'border-top-width', 'border-bottom-width'].reduce((sum, name) => sum + number(look.style[name]), 0);
        return link && rest > 1 && rest < 50 && look.width > 40 && /flex|grid/.test(look.style.display) ? rest / 2 : 0;
    };
    const single = (look: Look): boolean => {
        const line = number(look.style['line-height']) || number(look.style['font-size']) * 1.25;
        return look.height - ['padding-top', 'padding-bottom', 'border-top-width', 'border-bottom-width'].reduce((sum, name) => sum + number(look.style[name]), 0) < line * 1.5;
    };
    const inside = (look: Look): Box => ({
        x: look.x + number(look.style['padding-left']) + number(look.style['border-left-width']), y: look.y,
        width: look.width - ['padding-left', 'padding-right', 'border-left-width', 'border-right-width'].reduce((sum, name) => sum + number(look.style[name]), 0), height: look.height,
    });

    const parts = (el: Element, look: Look, i: number) => {
        const drawn = Array.from(el.children, (child, n) => ({ n, child: child as HTMLElement, look: looks(child)?.[i]! })).filter(item => item.look);
        // A picture placed by hand counts too, as long as it lies over nothing.
        return { drawn, seen: drawn.filter(item => !item.look.loose || (item.child.localName === 'img' && drawn.every(other => other === item || apart(other.look, item.look)))), box: inside(look) };
    };
    /** Whether every part of a section stands in rows, columns or a stack. One that doesn't would pull the rest apart. */
    function clear(el: Element): boolean {
        if (el.matches(presets) || !el.childElementCount) return true;
        const look = looks(el)?.[0];
        if (look) {
            const { drawn, seen, box } = parts(el, look, 0);
            // A bar is one line: a name in the middle of it, or a part for phones only, would make it two.
            if (el.localName === 'header' && seen.length !== el.childElementCount) return false;
            // Words on a photo, or slides on top of each other.
            if (drawn.some(item => item.look.loose && item.child.localName === 'img' && item.look.width >= look.width * 0.8 && item.look.height >= look.height * 0.8)) return false;
            if (seen.length && !arrange(seen.map(item => item.look), box, look.style)) return false;
        }
        return Array.from(el.children).every(clear);
    }

    function visit(el: HTMLElement, back: string[], place: (Rules | undefined)[], shape: boolean) {
        const band = el.parentElement?.localName === 'main';
        if (band || el.matches('header,footer')) shape = clear(el);
        const all = looks(el);
        // A preset for a whole section doesn't fit a column of one.
        const width = all?.[0]?.width;
        if (shape && el.dataset.flow && width && measured.page[0] && width < measured.page[0].width * 0.6) el.removeAttribute('data-flow');
        if (el.matches(presets)) {
            settle(el, back);
            return;
        }
        if (!all || all.every(look => !look)) {
            // No screen shows it yet, so it has no colour to take over. The general one is for another ground.
            const under = plainly(el, back);
            if (!el.childElementCount && el.textContent?.trim()) legible(el, under);
            for (const child of Array.from(el.children)) visit(child as HTMLElement, under, [undefined, undefined, undefined], shape);
            return;
        }
        // From side to side in the file is from side to side here, also where its place wasn't clear.
        if (band) place = place.map((rules, i) => rules ?? (all[i] && measured.page[i] && all[i]!.width >= measured.page[i]!.width * 0.9 ? new Map([['max-width', '100%']]) : undefined));
        const kept = Array.from(el.classList).filter(name => written.test(name));
        el.classList.remove(...kept);
        const leaf = !el.childElementCount && !!el.textContent?.trim();
        const image = el.localName === 'img';
        const source = from.get(el)!;
        let fits = true;
        // Shown here on a smaller screen that hides it in the file: what is filled in may not squeeze its words.
        const at = all.findIndex(Boolean);
        const added = (i: number) => !all[i] && i > at;
        if (image) {
            fits = wear(el, 'i', all.map((look, i) => {
                if (!look) return;
                const rules: Rules = new Map([...edges(look), ...(place[i] ?? [])]);
                const cropped = look.ratio !== undefined && Math.abs(look.height / look.width - look.ratio) > 0.02 * look.ratio;
                rules.set('height', cropped ? px(look.height, 900) : 'auto');
                if (cropped) {
                    rules.set('object-fit', look.style['object-fit'] === 'contain' ? 'contain' : 'cover');
                    const focus = /^(\d{1,3})(?:\.\d+)?% (\d{1,3})(?:\.\d+)?%$/.exec(look.style['object-position']);
                    if (focus && Math.max(+focus[1], +focus[2]) <= 100) rules.set('object-position', focus[1] + '% ' + focus[2] + '%');
                }
                return rules;
            }), { 'border-radius': '0px', 'align-self': 'auto' });
        } else {
            const grounds = all.map(look => look ? ground(look) : undefined);
            // On a screen that doesn't show it, it has the ground of the first one that does.
            const first = grounds.find(Boolean);
            let solid = back.map((under, i) => { const own = (grounds[i] ?? first)?.solid; return own ? over(own, under) : under; });
            const bare = /^(header|footer)$/.test(el.localName) ? { 'background-color': '#00000000' } : undefined;
            // For words inside that no screen shows yet, like a closed panel: readable on this ground. With a colour
            // for one screen, the others need theirs too, or that one would stay.
            const tinted = !leaf && grounds.some(own => own?.solid);
            const skins = all.map((own, i) => {
                const look = own ?? all[at]!;
                return new Map([...Object.entries(bare ?? {}), ...ground(look).rules, ...edges(look), ...(tinted ? [['color', readable(hex(look.style.color), solid[i], 4.5)] as const] : [])]);
            });
            fits = wear(el, 's', skins, { 'background-color': '#00000000', 'background-image': 'none', 'border-radius': '0px' });
            // Its ground didn't fit any more: what is inside stands on the one behind it, or on that of the general rules.
            if (!fits) solid = bare ? solid.map(() => '#182532') : back;
            if (leaf) {
                const speaker = measured.looks.get(voice(source)) ?? all;
                const link = el.localName === 'a';
                // A word that one screen hides is shown here on all of them. There it has the letters of the
                // first screen that shows it, in a colour for the ground of its own.
                const spoken = wear(el, 't', all.map((own, n) => {
                    const i = own ? n : at;
                    const look = all[i]!;
                    const rules = letters(speaker[i] ?? look, look);
                    const color = ink(speaker[i] ?? look);
                    // Words that stood on a photo or a drawing may not show on what is behind them now.
                    if (added(n)) rules.set('font-size', Math.min(n === 2 ? 36 : 56, number(rules.get('font-size'))) + 'px');
                    rules.set('color', readable(color, solid[n], 3));
                    if (link) rules.set('text-decoration', look.style['text-decoration-line'].includes('underline') ? 'underline' : 'none');
                    return rules;
                }));
                if (!spoken) legible(el, solid);
                fits = spoken && fits;
                fits = wear(el, 'b', all.map((own, i) => {
                    const look = own ?? all[at]!;
                    const rules: Rules = new Map([
                        ...(link ? [['display', 'inline-block'] as const] : []),
                        ...['top', 'right', 'bottom', 'left'].map(side => ['padding-' + side, px(number(look.style['padding-' + side]) + (/top|bottom/.test(side) ? spare(look, link) : 0), 80)] as const),
                        ...(place[i] ?? place[at] ?? []),
                    ]);
                    return added(i) ? modest(rules) : rules;
                }), { 'align-self': 'auto' }) && fits;
            } else {
                const children = Array.from(el.children) as HTMLElement[];
                const places = children.map(() => [] as (Rules | undefined)[]);
                const layouts = all.map((look, i) => {
                    if (!look) return;
                    const { drawn, seen, box } = parts(el, look, i);
                    if (!seen.length) return;
                    const layout = arrange(seen.map(item => item.look), box, look.style);
                    if (!layout) return null;
                    const top = Math.min(...seen.map(item => item.look.y)) - look.y;
                    const bottom = look.y + look.height - Math.max(...seen.map(item => item.look.y + item.look.height));
                    // An icon that stayed behind leaves no hole above the words, or beside them.
                    const gone = from.get(seen[0].child)?.previousElementSibling;
                    const hole = !!gone && !drawn.some(item => from.get(item.child) === gone);
                    layout.rules.set('padding-top', px(hole ? Math.min(top, number(look.style['padding-top'])) : top, 200));
                    layout.rules.set('padding-bottom', px(bottom, 200));
                    layout.rules.set('padding-left', px(number(look.style['padding-left']), 320));
                    layout.rules.set('padding-right', px(number(look.style['padding-right']), 320));
                    layout.rules.set('text-align', /^(center|right|end)$/.test(look.style['text-align']) ? look.style['text-align'] : 'left');
                    const links = seen.filter(item => item.child.localName === 'a').length;
                    if (layout.kind === 'stack' && links > 1) {
                        layout.rules.set('display', 'flex');
                        layout.rules.set('flex-direction', 'column');
                        layout.rules.set('align-items', links < seen.length ? 'stretch' : look.style['text-align'] === 'center' ? 'center' : 'flex-start');
                    }
                    let before: Look | undefined, last: Element | undefined;
                    for (const { n, child, look: own } of seen) {
                        const rules: Rules = new Map([['margin-top', '0px'], ['margin-bottom', '0px'], ['margin-left', '0px'], ['margin-right', '0px'], ['max-width', '100%']]);
                        if (layout.kind === 'stack') {
                            // Something between them that stayed behind, like a drawing, leaves no hole.
                            const near = !last || from.get(last)?.nextElementSibling === from.get(child);
                            if (before) rules.set('margin-top', px(own.y - before.y - before.height, near ? 160 : 24));
                            const left = own.x - box.x, right = box.x + box.width - own.x - own.width;
                            const limit = number(own.style['max-width']);
                            if (left > 4 || right > 4 || (own.style['max-width'].endsWith('px') && limit >= own.width && limit <= 1920)) {
                                rules.set('max-width', px(own.style['max-width'].endsWith('px') && limit >= own.width ? limit : own.width + (own.width < 400 && right > 60 ? 40 : 1), 1920));
                                if (Math.abs(left - right) <= 4) {
                                    for (const side of ['left', 'right']) rules.set('margin-' + side, 'auto');
                                    // Between here and a tablet nothing is left beside it: the space becomes its own.
                                    if (left >= 40 && measured.page[i] && box.width >= measured.page[i].width * 0.98 && child.childElementCount && !child.matches(presets) && !ground(own).solid) {
                                        rules.set('max-width', px(own.width + 48, 1920));
                                        for (const side of ['padding-left', 'padding-right']) rules.set(side, px(number(own.style[side]) + 24));
                                    }
                                }
                                else if (left > 4 && !(hole && child === seen[0].child)) rules.set('margin-left', left > 40 ? Math.min(100, Math.round(left / box.width * 100)) + '%' : px(left));
                            }
                        }
                        const self = layout.kind !== 'stack' && layout.rules.get('align-items') === 'stretch' && upright(own, seen.map(item => item.look));
                        if (self) rules.set('align-self', self);
                        if (layout.kind === 'row' && (child.localName === 'img' || child.querySelector('img'))) rules.set('max-width', px(own.width + 1, 1920));
                        // Words would ask for one whole line, and push what stands beside them down.
                        else if (layout.kind === 'row' && own.width > 200) rules.set('max-width', share(own, seen.map(item => item.look), box, number(layout.rules.get('column-gap')), !child.childElementCount && single(own) ? box.width * narrowest[i] * 0.97 / (measured.page[i]?.width ?? narrowest[i]) : undefined));
                        // A button is as wide as its words, also where the font of the site is wider.
                        if (child.localName === 'a') rules.set('max-width', '100%');
                        places[n][i] = rules;
                        before = own;
                        last = child;
                    }
                    // Centred on a wide screen, it needs a margin of its own on one that has no space left beside it.
                    const beside = Math.min(...seen.flatMap(item => [item.look.x - look.x, look.x + look.width - item.look.x - item.look.width]));
                    if (measured.page[i] && look.width >= measured.page[i]!.width * 0.98 && beside >= 16 && beside < 40) for (const side of ['padding-left', 'padding-right'])
                        if (number(layout.rules.get(side)) < 16) layout.rules.set(side, px(beside, 24));
                    return layout.rules;
                });
                // What a phone hides behind a button is on the page here: close together, not spread like a bar.
                const wide = layouts.findIndex(Boolean);
                /** What a smaller screen has no measure of comes from the wider one. */
                const fill = (list: (Rules | undefined)[]) => {
                    const first = list.findIndex(Boolean);
                    if (first >= 0) for (const i of [1, 2]) if (i > first) list[i] ??= modest(list[first]!);
                    return list;
                };
                if (wide >= 0) for (const i of [1, 2]) if (i > wide && layouts[i] === undefined) {
                    const near = modest(layouts[wide]!);
                    if (near.get('display') !== 'block') near.set('display', 'flex').set('flex-wrap', 'wrap').set('justify-content', 'flex-start').set('column-gap', '16px').set('row-gap', '8px');
                    near.delete('grid-template-columns');
                    layouts[i] = near;
                }
                places.forEach(fill);
                if (!shape || layouts.some(layout => layout === null)) {
                    // Not rows, columns or a stack: leave how it stands to the general rules.
                    el.classList.add(...kept.filter(name => !name.startsWith('tone')));
                    // Its ground still runs from side to side, with its words where they start.
                    if (band) wear(el, 'w', fill(all.map((look, i) => {
                        if (!look || !measured.page[i] || look.width < measured.page[i]!.width * 0.9) return;
                        const starts = Array.from(el.querySelectorAll('*'), child => child.childElementCount ? undefined : looks(child)?.[i]).filter(child => child && !child.loose && child.x >= look.x);
                        const side = px(Math.max(16, Math.min(...starts.map(child => child!.x - look.x), look.width * 0.12)));
                        return new Map([['max-width', '100%'], ['padding-left', side], ['padding-right', side]]);
                    })));
                    // In columns of the general rules a button would grow to fill its place.
                    for (const child of children) if (child.localName === 'a' && /\b(split|items|grid)\b/.test(el.className)) wear(child, 'f', [new Map([['margin-right', 'auto'], ['margin-bottom', 'auto']]), undefined, undefined]);
                    places.forEach(list => list.length = 0);
                } else fits = wear(el, 'l', layouts.map((rules, i) => rules ? new Map([...rules, ...(place[i] ?? [])]) : undefined), { 'flex-direction': 'row', 'flex-wrap': 'nowrap', 'align-self': 'auto' }) && fits;
                children.forEach((child, n) => visit(child, solid, [0, 1, 2].map(i => places[n][i]), shape));
            }
        }
        // The colours among them are for a light ground, which this may not be.
        if (!fits) el.classList.add(...kept.filter(name => !name.startsWith('tone')));
    }
    const page = measured.page.map(look => over((look && ground(look).solid) ?? '#ffffff', '#ffffff'));
    // White words may have stood on a picture of the whole page, which stays behind.
    wear(frame, 'p', measured.page.map((look, i) => look && new Map([['background-color', page[i]], ['color', readable(hex(look.style.color), page[i], 4.5)]])));
    for (const child of Array.from(frame.children)) visit(child as HTMLElement, page, [undefined, undefined, undefined], true);
    return { css, left };
}
