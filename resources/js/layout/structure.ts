import type { Box, Look, Looks, Measurement, Veil } from './measure';

// What the file does with places and scripts, said with the few things a page can hold: a part on the
// lines of its section, a strip that scrolls, a text that folds open, a menu, and a plain colour.

export type Shaped = {
    /** The place and look of each part of the new page on the three screens. */
    boxes: Map<Element, Looks>;
    /** What stands behind or before the page and stayed out of it. */
    dropped: Element[];
    /** Second copies of a link of the header, with the one that stayed. */
    twins: [Element, Element][];
    /** What was gathered under one line to press, with how many parts it has. */
    gathered: [Element, number][];
    /** Links of the header that only the menu has. */
    folded: Element[];
    /** Links of the header that a phone shows nowhere: there is no menu with them. */
    lost: Element[];
    /** Parts of the file that wait for the pointer, or for their turn, on some screens: there they are not on the page. */
    away: Element[];
};
type Turn = 0 | 1 | 2;
const turns: Turn[] = [0, 1, 2];
export const right = (box: Box) => box.x + box.width;
export const bottom = (box: Box) => box.y + box.height;
export const area = (box: Box) => Math.max(0, box.width) * Math.max(0, box.height);
/** What two boxes share. */
export function shared(a: Box, b: Box): Box {
    const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
    return { x, y, width: Math.max(0, Math.min(right(a), right(b)) - x), height: Math.max(0, Math.min(bottom(a), bottom(b)) - y) };
}
/** Which part of a photo shows once this box is all that is left of it, as a place for it in that box. */
export function kept(look: Look, box: Box): string | undefined {
    if (!look.ratio || !(look.height - box.height > look.height * 0.05 || look.width - box.width > look.width * 0.05)) return;
    const [x, y] = look.style['object-position'].split(' ').map(value => value.endsWith('%') ? parseFloat(value) / 100 : 0.5);
    const [wide, high] = [Math.max(look.width, look.height / look.ratio), Math.max(look.height, look.width * look.ratio)];
    const shown = (size: number, start: number, cut: number) => size - cut < 2 ? 50 : Math.min(100, Math.max(0, Math.round(-start / (size - cut) * 100)));
    return shown(wide, look.x + (look.width - wide) * x - box.x, box.width) + '% ' + shown(high, look.y + (look.height - high) * y - box.y, box.height) + '%';
}
export function around(boxes: Box[]): Box {
    const x = Math.min(...boxes.map(box => box.x)), y = Math.min(...boxes.map(box => box.y));
    return { x, y, width: Math.max(...boxes.map(right)) - x, height: Math.max(...boxes.map(bottom)) - y };
}
const plain = (style: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(style).map(([key, value]) =>
    [key, /^(padding|border)-/.test(key) ? '0px' : key === 'background-color' ? 'rgba(0, 0, 0, 0)' : key === 'background-image' || key === 'box-shadow' ? 'none' : value]));
/** The same letters in another place, without what is drawn around them. */
const bare = (look: Look, box: Box): Look => ({ x: box.x, y: box.y, width: box.width, height: box.height, loose: false, z: 0, style: plain(look.style) });
export const drawn = (look: Look) => !/^rgba\(.*, 0\)$|^transparent$/.test(look.style['background-color']) || /gradient\(/.test(look.style['background-image'])
    || ['top', 'right', 'bottom', 'left'].some(side => parseFloat(look.style['border-' + side + '-width']) > 0) || look.style['box-shadow'] !== 'none';

export function structure(frame: HTMLElement, from: Map<Element, Element>, words: Map<Element, [Element, number | number[]]>, measured: Measurement, address: (link: Element) => string): Shaped {
    const boxes = new Map<Element, Looks>();
    const away: Element[] = [], dropped: Element[] = [], folded: Element[] = [], twins: Shaped['twins'] = [], gathered: Shaped['gathered'] = [];
    const first = (el: Element): Look | undefined => boxes.get(el)?.find(Boolean);
    const closed = new Set<Element>();
    for (const el of frame.querySelectorAll('*')) {
        const source = from.get(el);
        const text = words.get(el);
        const all = source && (measured.looks.get(source) ?? measured.opened.get(source));
        if (all) {
            // Shown for good on one screen and only under the pointer on another: there it stays away.
            const mixed = measured.pointed.has(source) && all.some(look => look && !look.faint) && all.some(look => look?.faint);
            if (mixed) away.push(source);
            boxes.set(el, all.map(look => mixed && look?.faint ? undefined : look) as Looks);
            if (!measured.looks.has(source)) closed.add(el);
        } else if (text) {
            const [owner, n] = text;
            const own = measured.looks.get(owner) ?? measured.opened.get(owner);
            // Words with a bold one among them stand where all of them do.
            const all = (look: Look, i: number) => { const some = (n as number[]).flatMap(k => look.texts?.get(k) ?? (measured.looks.get(owner.childNodes[k] as Element) ?? measured.opened.get(owner.childNodes[k] as Element))?.[i] ?? []); return some.length ? around(some) : undefined; };
            if (own) boxes.set(el, own.map((look, i) => { const box = look && (Array.isArray(n) ? all(look, i) : n < 0 ? look.runs?.get(-n - 1) : look.texts?.get(n)); return look && box && bare(look, box); }) as Looks);
            if (!measured.looks.has(owner)) closed.add(el);
        }
    }
    // What stood between a shape and the part it is in now is gone, but not what it did: it cut the shape off, and said what lies over it.
    for (const el of frame.querySelectorAll('[data-shape]')) {
        const source = from.get(el), end = from.get(el.parentElement!), all = boxes.get(el);
        const between: Looks[] = [];
        for (let at = source?.parentElement; at && at !== end; at = at.parentElement) { const own = measured.looks.get(at); if (own) between.unshift(own); }
        if (!all || !end?.contains(source!) || !between.length) continue;
        boxes.set(el, all.map((look, i) => {
            if (!look) return undefined;
            let box: Box = look;
            for (const own of between) if (own[i]?.clip) box = shared(box, own[i]!);
            if (!area(box)) return undefined;
            const style = { ...look.style };
            // Straight where it is cut off.
            for (const [side, cut] of [['top', box.y > look.y + 1], ['bottom', bottom(box) < bottom(look) - 1], ['left', box.x > look.x + 1], ['right', right(box) < right(look) - 1]] as const)
                if (cut && !/^(left|right)$/.test(side)) for (const end of ['left', 'right']) style['border-' + side + '-' + end + '-radius'] = '0px';
            return { ...look, ...box, style, z: between.map(own => own[i]?.z ?? 0).find(z => z !== 0) ?? look.z };
        }) as Looks);
    }
    // A wrapper that lies nowhere itself is as deep as what is in it.
    for (const el of Array.from(frame.querySelectorAll('div')).reverse()) {
        const all = boxes.get(el), kids = Array.from(el.children).map(child => boxes.get(child));
        if (all && kids.length) boxes.set(el, all.map((look, i) => {
            const deep = kids.map(own => own?.[i]?.z).filter(z => z !== undefined);
            return look && look.z === 0 && !drawn(look) && deep.length && (deep.every(z => z < 0) || deep.every(z => z > 0)) ? { ...look, z: deep.every(z => z < 0) ? Math.max(...deep) : Math.min(...deep) } : look;
        }) as Looks);
    }
    const wrap = (kind: 'rail' | 'fold', parts: Element[], look: Looks): HTMLElement => {
        const next = frame.ownerDocument.createElement('div');
        if (kind === 'rail') next.dataset.flow = 'rail';
        else next.dataset.fold = 'shut';
        parts[0].before(next);
        next.append(...parts);
        boxes.set(next, look);
        return next;
    };
    const hull = (parts: Element[]): Looks => turns.map(i => {
        const all = parts.map(part => boxes.get(part)?.[i]).filter(look => look !== undefined);
        return all.length ? bare(all[0], around(all)) : undefined;
    }) as Looks;
    const header = (el: Element) => { const top = el.closest('header,nav'); return top && (top.parentElement?.closest('header') ?? top); };

    // What a press opened in the file.
    const news = new Map(Array.from(from, ([next, source]) => [source, next]));
    const arrival = (source: Element | null): Element | undefined => {
        for (let at = source; at; at = at.parentElement) { const next = news.get(at); if (next && frame.contains(next)) return next; }
    };
    // Every link of the file, also one that has no address here yet, like “about.html”: someone gives it one on the canvas. A button is none.
    const goes = (link: Element) => !address(link).endsWith('|') || !!link.textContent?.trim() && !!from.get(link)?.closest('a');
    // What the menu button opens may stand beside the header, or there is no header at all. It belongs to the button.
    for (const menu of frame.querySelectorAll('[data-menu]')) {
        const top = header(menu), id = from.get(menu)?.getAttribute('aria-controls');
        const beside = [top?.nextElementSibling, top?.previousElementSibling].find(el => el?.localName === 'nav' && closed.has(el));
        const panel = (id && Array.from(closed).find(el => from.get(el)?.id === id)) || beside;
        if (!panel || !closed.has(panel) || !frame.contains(panel) || panel.contains(menu) || top?.contains(panel)) continue;
        if (top) { top.append(panel); continue; }
        const links = Array.from(panel.querySelectorAll('a')).filter(goes);
        if (panel.localName !== 'nav' || links.length < 2) continue;
        panel.replaceChildren(menu, ...links);
        boxes.set(panel, boxes.get(menu)!);
        closed.delete(panel);
        for (const link of links) { closed.add(link); folded.push(link); }
    }
    const rest = new Map<Element, Element[]>();
    const aside = (el: Element) => {
        let band = el;
        while (band.parentElement !== frame && band.parentElement!.localName !== 'main') band = band.parentElement!;
        rest.set(band, [...(rest.get(band) ?? []), el]);
    };
    // A photo that shows when the pointer is on its card. The card looks like it does without.
    for (const el of frame.querySelectorAll('img,div')) {
        const own = first(el);
        if (closed.has(el) || !own?.faint || !own.loose || el.textContent?.trim() || !(el.localName === 'img' || el.querySelector('img'))) continue;
        const beside = Array.from(el.parentElement!.children).filter(other => other !== el && first(other));
        if (beside.some(other => other.textContent?.trim() && area(shared(first(other)!, own)) > 0) && !beside.some(other => first(other)!.faint || (!other.textContent?.trim() && area(shared(first(other)!, own)) > 0.6 * area(own)))) closed.add(el);
    }
    // An arrow that comes when the pointer is on its card, under the words that stand there without it.
    for (const el of frame.querySelectorAll('[data-shape]')) {
        const own = first(el);
        if (!own || !boxes.get(el)!.every(look => !look || look.faint)) continue;
        if (Array.from(el.parentElement!.children).some(other => other !== el && other.textContent?.trim() && first(other) && !first(other)!.faint && area(shared(first(other)!, own)) > 0.2 * area(own))) { dropped.push(el); el.remove(); }
    }
    // So do words that come under the pointer where other words stand without it.
    for (const el of frame.querySelectorAll('*')) {
        const own = first(el), source = from.get(el);
        if (!own || !source || !frame.contains(el) || closed.has(el) || !measured.pointed.has(source) || !el.textContent?.trim() || !boxes.get(el)!.every(look => !look || look.faint)) continue;
        if (Array.from(el.parentElement!.querySelectorAll('*')).some(other => !other.childElementCount && other.textContent?.trim() && !el.contains(other) && first(other) && !first(other)!.faint && area(shared(first(other)!, own)) > 0.2 * Math.min(area(own), area(first(other)!)))) { dropped.push(el); el.remove(); }
    }
    for (const el of Array.from(closed)) {
        if (!closed.has(el) || !frame.contains(el) || closed.has(el.parentElement!) || folded.includes(el)) continue;
        const source = from.get(el);
        const parent = el.parentElement!;
        const top = header(el);
        if (top && top !== el) {
            // Its links are in the menu. Words beside them are listed as missing.
            const known = new Map(Array.from(top.querySelectorAll('a')).filter(link => !el.contains(link)).map(link => [address(link), link]));
            const links = (el.localName === 'a' ? [el] : Array.from(el.querySelectorAll('a'))).filter(link => {
                const twin = known.get(address(link));
                // The same link for a small screen: the menu has it once.
                if (twin) twins.push([link, twin]);
                return !twin;
            });
            // A list of links stays one: the menu knows from it which links say where they lead.
            if (el.localName === 'nav' && links.length) { el.replaceChildren(...links); folded.push(el); }
            else el.replaceWith(...links);
            for (const link of links) { closed.add(link); folded.push(link); }
            continue;
        }
        if (!source) { aside(el); continue; }
        // Under the pointer only: nobody opens it, and it says something about the part it is in.
        if (measured.pointed.has(source)) { dropped.push(el); el.remove(); continue; }
        if (source.parentElement?.localName === 'details') {
            const label = parent.firstElementChild!;
            if (label !== el && !label.querySelector('a[href]') && parent.localName === 'div' && from.get(parent) === source.parentElement) { parent.dataset.fold = 'shut'; continue; }
        }
        const root = source.getRootNode() as DocumentFragment;
        const id = source.id && /^[\w-]+$/.test(source.id) ? source.id : '';
        const press = (id && root.querySelector('[aria-controls~="' + id + '"]:not([role=tab])')) || (/^(button|summary)$/.test(source.previousElementSibling?.localName ?? '') || source.previousElementSibling?.querySelector('button[aria-expanded]') ? source.previousElementSibling : null);
        const label = press && arrival(press);
        const before = label && Array.from(parent.children).find(child => child.contains(label));
        if (before && before.nextElementSibling === el && !(before.matches('a[href]') || before.querySelector('a[href]'))) {
            if (parent.childElementCount === 2 && parent.localName === 'div' && !parent.dataset.flow && !parent.dataset.fold) parent.dataset.fold = 'shut';
            else wrap('fold', [before, el], hull([before]));
            continue;
        }
        // One of a set, of which the file shows one at a time.
        // A panel with one part in it can have become that part.
        const panel = (child: Element) => from.get(child)?.closest('[role=tabpanel]');
        const own = panel(el);
        const kin = Array.from(parent.children).filter(child => own && own !== panel(parent) ? panel(child) !== panel(parent) && panel(child)?.parentElement === own.parentElement
            : child.localName === el.localName && from.get(child)?.localName === source.localName && (!source.classList.length || Array.from(source.classList).some(name => from.get(child)!.classList.contains(name))));
        const open = kin.filter(child => !closed.has(child));
        // Hidden ones among many that show, like a list with a filter, are gathered below.
        if (kin.length > 1 && open.length <= 1 && (open.length || kin.every(child => boxes.has(child)))) {
            const look = open.length ? boxes.get(open[0])! : boxes.get(kin[0])!;
            const rail = wrap('rail', kin, look.map(own => own && bare(own, own)) as Looks);
            // With what is in them, but for what stays hidden when one is shown.
            for (const child of kin) for (const part of [child, ...child.querySelectorAll('*')]) if (part === child || !measured.deep.has(from.get(part)!)) closed.delete(part);
            // Beside each other they are as wide as the one that is shown.
            for (const child of rail.children) if (boxes.has(child) && child !== open[0]) boxes.set(child, boxes.get(child)!.map((own, i) => own && look[i] && { ...own, loose: false, faint: undefined }) as Looks);
            continue;
        }
        // Nothing here opens it. It is gathered with the others of its section.
        aside(el);
    }
    for (const el of dropped) for (const part of [el, ...el.querySelectorAll('*')]) closed.delete(part);

    // Slides on top of each other, of which one can be seen.
    for (const el of [frame, ...frame.querySelectorAll('*')]) {
        const kids = Array.from(el.children).filter(child => first(child));
        if (kids.length < 2 || !kids.some(child => first(child)!.faint)) continue;
        for (const lead of kids.filter(child => !first(child)!.faint || child === kids[0])) {
            const base = first(lead)!;
            const set = kids.filter(child => child === lead || (first(child)!.faint && area(shared(first(child)!, base)) > 0.6 * Math.max(area(base), area(first(child)!))));
            if (set.length < 2 || !set.every(child => child.parentElement === el)) continue;
            const photos = kids.some(child => !set.includes(child) && child.textContent?.trim() && area(shared(first(child)!, base)) > 0.2 * area(base)) && set.every(child => child.localName === 'img' || !child.textContent?.trim())
                || (set.every(child => !child.textContent?.trim()) && Array.from(el.closest('section,header,main > *')?.querySelectorAll('h1,h2,h3,p') ?? []).some(part => !el.contains(part) && first(part) && area(shared(first(part)!, base)) > 0.8 * area(first(part)!)));
            // Photos that take turns behind a text: the first one is the page's, and the others are listed.
            if (photos) {
                for (const child of set) if (child !== lead) { dropped.push(child); child.remove(); }
            } else {
                const looks = boxes.get(lead)!;
                wrap('rail', set, looks.map(own => own && { ...bare(own, own), loose: own.loose, z: own.z }) as Looks);
                for (const child of set) boxes.set(child, boxes.get(child)!.map(own => own && { ...own, loose: false, faint: undefined }) as Looks);
            }
            break;
        }
    }

    // What nothing here opens is not lost: one line to press at the end of its section has it.
    for (const [band, parts] of rest) {
        // It went with the photo that took its turn, and is in the list with that.
        if (!frame.contains(band)) continue;
        const text = parts.map(part => part.textContent).join(' ').trim();
        const seen = new Set(Array.from(frame.querySelectorAll('img')).filter(img => !parts.some(part => part.contains(img))).map(img => img.getAttribute('src')));
        const worth = parts.some(part => [part, ...part.querySelectorAll('*')].some(at => at.matches('h1,h2,h3,h4,h5,h6,a[href]') || (at.localName === 'img' && (from.get(at)?.getAttribute('alt') || !seen.has(at.getAttribute('src')))))) || text.split(/\s+/).length >= 8;
        const under = boxes.get(band);
        if (!worth || !under || parts.includes(band)) { for (const part of parts) { dropped.push(part); part.remove(); } continue; }
        const fold = frame.ownerDocument.createElement('div'), label = frame.ownerDocument.createElement('p'), list = frame.ownerDocument.createElement('div');
        fold.dataset.fold = 'shut';
        label.textContent = '+' + parts.length;
        list.append(...parts);
        list.dataset.spare = 'true';
        fold.append(label, list);
        band.after(fold);
        const letters = { 'font-size': '16px', 'font-weight': '700', 'line-height': '24px', 'letter-spacing': 'normal', 'text-transform': 'none', 'text-align': 'left', color: 'rgb(32, 41, 51)', 'max-width': 'none' };
        const line = under.map((look, i) => {
            const side = Math.min(120, measured.page[i]!.width * 0.05);
            return look && { ...bare(look, { x: side, y: bottom(look), width: measured.page[i]!.width - 2 * side, height: 56 }), style: { ...plain(look.style), ...letters } };
        }) as Looks;
        boxes.set(fold, line);
        boxes.set(label, line.map(look => look && { ...look, y: look.y + 16, height: 24 }) as Looks);
        boxes.set(list, line);
        gathered.push([label, parts.length]);
        // It takes room of its own: what comes after it moves down.
        for (let at: Element = fold; at !== frame; at = at.parentElement!) {
            for (let next = at.nextElementSibling; next; next = next.nextElementSibling) for (const part of [next, ...next.querySelectorAll('*')]) {
                const own = boxes.get(part);
                if (own) boxes.set(part, own.map(look => look && { ...look, y: look.y + 56, ...(look.ink ? { ink: { ...look.ink, y: look.ink.y + 56 } } : {}), ...(look.veils ? { veils: look.veils.map(veil => ({ ...veil, y: veil.y + 56 })) } : {}) }) as Looks);
            }
            const outer = boxes.get(at.parentElement!);
            if (outer) boxes.set(at.parentElement!, outer.map(look => look && { ...look, height: look.height + 56 }) as Looks);
        }
    }

    // A track that runs out of its frame. It scrolls here, so that its parts keep their size.
    for (const el of frame.querySelectorAll<HTMLElement>('div,ul,section,nav')) {
        if (Object.keys(el.dataset).length) continue;
        const kids = Array.from(el.children);
        const runs = turns.some(i => {
            const items = kids.map(child => boxes.get(child)?.[i]).filter(look => look !== undefined);
            const own = boxes.get(el)?.[i];
            if (!own || items.length < 2 || !items.every((item, n) => !n || (item.x >= right(items[n - 1]) - 3 && item.y < bottom(items[n - 1]) - 3))) return false;
            let clip: Box | undefined;
            // In a strip, a slide further on is outside the page because of the strip.
            if (el.parentElement!.closest('[data-flow=rail]')) clip = own;
            else for (let at: Element | null = el, n = 0; at && n < 5; at = at.parentElement, n++) { const look = boxes.get(at)?.[i]; if (look?.clip) { clip = look; break; } }
            const box = clip ?? (measured.page[i]!);
            return right(around(items)) > right(box) + 8 || around(items).x < box.x - 8;
        });
        // What lies over each other on another screen is a photo with words on it, and no track.
        if (!runs || turns.some(i => { const items = kids.map(child => boxes.get(child)?.[i]).filter(look => look !== undefined); return items.some((a, n) => items.some((b, m) => m > n && area(shared(a, b)) > 0.1 * Math.min(area(a), area(b)))); })) continue;
        const strip = el.localName === 'div' ? el : wrap('rail', kids, hull(kids));
        strip.dataset.flow = 'rail';
        // Its own box is what can be seen of it.
        boxes.set(strip, boxes.get(strip)!.map((own, i) => {
            if (!own) return undefined;
            let box: Box = own;
            if (el.parentElement!.closest('[data-flow=rail]')) return own;
            for (let at: Element | null = el; at && at !== frame; at = at.parentElement) { const look = boxes.get(at)?.[i]; if (look?.clip) box = shared(box, look); }
            box = shared(box, { x: 0, y: -1e6, width: measured.page[i]!.width, height: 1e9 });
            return { ...own, ...box };
        }) as Looks);
    }

    // Pushed out of its section on a small screen, where that cuts it off: nobody sees it there.
    for (const el of frame.querySelectorAll('p,a,h1,h2,h3,h4,h5,h6,img,div')) {
        const all = boxes.get(el);
        if (!all || el.closest('[data-flow],[data-fold]') || !el.closest('section,header,footer,main > *,[data-edition] > *')) continue;
        const out = all.map((look, i) => {
            if (!look) return false;
            for (let at = el.parentElement; at && at !== frame; at = at.parentElement) { const own = boxes.get(at)?.[i]; if (own?.slides) return false; if (own?.clip) return look.x >= right(own) - 1 || right(look) <= own.x + 1; }
            return false;
        });
        if (out.some(Boolean) && all.some((look, i) => look && !out[i])) boxes.set(el, all.map((look, i) => out[i] ? undefined : look) as Looks);
    }

    // Colours over a photo or behind a card, drawn by the stylesheet.
    const veils: { el: HTMLElement; size: number }[] = [];
    for (const el of [...frame.querySelectorAll('*')]) {
        const all = boxes.get(el);
        // Of a photo only what fades it, after it.
        const holds = el.matches('img') || !el.matches('p,a,h1,h2,h3,h4,h5,h6,[data-menu],[data-shape]') && el.childElementCount > 0;
        if (el.matches('[data-shape]:not([data-emblem])') && all) veils.push({ el: el as HTMLElement, size: Math.max(...all.map(look => look ? area(look) : 0)) });
        if (!all || !holds) continue;
        for (const side of ['before', 'after'] as const) {
            let last: Element | undefined;
            for (const n of [0, 1, 2, 3]) {
                const looks = all.map(look => look?.veils?.filter(veil => veil.side === side)[n]) as [Veil | undefined, Veil | undefined, Veil | undefined];
                if (!looks.some(Boolean)) break;
                const veil = frame.ownerDocument.createElement('div');
                veil.dataset.shape = 'true';
                if (last) last.after(veil); else if (el.localName === 'img') el.after(veil); else if (side === 'before') el.prepend(veil); else el.append(veil);
                last = veil;
                boxes.set(veil, looks);
                veils.push({ el: veil, size: Math.max(...looks.map(look => look ? area(look) : 0)) });
            }
        }
    }
    for (const img of frame.querySelectorAll('img')) {
        const all = boxes.get(img);
        if (!all?.some(look => look?.dim)) continue;
        const shade = frame.ownerDocument.createElement('div');
        shade.dataset.shape = 'true';
        img.after(shade);
        boxes.set(shade, all.map(look => look?.dim ? { ...look, ratio: undefined, clip: undefined, style: { ...plain(look.style), 'background-color': 'rgba(0, 0, 0, ' + Math.round(look.dim * 100) / 100 + ')' } } : undefined) as Looks);
        veils.push({ el: shade, size: Math.max(...all.map(look => look ? area(look) : 0)) });
    }
    veils.sort((a, b) => b.size - a.size).forEach(({ el, size }, n) => { if (n >= 40 || size < 1200) el.remove(); });

    // A part placed from further out belongs there, or its own section would cut it off.
    for (const el of Array.from(frame.querySelectorAll('*')).reverse()) {
        const i = boxes.get(el)?.findIndex(look => look?.loose && area(look)) ?? -1, own = boxes.get(el)?.[i];
        if (!own) continue;
        // On every screen: what stands in its part on a computer can hang below it on a phone.
        const fits = (outer?: Looks) => !!outer && boxes.get(el)!.every((look, n) => !look?.loose || !area(look) || (outer[n] && area(shared(outer[n]!, look)) >= 0.9 * area(look)));
        let inside: Element = el, at = el.parentElement!;
        for (; at !== frame && !fits(boxes.get(at)); at = at.parentElement!) {
            // What is cut off by its frame stays in it. So does what a section only shows a part of.
            if (boxes.get(at)?.[i]?.clip || at.matches('[data-flow],[data-fold]') || at.parentElement?.localName === 'main' || at.matches('header,footer,main')) break;
            inside = at;
        }
        if (inside === el || at.matches('[data-fold]')) continue;
        // Its frame has what is drawn over it: then it goes below that frame, not on top of it.
        const parts = Array.from(inside.querySelectorAll('*')).filter(other => !el.contains(other) && !other.contains(el) && boxes.get(other)?.[i] && area(shared(boxes.get(other)![i]!, own)) > 0.2 * Math.min(area(own), area(boxes.get(other)![i]!)));
        const later = (other: Element) => !!(el.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING);
        const over = parts.filter(other => later(other) && boxes.get(other)![i]!.z >= own.z);
        if (over.length) {
            // It can lie on a photo or a colour of that frame as well, which would cover it then. That goes along, when it is placed too and says nothing.
            const outer = (some: Element[]) => some.filter(part => !some.some(other => other !== part && other.contains(part)));
            const placed = (part: Element) => !part.closest('[data-flow],[data-fold]') && boxes.get(part)!.every(look => !look || look.loose);
            const under = outer(parts.filter(other => !later(other) && !other.textContent?.trim() && boxes.get(other)![i]!.z <= own.z && (other.localName === 'img' || drawn(boxes.get(other)![i]!)) && placed(other))), above = outer(over);
            const moved = [...under, el, ...above], whole = (part: Element) => { for (let up = part.parentElement!; up !== inside.parentElement; up = up.parentElement!) if (boxes.get(up)?.some(look => look?.clip)) return false; return true; };
            // As they lie in the file, where a frame around one of them can lift it as well.
            const higher = (one: Element, two: Element, n: number) => {
                const [a, b] = [one, two].map(part => { while (!from.get(part) && part.parentElement) part = part.parentElement; return from.get(part); });
                // A shade that a frame draws itself, or words straight in it, have no place of their own there: then it can't be told.
                if (!a || !b || a.contains(b) || b.contains(a)) return true;
                const level = (part: Element, beside: Element) => { let z = 0; for (let up: Element | null = part; up && !up.contains(beside); up = up.parentElement) z = measured.looks.get(up)?.[n]?.z || z; return z; };
                const [z, y] = [level(a, b), level(b, a)];
                return z > y || z === y && !!(b.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING);
            };
            // What lies over one of them in the file and stays behind would be covered: words on its ground, or a label on the card. A placed part that only some screens have would lose its place without them.
            const stays = Array.from(inside.querySelectorAll('*')).some(other => !moved.some(part => part.contains(other) || other.contains(part)) && (other.localName === 'img' || !other.childElementCount && other.textContent?.trim() || boxes.get(other)?.some(look => look && drawn(look)))
                && (boxes.get(other)?.some(look => look?.loose) && boxes.get(other)!.some(look => !look) || moved.some(part => boxes.get(part)!.some((look, n) => { const own = boxes.get(other)?.[n]; return look && own && area(shared(look, own)) > 4 && higher(other, part, n); }))));
            // All three are placed, and nothing cuts them off: they stay on each other, over the frame.
            if (under.length && !stays && above.every(placed) && moved.every(whole)) { inside.after(...moved); continue; }
            boxes.set(el, boxes.get(el)!.map((look, n) => look && { ...look, z: Math.min(look.z, boxes.get(inside)?.[n]?.z ?? look.z) }) as Looks);
            inside.before(el);
        }
        else if (own.z < 0 || own.z < (first(inside)?.z ?? 0) || (own.z === 0 && el.matches('img,[data-shape]'))) inside.before(el); else inside.after(el);
    }

    // Photos in a frame that stands out above their section: smaller, so that all of them fit in it.
    for (const el of frame.querySelectorAll('div,figure')) {
        const all = boxes.get(el), outer = boxes.get(el.parentElement!);
        if (!all?.some(look => look?.loose) || !outer || el.textContent?.trim() || !el.querySelector('img')) continue;
        for (const i of turns) {
            const [own, room] = [all[i], outer[i]];
            if (!own?.loose || !room || own.width > room.width) continue;
            const low = Math.min(bottom(own), bottom(room)), high = low - Math.max(own.y, room.y), part = high / own.height;
            if (part >= 0.9 || part < 0.3) continue;
            // Cut off by its section, and not seen above it.
            if (room.clip) {
                for (const at of [el, ...el.querySelectorAll('*')]) {
                    const look = boxes.get(at)?.[i], cut = look && shared(look, room);
                    if (!look || !cut || !area(cut)) continue;
                    const place = at.localName === 'img' ? kept(look, cut) : undefined;
                    boxes.set(at, boxes.get(at)!.map((same, n) => n === i ? { ...look, ...cut, ...(place ? { style: { ...look.style, 'object-position': place, 'object-fit': 'cover' } } : {}) } : same) as Looks);
                }
                continue;
            }
            const middle = own.x + own.width / 2;
            for (const at of [el, ...el.querySelectorAll('*')]) {
                const look = boxes.get(at)?.[i];
                if (look) boxes.set(at, boxes.get(at)!.map((same, n) => n === i ? { ...look, x: middle + (look.x - middle) * part, y: low - (bottom(own) - look.y) * part, width: look.width * part, height: look.height * part } : same) as Looks);
            }
        }
    }

    // A round frame that cuts its photo: the photo is round itself.
    for (const img of frame.querySelectorAll('img')) {
        const all = boxes.get(img), outer = boxes.get(img.parentElement!);
        if (all && outer) boxes.set(img, all.map((look, i) => {
            const own = outer[i];
            if (!look || !own?.clip || area(shared(own, look)) < 0.95 * area(own)) return look;
            return { ...look, style: { ...look.style, ...Object.fromEntries(Object.entries(own.style).filter(([key, value]) => key.endsWith('-radius') && parseFloat(value) > 0)) } };
        }) as Looks);
    }

    // So is a colour in a corner of its card.
    for (const el of frame.querySelectorAll('img,[data-shape]:not([data-emblem])')) {
        const all = boxes.get(el);
        if (!all) continue;
        const outer: Looks[] = [];
        for (let at = from.get(el)?.parentElement, n = 0; at && n < 4; at = at.parentElement, n++) { const own = measured.looks.get(at); if (own) outer.push(own); }
        for (let at = el.parentElement, n = 0; at && at !== frame && n < 4; at = at.parentElement, n++) { const own = boxes.get(at); if (own) outer.push(own); }
        boxes.set(el, all.map((look, i) => {
            if (!look) return look;
            const style = { ...look.style };
            for (const own of outer.map(all => all[i])) if (own?.clip) for (const [side, high] of [['top', Math.abs(look.y - own.y)], ['bottom', Math.abs(bottom(look) - bottom(own))]] as const) for (const [end, near] of [['left', Math.abs(look.x - own.x)], ['right', Math.abs(right(look) - right(own))]] as const) {
                const key = 'border-' + side + '-' + end + '-radius';
                if (high <= 1.5 && near <= 1.5 && (parseFloat(own.style[key]) || 0) > (parseFloat(style[key]) || 0)) style[key] = own.style[key];
            }
            return { ...look, style };
        }) as Looks);
    }

    // A drawing its section only shows a part of would come out whole.
    for (const el of frame.querySelectorAll('[data-shape][data-emblem]')) {
        const i = boxes.get(el)?.findIndex(Boolean) ?? -1, own = boxes.get(el)?.[i], outer = boxes.get(el.parentElement!)?.[i];
        if (own?.loose && outer && area(shared(own, outer)) < 0.9 * area(own)) { dropped.push(el); el.remove(); }
    }

    // What is empty now, or was a wrapper around drawings.
    for (const el of Array.from(frame.querySelectorAll('div,section,article,aside,figure,nav,header,footer,main')).reverse())
        if (!el.childNodes.length && !el.matches('[data-shape],[data-menu]')) el.remove();
        else if (el.matches('[data-fold]') && el.childElementCount < 2) el.removeAttribute('data-fold');

    // A wrapper around one part says nothing.
    for (const el of Array.from(frame.querySelectorAll('div')).reverse()) {
        const child = el.firstElementChild as HTMLElement | null;
        if (!child || el.childElementCount !== 1 || el.className || Object.keys(el.dataset).length || el.parentElement!.matches('[data-fold]') || child.matches('[data-shape]')) continue;
        const outer = boxes.get(el), inner = boxes.get(child);
        if (!outer || !inner || outer.some(look => look && (drawn(look) || look.opacity)) || outer.some((look, i) => !look !== !inner[i])) continue;
        // Its frame cuts the photo.
        if (outer.some((look, i) => look?.clip && inner[i] && area(shared(look, inner[i])) < 0.98 * area(inner[i])) && child.localName !== 'img') continue;
        boxes.set(child, inner.map((look, i) => {
            const own = outer[i];
            if (!look || !own) return undefined;
            const cut = own.clip && child.localName === 'img' ? shared(own, look) : look;
            const round = own.clip && child.localName === 'img' ? Object.fromEntries(Object.entries(own.style).filter(([key]) => key.endsWith('-radius') && parseFloat(own.style[key]) > 0)) : {};
            return { ...look, ...cut, style: { ...look.style, ...round }, loose: look.loose || own.loose, z: Math.abs(own.z) > Math.abs(look.z) ? own.z : look.z };
        }) as Looks);
        const source = from.get(el);
        el.replaceWith(child);
        if (source && child.childElementCount && !from.has(child)) from.set(child, source);
    }

    /** A free place for the button of the menu, in the line of the logo: at the right, or else left of what stands there. */
    const room = (top: Element, links: Element[], i: Turn): Box => {
        const page = measured.page[i]!.width, own = boxes.get(top)![i]!, end = Math.min(right(own), page);
        const parts = Array.from(frame.querySelectorAll('p,a,h1,h2,h3,h4,h5,h6,img,[data-shape],[data-menu]')).flatMap(part => { const look = boxes.get(part)?.[i]; return look && !part.querySelector('p,a,img,h1,h2,h3') && (look.width < page * 0.6 || look.ink) && look.opacity !== 0 ? [{ part, look: look.ink && !drawn(look) ? { ...look, ...look.ink } : look }] : []; });
        const lead = parts.filter(({ part, look }) => top.contains(part) && look.y < own.y + 160 && look.height >= 10).sort((a, b) => a.look.y - b.look.y)[0]?.look;
        const middle = lead ? lead.y + Math.min(lead.height, 120) / 2 : own.y + Math.min(own.height, 60) / 2;
        const place = (x: number): Box => ({ x, y: Math.max(own.y, middle - 22), width: 44, height: 44 });
        const free = (box: Box) => box.x >= 8 && !parts.some(({ look }) => area(shared({ ...box, x: box.x - 4, width: 52 }, look)) > 0);
        const edge = place(end - 60);
        const spots = [edge, ...parts.map(({ look }) => place(look.x - 52)).filter(box => box.x < edge.x).sort((a, b) => b.x - a.x)];
        const found = spots.find(free);
        if (found) return found;
        // No room at all: one of the menu's own links, or a button that leads where one of them does, makes some. The name of the site never does.
        const last = links.filter(link => link !== links[0] && boxes.get(link)?.[i] && (link.closest('nav') && !link.querySelector('img,svg') || drawn(boxes.get(link)![i]!)) && area(shared(edge, boxes.get(link)![i]!)) > 0)[0];
        if (last) boxes.set(last, boxes.get(last)!.map((look, n) => n === i ? undefined : look) as Looks);
        return edge;
    };
    // A header without its links on a small screen has them in a menu.
    for (const top of frame.querySelectorAll<HTMLElement>('header,nav')) {
        if (frame.querySelector('[data-menu]')) break;
        if (header(top) !== top || top.closest('footer')) continue;
        const links = Array.from(top.querySelectorAll('a')).filter(goes);
        const count = turns.map(i => links.filter(link => boxes.get(link)?.[i]).length);
        if (links.length < 3 || count[0] < 2 || count[2] > count[0] / 2) continue;
        const menu = frame.ownerDocument.createElement('div');
        menu.dataset.menu = 'true';
        const all = boxes.get(top)!;
        const kids = Array.from(top.children);
        boxes.set(menu, turns.map(i => all[i] && count[i] <= count[0] / 2 ? bare(all[i], room(top, links, i)) : undefined) as Looks);
        // Before what stands right of it, so that they are a row.
        const next = kids.find(kid => turns.some(i => { const [own, at] = [boxes.get(kid)?.[i], boxes.get(menu)![i]]; return own && at && own.x >= right(at); }));
        if (next) { next.before(menu); continue; }
        top.append(menu);
    }
    // A row of links at the top that is gone on a phone, and in no menu. It can be a plain box, which the page has no menu for.
    const seen = (el: Element, i: Turn) => { const look = boxes.get(el)?.[i]; return !!look && !look.faint && look.opacity !== 0 && look.x < measured.page[i]!.width && right(look) > 0 && right(look) - look.x >= 1; };
    const menus = Array.from(frame.querySelectorAll('[data-menu]')).filter(menu => boxes.get(menu)?.[2]);
    const all = Array.from(frame.querySelectorAll('a')), top = (link: Element) => !link.closest('footer') && boxes.get(link)![0]!.y < (header(link) ? 300 : 200);
    // A page with a menu on a phone has another row on purpose for a computer only, like the one above the header.
    const lost = menus.length || !measured.page[0] || !measured.page[2] || frame.querySelector('[data-masthead]') ? [] : all.filter(link => goes(link) && link.textContent?.trim() && seen(link, 0) && top(link) && !seen(link, 2)
        && !all.some(other => other !== link && address(other) === address(link) && seen(other, 2)));
    for (const link of folded) boxes.delete(link);
    return { boxes, dropped, folded, twins, gathered, away, lost: lost.length > 1 ? lost : [] };
}
