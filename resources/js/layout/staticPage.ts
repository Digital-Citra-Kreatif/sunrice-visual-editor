import { LayoutHints } from './layoutHints';
import { emblem, family, linkIcon } from './brand';
import { SectionFlow } from './sectionFlow';
import { readLink } from './links';
import { hard, lossReport, visible, type Fate } from './lossReport';
import type { PageSelection } from './pageTransfer';
import { dress } from './dress';
import type { measure } from './measure';

// Adapt a site to reading order. Never insert its nodes or styles in the panel.
// These rules only describe the closed, server-validated fragment dialect.
const base = `
*{box-sizing:border-box;margin:0}
.frame{font-family:system-ui;line-height:1.5;color:#202933;background-color:#fff;overflow-wrap:anywhere}
header,footer{background-color:#182532;color:#fff;padding:20px}
header,nav{display:flex;align-items:center;flex-wrap:wrap;justify-content:space-between;gap:18px}
header p,nav p{margin:0;font-size:14px}
section{padding:48px;max-width:1240px;margin:0 auto}
section section{padding:12px}
.split{display:grid;grid-template-columns:repeat(2,1fr);gap:40px}
.items{display:grid;grid-template-columns:repeat(3,1fr);gap:24px}
.items p{margin:4px 0}
@media (max-width:900px){.split,.items{grid-template-columns:1fr}}

article,figure{padding:16px}
p{margin:10px 0}
h1,h2,h3{line-height:1.12;margin:16px 0;text-wrap:balance}
h1{font-size:52px}
h2{font-size:36px}
img{display:block;width:100%;height:auto}
a{text-decoration:underline}header a,footer a{color:#fff;text-decoration:none}header a{font-size:14px}.withlink{display:flex;flex-wrap:wrap;gap:0 6px}.withlink p{margin:0}.cover a{text-decoration:underline;padding:12px 20px}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:18px}
.cover{max-width:100%;padding:64px}
.cover h1{max-width:670px}
.cover p{max-width:440px;font-size:17px}
@media (max-width:900px){section{padding:24px}.grid{grid-template-columns:1fr}.cover{padding:24px}h1{font-size:36px}h2{font-size:28px}nav{gap:10px}}
`;

// Read only literal heading typography and hero
// alignment. Never adopt the sheet, follow imports or copy a raw rule.
function appearance(styles: string[], hero?: Element, header?: Element | null) {
    if (styles.reduce((n, s) => n + s.length, 0) > 200000) throw Error('Use up to 200 KB of CSS for a static copy.');
    let bodyFont: string | undefined, titleFont: string | undefined;
    const flow = new SectionFlow();
    const hints = new LayoutHints();
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(styles.join('\n'));
    const result: string[] = [];
    const colors = new Map<string, string>();
    const columns = new Set<string>();
    const inks = new Map<string, string>();
    const covers = new Set<string>();
    const heights = new Map<string, string>();
    const bands = new Map<string, string>();
    let bar: 'glass' | 'inset' | undefined;
    let center = false,
        remaining = 1024,
        selectors = 4096,
        properties = 8192;
    function read(rules: CSSRuleList, media = '') {
        for (const rule of rules) {
            if (--remaining < 0) throw Error('Simplify the stylesheets before conversion.');
            if (rule instanceof CSSMediaRule && !media && /^\((min|max)-width: \d{2,4}px\)$/.test(rule.conditionText)) {
                read(rule.cssRules, rule.conditionText);
            }
            if (!(rule instanceof CSSStyleRule)) continue;
            const style = rule.style;
            for (const raw of rule.selectorText.split(',')) {
                if (--selectors < 0) throw Error('Simplify the selectors before conversion.');
                const name = raw.trim();
                if (!media && style.fontFamily) {
                    if (name === 'body') bodyFont = family(style.fontFamily);
                    if (name === 'h1') titleFont = family(style.fontFamily);
                }
                hints.inspect(name,style,media);
                if (!media) flow.inspect(name, style);
                if (
                    !media &&
                    hero &&
                    /^\.[\w-]+$/.test(name) &&
                    hero.classList.contains(name.slice(1)) &&
                    style.textAlign === 'center'
                )
                    center = true;
                if (hero && /^\.[\w-]+$/.test(name) && hero.classList.contains(name.slice(1))) {
                    const v = style.height;
                    const fluid = /^clamp\(([4-9]\d\d)px, (\d{2}(?:\.\d{1,2})?)vw, ([4-9]\d\d)px\)$/.exec(v);
                    if ((fluid && +fluid[1] <= +fluid[3] && +fluid[2] <= 90) || /^[4-9]\d\dpx$/.test(v)) {
                        const rule = '.leadcover{min-height:' + v + '}';
                        result.push(media ? '@media ' + media + '{' + rule + '}' : rule);
                    }
                }
                // Only flat classes and literal palette entries. Never copy a selector.
                if (!media && name === ':root') {
                    if ((properties -= style.length) < 0) throw Error('Simplify the palette before conversion.');
                    for (const key of style) {
                        const color = style.getPropertyValue(key).trim();
                        if (key.startsWith('--') && /^#[a-f0-9]{6}$/i.test(color)) colors.set(key, color);
                    }
                }
                if (!media && /^\.[a-zA-Z][\w-]{0,40}$/.test(name)) {
                    const key = name.slice(1);
                    if (header?.classList.contains(key) && ['absolute', 'fixed'].includes(style.position))
                        bar = style.backgroundColor || style.background ? 'inset' : 'glass';
                    if (style.display === 'grid' && /^\d+px \d+px$/.test(style.gridTemplateColumns)) columns.add(key);
                    if (
                        style.display === 'flex' &&
                        style.justifyContent === 'space-between' &&
                        style.gap &&
                        !style.position
                    )
                        columns.add(key);
                    if (style.position === 'relative' && style.isolation === 'isolate' && style.textAlign === 'center')
                        covers.add(key);
                    if (covers.has(key) && /^clamp\([4-9]\d\dpx, [1-8]\d(?:\.\d{1,2})?vw, [4-9]\d\dpx\)$/.test(style.height))
                        heights.set(key, style.height);
                    const ink = /^var\((--[\w-]+)\)$/.exec(style.color);
                    const literal = ink && colors.get(ink[1]);
                    if (literal && parseInt(literal.slice(3, 5), 16) < 110) inks.set(key, literal);
                    const rawColor = style.backgroundColor || style.background;
                    const token = /^var\((--[\w-]+)\)$/.exec(rawColor.trim());
                    const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(rawColor);
                    const color = token
                        ? colors.get(token[1])
                        : rgb
                          ? '#' +
                            rgb
                                .slice(1)
                                .map((n) => Number(n).toString(16).padStart(2, '0'))
                                .join('')
                          : undefined;
                    if (color) bands.set(key, color);
                }
                if (!/^h[1-6]$/.test(name)) continue;
                const body = [];
                for (const prop of [
                    'font-size',
                    'line-height',
                    'letter-spacing',
                    'font-weight',
                    'text-transform',
                    'font-style',
                ]) {
                    const value = style.getPropertyValue(prop);
                    if (/^(?:-?\d{1,3}(?:\.\d{1,3})?(?:px|em|rem)?|bold|normal|italic|uppercase)$/.test(value))
                        body.push(prop + ':' + value);
                }
                if (body.length) {
                    const text = name + '{' + body.join(';') + '}';
                    result.push(media ? '@media ' + media + '{' + text + '}' : text);
                    if (result.length > 64) throw Error('Too many heading rules.');
                }
            }
        }
    }
    read(sheet.cssRules);
    if (result.length > 64) throw Error('Too many responsive rules.');
    return { bodyFont, titleFont, hints, flow, center, bar, bands, columns, inks, heights, covers, css: base + result.join('\n') };
}

// localPage owns a private inert source tree. Review and confirmation share its
// parsed rules. Always rebuild the output, including edited text and field mappings.
const sheets = new WeakMap<DocumentFragment, {
    styles: string[];
    classes: string;
    value: ReturnType<typeof appearance>;
}>();

export function staticPage(
    root: DocumentFragment,
    indices: WeakMap<Node, number>,
    styles: string[],
    selection: PageSelection,
    logos?: WeakMap<Element, string>,
    measured?: Awaited<ReturnType<typeof measure>>,
) {
    // The source of each new element.
    const from = new Map<Element, Element>();
    const hero = root.querySelector('h1')?.closest('section');
    const header = root.querySelector('header');
    const classes = JSON.stringify([hero?.className, header?.className]);
    let cached = sheets.get(root);
    if (!cached || cached.classes !== classes || cached.styles.length !== styles.length ||
        styles.some((text, i) => cached?.styles[i] !== text)) {
        cached = { styles: styles.slice(), classes, value: appearance(styles, hero ?? undefined, header) };
        sheets.set(root, cached);
    }
    const { bodyFont, titleFont, flow, center, css, bar, bands, columns, inks, heights, covers } = cached.value;
    const hints = cached.value.hints.forPage();
    const palette = new Map<string, string>();
    const accents: string[] = [];
    const floating =
        bar &&
        header &&
        !header.parentElement &&
        header.querySelector(':scope > nav a') &&
        hero?.parentElement?.localName === 'main' &&
        header.nextElementSibling === hero.parentElement &&
        hero.parentElement.firstElementChild === hero &&
        hero.firstElementChild?.localName === 'img';
    /** Whether this stands on a section that becomes a cover, a photo with text over it. */
    function onPhoto(el: Element) {
        const section = el.closest('section');
        return !!section && section.querySelector('img') !== null &&
            (section === hero || Array.from(section.classList).some(key => covers.has(key)));
    }
    function band(el: Element, next: HTMLElement) {
        const ink = next.localName === 'p';
        const color = Array.from(el.classList, (name) => (ink ? inks : bands).get(name)).find(Boolean);
        if (!color) return;
        // Dark or red words can't be read on a photo. There the light colour of the cover stays.
        if (ink && onPhoto(el)) return;
        const channels = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
        if (!ink && channels[0] * 0.3 + channels[1] * 0.6 + channels[2] * 0.1 > 110) return;
        const ref = (ink ? 'ink' : 'bg') + color;
        let key = palette.get(ref);
        if (!key && palette.size < 6) {
            key = 'tone' + palette.size;
            palette.set(ref, key);
            accents.push(
                ink
                    ? '.' + key + '{color:' + color + ';font-weight:500}'
                    : '.' +
                          key +
                          '{background-color:' +
                          color +
                          ';color:#fff;max-width:100%}.' +
                          key +
                          ' a{color:#fff}',
            );
        }
        if (key) next.classList.add(key);
    }
    const notes = new Map<string, number>();
    function note(reason: string) {
        notes.set(reason, (notes.get(reason) ?? 0) + 1);
    }
    const keep = new WeakSet<Node>();
    const out = document.createDocumentFragment();
    const frame = document.createElement('div');
    frame.className = 'frame';
    // The newest of src/Layout/Editions.php.
    frame.dataset.edition = '2';
    out.append(frame);
    if (bodyFont || titleFont) {
        frame.dataset.fonts = [bodyFont ?? 'system-ui', titleFont].filter(Boolean).join(',');
        note('Uses site-approved fonts if available · ' + frame.dataset.fonts);
    }
    let marks = 0;
    const icons = new Map<Element, Element>();
    const repeats = visible(root);
    const controls = new Set(Array.from(root.querySelectorAll('[aria-controls]')).flatMap(el => el.getAttribute('aria-controls')!.split(' ')));
    const fates = new Map<Element, Fate>();
    // Which source texts a merged text stands for.
    const origins = new WeakMap<Node, number[]>();
    const spent = new Set<number>();
    function sources(node: Node): number[] {
        if (node.nodeType !== 3) return Array.from(node.childNodes).flatMap(sources);
        const i = indices.get(node);
        return origins.get(node) ?? (i === undefined ? [] : [i]);
    }
    // Links kept inside a sentence until the sentence is split around them.
    const linked = new WeakSet<Node>();
    /** Copy it, leave it out, or take only the photos out of a decoration. */
    function part(el: Element): 'copy' | 'omit' | 'photos' {
        if (el.namespaceURI !== 'http://www.w3.org/1999/xhtml' || el.matches(hard)) return 'omit';
        const decoration = el.getAttribute('aria-hidden') === 'true';
        const hidden = el.hasAttribute('hidden');
        if (!decoration && !hidden && !el.hasAttribute('inert')) return 'copy';
        if (repeats(el) || el.matches('[role=status],[role=alert],[role=menu],[aria-live]')) return 'omit';
        if (hidden) {
            if (el.closest('header')) return 'omit';
            // What a tab or a button used to show. Nothing switches it any more, so show it.
            return el.matches('[role=tabpanel]') || controls.has(el.id) || el.querySelector('img,h1,h2,h3,h4,h5,h6') || el.localName === 'img' ? 'copy' : 'omit';
        }
        return decoration ? 'photos' : 'copy';
    }
    /** Where a link leads, in the form the server takes, or nothing. */
    function address(el: Element): string {
        const href = (el.getAttribute('href') ?? '').trim();
        if (el.localName === 'button') return el.getAttribute('role') === 'tab' && el.hasAttribute('aria-controls') ? '#' + el.getAttribute('aria-controls') : '';
        if (href.startsWith('#')) return href.length > 1 ? href : '';
        // Browsers forgive a space in an address. The server does not.
        const target = readLink(href.replace(/ /g, '%20'));
        return 'href' in target ? target.href : '';
    }
    // The link each one of the file became.
    const led = new Map<Element, HTMLElement>();
    // The link before everything else that skips the menu says so, in its words or its class.
    const first = root.querySelector('a[href],h1,header,main,section');
    const skip = first?.matches('a[href^="#"]') && (/\b(skip|sr-only|visually-?hidden|screen-reader)/i.test(first.className)
        || /^(skip|jump)\b.*\b(content|main)\b|^(langsung|lompat|loncat|lewati)\b.*\b(isi|konten|utama)\b/i.test((first.textContent ?? '').trim())) ? first : undefined;
    function point(next: HTMLElement, to: string, source: Element) {
        if (to) led.set(source, next);
        if (source === skip) next.dataset.skip = 'true';
        from.set(next, source);
        if (to.startsWith('#')) links.set(next, to.slice(1));
        else if (to) next.setAttribute('href', to);
    }
    const label = (node: Node) => (node.textContent ?? '').replace(/\s+/g, ' ').trim();
    const targets = new Map<string, HTMLElement>();
    const links = new Map<Element, string>();
    function place(el: Element, target: Node) {
        const id = indices.get(el);
        // Without a photo of the site to show there is nothing to place. The report says so.
        if (id === undefined || !selection.fields[id]) return;
        const img = document.createElement('img');
        from.set(img, el);
        indices.set(img, id);
        hints.apply(el, img);
        target.appendChild(img);
    }
    /** One text node for the whole element, remembering which source texts it holds. */
    function merge(next: Element) {
        const from = sources(next);
        const single = next.childNodes.length === 1 ? indices.get(next.firstChild!) : undefined;
        next.textContent = label(next);
        const text = next.firstChild;
        if (!text) return;
        if (single !== undefined) indices.set(text, single);
        else keep.add(text);
        origins.set(text, from);
    }
    /** Text around links: the page can't hold a link inside a paragraph, so they stand next to each other. */
    function sentence(el: Element, wrapper: DocumentFragment, target: Node) {
        const row = document.createElement('div');
        let run: ChildNode[] = [];
        const flush = () => {
            const p = document.createElement('p');
            p.append(...run);
            run = [];
            // What stands between two links says something too: “Terms & Privacy”, “2 < 3”.
            if (/[^\s\p{C}]/u.test(p.textContent ?? '')) {
                merge(p);
                row.append(p);
            } else sources(p).forEach(i => spent.add(i));
        };
        for (const child of Array.from(wrapper.childNodes)) {
            if (!linked.has(child)) run.push(child);
            else {
                flush();
                row.append(child);
            }
        }
        flush();
        const only = row.childElementCount === 1 ? (row.firstElementChild as HTMLElement) : undefined;
        // A link can't be jumped to, so one that is a target keeps the row around it.
        const next = only && !(el.id && only.localName === 'a') ? only : row;
        if (next === row) from.set(row, el);
        if (el.id && !targets.has(el.id)) targets.set(el.id, next);
        if (next === row) row.className = 'withlink';
        if (next === row) hints.apply(el, next);
        target.appendChild(next);
    }
    /** A card's own link moves to its last short line. */
    function destination(el: Element, next: HTMLElement) {
        const to = address(el);
        const words = label(next.querySelector('h1,h2,h3,h4,h5,h6') ?? next).slice(0, 80);
        // A photo alone goes by its description, or else by where it led.
        const heading = words || el.getAttribute('aria-label') || el.querySelector('img[alt]:not([alt=""])')?.getAttribute('alt') || (el.querySelector('img') ? 'Photo' : '');
        if (!to) {
            if (heading) fates.set(el, { label: heading, kind: el.localName === 'a' ? 'link' : 'button', lost: '', reason: el.localName === 'a' ? 'address' : 'popup' });
            return;
        }
        const last = Array.from(next.querySelectorAll('p')).filter(p => p.childNodes.length === 1 && p.firstChild!.nodeType === 3 && label(p).length <= 60).pop();
        if (!last) {
            fates.set(el, { label: heading, kind: 'link', lost: to, reason: words ? 'inside' : 'photo' });
            return;
        }
        const link = document.createElement('a');
        for (const { name, value } of Array.from(last.attributes)) link.setAttribute(name, value);
        link.append(...last.childNodes);
        last.replaceWith(link);
        // A link can't be jumped to. Who came for these words comes to their card.
        for (const [id, target] of targets) if (target === last) targets.set(id, next);
        point(link, to, el);
        // It looks like the line it was, not like the card.
        const line = from.get(last);
        if (line) from.set(link, line);
        else from.delete(link);
    }
    function copy(node: Node, target: Node) {
        if (node.nodeType === 3) {
            const i = indices.get(node);
            if (i === undefined) {
                if (
                    node.textContent &&
                    !node.textContent.trim() &&
                    node.parentElement?.closest('p,h1,h2,h3,h4,h5,h6,a,figcaption')
                )
                    target.appendChild(document.createTextNode(' '));
                return;
            }
            const value = selection.values[i];
            if (!value.trim()) return;
            const t = document.createTextNode(value);
            indices.set(t, i);
            target.appendChild(t);
            return;
        }
        if (node.nodeType !== 1) return;
        const el = node as Element;
        const fit = part(el);
        if (fit === 'omit') return;
        if (fit === 'photos') {
            const photos = el.localName === 'img' ? [el] : Array.from(el.querySelectorAll('img'));
            for (const img of photos) if (!repeats(img)) place(img, target);
            return;
        }
        const tag = el.localName;
        if (tag === 'br') {
            target.appendChild(document.createTextNode(' '));
            return;
        }
        if (tag === 'img') {
            place(el, target);
            return;
        }
        // A card is built as one big button or link: keep what it shows.
        const pressable = tag === 'a' || tag === 'button';
        const card = pressable && !!el.querySelector('img,h1,h2,h3,h4,h5,h6,p,ul,ol');
        if (tag === 'button' && !card) {
            if (el.closest('header') && /^(menu|buka menu|tutup)$/i.test(label(el))) return;
            if (el.hasAttribute('aria-pressed')) fates.set(el, { label: label(el), kind: 'button', lost: '', reason: 'filter' });
        }
        const wrapper = document.createDocumentFragment();
        for (const child of el.childNodes) {
            const before = child.previousSibling;
            // Two pieces side by side in the source stand apart there by their styles. Keep the words apart.
            if (child.nodeType === 1 && before?.nodeType === 1 && wrapper.lastChild?.nodeType === 3
                && /[\p{L}\p{N}]{2}$/u.test(before.textContent ?? '') && /^[\p{L}\p{N}]{2}/u.test(child.textContent ?? ''))
                wrapper.append(' ');
            copy(child, wrapper);
        }
        const first = el.firstElementChild;
        const mark = tag === 'a' && first && marks < 4 && el.closest('header,footer') && !first.matches('[hidden],[inert]')
            ? first.localName === 'svg' ? emblem(first) : logos?.get(first)
            : undefined;
        if (mark && !wrapper.textContent?.trim() && !wrapper.childElementCount) {
            const alt = first?.getAttribute('alt') || el.getAttribute('aria-label');
            if (alt?.trim() && alt.length <= 60) wrapper.textContent = alt;
        }
        if (tag === 'a' && !label(wrapper) && !wrapper.querySelector('img') && address(el)) {
            // An icon alone. Say in words where it leads.
            const name = el.getAttribute('aria-label') || el.querySelector('svg title,svg text')?.textContent || el.querySelector('img')?.getAttribute('alt');
            if (name?.trim() && name.length <= 60) wrapper.textContent = name;
        }
        if (!wrapper.hasChildNodes()) return;
        if (pressable && !card && wrapper.childElementCount) {
            const texts = Array.from(wrapper.querySelectorAll('*')).flatMap(item => Array.from(item.childNodes)).concat(Array.from(wrapper.childNodes)).filter(node => node.nodeType === 3);
            const ordered = texts.sort((x, y) => (x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
            wrapper.replaceChildren(...ordered.flatMap(node => [node, document.createTextNode(' ')]));
        }
        const textOnly = !wrapper.childElementCount;
        const leaf =
            textOnly &&
            /^(?:h[1-6]|p|figcaption|a|button|li|dt|dd|b|strong|span|small|i|em|address|time|u|s|mark|label|blockquote)$/.test(
                tag,
            );
        const isInline = /^(b|strong|span|small|i|em|time|u|s|mark|a|button)$/.test(tag);
        if (tag === 'small' && el.closest('header a,footer a') && textOnly) wrapper.prepend(' ');
        const line = el.parentElement?.closest('p,h1,h2,h3,h4,h5,h6,a,button,figcaption');
        if (isInline && line && !textOnly && Array.from(wrapper.children).every(child => linked.has(child))) {
            target.appendChild(wrapper);
            return;
        }
        if (leaf && isInline && line) {
            const to = pressable ? address(el) : '';
            if (to && line.localName === 'p' && label(wrapper).length <= 180) {
                const link = document.createElement('a');
                link.append(wrapper);
                merge(link);
                linked.add(link);
                point(link, to, el);
                target.appendChild(link);
                return;
            }
            if (to && !line.matches('a,button')) fates.set(el, { label: label(wrapper), kind: 'link', lost: to, reason: 'inside' });
            // Separate a currency prefix and unit around a number, never decimal fragments.
            if (tag === 'strong' && el.parentElement?.localName === 'p' && el.childNodes.length === 3) {
                const [prefix, amount, unit] = Array.from(el.childNodes);
                const word = (n: ChildNode) => n.nodeName === 'SMALL' && /^[a-z]{1,16}$/i.test(n.textContent ?? '');
                if (word(prefix) && word(unit) && amount.nodeType === Node.TEXT_NODE &&
                    /^\d[\d.,]{0,31}$/.test(amount.textContent ?? '') &&
                    wrapper.textContent === el.textContent) {
                    const from = sources(wrapper);
                    wrapper.textContent = ['', prefix.textContent, amount.textContent, unit.textContent, ''].join(' ');
                    origins.set(wrapper.firstChild!, from);
                    keep.add(wrapper.firstChild!);
                }
            }
            target.appendChild(wrapper);
            return;
        }
        if (tag === 'p' && !textOnly && Array.from(wrapper.children).every(child => linked.has(child))) {
            sentence(el, wrapper, target);
            return;
        }
        const link = leaf && pressable && !fates.has(el) && Array.from(wrapper.textContent ?? '').length <= 180;
        const name = leaf
            ? link
                ? 'a'
                : /^h[1-6]$/.test(tag)
                  ? tag
                  : 'p'
            : /^(main|section|header|footer|aside|article|nav|figure)$/.test(tag)
              ? tag
              : 'div';
        const next = document.createElement(name);
        from.set(next, el);
        if (link && mark) {
            next.dataset.emblem = mark;
            marks++;
            note('Reconstructed logo from static paths');
        }
        if (link && !mark && first?.localName === 'svg' && icons.size < 16)
            icons.set(next, first);
        if (link) {
            const to = address(el);
            point(next, to, el);
            // A link nobody can follow yet keeps its text and look, and says so in the report.
            if (!to) fates.set(el, { label: label(wrapper), kind: tag === 'a' ? 'link' : 'button', lost: el.getAttribute('href') ?? '', reason: 'address' });
        }
        if (el.id && name !== 'a' && !targets.has(el.id)) targets.set(el.id, next);
        if (leaf) {
            const text = (wrapper.textContent ?? '').replace(/\s+/g, ' ').trim();
            if (!text) return;
            next.append(wrapper);
            merge(next);
        } else {
            for (const item of Array.from(wrapper.childNodes)) {
                if (item.nodeType === 3) {
                    if (!item.textContent?.trim()) continue;
                    const p = document.createElement('p');
                    p.append(item);
                    next.append(p);
                } else next.append(item);
            }
            if (
                (el === hero ||
                    (name === 'section' &&
                        Array.from(el.classList).some((key) => covers.has(key)) &&
                        next.querySelector('h2'))) &&
                next.firstElementChild?.localName === 'img' &&
                next.childElementCount > 1
            ) {
                next.className = el === hero ? 'cover leadcover' : 'cover';
                if (el !== hero && accents.length < 16) {
                    const height = Array.from(el.classList, key => heights.get(key)).find(Boolean);
                    if (height) {
                        const key = 'panel'+accents.length;
                        next.classList.add(key);
                        accents.push('@media (min-width:901px){.'+key+'{min-height:'+height+'}}');
                    }
                }
                next.setAttribute('data-cover', el !== hero || center ? 'center' : 'bottom');
            } else if (['ol', 'ul'].includes(tag) && next.querySelector('img')) next.className = 'grid';
        }
        if (el === header && floating && bar) {
            next.dataset.masthead = bar;
        }
        if (
            (name === 'section' && el !== hero) ||
            name === 'footer' ||
            (floating && el === header.firstElementChild && name === 'a') ||
            (name === 'p' && !el.closest('footer,header') && !next.className)
        )
            band(el, next);
        if (
            (name === 'section' || name === 'div') &&
            !next.dataset.cover &&
            next.childElementCount >= 2 &&
            Array.from(el.classList).some((key) => columns.has(key))
        )
            next.classList.add('split');
        if (tag === 'dl' && next.childElementCount > 1) next.classList.add('items');
        if (tag === 'ul' && el.children.length > 1 && !next.className) next.className = 'items';
        if (card) destination(el, next);
        const photos = Array.from(next.children).filter(child => child.matches('img') || child.querySelector('img')).length;
        // Photo cards side by side, whatever they were built with.
        if ((name === 'div' || name === 'section') && !next.className && !next.dataset.cover && photos >= 3 && photos * 4 >= next.childElementCount * 3)
            next.className = 'grid';
        const pattern = flow.choose(el, next);
        if (pattern) {
            next.dataset.flow = pattern;
            next.classList.remove('grid', 'items');
            if (!next.className) next.removeAttribute('class');
        }
        hints.apply(el,next);
        target.appendChild(next);
    }
    for (const child of root.childNodes) copy(child, frame);
    const mast = frame.querySelector<HTMLElement>('header[data-masthead]');
    let serial = 0;
    // Counted for the review: what the file has, and what the new page has of it.
    const lostTargets: [Element, string][] = [];
    for (const [link, key] of links) {
        const target = targets.get(key);
        if (!frame.contains(link)) continue;
        if (!target || !frame.contains(target)) {
            lostTargets.push([link, key]);
            continue;
        }
        if (!target.dataset.anchor) target.dataset.anchor = 'sv-target-' + ++serial;
        link.setAttribute('href', '#' + target.dataset.anchor);
    }
    if (frame.childNodes.length === 0 || frame.firstChild?.nodeType === 3)
        throw Error('Use a website with structured visible content.');
    if (mast) {
        const first = mast.previousElementSibling;
        const main = mast.nextElementSibling;
        // Only collapse a leading skip link, never ordinary content before the header.
        const skipToMain =
            first?.localName === 'a' &&
            !first.previousElementSibling &&
            main?.hasAttribute('data-anchor') &&
            first.getAttribute('href') === '#' + main.getAttribute('data-anchor');
        if (
            (first && !skipToMain) ||
            !main?.firstElementChild?.hasAttribute('data-cover') ||
            !mast.querySelector('nav a[href]') ||
            !mast.firstElementChild?.matches('a[href]')
        )
            mast.removeAttribute('data-masthead');
    }
    if (mast?.dataset.masthead) {
        const actions = Array.from(mast.querySelectorAll(':scope > div a[href]'));
        for (const link of mast.querySelectorAll(':scope > nav a[href]')) {
            if (
                link.parentElement!.childElementCount > 1 &&
                actions.some(
                    (a) => a.getAttribute('href') === link.getAttribute('href') && a.textContent === link.textContent,
                )
            )
                link.remove();
        }
    }
    // Reserve the existing four-mark budget for header/footer branding first.
    for (const [link, svg] of icons) {
        if (marks >= 4) break;
        if (!frame.contains(link) || !link.hasAttribute('href')) continue;
        const icon = linkIcon(svg);
        if (!icon) continue;
        link.setAttribute('data-emblem', icon);
        marks++;
        note('Reconstructed decorative link icon');
    }
    const patterns = frame.querySelectorAll('[data-flow]');
    if (patterns.length) notes.set('Reconstructed section layouts · check scrolling and image crops', patterns.length);
    if (mast?.dataset.masthead) note('Rebuilt navigation with a native mobile menu');
    let details = [...accents, ...hints.rules];
    let left = false;
    if (measured) {
        const selectors = (text: string) => (text.replace(/@media[^{]*\{/g, '').match(/[^{}]+(?=\{)/g) ?? []).reduce((sum, list) => sum + list.split(',').length, 0);
        const named = (rule: string) => /\.((?:tone|detail)\d+)/.exec(rule)?.[1];
        const dressed = dress(frame, from, measured, selection.widths, 500 - selectors(css + details.join('')) - 3 * Object.keys(selection.design.text).length,
            new Map(Array.from(palette, ([ref, key]) => [key, ref.startsWith('ink') ? { ink: ref.slice(3) } : { ground: ref.slice(2) }])));
        left = dressed.left;
        // What the measured looks replaced is not sent along.
        details = [...details.filter(rule => { const name = named(rule); return !name || frame.querySelector('.' + name); }), ...dressed.css];
    }
    // Count what arrived on the finished page. Whatever isn't there is reported.
    const used = { text: new Set([...spent, ...sources(frame)]), images: new Set<number>() };
    for (const img of frame.querySelectorAll('img')) used.images.add(indices.get(img)!);
    // The same for links and buttons, whatever the reason: the words can arrive without what they did.
    const reached = new Set(Array.from(led).filter(([, next]) => frame.contains(next)).map(([el]) => address(el)));
    for (const el of root.querySelectorAll('a[href],button,[role=button]')) {
        const to = address(el);
        // What folds a text open says nothing more once the text is shown, and a text that isn't is listed itself.
        if (el.hasAttribute('aria-expanded') || fates.has(el) || frame.contains(led.get(el) ?? null) || el.closest(hard)) continue;
        const words = sources(el);
        const photos = Array.from(el.querySelectorAll('img'));
        const name = el.getAttribute('aria-label')?.trim() || photos.map(img => img.getAttribute('alt')?.trim()).find(Boolean) || (photos.length ? 'Photo' : 'Icon');
        if (words.some(i => used.text.has(i))) fates.set(el, { label: label(el), kind: el.localName === 'a' ? 'link' : 'button', lost: to || (el.getAttribute('href') ?? ''), reason: 'inside' });
        else if (to && words.length === 0 && !reached.has(to)) fates.set(el, { label: name, kind: 'link', lost: to, reason: 'photo' });
    }
    const report = lossReport(root, indices, selection.values, styles, used, fates, id => !selection.fields[id]);
    for (const [link, key] of lostTargets) report.push({ status: 'todo', kind: 'link', what: label(link), where: 'Page',
        todo: 'It jumped to “#' + key.slice(0, 40) + '”, which isn’t on the new page. Select it on the canvas, choose Link and say where it leads.' });
    const texts = selection.values.map((value, i) => [value, i] as const).filter(([value]) => /[\p{L}\p{N}]/u.test(value));
    const pressed = Array.from(root.querySelectorAll('a,button')).filter(el => label(el) && !el.closest(hard) && sources(el).length > 0);
    const counts: Record<'texts' | 'photos' | 'links', [number, number]> = {
        texts: [texts.filter(([, i]) => used.text.has(i)).length, texts.length],
        photos: [used.images.size, Array.from(root.querySelectorAll('img')).filter(img => !img.closest(hard)).length],
        links: [pressed.filter(el => sources(el).some(i => used.text.has(i))).length, pressed.length],
    };
    return { root: out, keep, report, counts, left, styles: [css + details.join('')], warnings: [...notes].map(([k, n]) => k + ' × ' + n) };
}
