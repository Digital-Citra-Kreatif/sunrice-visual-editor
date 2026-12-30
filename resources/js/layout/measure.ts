// What the browser makes of the file: where things stand and how they look, on three screens.
// The copy that is measured is the inert one of the local preview: no scripts, no requests.

import { t } from '../lib/i18n.ts';
import { strokes, type Painted } from './brand.ts';

export type Look = {
    x: number; y: number; width: number; height: number;
    /** Out of the flow: what lies over something else takes no place in a row. */
    loose: boolean;
    /** How a picture is made itself, as height over width. */
    ratio?: number;
    /** What lies on top of what: the higher one. Parts in the flow are 0. */
    z: number;
    /** Nothing in it shows outside it. */
    clip?: true;
    /** But visitors can scroll sideways to it. */
    slides?: true;
    /** Not to be seen until a script brings it in. */
    faint?: true;
    opacity?: number;
    /** How much darker the file draws a photo than it is. */
    dim?: number;
    /** Colours the stylesheet lays before or after what is in it. */
    veils?: Veil[];
    /** How a drawing is painted. */
    painted?: Painted[];
    /** Its words stand on one line, beside a drawing. */
    line?: true;
    /** Where its words really are, in a part that has nothing else. */
    ink?: Box;
    /** Where the words stand that have no element of their own, by the place of their node. */
    texts?: Map<number, Box>;
    /** Where the lines of a paragraph are that the file ends by hand. */
    runs?: Map<number, Box>;
    style: Record<string, string>;
};
export type Box = Pick<Look, 'x' | 'y' | 'width' | 'height'>;
export type Veil = Look & { side: 'before' | 'after' };

/** The drawings of a background, the lowest one first. */
export function layers(image: string): string[] {
    const parts: string[] = [''];
    let depth = 0;
    for (const char of image) {
        if (char === '(') depth++;
        else if (char === ')') depth--;
        if (char === ',' && !depth) parts.push('');
        else parts[parts.length - 1] += char;
    }
    return parts.map(part => part.trim()).reverse();
}
/** Desktop, tablet, phone. Without a look, the element isn't seen on that screen. */
export type Looks = [Look | undefined, Look | undefined, Look | undefined];

const read = ['color', 'background-color', 'background-image', 'background-clip', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-transform',
    'text-align', 'text-decoration-line', 'max-width', 'display', 'justify-content', 'align-items', 'object-fit', 'object-position', 'box-shadow',
    ...['top', 'right', 'bottom', 'left'].flatMap(side => ['padding-' + side, 'border-' + side + '-width', 'border-' + side + '-style', 'border-' + side + '-color']),
    'border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius'] as const;

const full = (sheet: string) => /^(?:linear|radial|conic)-gradient\(/.test(sheet) && /rgb\(/.test(sheet) && !/rgba\(|transparent/.test(sheet);
/** The colour halfway between those of a gradient. */
const middle = (sheet: string) => {
    const all = [...sheet.matchAll(/rgb\((\d+), (\d+), (\d+)\)/g)];
    return 'rgb(' + [1, 2, 3].map(n => Math.round(all.reduce((sum, one) => sum + Number(one[n]), 0) / (all.length || 1))).join(', ') + ')';
};
const stop = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)(?: (-?[\d.]+)(px|%))?$/;
/**
 * A round wash that fades, as the straight one that comes closest: from the side it stands at to the other.
 * A spot in the middle has no side, and a small one would become a band.
 */
export function wash(sheet: string, box: { width: number; height: number }): string | undefined {
    const parts = sheet.slice('radial-gradient('.length, -1).split(/, (?![^(]*\))/);
    const [size, at = ''] = (/^rgba?\(/.test(parts[0]) ? '' : parts.shift()!).split(/(?:^| )at /);
    const place = /^(-?[\d.]+)(px|%) (-?[\d.]+)(px|%)$/.exec(at);
    if (at && !place) return;
    const part = (value: string, unit: string, whole: number) => parseFloat(value) / (unit === '%' ? 100 : whole || 1);
    const [x, y] = place ? [part(place[1], place[2], box.width), part(place[3], place[4], box.height)] : [0.5, 0.5];
    const given = /^(?:circle |ellipse )?([\d.]+)(px|%)(?: ([\d.]+)(px|%))?$/.exec(size), reach = [Math.max(x, 1 - x) * box.width, Math.max(y, 1 - y) * box.height];
    if (!given && !/^(circle|ellipse)?$/.test(size)) return;
    const round = given ? [part(given[1], given[2], box.width) * box.width, given[3] ? part(given[3], given[4], box.height) * box.height : part(given[1], given[2], box.width) * box.width]
        : size === 'circle' ? [Math.hypot(...reach), Math.hypot(...reach)] : reach.map(way => way * Math.SQRT2);
    const across = Math.abs(x - 0.5) >= Math.abs(y - 0.5);
    const [middle, radius, side, other] = across ? [x, round[0] / box.width, y, round[1] / box.height] : [y, round[1] / box.height, x, round[0] / box.width];
    if (Math.abs(middle - 0.5) < 0.1 || !(radius > 0)) return;
    const stops = parts.map((text, n) => {
        const found = stop.exec(text);
        return found && { color: found.slice(1, 4).map(Number), alpha: found[4] === undefined ? 1 : Number(found[4]), at: found[5] ? part(found[5], found[6], radius * (across ? box.width : box.height)) : n === 0 ? 0 : n === parts.length - 1 ? 1 : NaN };
    });
    if (stops.length < 2 || !stops.every(one => one && !Number.isNaN(one.at))) return;
    const all = stops as { color: number[]; alpha: number; at: number }[];
    // What shows nothing has no colour of its own.
    all.forEach((one, n) => { if (!one.alpha) one.color = (all[n - 1]?.alpha ? all[n - 1] : all[n + 1] ?? one).color; });
    if (all.at(-1)!.alpha < 0.05) {
        const end = all.find(one => one.alpha < 0.05)!.at * other;
        if (Math.min(1, side + end) - Math.max(0, side - end) < 0.55) return;
    }
    const near = middle < 0.5, start = near ? middle : 1 - middle;
    const kept: string[] = [];
    let before: typeof all[number] | undefined;
    for (const one of all) {
        const now = { ...one, at: Math.max(0, start) + one.at * radius };
        if (now.at > 1 && before && before.at < 1) {
            const by = (1 - before.at) / (now.at - before.at);
            Object.assign(now, { at: 1, alpha: before.alpha + (now.alpha - before.alpha) * by, color: before.color.map((c, n) => Math.round(c + (now.color[n] - c) * by)) });
        }
        kept.push('rgba(' + now.color.join(', ') + ', ' + Math.round(now.alpha * 100) / 100 + ') ' + Math.round(Math.min(1, now.at) * 100) + '%');
        if (now.at >= 1) break;
        before = now;
    }
    return kept.length < 2 ? undefined : 'linear-gradient(' + (across ? near ? 90 : 270 : near ? 180 : 0) + 'deg, ' + kept.join(', ') + ')';
}
/**
 * The ground of a part, from its topmost drawing down to the first that covers all: one straight gradient, or a colour.
 * A line under words or a mark drawn as a small gradient is no ground. A round one becomes the straight one from its corner, or its middle colour.
 */
function straightened(style: Record<string, string>, css: CSSStyleDeclaration, box: { width: number; height: number }, veil = false) {
    if (style['background-clip'].includes('text')) return;
    const top = (list: string) => layers(list.replace(/url\("data:[^"]*"\)/g, 'url("data:")')).reverse().map(one => one.trim());
    const sizes = top(css.backgroundSize), repeats = top(css.backgroundRepeat);
    const kept: string[] = [];
    let color = '', band = '';
    for (const [n, sheet] of top(style['background-image']).entries()) {
        if (!sheet.includes('gradient(')) { kept.push(sheet); continue; }
        const part = sizes[n % sizes.length].split(' ').map((size, side) => /^[\d.]+(px|%)$/.test(size) ? parseFloat(size) / (size.endsWith('%') ? 100 : (side ? box.height : box.width) || 1) : 1);
        if (part.includes(0)) continue;
        const [across, down = across] = repeats[n % repeats.length].split(' ');
        const tiled = (side: number) => (part[side] ?? 1) >= 0.95 || (side ? down === 'repeat' && across !== 'repeat-x' : across === 'repeat' || across === 'repeat-x') || (side === 1 && across === 'repeat-y');
        if (part.some(size => size < 0.6)) {
            if (!full(sheet)) continue;
            // A pattern of tiles is a ground, and so is one half beside another.
            if (tiled(0) && tiled(1)) { color = middle(sheet.startsWith('radial') ? sheet.slice(sheet.lastIndexOf('rgb(')) : sheet); break; }
            if ((part[0] ?? 1) * (part[1] ?? 1) >= 0.4) band ||= middle(sheet);
            continue;
        }
        // Only one drawing of a ground is kept, and a straight one says more. Those of a veil each have a place of their own.
        if (!full(sheet)) { kept.push(sheet.startsWith('radial-gradient(') && (veil || !style['background-image'].includes('linear-gradient(')) ? wash(sheet, box) ?? sheet : sheet); continue; }
        const at = /^radial-gradient\([^,(]*?\bat (-?[\d.]+)(px|%) (-?[\d.]+)(px|%), /.exec(sheet);
        const [x, y] = at ? [Number(at[1]) / (at[2] === '%' ? 100 : box.width || 1), Number(at[3]) / (at[4] === '%' ? 100 : box.height || 1)] : [0.5, 0.5];
        const aside = at && Math.max(Math.abs(x - 0.5), Math.abs(y - 0.5)) >= 0.3;
        // Only the first straight one is drawn: what lies under it stays as a colour.
        if (kept.some(one => one.startsWith('linear')) || !(aside || sheet.startsWith('linear'))) color = middle(sheet);
        else kept.push(aside ? 'linear-gradient(' + (Math.round(Math.atan2((0.5 - x) * box.width, (y - 0.5) * box.height) * 180 / Math.PI) + 360) % 360 + 'deg, ' + sheet.slice(at[0].length) : sheet);
        break;
    }
    if (!color && !kept.length && /^rgba\(.*, 0\)$|^transparent$/.test(style['background-color'])) color = band;
    if (color) style['background-color'] = color;
    style['background-image'] = kept.join(', ') || 'none';
}

let pixel: CanvasRenderingContext2D | null | undefined;
/** Colours in the newer ways of writing them, as the red, green and blue they come to. */
function plain(value: string): string {
    return value.replace(/\b(?:oklch|oklab|lch|lab|color)\([^()]*\)/g, color => {
        pixel ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
        if (!pixel) return color;
        pixel.clearRect(0, 0, 1, 1);
        pixel.fillStyle = '#000000';
        pixel.fillStyle = color;
        pixel.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = pixel.getImageData(0, 0, 1, 1).data;
        return a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${Math.round(a / 255 * 100) / 100})`;
    });
}

export type Measurement = {
    looks: Map<Element, Looks>; page: Looks;
    /** What no screen shows until something is pressed, as it looks once it is open. */
    opened: Map<Element, Looks>;
    /** Words for who hears the page, cut down to a dot for who sees it. */
    spoken: Set<Element>;
    /** Those of them that stay closed when the part they are in is opened. */
    deep: Set<Element>;
    /** What shows a page that waits for its script before it shows itself. */
    woken: string;
    /** Classes of the page that a script takes away before anyone sees it. */
    asleep: string[];
    /** What covers the whole screen until a script takes it away. */
    curtains: Set<Element>;
    /** What is faded away until the pointer is on it. */
    pointed: Set<Element>;
    /** Parts that take their place in the page, and have nothing in it. */
    bare: Set<Element>;
};

/** Classes that say that the page waits for its script. */
const waiting = /^(?:no-?js|(?:[a-z]+[-_])*(?:pre-?load(?:ing|er)?|loading|unloaded|not[-_](?:loaded|ready))(?:[-_](?:active|on|page|screen|state))?)$/i;
/** The selectors of a rule, apart. */
function parts(list: string): string[] {
    const found: string[] = [];
    let deep = 0, from = 0;
    for (let n = 0; n < list.length; n++) {
        if (list[n] === '(') deep++;
        else if (list[n] === ')') deep--;
        else if (list[n] === ',' && !deep) { found.push(list.slice(from, n)); from = n + 1; }
    }
    return [...found, list.slice(from)];
}
/** Classes of a part that has scrolled into sight. */
const arrived = /^(?:(?:is|has|aos|js)[-_])?(?:in|in[-_]?view(?:port)?|visible|show(?:n|ed)?|seen|animated?|reveal(?:ed)?|appear(?:ed)?|entered|loaded)$/i;
const dashed = (name: string) => name.replace(/([a-z])([A-Z])/g, '$1-$2');
/** What stands in a line of words. */
const flowing = /^(a|abbr|b|bdi|bdo|br|cite|code|data|del|dfn|em|i|ins|kbd|mark|q|s|samp|small|span|strong|sub|sup|time|u|var|svg)$/;
const none = (value: string) => value === 'none' || value === '';
/** Parts of a page that stay one, also with nothing but words in them. */
export const bands = /^(main|section|header|footer|aside|article|nav|figure|form|fieldset)$/;
/** What can hold lines of words. */
export const holds = /^(p|div|li|dd|dt|td|th|address|blockquote|figcaption)$/;
/** The lines of a paragraph that the file ends by hand. */
export function pieces(el: Element): ChildNode[][] {
    const found: ChildNode[][] = [[]];
    for (const node of el.childNodes) if ((node as Element).localName === 'br') found.push([]); else found.at(-1)!.push(node);
    return found;
}
/** Which of the parts of one container is drawn over the others. */
function depth(style: CSSStyleDeclaration, parent: CSSStyleDeclaration | undefined): number {
    const placed = style.position !== 'static';
    const index = placed || /flex|grid/.test(parent?.display ?? '') ? parseInt(style.zIndex) || 0 : 0;
    return index || (placed || !none(style.transform) || parseFloat(style.opacity) < 1 ? 0.5 : 0);
}

/** A line around a part that is drawn as a shadow without a blur is a border like any other. */
export function ringed(style: Record<string, string>): Record<string, string> {
    const ring = /^(rgba?\([^)]+\)) 0px 0px 0px ([1-8])(?:\.\d+)?px( inset)?$/.exec(style['box-shadow'] ?? '');
    const sides = ['top', 'right', 'bottom', 'left'];
    if (!ring || sides.some(side => parseFloat(style['border-' + side + '-width']) > 0)) return style;
    const own: Record<string, string> = { ...style, 'box-shadow': 'none' };
    for (const side of sides) {
        Object.assign(own, { ['border-' + side + '-width']: ring[2] + 'px', ['border-' + side + '-style']: 'solid', ['border-' + side + '-color']: ring[1] });
        // Drawn over the room inside, not beside it.
        if (ring[3]) own['padding-' + side] = Math.max(0, parseFloat(style['padding-' + side]) - +ring[2]) + 'px';
    }
    return own;
}

/** A closed part, opened as its script would: like the one beside it that is open, or else simply shown. Returns the open one whose place it takes. */
function open(el: HTMLElement, seen: (el: Element) => boolean): HTMLElement | undefined {
    if (el.parentElement?.localName === 'details') (el.parentElement as HTMLDetailsElement).open = true;
    el.removeAttribute('hidden');
    const twin = Array.from(el.parentElement?.children ?? []).find(other => other !== el && other.localName === el.localName && other.getAttribute('role') === el.getAttribute('role') && seen(other));
    const instead = twin && el.localName !== 'a' && (el.getAttribute('role') === 'tabpanel' || Array.from(el.classList).some(name => twin.classList.contains(name)));
    if (twin && el.localName !== 'a') {
        el.className = twin.className;
        el.style.cssText = twin.getAttribute('style') ?? '';
    }
    const view = el.ownerDocument.defaultView!;
    const set = (name: string, value: string) => el.style.setProperty(name, value, 'important');
    if (view.getComputedStyle(el).display === 'none') set('display', el.matches('span,a') ? 'inline-block' : 'block');
    set('visibility', 'visible');
    set('opacity', '1');
    set('transform', 'none');
    set('transition', 'none');
    if (el.getBoundingClientRect().height < 1) {
        set('height', 'auto');
        set('max-height', 'none');
        if (view.getComputedStyle(el).display === 'grid') set('grid-template-rows', 'auto');
        for (const child of el.children) (child as HTMLElement).style.setProperty('min-height', 'auto', 'important');
    }
    // Its parts are placed in something around it. It takes no room, and moving it would move them.
    const outside = view.getComputedStyle(el).position === 'static' && Array.from(el.children).some(child => view.getComputedStyle(child).position === 'absolute');
    return instead && !outside ? twin as HTMLElement : undefined;
}
/** Beside the open one it would be squeezed, and squeeze that one. It is measured where that one is. */
function lift(el: HTMLElement) {
    const parent = el.parentElement!;
    if (el.ownerDocument.defaultView!.getComputedStyle(parent).position === 'static') parent.style.setProperty('position', 'relative', 'important');
    for (const [name, value] of [['position', 'absolute'], ['inset', 'auto'], ['margin', '0'], ['box-sizing', 'border-box'], ['min-width', '0'], ['max-width', 'none']]) el.style.setProperty(name, value, 'important');
}
function stand(el: HTMLElement, twin: HTMLElement) {
    const parent = el.parentElement!;
    const set = (name: string, value: string) => el.style.setProperty(name, value, 'important');
    const [own, frame] = [twin.getBoundingClientRect(), parent.getBoundingClientRect()];
    set('left', own.x - frame.x - parent.clientLeft + parent.scrollLeft + 'px');
    set('top', own.y - frame.y - parent.clientTop + parent.scrollTop + 'px');
    set('width', own.width + 'px');
    set('height', own.height + 'px');
    // More in it than in the open one.
    if (el.scrollHeight > own.height + 2) set('height', 'auto');
}

export async function measure(html: string, order: Element[], widths: { phone: number | null; tablet: number | null }): Promise<Measurement> {
    const frame = document.createElement('iframe');
    // Same origin to read it, and nothing else: scripts, forms and popups stay off.
    frame.setAttribute('sandbox', 'allow-same-origin');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    Object.assign(frame.style, { position: 'fixed', left: '-9999px', top: '0', width: '1440px', height: '900px', border: '0', visibility: 'hidden' });
    const looks = new Map<Element, Looks>(), spoken = new Set<Element>();
    const page: Looks = [undefined, undefined, undefined];
    const faint = new Set<Element>();
    const drawings = new Set<Element>();
    try {
        await new Promise<void>((done, fail) => {
            const late = setTimeout(() => fail(Error(t('The page took too long to draw.'))), 15000);
            frame.onload = () => { clearTimeout(late); done(); };
            frame.srcdoc = html;
            document.body.append(frame);
        });
        const inner = frame.contentDocument!;
        const view = frame.contentWindow!;
        // A picture that can't be read has no size. That is no reason to stop.
        await Promise.race([
            Promise.all([inner.fonts.ready, ...Array.from(inner.images, img => img.decode().catch(() => undefined))]),
            new Promise(done => setTimeout(done, 5000)),
        ]);
        // On its way from one look to the next, a part would still have that of the wider screen.
        const still = new (view as unknown as typeof globalThis).CSSStyleSheet();
        still.replaceSync('html{scrollbar-width:none!important}*,*::before,*::after{transition:none!important;animation:none!important}');
        inner.adoptedStyleSheets = [still];
        // A rule of the file can be just as strong. Nothing in it is stronger than this.
        for (const el of inner.querySelectorAll<HTMLElement>('*')) for (const name of ['transition', 'animation']) el.style.setProperty(name, 'none', 'important');
        // A page that hides itself until its script has run is shown as that script would.
        // “loading” or “no-js” on the page itself: a script takes it away, and nobody sees the page with it.
        const asleep: string[] = [];
        for (const el of [inner.documentElement, inner.body]) for (const name of Array.from(el.classList)) if (waiting.test(dashed(name))) { el.classList.remove(name); asleep.push(name); }
        let woken = '';
        for (const el of [inner.documentElement, inner.body]) {
            const style = view.getComputedStyle(el);
            const now = [style.display === 'none' ? 'display:block!important' : '', style.visibility !== 'visible' ? 'visibility:visible!important' : '', parseFloat(style.opacity) < 0.05 ? 'opacity:1!important' : ''].filter(Boolean);
            if (now.length) woken += el.localName + '{' + now.join(';') + '}';
            if (style.display === 'none') el.style.setProperty('display', 'block', 'important');
            if (style.visibility !== 'visible') el.style.setProperty('visibility', 'visible', 'important');
            if (parseFloat(style.opacity) < 0.05) el.style.setProperty('opacity', '1', 'important');
        }
        const curtains = new Set<Element>();
        // A curtain over the whole screen: a script takes that away as well.
        for (const el of inner.querySelectorAll<HTMLElement>('[data-sv-n]')) {
            const style = view.getComputedStyle(el), box = el.getBoundingClientRect();
            if (style.position !== 'fixed' || !(parseInt(style.zIndex) > 0) || style.pointerEvents === 'none' || style.visibility !== 'visible' || parseFloat(style.opacity) < 0.05) continue;
            if (box.x > 0 || box.y > 0 || box.width < inner.documentElement.clientWidth || box.height < 900 || el.closest('svg')) continue;
            // Named as one, or a plain sheet of colour. A photo or a first screen the page slides over stays.
            const told = (el.textContent ?? '').trim().length, named = /(?:^|[\s_-])(?:loader|preloader|loading|splash|curtain|spinner)(?:$|[\s_-])/i.test(dashed(el.id + ' ' + el.className));
            if (told > (named ? 160 : 40) || (el.querySelector('h1') || el.querySelector('h2,h3') && !(told < 25 && /load|spinner/i.test(el.id + ' ' + el.className) && named && !el.querySelector('img,a')))) continue;
            if (!named && (!/^rgb\(/.test(style.backgroundColor) || style.backgroundImage !== 'none' || el.querySelector('img,svg,a,button'))) continue;
            el.style.setProperty('display', 'none', 'important');
            curtains.add(order[Number(el.dataset.svN)]);
            woken += '[data-sv-n="' + el.dataset.svN + '"]{display:none!important}';
        }
        const tablet = widths.tablet ?? 1023;
        const screens = [1440, Math.min(820, tablet), Math.min(390, widths.phone ?? 767)];
        // Parts that come in while scrolling are measured where they arrive.
        for (const el of inner.querySelectorAll<HTMLElement>('body *')) {
            const style = view.getComputedStyle(el);
            if (parseFloat(style.opacity) < 0.05) {
                faint.add(el);
                if (/^matrix\(1, 0, 0, 1,|^translate/.test(style.transform)) el.style.setProperty('transform', 'none', 'important');
            }
        }
        // Faded until it scrolls into sight, or until the pointer is on it? Only the second has a rule that says so.
        const shows: string[] = [], arrives: string[] = [];
        for (const sheet of inner.styleSheets) (function read(rules: CSSRuleList) {
            for (const rule of rules) {
                if ('selectorText' in rule && parseFloat((rule as CSSStyleRule).style.opacity) >= 0.95) for (const one of parts((rule as CSSStyleRule).selectorText)) {
                    if (/:(hover|focus|active)/.test(one.replace(/:not\([^)]*\)/g, ''))) { shows.push(one); continue; }
                    // The same rule as before the part arrived.
                    const before = one.replace(/\.(-?[a-z_][\w-]*)/gi, (all, name) => arrived.test(dashed(name)) ? '' : all).trim();
                    if (before !== one.trim() && before) arrives.push(before);
                }
                if ('cssRules' in rule) read((rule as CSSGroupingRule).cssRules);
            }
        })(sheet.cssRules);
        const targets = [...new Set(shows.map(one => one.replace(/:(?:hover|focus-within|focus-visible|focus|active)/g, '').replace(/:(?:is|where)\([\s,]*\)/g, '').trim()))].filter(one => one && !/[\s>+~]$/.test(one));
        const fits = (el: Element, list: string[]) => list.some(one => { try { return el.matches(one); } catch { return false; } });
        const pointed = new Set<Element>(), bare = new Set<Element>(), dim = new Set<Element>(faint);
        // Or one of a row is chosen, by a class more, and the same part is seen in only one of the two.
        let steps = 100_000;
        function unchosen(el: Element) {
            for (let up = el.parentElement; up?.parentElement && !up.matches('section,header,footer,main,body'); up = up.parentElement)
                for (const next of up.parentElement.children) {
                    if (--steps < 0) return false;
                    if (next === up || next.tagName !== up.tagName || next.classList.length === up.classList.length) continue;
                    const [less, more] = next.classList.length > up.classList.length ? [up, next] : [next, up];
                    if (![...less.classList].every(name => more.classList.contains(name)) || [...more.classList].some(name => !less.classList.contains(name) && arrived.test(dashed(name)))) continue;
                    if ([...next.getElementsByTagName(el.tagName)].some(same => { steps--; return same.className === el.className && !dim.has(same); })) return true;
                }
            return false;
        }
        for (const el of faint) if (!el.matches('section,article,header,footer,h1,h2,h3') && !el.querySelector('h1,h2,h3,img') && !fits(el, arrives) && (!el.matches('img,picture') && fits(el, targets) || unchosen(el)))
            pointed.add(order[Number((el as HTMLElement).dataset.svN)]);
        function take(at: number, into: Map<Element, Looks>, wanted: (el: Element) => boolean) {
            const width = screens[at];
            const css = (el: Element, side?: string) => view.getComputedStyle(el, side);
            const drawn = (style: CSSStyleDeclaration, box: Box, loose: boolean, z: number, veil = false): Look => {
                const own = Object.fromEntries(read.map(name => [name, plain(style.getPropertyValue(name))]));
                if (own['background-image'].includes('gradient(')) straightened(own, style, box, veil);
                return { x: box.x, y: box.y, width: box.width, height: box.height, loose, z,
                    ...(parseFloat(style.opacity) < 1 ? { opacity: parseFloat(style.opacity) } : {}), style: ringed(own) };
            };
            // Folded away to nothing, whatever size its parts have.
            const folded = new WeakSet<Element>();
            const measured = drawings;
            const frames = new Map<Element, Look | undefined>();
            const all = Array.from(inner.querySelectorAll('[data-sv-n]'));
            /** Words that stand loose beside other parts, each with its place among them. */
            const lines = (el: Element): Map<number, Box> | undefined => {
                const found = new Map<number, Box>(), alone = !Array.from(el.children).some(child => flowing.test(child.localName));
                if (el.childElementCount || bands.test(el.localName)) el.childNodes.forEach((node, n) => {
                    if (node.nodeType !== 3 || !node.textContent?.trim()) return;
                    const range = inner.createRange();
                    // Without the space at its ends, which is a gap between two parts.
                    range.setStart(node, node.textContent.length - node.textContent.trimStart().length);
                    range.setEnd(node, node.textContent.trimEnd().length);
                    const { x, y, width, height } = range.getBoundingClientRect();
                    // Between parts of their own they are as high as their lines, and not as their letters.
                    const more = alone ? Math.max(0, ((parseFloat(css(el).lineHeight) || 0) - (range.getClientRects()[0]?.height ?? 0)) / 2) : 0;
                    if (width >= 1 && height >= 1) found.set(n, { x, y: y - more, width, height: height + 2 * more });
                });
                return found.size ? found : undefined;
            };
            const broken = (el: Element): Map<number, Box> | undefined => {
                // A break that a small screen leaves out says nothing about where its lines end.
                if (!holds.test(el.localName) || !Array.from(el.children).every(child => flowing.test(child.localName)) || Array.from(el.children).some(child => child.localName === 'br' && css(child).display === 'none')) return;
                // In a row, words and what stands beside them are columns. Their breaks end no line of the whole.
                if (Array.from(el.children).some(child => child.localName !== 'br' && (/flex|grid/.test(css(el).display) || !css(child).display.startsWith('inline')))) return;
                const found = new Map<number, Box>(), parts = pieces(el);
                if (parts.length > 1) parts.forEach((part, n) => {
                    if (!part.length) return;
                    const range = inner.createRange();
                    range.setStartBefore(part[0]);
                    range.setEndAfter(part.at(-1)!);
                    const { x, y, width, height } = range.getBoundingClientRect();
                    // As high as its lines, not as its letters.
                    const more = Math.max(0, ((parseFloat(css(el).lineHeight) || 0) - (range.getClientRects()[0]?.height ?? 0)) / 2);
                    if (width >= 1 && height >= 1) found.set(n, { x, y: y - more, width, height: height + 2 * more });
                });
                return found.size ? found : undefined;
            };
            /** Colours and gradients laid before or after what is in a part. */
            const covers = (el: Element, style: CSSStyleDeclaration): Veil[] => {
                const found: Veil[] = [];
                for (const side of ['before', 'after'] as const) {
                    const veil = css(el, '::' + side);
                    if (none(veil.content) || veil.content === 'normal' || veil.display === 'none' || !/absolute|fixed/.test(veil.position)) continue;
                    if (/rgba\(.*, 0\)$|transparent/.test(veil.backgroundColor) && !veil.backgroundImage.includes('gradient(')) continue;
                    let base: Element = el;
                    while (base !== inner.body && css(base).position === 'static' && none(css(base).transform)) base = base.parentElement!;
                    const around = base.getBoundingClientRect();
                    const num = (name: string) => parseFloat(veil.getPropertyValue(name)) || 0;
                    const at = css(base);
                    const place = { x: around.x + parseFloat(at.borderLeftWidth) + num('left'), y: around.y + parseFloat(at.borderTopWidth) + num('top'), width: num('width'), height: num('height') };
                    // Moved from where it was put, and made smaller or larger around its middle.
                    const [a, b, , d, e, f] = (/^matrix\((.*)\)$/.exec(veil.transform)?.[1].split(', ') ?? [1, 0, 0, 1, 0, 0]).map(Number);
                    if (Math.abs(b) > 0.1) continue;
                    const moved = none(veil.translate) ? [] : veil.translate.split(' ').map((by, n) => parseFloat(by) * (by.endsWith('%') ? (n ? place.height : place.width) / 100 : 1));
                    const [sx, sy] = none(veil.scale) ? [1, 1] : [parseFloat(veil.scale), parseFloat(veil.scale.split(' ')[1] ?? veil.scale)];
                    const [wide, high] = [place.width * Math.abs(a * sx), place.height * Math.abs(d * sy)];
                    Object.assign(place, { x: place.x + (moved[0] ?? 0) + e + (place.width - wide) / 2, y: place.y + (moved[1] ?? 0) + f + (place.height - high) / 2, width: wide, height: high });
                    // A colour that waits beside its button until the pointer comes, cut off by the button's edge.
                    if (css(base).overflowX !== 'visible' && (place.x + place.width <= around.x + 1 || place.x >= around.right - 1 || place.y + place.height <= around.y + 1 || place.y >= around.bottom - 1)) continue;
                    // A glow without its blur would be a hard spot.
                    if (/blur\((?:[89]|\d\d)/.test(veil.filter)) continue;
                    if (place.width < 24 || place.height < 24 || parseFloat(veil.opacity) < 0.05) continue;
                    const one = { ...drawn(veil, place, true, depth(veil, style), true), side };
                    const sheets = layers(one.style['background-image']).filter(sheet => sheet.startsWith('linear-gradient('));
                    // Each drawing on its own, with the colour under the lowest.
                    found.push(...(sheets.length > 1 ? sheets.slice(0, 4).map((sheet, n) => ({ ...one, style: { ...one.style, 'background-image': sheet, ...(n ? { 'background-color': 'rgba(0, 0, 0, 0)' } : {}) } })) : [one]));
                }
                return found;
            };
            /** A photo that fades into the colour it stands on, as that colour laid over it. */
            const fades = (el: Element, style: CSSStyleDeclaration, box: Box): Veil[] => {
                if (none(style.maskImage) || el.textContent?.trim() || el.localName !== 'img' && el.querySelectorAll('img').length !== 1) return [];
                const sheets = layers(plain(style.maskImage));
                if (sheets.length > 3 || !sheets.every(sheet => sheet.startsWith('linear-gradient(')) || sheets.length > 1 && !style.maskComposite.split(', ').every(way => way === 'intersect')) return [];
                let under: Element | null = el.parentElement;
                for (; under && !/^rgb\(/.test(css(under).backgroundColor); under = under.parentElement) if (!none(css(under).backgroundImage)) return [];
                if (under && !none(css(under).backgroundImage)) return [];
                // On another photo there is no one colour.
                const own = el.localName === 'img' ? el : el.querySelector('img');
                if (Array.from(inner.images).some(other => { const at = other.getBoundingClientRect(); return other !== own && Math.min(at.right, box.x + box.width) - Math.max(at.x, box.x) > box.width * 0.3 && Math.min(at.bottom, box.y + box.height) - Math.max(at.y, box.y) > box.height * 0.3; })) return [];
                const color = (under && /\d+, \d+, \d+/.exec(css(under).backgroundColor)?.[0]) ?? '255, 255, 255';
                const look = drawn(style, box, true, 0);
                return sheets.map(sheet => ({ x: box.x, y: box.y, width: box.width, height: box.height, loose: true, z: depth(style, undefined), side: 'after' as const,
                    style: { ...look.style, ...Object.fromEntries(['top', 'right', 'bottom', 'left'].map(side => ['border-' + side + '-width', '0px'])), 'box-shadow': 'none', 'background-color': 'rgba(0, 0, 0, 0)',
                        'background-image': sheet.replace(/rgba?\([^)]*\)/g, one => 'rgba(' + color + ', ' + Math.round((1 - Number(/^rgba\(.*, ([\d.]+)\)$/.exec(one)?.[1] ?? 1)) * 100) / 100 + ')') } }));
            };
            /** The room its parts take, of something that has no box of its own on this screen. */
            const spread = (el: Element): Box => {
                const all = Array.from(el.children, child => css(child).display === 'contents' ? spread(child) : child.getBoundingClientRect()).filter(box => box.width >= 1 && box.height >= 1);
                if (!all.length) return { x: 0, y: 0, width: 0, height: 0 };
                const [x, y] = [Math.min(...all.map(box => box.x)), Math.min(...all.map(box => box.y))];
                return { x, y, width: Math.max(...all.map(box => box.x + box.width)) - x, height: Math.max(...all.map(box => box.y + box.height)) - y };
            };
            const look = (el: Element): Look | undefined => {
                const style = css(el);
                const box = style.display === 'contents' ? spread(el) : el.getBoundingClientRect();
                if (folded.has(el.parentElement!)) { folded.add(el); return; }
                if (style.overflow !== 'visible' && (box.width <= 1 || box.height <= 1)) {
                    folded.add(el);
                    if (box.width === 1 && box.height === 1 && style.position === 'absolute' && el.textContent?.trim()) spoken.add(order[Number(el.getAttribute('data-sv-n'))]);
                }
                const loose = style.position === 'absolute' || style.position === 'fixed';
                // A drawer waiting beside the page, or a link above it for the keyboard.
                // A part of a slide that waits beside the page is where its slide is.
                const away = (item: Box) => item.x + item.width <= 1 || item.x >= width - 1 || item.y + item.height <= 1;
                const holder = frames.get(el.parentElement!);
                if (loose && away(box) && !(holder && away(holder))) { if (!el.closest('main,section')) folded.add(el); return; }
                if (!loose && box.width > 200 && box.height < 1 && style.visibility === 'visible' && el.checkVisibility()) bare.add(order[Number((el as HTMLElement).dataset.svN)]);
                if (box.width < 1 || box.height < 1 || style.visibility !== 'visible' || !el.checkVisibility() && style.display !== 'contents') return;
                const image = el.localName === 'img' ? el as HTMLImageElement : undefined;
                const parent = el.parentElement ? css(el.parentElement) : undefined;
                let own: Box = box;
                // Turned a little, its frame is larger than it is.
                const turn = /^matrix\(([-\d.e]+), ([-\d.e]+)/.exec(style.transform);
                if (turn && Math.abs(+turn[2]) > 0.01 && 'offsetWidth' in el) {
                    const { offsetWidth, offsetHeight } = el as HTMLElement;
                    const scale = Math.hypot(+turn[1], +turn[2]);
                    own = { width: offsetWidth * scale, height: offsetHeight * scale, x: box.x + (box.width - offsetWidth * scale) / 2, y: box.y + (box.height - offsetHeight * scale) / 2 };
                }
                // On this screen: what waits for the pointer on a computer can simply stand there on a phone.
                const unseen = faint.has(el) && parseFloat(style.opacity) < 0.05;
                const result: Look = { ...drawn(style, own, loose, depth(style, parent)),
                    ...(image?.naturalWidth ? { ratio: image.naturalHeight / image.naturalWidth } : {}),
                    ...(style.overflow !== 'visible' ? { clip: true } : {}), ...(/auto|scroll/.test(style.overflowX) ? { slides: true } : {}), ...(unseen ? { faint: true } : {}) };
                if (unseen) delete result.opacity;
                const dark = image && /brightness\(([\d.]+)\)/.exec(style.filter);
                if (dark && +dark[1] < 0.95) result.dim = 1 - +dark[1];
                if (el.localName === 'svg') {
                    if (width === screens[0] || !measured.has(el)) result.painted = Array.from(el.querySelectorAll(strokes), part => {
                        const own = css(part);
                        let seen = 1;
                        for (let at: Element | null = part; at && at !== el; at = at.parentElement) seen *= parseFloat(css(at).opacity);
                        return { fill: plain(own.fill), stroke: plain(own.stroke), weight: parseFloat(own.strokeWidth) || 0, opacity: seen * (parseFloat(own.fill === 'none' ? own.strokeOpacity : own.fillOpacity) || 0) };
                    });
                    measured.add(el);
                    return result;
                }
                if (el.textContent?.trim() && !Array.from(el.getElementsByTagName('*')).some(part => !flowing.test(part.localName) || part.parentElement?.closest('svg'))) {
                    const range = inner.createRange();
                    range.selectNodeContents(el);
                    const { x, y, width, height } = range.getBoundingClientRect();
                    if (width >= 1) result.ink = { x, y, width, height };
                }
                if (!result.ink && el.textContent?.trim() && el.matches('a,button') && el.querySelector('svg') && !el.querySelector('img,p,h1,h2,h3,h4,h5,h6')) {
                    const walk = inner.createTreeWalker(el, 4), rows: Box[] = [];
                    for (let node = walk.nextNode(); node; node = walk.nextNode()) if (node.textContent?.trim() && !node.parentElement!.closest('svg')) {
                        const range = inner.createRange();
                        range.selectNodeContents(node);
                        rows.push(...range.getClientRects());
                    }
                    if (rows.length && rows.every(row => Math.abs(row.y + row.height / 2 - rows[0].y - rows[0].height / 2) < rows[0].height / 2)) result.line = true;
                }
                const texts = lines(el);
                if (texts) result.texts = texts;
                const runs = broken(el);
                if (runs) result.runs = runs;
                const veils = [...image ? [] : covers(el, style), ...fades(el, style, own)];
                if (veils.length) result.veils = veils;
                return result;
            };
            for (const el of all) {
                const found = look(el);
                if (found) frames.set(el, found);
            }
            // Without a size of its own, a wrapper is where its parts are.
            for (const el of all.reverse()) {
                if (frames.has(el) || folded.has(el) || el.localName === 'img') continue;
                const inside = Array.from(el.children, child => frames.get(child)).filter(item => item !== undefined);
                const style = css(el);
                if (!inside.length || style.display === 'none' || style.visibility !== 'visible') continue;
                const texts = lines(el);
                const parts: Box[] = [...inside, ...(texts?.values() ?? [])];
                const x = Math.min(...parts.map(item => item.x)), y = Math.min(...parts.map(item => item.y));
                const own = drawn(style, { x, y, width: Math.max(...parts.map(item => item.x + item.width)) - x, height: Math.max(...parts.map(item => item.y + item.height)) - y },
                    inside.every(item => item.loose), Math.max(depth(style, undefined), ...inside.map(item => item.z)));
                if (texts) own.texts = texts;
                // Without a height and faded away: what is in it is no more to be seen.
                if (faint.has(el) && parseFloat(style.opacity) < 0.05) { own.faint = true; delete own.opacity; }
                const veils = covers(el, style);
                if (veils.length) own.veils = veils;
                for (const name of read) if (/^(padding|border)-/.test(name)) own.style[name] = '0px';
                own.style['background-image'] = 'none';
                own.style['background-color'] = 'rgba(0, 0, 0, 0)';
                frames.set(el, own);
            }
            for (const [el, found] of frames) {
                const source = order[Number(el.getAttribute('data-sv-n'))];
                if (!source || !found || !wanted(el)) continue;
                const own = into.get(source) ?? [undefined, undefined, undefined];
                own[at] = found;
                into.set(source, own);
            }
        }
        for (const [at, width] of screens.entries()) {
            frame.style.width = width + 'px';
            await new Promise(done => setTimeout(done));
            // Also without a height of its own, when all that is in it floats.
            const body = view.getComputedStyle(inner.body), box = inner.body.getBoundingClientRect();
            const top: Look = page[at] = { x: box.x, y: box.y, width: box.width, height: Math.max(box.height, inner.documentElement.scrollHeight), loose: false, z: 0,
                style: Object.fromEntries(read.map(name => [name, plain(body.getPropertyValue(name))])) };
            const back = view.getComputedStyle(inner.documentElement).backgroundColor;
            if (/^rgba\(.*, 0\)$|^transparent$/.test(top.style['background-color'])) top.style['background-color'] = back;
            take(at, looks, () => true);
        }
        // What only a script opens is measured afterwards, so that it moves nothing above.
        const every = Array.from(inner.querySelectorAll<HTMLElement>('[data-sv-n]'));
        const source = (el: Element) => order[Number(el.getAttribute('data-sv-n'))];
        const opened = new Map<Element, Looks>(), deep = new Set<Element>();
        let closed = new Set(every.filter(el => source(el) && !looks.has(source(el))));
        // The second time for what is still closed inside a part that was opened.
        for (let round = 0; closed.size && round < 2; round++) {
            const seen = (el: Element) => looks.has(source(el)) || opened.has(source(el));
            const turns: [HTMLElement, HTMLElement][] = [];
            // Of two drawings of which one shows, like a menu sign and a cross, the other one says nothing more.
            for (const el of closed) if (!closed.has(el.parentElement!) && el.localName !== 'svg') { const twin = open(el, seen); if (twin) turns.push([el, twin]); }
            for (const [el] of turns) lift(el);
            for (const [at, width] of screens.entries()) {
                frame.style.width = width + 'px';
                await new Promise(done => setTimeout(done));
                for (const [el, twin] of turns) if (twin.getClientRects().length) stand(el, twin);
                take(at, opened, el => closed.has(el as HTMLElement));
            }
            for (const [el] of turns) for (const look of opened.get(source(el)) ?? []) if (look) look.loose = false;
            const left = new Set(Array.from(closed).filter(el => !opened.has(source(el))));
            if (round) for (const el of closed) if (!left.has(el)) deep.add(source(el));
            if (left.size === closed.size) break;
            closed = left;
        }
        return { looks, page, opened, deep, spoken, woken, asleep, curtains, pointed, bare };
    } finally {
        frame.remove();
    }
}
