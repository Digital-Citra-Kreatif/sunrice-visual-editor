import { listed, t } from '../lib/i18n.ts';
import type { Box, Looks, Measurement } from './measure';
import type { Unread } from './unread';

// Whether the new page looks like its file: where the photos and words of both stand on three screens.
// The converter says what it was asked to rebuild; the preview says what came of it.

export type Spot = {
    /** The way to it from the top of the new page: the how manieth child, each time. */
    path: number[];
    kind: 'photo' | 'text';
    name: string;
    /** The section of the file it belongs to. */
    band: number;
    /** Where the file has it: computer, tablet, phone. */
    boxes: (Box | undefined)[];
    /** The file only shows it after something is pressed or scrolled, so it may also stay out of sight here. */
    shy?: boolean;
    /** How the file writes these words, on each screen, and whether they are a heading. */
    looks?: (Letters | undefined)[];
    /** Some of its words have a look of their own. The new page gives a text one look. */
    several?: true;
    /** The look of the text itself, where most of its words have another. That one will do too. */
    base?: (Letters | undefined)[];
    heading?: true;
    /** Where the words themselves stand in their box. */
    inks?: (Box | undefined)[];
};
/** What someone sees of words at once. */
export type Letters = { color: string; size: number; weight: number };
export type Outline = {
    /** How long the file is on each screen. */
    lengths: (number | undefined)[];
    bands: { name: string; boxes: (Box | undefined)[] }[];
    spots: Spot[];
    /** How many photos and drawings of each section visitors see in the file, and not one like them on the new page. */
    without?: [number, number][];
    /** Parts of the file that wait for a script or for scrolling, and are in sight on the new page. */
    revealed?: Element[];
    /** What the file gets from where it isn't read: another site, or a script. */
    unread?: Unread[];
    /** Links at the top that a phone shows nowhere: the new page got no menu for them. */
    menuless?: string[];
};
/** The new page as it is drawn: its length, and the boxes of the parts by their place in the outline. */
export type Drawn = { length: number; boxes: (Box | undefined)[]; looks?: (Letters | undefined)[]; inks?: (Box | undefined)[] };
export type Verdict = {
    /** close: like the file. check: some of it isn't. far: this isn't the page of the file. */
    level: 'close' | 'check' | 'far';
    lines: string[];
    /** The sections that differ, the most different first. */
    sections: { name: string; why: string }[];
};

const tidy = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
const short = (text: string, most = 48) => text.length > most ? text.slice(0, most - 1).trimEnd() + '…' : text;
const box = (look: Box | undefined): Box | undefined => look && { x: look.x, y: look.y, width: look.width, height: look.height };
const area = (own: Box) => own.width * own.height;
/** The elements that write the words of this part, the one with most of them first. In the file more can stand in it than these words. */
function voicesOf(el: Element, words = tidy(el.textContent)): Element[] {
    const voices = new Map<Element, number>();
    (function read(at: Element) {
        for (const node of at.childNodes) {
            const own = node.nodeType === 3 ? tidy(node.textContent) : '';
            if (own && words.includes(own)) voices.set(at, (voices.get(at) ?? 0) + own.length);
            if (node.nodeType === 1 && !(node as Element).matches('svg,style,script')) read(node as Element);
        }
    })(el);
    return Array.from(voices).sort((a, b) => b[1] - a[1]).map(([own]) => own);
}

export function outline(root: DocumentFragment, frame: Element, from: Map<Element, Element>, places: Map<Element, Looks>, measured: Measurement): Outline {
    const looks = (el: Element) => measured.looks.get(el);
    const tall = (el: Element) => !!looks(el)?.some(look => look && look.height >= 60 && look.width >= look.height * 0.2);
    let sources = Array.from(root.children).filter(el => looks(el));
    // The page inside its wrappers: header, sections and footer.
    for (let n = 0; n < 8; n++) {
        const next = sources.flatMap(el => el.matches('main,div,body') && Array.from(el.children).filter(tall).length > 1 && el.querySelector('section,header,footer,article,main') ? Array.from(el.children).filter(child => looks(child)) : [el]);
        if (next.length === sources.length && next.every((el, i) => el === sources[i])) break;
        sources = next;
    }
    sources = sources.filter(tall);
    // A section with only a drawing or a colour in it has nothing to compare. Such drawings are in the list of what stayed behind.
    sources = sources.filter(el => !!el.querySelector('img') || el.localName === 'img' || Array.from(el.querySelectorAll('*')).concat(el).some(part => !part.closest('svg,script,style') && looks(part)?.some(Boolean) && Array.from(part.childNodes).some(node => node.nodeType === 3 && node.textContent?.trim())));
    /** Faded away, or cut off by a frame around it. */
    const shy = (el: Element, own: Looks) => own.every((look, at) => {
        if (!look) return true;
        for (let up: Element | null = el; up; up = up.parentElement) {
            const frame = looks(up)?.[at];
            if (frame?.faint) return true;
            if (up === el || !frame?.clip) continue;
            const wide = Math.min(look.x + look.width, frame.x + frame.width) - Math.max(look.x, frame.x), high = Math.min(look.y + look.height, frame.y + frame.height) - Math.max(look.y, frame.y);
            if (wide < look.width / 2 || high < look.height / 2) return true;
        }
        return false;
    });
    /** Its words, with a space where the file goes on to another line. */
    const spoken = (el: Node | null): string => Array.from(el?.childNodes ?? [], node => node.nodeType === 3 ? node.textContent ?? '' : (node as Element).localName === 'br' ? ' '
        : looks(node as Element)?.find(Boolean)?.style.display.startsWith('inline') ? spoken(node) : ' ' + spoken(node) + ' ').join('');
    const bands = sources.map(el => {
        const title = tidy(spoken(el.querySelector('h1,h2,h3,h4')));
        const words = tidy(el.getAttribute('aria-label') ?? '') || tidy(Array.from(el.querySelectorAll('p,li,label,a,span,div')).find(part => !part.childElementCount && tidy(part.textContent).length > 2)?.textContent);
        return { name: el.localName === 'header' ? t('Header') : el.localName === 'footer' ? t('Footer') : title ? '“' + short(title) + '”' : words ? t('The part with “:words”', { words: short(words) }) : t('A part without words'), boxes: looks(el)!.map(box) };
    });
    const spots: Spot[] = [];
    const revealed = new Set<Element>();
    (function walk(el: Element, path: number[], above?: Element) {
        // What can be opened, or slid into sight, isn't where the file had it.
        if (el.matches('[data-menu],[data-shape],[data-spare]')) return;
        // What lies over something else and is faded away waits for the pointer, or for its turn.
        for (let up = from.get(el); up && !revealed.has(up); up = up.parentElement ?? undefined) if (looks(up)?.some(Boolean) && looks(up)!.some(look => look?.faint) && !measured.pointed.has(up) && looks(up)!.every(look => !look?.loose)) revealed.add(up);
        const photo = el.localName === 'img';
        // Words that stood loose in a part of the file have no part of their own there.
        const source = from.get(el) ?? above;
        const seen = places.get(el) ?? (from.has(el) ? looks(from.get(el)!) : undefined);
        if (seen && (photo || (!el.childElementCount && tidy(el.textContent)))) {
            let band = -1, top: Element | null | undefined = source;
            for (; top && band < 0; top = top.parentElement) band = sources.indexOf(top);
            // The letters of a link around a span are those of the span.
            const voices = source && !photo ? voicesOf(source, tidy(el.textContent)).filter(voice => looks(voice)) : [], main = voices.length ? looks(voices[0])! : seen;
            const letters = (own: Looks) => own.map(look => look && { color: look.style.color, size: parseFloat(look.style['font-size']), weight: Number(look.style['font-weight']) });
            const others = voices.slice(1).filter(voice => letters(looks(voice)!).some((look, at) => look && letters(main)[at] && unlike(letters(main)[at]!, look).length));
            if (band >= 0) spots.push({ path, band, kind: photo ? 'photo' : 'text', name: photo ? tidy(source?.getAttribute('alt')) || decodeURIComponent((source?.getAttribute('src') ?? '').split('/').pop() ?? '') || t('Photo') : short(tidy(el.textContent)), boxes: seen.map(box), ...(!source || !looks(source) || shy(source, seen) ? { shy: true } : {}),
                ...(photo ? {} : { looks: letters(main), ...(others.length ? { several: true as const } : {}), ...(source && others.includes(source) ? { base: letters(looks(source)!) } : {}), inks: seen.map(look => box(look?.ink)), ...(/^h[1-6]$/.test(el.localName) ? { heading: true as const } : {}) }) });
        }
        Array.from(el.children).forEach((child, n) => walk(child, [...path, n], source));
    })(frame, []);
    // Whatever the reason: not in the folder, no photo chosen, or left out here.
    const kept = new Set(Array.from(frame.querySelectorAll('img,[data-emblem]')).flatMap(at => { const own = from.get(at); return own ? [own, ...own.querySelectorAll('img')].map(img => img.getAttribute('src')) : []; }));
    const without = sources.map(top => { const gone = Array.from(top.querySelectorAll('img')).concat(top.matches('img') ? [top as HTMLImageElement] : [])
        .filter(img => { const own = looks(img); return own?.some(look => look && area(look) >= 1600) && !kept.has(img.getAttribute('src')) && !shy(img, own); }), drawn = gone.filter(img => /\.svg$|^data:image\/svg/i.test(img.getAttribute('src') ?? '')).length; return [gone.length - drawn, drawn] as [number, number]; });
    return { lengths: measured.page.map(look => look?.height), bands, spots, without, revealed: Array.from(revealed) };
}

/** Where the parts stand on this page, and how their words look. */
export function drawnParts(sheet: Element, parts: [Spot['kind'], Element | undefined][]): Required<Drawn> {
    const page = sheet.getBoundingClientRect(), found: Required<Drawn> = { length: page.height, boxes: [], looks: [], inks: [] };
    const from = ({ x, y, width, height }: DOMRect): Box | undefined => width >= 1 ? { x: x - page.x, y: y - page.y, width, height } : undefined;
    parts.forEach(([kind, el], n) => {
        if (!el || !el.checkVisibility()) return;
        // A photo that did not load takes its room, and shows nothing.
        const photo = kind === 'photo' ? el.querySelector('img') ?? el : undefined;
        if (photo && 'naturalWidth' in photo && !photo.naturalWidth) return;
        found.boxes[n] = from(el.getBoundingClientRect());
        if (photo) return;
        const [voice = el] = voicesOf(el), style = getComputedStyle(voice), range = el.ownerDocument.createRange();
        range.selectNodeContents(el);
        found.looks[n] = { color: style.color, size: parseFloat(style.fontSize), weight: Number(style.fontWeight) };
        // A font asks for more room above and below than its letters take: the line says how much is theirs.
        const ink = from(range.getBoundingClientRect()), own = found.boxes[n];
        if (ink && own) {
            const y = Math.max(ink.y, own.y);
            found.inks[n] = { ...ink, y, height: Math.max(1, Math.min(ink.y + ink.height, own.y + own.height) - y) };
        }
    });
    return found;
}

const screens = [t('a computer'), t('a tablet'), t('a phone')];
const times = (ratio: number) => ratio >= 10 ? Math.round(ratio) : Math.round(ratio * 10) / 10;
/** “on a computer and a phone” */
const on = (at: number[]) => at.length === 3 ? t('on every screen') : t('on :screens', { screens: listed(at.map(i => screens[i])) });
const around = (boxes: Box[]): Box | undefined => {
    if (!boxes.length) return;
    const x = Math.min(...boxes.map(own => own.x)), y = Math.min(...boxes.map(own => own.y));
    return { x, y, width: Math.max(...boxes.map(own => own.x + own.width)) - x, height: Math.max(...boxes.map(own => own.y + own.height)) - y };
};

/** How far words or a photo moved sideways. The box of words can be wider than they are, on either side. */
const aside = (a: Box, z: Box) => Math.min(Math.abs(a.x - z.x), Math.abs(a.x + a.width - z.x - z.width), Math.abs(a.x + a.width / 2 - z.x - z.width / 2));

/** Short words in a row that goes on below: one word more or less on a line, and all after it stand elsewhere. */
const wrapped = (all: [Box, Box][], a: Box, z: Box) => {
    const row = (own: Box, other: Box) => Math.abs(own.y + own.height / 2 - other.y - other.height / 2) < 8 && other.height < 40;
    // Words that follow each other. A logo at the other end of the header is not of the row of the menu.
    const run = (boxes: [Box, Box][], own: Box, side: 0 | 1) => {
        let [left, right] = [own.x, own.x + own.width], some = boxes.filter(pair => row(own, pair[side])), found: [Box, Box][] = [];
        for (let next = some; next.length;) {
            next = some.filter(pair => pair[side].x < right + 120 && pair[side].x + pair[side].width > left - 120);
            some = some.filter(pair => !next.includes(pair));
            found = found.concat(next);
            for (const pair of next) [left, right] = [Math.min(left, pair[side].x), Math.max(right, pair[side].x + pair[side].width)];
        }
        return found;
    };
    const was = run(all, a, 0), is = run(all, z, 1);
    // The two rows have other words in them. A row that moved as a whole has the same.
    return a.height < 40 && z.height < 40 && Math.abs(a.y - z.y) < 120 && was.length > 1 && is.length > 1 && (was.some(([, other]) => !row(z, other)) || is.some(([other]) => !row(a, other)));
};

const shared = (a: Box, z: Box) => Math.max(0, Math.min(a.x + a.width, z.x + z.width) - Math.max(a.x, z.x)) * Math.max(0, Math.min(a.y + a.height, z.y + z.height) - Math.max(a.y, z.y));
const rgb = (color: string) => { const [r, g, b, alpha = 1] = (/^rgba?\(([^)]+)\)$/.exec(color)?.[1] ?? '').split(/[ ,/]+/).filter(Boolean).map(Number); return b === undefined || alpha < 0.9 ? undefined : [r, g, b]; };
/** Colours nobody would take for each other: light for dark, or another hue. One that lets its ground through can’t be told. */
export function apart(one: string, two: string): boolean {
    const [a, z] = [rgb(one), rgb(two)];
    return !!a && !!z && Math.hypot(a[0] - z[0], a[1] - z[1], a[2] - z[2]) > 150;
}

/** In what the letters differ at once. */
const unlike = (was: Letters, is: Letters) => [apart(was.color, is.color) && 'colour', (is.size / was.size > 1.3 || is.size / was.size < 0.75) && Math.abs(is.size - was.size) >= 4 && 'size', Math.abs(is.weight - was.weight) >= 300 && 'weight'].filter(Boolean) as string[];

const faultNames = { colour: t('colour'), size: t('size'), weight: t('weight') };

/** What differs between the file and the new page, in plain words. `drawn` has one entry for each screen. */
export function compare(file: Outline, drawn: Drawn[]): Verdict {
    const lines: string[] = [];
    let far = false;
    const found = new Map<number, { score: number; why: string[] }>();
    const blame = (band: number, score: number, why: string) => {
        const own = found.get(band) ?? { score: 0, why: [] };
        own.score += score;
        if (!own.why.includes(why)) own.why.push(why);
        found.set(band, own);
    };
    /** The same thing said once, with the screens it is true on. */
    const say = <T>(items: { at: number; key: T; size: number }[], words: (key: T, size: number, at: number[]) => void) => {
        for (const key of new Set(items.map(item => item.key))) {
            const same = items.filter(item => item.key === key);
            words(key, Math.max(...same.map(item => item.size)), same.map(item => item.at));
        }
    };

    // A page can do without a drawing sooner than without its photos.
    file.without?.forEach(([photos, drawings], band) => {
        const some = [photos && (photos === 1 ? t('a photo') : t(':count photos', { count: photos })), drawings && (drawings === 1 ? t('a drawing') : t(':count drawings', { count: drawings }))].filter(part => !!part) as string[];
        if (some.length) blame(band, photos ? 2 : 0.5, t(':parts of it did not come along', { parts: listed(some) }));
    });
    // Then the file itself is not drawn as visitors see it, and being like it says little.
    for (const { far: much, why } of file.unread ?? []) {
        lines.push(why);
        far ||= much;
    }

    if (file.menuless?.length) lines.push(t('On a phone the new page has no menu, so visitors can’t reach :links at the top. In your file, put those links in a <nav> inside the <header>, and choose the folder again.', {
        links: file.menuless.slice(0, 3).map(name => '“' + short(name, 24) + '”').join(', ') + (file.menuless.length > 3 ? ' ' + t('and :count more', { count: file.menuless.length - 3 }) : ''),
    }));

    const long: { at: number; key: 'longer' | 'shorter'; size: number }[] = [];
    drawn.forEach(({ length }, at) => {
        const own = file.lengths[at];
        if (!own || !length) return;
        const ratio = length / own;
        if (ratio > 1.5 || ratio < 0.65) far = true;
        if (ratio > 1.15) long.push({ at, key: 'longer', size: ratio });
        else if (ratio < 0.85) long.push({ at, key: 'shorter', size: 1 / ratio });
    });
    say(long, (key, size, at) => {
        const said = { count: size >= 1.95 ? times(size) : Math.round((key === 'longer' ? size - 1 : 1 - 1 / size) * 100), where: on(at) };
        lines.push(size >= 1.95 ? (key === 'longer' ? t('The new page is :count times as long :where.', said) : t('The new page is :count times as short :where.', said))
            : key === 'longer' ? t('The new page is :count% longer :where.', said) : t('The new page is :count% shorter :where.', said));
    });

    const grown: { at: number; key: number; size: number }[] = [];
    drawn.forEach(({ boxes }, at) => file.spots.forEach((spot, n) => {
        const [was, is] = [spot.boxes[at], boxes[n]];
        if (spot.kind !== 'photo' || !was || !is || area(was) < 1600) return;
        const ratio = area(is) / area(was);
        if (ratio <= 1.5) return;
        grown.push({ at, key: n, size: ratio });
        if (ratio >= 4 && area(is) > 40000) far = true;
    }));
    say(grown, (n, size, at) => {
        lines.push(t('The photo “:name” is drawn :count times as large as in the file :where.', { name: short(file.spots[n].name), count: times(size), where: on(at) }));
        blame(file.spots[n].band, size, t('a photo is too large'));
    });

    // A photo that didn't load, or shrank away. One that is seen on no screen of the file is no loss.
    const lost: { at: number; key: number; size: number }[] = [], small: typeof lost = [];
    drawn.forEach(({ boxes }, at) => file.spots.forEach((spot, n) => {
        const [was, is] = [spot.boxes[at], boxes[n]];
        if (spot.kind !== 'photo' || spot.shy || !was || area(was) < 1600 || was.x + was.width <= 0 || was.x >= [1440, 820, 390][at]) return;
        // Of a section that is gone as a whole, that is said below.
        if (!is && !file.spots.some((other, k) => other.band === spot.band && boxes[k])) return;
        if (!is) lost.push({ at, key: n, size: 0 });
        else if (area(is) < area(was) / 5) small.push({ at, key: n, size: 0 });
    }));
    say(lost, (n, _, at) => {
        lines.push(t('The photo “:name” can’t be seen :where.', { name: short(file.spots[n].name), where: on(at) }));
        blame(file.spots[n].band, 2, t('a photo is missing'));
    });
    say(small, (n, _, at) => {
        lines.push(t('The photo “:name” is much smaller than in the file :where.', { name: short(file.spots[n].name), where: on(at) }));
        blame(file.spots[n].band, 2, t('a photo is too small'));
    });

    /** One of some that take turns at the same place, or lie outside the window until they are slid into sight. */
    const waits = (n: number, at: number) => {
        const own = file.spots[n], here = own.boxes[at];
        return !!here && !!own.shy && file.spots.some((spot, k) => k !== n && spot.band === own.band && spot.boxes[at] && (spot.kind === own.kind
            ? Math.abs(spot.boxes[at]!.x - here.x) < 4 && Math.abs(spot.boxes[at]!.y - here.y) < 4
            // The words of one that waits lie on the photo that is in sight.
            : spot.kind === 'photo' && !spot.shy && shared(spot.boxes[at]!, here) > area(here) / 2));
    };
    // Where each section came to stand, by the parts of it that are drawn.
    let broken = 0;
    drawn.forEach(({ boxes }, at) => {
        const width = [1440, 820, 390][at];
        const tops: { band: number; was: number; is: number }[] = [];
        file.bands.forEach((band, b) => {
            const pairs = file.spots.flatMap((spot, n) => spot.band === b && !waits(n, at) && (!spot.shy || boxes[n]) && spot.boxes[at] && spot.boxes[at]!.x > -1 && spot.boxes[at]!.x < width ? [[spot.boxes[at]!, boxes[n]] as const] : []);
            if (!band.boxes[at] || pairs.length === 0) return;
            const there = pairs.filter((pair): pair is [Box, Box] => !!pair[1] && area(pair[1]) > 0);
            if (!there.length) { blame(b, 5, t('none of it can be seen :where', { where: on([at]) })); far = true; return; }
            const [was, is] = [around(there.map(pair => pair[0]))!, around(there.map(pair => pair[1]))!];
            tops.push({ band: b, was: was.y, is: is.y });
            const ratio = is.height / was.height;
            if (Math.abs(is.height - was.height) > 120 && (ratio > 1.4 || ratio < 0.6)) blame(b, Math.max(ratio, 1 / ratio), ratio > 1 ? t('it is much longer') : t('it is much shorter'));
            // A part that went elsewhere: beside what it stood under, or under what it stood beside.
            const moved = there.filter(([a, z]) => (aside(a, z) > width * 0.15 || Math.abs((a.y - was.y) - (z.y - is.y)) > Math.max(120, was.height * 0.3)) && !wrapped(there, a, z));
            if (moved.length >= 2 && moved.length / there.length > 0.3) blame(b, 1 + 2 * moved.length / there.length, t('its parts stand in other places'));
            else if (there.length / pairs.length < 0.6) blame(b, 1, t('parts of it can’t be seen'));
        });
        for (const one of tops) if (tops.some(other => other.was + 80 < one.was && other.is > one.is + 80)) { blame(one.band, 2, t('it stands in another order')); broken++; }
    });
    // Words that look otherwise: at once to be seen, and not the shade a colour gets so that it can be read.
    const other = new Map<number, Map<string, Set<number>>>(), written = new Map<number, Set<number>>();
    drawn.forEach(({ looks }, at) => looks && file.spots.forEach((spot, n) => {
        const [was, is] = [spot.looks?.[at], looks[n]];
        if (!was || !is || spot.shy || !drawn[at].boxes[n]) return;
        written.set(spot.band, (written.get(spot.band) ?? new Set()).add(n));
        const base = spot.base?.[at], rest = base && unlike(base, is), faults = unlike(was, is).filter(fault => !rest || rest.includes(fault));
        const own = other.get(spot.band) ?? new Map<string, Set<number>>();
        for (const fault of faults) own.set(fault, (own.get(fault) ?? new Set()).add(n));
        other.set(spot.band, own);
    }));
    for (const [band, faults] of other) {
        const all = written.get(band)!.size;
        const much = Array.from(faults).filter(([, spots]) => spots.size > all * 0.34 || Array.from(spots).some(n => file.spots[n].heading));
        if (!much.length) continue;
        const some = new Set(much.flatMap(([, spots]) => Array.from(spots))), differ = listed(much.map(([name]) => faultNames[name as keyof typeof faultNames]));
        blame(band, some.size > all * 0.6 ? 1 : 0.5, some.size === 1 ? t('“:words” has another :differences', { words: short(file.spots[Array.from(some)[0]].name, 40), differences: differ })
            : t(':count of its texts have another :differences', { count: some.size, differences: differ }));
    }

    // Words under a photo or under other words, that the file keeps apart.
    const covered = new Map<string, { band: number; at: Set<number> }>();
    // By the letters: the box of a title can be much wider than its words.
    const letters = (spot: Spot, at: number) => spot.kind === 'photo' ? spot.boxes[at] : spot.inks?.[at] ?? spot.boxes[at];
    // A photo the file itself writes on is a ground, and may reach further here.
    const grounds = drawn.map((_, at) => new Set(file.spots.filter(near => near.kind === 'photo' && near.boxes[at] && file.spots.some(other => other.kind === 'text' && letters(other, at) && shared(letters(other, at)!, near.boxes[at]!) > 0.5 * area(letters(other, at)!)))));
    drawn.forEach(({ boxes, inks }, at) => inks && file.spots.forEach((spot, n) => {
        const words = inks[n];
        if (spot.kind !== 'text' || spot.shy || !words || !spot.boxes[at] || !(spot.heading || words.height > 24)) return;
        for (const [k, near] of file.spots.entries()) {
            if (grounds[at].has(near)) continue;
            const [is, was] = [near.kind === 'photo' ? boxes[k] : inks[k], letters(near, at)], own = letters(spot, at)!;
            if (k === n || !is || !was || near.shy || shared(words, is) < 0.3 * Math.min(area(words), area(is)) || shared(own, was) > 0.02 * Math.min(area(own), area(was))) continue;
            const why = near.kind === 'photo' ? t('“:words” and a photo lie over each other', { words: short(spot.name, 40) }) : t('“:words” and other words lie over each other', { words: short(spot.name, 40) });
            const known = covered.get(why) ?? { band: spot.band, at: new Set() };
            known.at.add(at);
            covered.set(why, known);
            break;
        }
    }));
    for (const [why, { band, at }] of covered) blame(band, 3, why + ' ' + on([...at]));

    const sections = Array.from(found).sort((a, b) => b[1].score - a[1].score).map(([band, { why }]) => ({ name: file.bands[band].name, why: listed(why) }));
    let gone = 0;
    for (const [b, band] of file.bands.entries()) if (!file.spots.some(spot => spot.band === b) && band.boxes.some(own => own && own.height > 200)) {
        sections.unshift({ name: band.name, why: t('nothing of it came along') });
        gone += Math.max(...band.boxes.map((own, at) => (own?.height ?? 0) / (file.lengths[at] || Infinity)));
    }
    if (gone > 0.1) far = true;
    if (broken > 1 || Array.from(found.values()).filter(({ score }) => score >= 1).length + (sections.length - found.size) > file.bands.length / 2) far = true;
    return { level: far ? 'far' : lines.length || sections.length ? 'check' : 'close', lines, sections };
}
