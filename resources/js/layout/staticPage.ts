import { t } from '../lib/i18n.ts';
import { LayoutHints } from './layoutHints';
import { drawing, emblem, family, linkIcon } from './brand';
import { SectionFlow } from './sectionFlow';
import { readLink } from './links';
import { barred, between, formed, hard, lossReport, plain, popupsOf, popupWords, spoken, straight, visible, ways, type Fate } from './lossReport';
import type { PageSelection } from './pageTransfer';
import { outline } from './compare';
import { dress } from './dress';
import { structure, drawn, shared } from './structure';
import { bands as whole, holds, pieces, type measure } from './measure.ts';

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

// With its measured look every part has a rule of its own (dress.ts), and the rest is the stylesheet of its edition.
const plainly = '.frame{font-family:system-ui;line-height:1.5;color:#202933;background-color:#fff;overflow-wrap:break-word}';

const inline = /^(b|strong|span|small|i|em|time|u|s|mark|a|button|cite|q|abbr|code|sub|sup|ins|del|dfn|kbd|samp|var|data|bdi|bdo)$/;

const xhtml = 'http://www.w3.org/1999/xhtml';

// Read only literal heading typography and hero
// alignment. Never adopt the sheet, follow imports or copy a raw rule.
function appearance(styles: string[], hero?: Element, header?: Element | null) {
    if (styles.reduce((n, s) => n + s.length, 0) > 200000) throw Error(t('The stylesheets are larger than 200 KB together. Take out what this page doesn’t use.'));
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
            if (--remaining < 0) throw Error(t('The stylesheets of this page have too many rules. Take out what this page doesn’t use.'));
            if (rule instanceof CSSMediaRule && !media && /^\((min|max)-width: \d{2,4}px\)$/.test(rule.conditionText)) {
                read(rule.cssRules, rule.conditionText);
            }
            if (!(rule instanceof CSSStyleRule)) continue;
            const style = rule.style;
            for (const raw of rule.selectorText.split(',')) {
                if (--selectors < 0) throw Error(t('The stylesheets of this page have too many rules. Take out what this page doesn’t use.'));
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
                    if ((properties -= style.length) < 0) throw Error(t('The stylesheets of this page have too many colours. Take out what this page doesn’t use.'));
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
                    if (result.length > 64) throw Error(t('The stylesheets change the headings too many times. Take out what this page doesn’t use.'));
                }
            }
        }
    }
    read(sheet.cssRules);
    if (result.length > 64) throw Error(t('The stylesheets have too many rules for small screens. Take out what this page doesn’t use.'));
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
    /** The same, also when the page is made without the look of the file. */
    known = measured,
    /** How many characters of small drawings the page has room for. */
    paint = 44000,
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
    frame.dataset.edition = measured ? '3' : '2';
    // Where words of a part stand that have no element of their own.
    const words = new Map<Element, [Element, number | number[]]>();
    const spots = new Map<number, [Element, number]>();
    if (measured) for (const el of root.querySelectorAll('*')) el.childNodes.forEach((node, n) => { const i = node.nodeType === 3 ? indices.get(node) : undefined; if (i !== undefined) spots.set(i, [el, n]); });
    /** How a part looks, also one that only shows once something is pressed. */
    const looksOf = (el: Element) => measured?.looks.get(el) ?? measured?.opened.get(el);
    let burger: Element | undefined;
    const joined = new Map<Element, boolean>();
    /** Words that run on after a bold one or a link, over more than one line: apart, they would lie over each other. */
    function mixed(el: Element): boolean {
        // The only span beside an icon in a row is a box like any other.
        if (!measured || el.localName === 'p' || !holds.test(el.localName) && !(el.localName === 'span' && looksOf(el)?.every(look => !look || !/^(inline|none|contents)/.test(look.style.display)))) return false;
        const known = joined.get(el);
        if (known !== undefined) return known;
        const looks = looksOf(el), beside = Array.from(el.children).filter(child => inline.test(child.localName) && !child.querySelector('img,svg'));
        const found = !!looks && beside.length > 0 && beside.every(child => looksOf(child)?.every(look => !look || look.style.display === 'inline')) && beside.some(child => looksOf(child)?.some((look, i) =>
            look && Array.from(looks[i]?.texts?.values() ?? []).some(text => { const both = shared(text, look); return both.width > 3 && both.height > look.height / 3; })));
        joined.set(el, found);
        return found;
    }
    /** The sentence this is a piece of. */
    function sentenceOf(el: Element | null): Element | undefined {
        for (let at = el; at; at = at.parentElement) if (/^(p|h[1-6]|a|button|figcaption)$/.test(at.localName) || mixed(at)) return at;
    }
    const running = (el: Element) => el.localName === 'p' || mixed(el);
    out.append(frame);
    if (bodyFont || titleFont) {
        frame.dataset.fonts = [bodyFont ?? 'system-ui', titleFont].filter(Boolean).join(',');
        note(t('Uses the fonts of this site, if it has them:') + ' ' + frame.dataset.fonts);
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
        if (el.namespaceURI !== xhtml || el.matches(hard) || formed(el)) return 'omit';
        const decoration = el.getAttribute('aria-hidden') === 'true';
        const hidden = el.hasAttribute('hidden');
        if (known?.curtains.has(el)) return 'omit';
        // Only a name for a picture that is pressed is worth keeping from what nobody sees.
        if (measured?.spoken.has(el) && !el.closest('a,button')?.querySelector('svg,img')) return 'omit';
        if (!decoration && !hidden && !el.hasAttribute('inert')) return 'copy';
        // Large letters in pieces, said as one word to who can't see them.
        const said = measured && decoration && !hidden && el.parentElement?.closest('[aria-label]');
        if (said && /^h[1-6]$|^p$/.test(said.localName) && plain(said.textContent) === plain(said.getAttribute('aria-label'))) return 'copy';
        if (decoration && !hidden && measured && !el.textContent?.trim() && !el.querySelector('img') && el.localName !== 'img') return 'photos';
        // The links of a phone menu on a page without a header, under the button that opens them.
        if (burger && !burger.closest('header,nav') && el.localName === 'nav' && el.id && burger.getAttribute('aria-controls') === el.id) return 'copy';
        if (repeats(el) || el.matches('[role=status],[role=alert],[role=menu],[aria-live]')) return 'omit';
        if (hidden) {
            if (el.closest('header')) return 'omit';
            // What a tab or a button used to show. Nothing switches it any more, so show it.
            return el.matches('[role=tabpanel]') || controls.has(el.id) || el.querySelector('img,h1,h2,h3,h4,h5,h6') || el.localName === 'img' ? 'copy' : 'omit';
        }
        return decoration ? 'photos' : 'copy';
    }
    // Small drawings, as many as the page has room for.
    const sketched = new Set<Element>();
    const behind = new Set<Element>();
    const cards = new Set<Element>();
    function inked(svg: Element): string | undefined {
        const look = looksOf(svg)?.find(Boolean);
        return look?.painted && drawing(svg, look.painted, look.width, look.height);
    }
    function spend(mark: string, svg: Element | null): boolean {
        if (sketched.size >= 64 || paint < mark.length) return false;
        paint -= mark.length;
        if (svg) sketched.add(svg);
        return true;
    }
    const words1 = (el: Element): Node => { const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, node => node.textContent?.trim() && !node.parentElement!.closest('svg') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP); return walk.nextNode() ?? el; };
    /** Puts the icon of a link on the new one. */
    function adorn(next: HTMLElement, el: Element, icon: Element | null, mark: string | null | undefined, alone: boolean) {
        if (!icon || !mark || !spend(mark, icon)) return;
        next.dataset.emblem = mark;
        if (alone || !el.textContent?.trim()) next.dataset.quiet = 'true';
        else if (icon.compareDocumentPosition(words1(el)) & Node.DOCUMENT_POSITION_PRECEDING) behind.add(next);
    }
    function sketch(el: Element, target: Node, ready?: string) {
        const parent = el.parentElement;
        // In a heading or a sentence an icon would break the line in two.
        if (!parent || parent.closest('h1,h2,h3,h4,h5,h6') || (parent.closest('a,button') && !cards.has(parent.closest('a,button')!)) || !looksOf(el)?.some(Boolean)) return;
        if (parent.closest('p') && !(parent.localName === 'p' && Array.from(parent.childNodes).filter(node => node !== el && node.textContent?.trim()).length <= 1)) return;
        const mark = ready ?? inked(el);
        if (!mark || !spend(mark, el)) return;
        const shape = document.createElement('div');
        shape.dataset.shape = 'true';
        shape.dataset.emblem = mark;
        from.set(shape, el);
        target.appendChild(shape);
    }
    /** A part without words that draws a colour. */
    function tint(el: Element, target: Node) {
        const shape = document.createElement('div');
        shape.dataset.shape = 'true';
        from.set(shape, el);
        target.appendChild(shape);
    }
    /** Whether this opens the menu of the header on a small screen. */
    function opensMenu(el: Element): boolean {
        const opens = el.getAttribute('aria-controls');
        if (!(el.closest('header,nav') || opens && root.querySelector('nav#' + CSS.escape(opens))) || !el.matches('button,[role=button],label,a:not([href]),a[href="#"]') || el.querySelector('img') || !measured!.looks.get(el)?.some(Boolean)) return false;
        const text = label(el);
        if (text && !/^(menu|buka menu|open menu|☰|≡)$/i.test(text)) return false;
        const says = [el.getAttribute('aria-label'), el.getAttribute('title'), el.id, el.getAttribute('class'), el.getAttribute('aria-controls'), text].join(' ');
        return /menu|navi|burger|drawer|☰|≡/i.test(says) && !/search|cari|cart|keranjang|theme|tema|lang|bahasa/i.test(says) && !measured!.looks.get(el)!.every((look, i) => !look || i === 0);
    }
    /** Whether the words of a button stand on lines of their own, like a name above a text. */
    function lined(el: Element): boolean {
        const icon = el.querySelector('svg');
        const own = (part: Element) => looksOf(part)?.find(Boolean);
        // A card with a drawing for a photo, and another for its icon.
        if (el.querySelectorAll('svg').length > 1) return true;
        const boxes: { x: number; y: number; width: number; height: number }[] = [];
        for (const part of [el, ...el.querySelectorAll('*')]) {
            if (part === icon || !part.closest('svg')) {
                const look = own(part);
                // A drawing behind the words is no line of its own.
                if (part === icon) continue;
                else if (look && !part.childElementCount && part.textContent?.trim()) boxes.push(look.ink ?? look);
                else if (look) boxes.push(...(look.texts?.values() ?? []));
            }
        }
        const mark = icon && own(icon);
        if (mark && !boxes.some(box => box.y + box.height / 2 < mark.y + mark.height)) boxes.push(mark);
        const low = boxes.sort((a, b) => a.y - b.y)[0];
        // Or in columns, like a name, a text and an arrow at the end of the line.
        const row = boxes.filter(box => box !== mark).sort((a, b) => a.x - b.x);
        return boxes.some(box => box.y >= low.y + low.height - 3) || row.some((box, n) => n > 0 && box.x - row[n - 1].x - row[n - 1].width >= 32);
    }
    /** Whether two pieces without a space between them are seen apart: on two lines, or with room between them. */
    function stand(before: ChildNode, after: ChildNode): boolean {
        const [a, b] = [before.textContent ?? '', after.textContent ?? ''];
        if (!/\S$/.test(a) || !/^\S/.test(b)) return false;
        const box = (node: ChildNode) => (node.nodeType === 1 ? [looksOf(node as Element)] : [looksOf(node.parentElement!)?.map(look => look?.texts?.get(Array.from(node.parentElement!.childNodes).indexOf(node)))]).flatMap(all => all?.find(Boolean) ?? []);
        const [[one], [two]] = [box(before), box(after)];
        if (one && two) return two.y + two.height / 2 >= one.y + one.height || two.x >= one.x + one.width + 1.5 || two.x + two.width < one.x;
        return before.nodeType === 1 && after.nodeType === 1 ? /[\p{L}\p{N}]{2}$/u.test(a) && /^[\p{L}\p{N}]{2}/u.test(b) || /\d[+%]$/.test(a) && /^\p{L}{2}/u.test(b)
            : /(?:\d{4}|\d[+%])$/.test(a) && /^\p{L}{3}/u.test(b);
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
        if (!measured) hints.apply(el, img);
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
        // Buttons beside each other are no sentence.
        if (next === row && !(measured && Array.from(row.children).every(link => linked.has(link) && ((link as HTMLElement).dataset.quiet || looksOf(from.get(link)!)?.some(look => look && drawn(look)))))) row.className = 'withlink';
        if (next === row && !measured) hints.apply(el, next);
        target.appendChild(next);
    }
    /** A card's own link moves to its last short line. */
    function destination(el: Element, next: HTMLElement) {
        const to = address(el);
        const title = label(next.querySelector('h1,h2,h3,h4,h5,h6') ?? next).slice(0, 80);
        // A photo alone goes by its description, or else by where it led.
        const heading = title || el.getAttribute('aria-label') || el.querySelector('img[alt]:not([alt=""])')?.getAttribute('alt') || (el.querySelector('img') ? t('Photo') : '');
        if (!to) {
            if (heading) fates.set(el, { label: heading, kind: el.localName === 'a' ? 'link' : 'button', lost: '', reason: el.localName === 'a' ? 'address' : 'popup' });
            return;
        }
        const last = Array.from(next.querySelectorAll('p')).filter(p => p.childNodes.length === 1 && p.firstChild!.nodeType === 3 && label(p).length <= 60).pop();
        if (!last) {
            fates.set(el, { label: heading, kind: 'link', lost: to, reason: title ? 'inside' : 'photo' });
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
        const line = from.get(last), text = words.get(last);
        if (line) from.set(link, line);
        else from.delete(link);
        if (text) words.set(link, text);
    }
    function copy(node: Node, target: Node) {
        if (node.nodeType === 3) {
            const i = indices.get(node);
            if (i === undefined) {
                if (
                    node.textContent &&
                    !node.textContent.trim() &&
                    (sentenceOf(node.parentElement)
                        || (inline.test((node.previousSibling as Element | null)?.localName ?? '') && inline.test((node.nextSibling as Element | null)?.localName ?? '')))
                )
                    target.appendChild(document.createTextNode(' '));
                return;
            }
            const value = selection.values[i];
            if (!value.trim()) return;
            const written = document.createTextNode(value);
            indices.set(written, i);
            target.appendChild(written);
            return;
        }
        if (node.nodeType !== 1) return;
        const el = node as Element;
        if (measured && el.localName === 'svg' && el.namespaceURI !== xhtml) {
            sketch(el, target);
            return;
        }
        const fit = part(el);
        if (fit === 'omit') return;
        if (fit === 'photos') {
            const photos = el.localName === 'img' ? [el] : Array.from(el.querySelectorAll('img'));
            for (const img of photos) if (!repeats(img)) place(img, target);
            // Its plain colours are part of the picture.
            if (measured && !el.textContent?.trim()) for (const one of [el, ...el.querySelectorAll('*')]) if (!one.childNodes.length && one.namespaceURI === xhtml && one.localName !== 'img' && looksOf(one)?.some(look => look && drawn(look))) tint(one, target);
            return;
        }
        const tag = el.localName;
        if (tag === 'br') {
            target.appendChild(document.createTextNode(' '));
            return;
        }
        if (tag === 'img') {
            const own = measured && indices.get(el) === undefined && logos?.get(el);
            if (own) sketch(el, target, own);
            else place(el, target);
            return;
        }
        // A card is built as one big button or link: keep what it shows.
        const pressable = tag === 'a' || tag === 'button';
        const card = pressable && (!!el.querySelector('img,h1,h2,h3,h4,h5,h6,p,ul,ol') || lined(el));
        if (measured && card) cards.add(el);
        if (tag === 'button' && !card) {
            if (el.closest('header') && /^(menu|buka menu|tutup)$/i.test(label(el)) && (!measured || burger && burger !== el)) return;
            if (el.hasAttribute('aria-pressed')) fates.set(el, { label: spoken(el), kind: 'button', lost: '', reason: 'filter' });
        }
        if (measured && !burger && opensMenu(el)) {
            burger = el;
            const menu = document.createElement('div');
            menu.dataset.menu = 'true';
            from.set(menu, el);
            target.appendChild(menu);
            return;
        }
        // An empty part that draws a colour: a veil over a photo, a line, a panel behind a card.
        if (measured && !pressable && !el.childNodes.length && looksOf(el)?.some(look => look && drawn(look))) {
            tint(el, target);
            return;
        }
        // Lines the file ends by hand, like those of an address, are parts under each other.
        const lines = measured && holds.test(tag) && !el.closest('a,button') && looksOf(el)?.every(look => !look || look.runs) ? pieces(el) : [];
        if (lines.length > 1 && lines.filter(line => line.some(node => node.textContent?.trim())).length > 1 && lines.length <= 8 && Array.from(el.children).every(child => child.localName === 'br' || inline.test(child.localName))) {
            const box = document.createElement('div');
            from.set(box, el);
            lines.forEach((line, n) => {
                const run = document.createDocumentFragment();
                for (const child of line) copy(child, run);
                const kids = Array.from(run.children);
                if (!label(run)) return;
                if (kids.length && !kids.every(child => linked.has(child))) {
                    // A piece that is a part of its own. Loose words beside it get one too.
                    for (const node of Array.from(run.childNodes)) {
                        if (node.nodeType === 3 && !label(node)) continue;
                        if (node.nodeType === 1 && !linked.has(node)) { box.append(node); continue; }
                        const p = document.createElement('p');
                        p.append(node);
                        if (node.nodeType === 1) box.append(node); else { merge(p); box.append(p); }
                    }
                    return;
                }
                const solo = line.filter(node => node.textContent?.trim());
                const one = solo.length === 1 && solo[0].nodeType === 1 ? solo[0] as Element : undefined;
                if (kids.length) sentence(document.createElement('p'), run, box);
                else { const p = document.createElement('p'); p.append(run); merge(p); box.append(p); }
                const next = box.lastElementChild!;
                if (linked.has(next)) return;
                if (one) from.set(next, one); else { from.delete(next); words.set(next, [el, -n - 1]); }
            });
            if (el.id && !targets.has(el.id)) targets.set(el.id, box);
            if (box.childElementCount) target.appendChild(box);
            return;
        }
        const wrapper = document.createDocumentFragment();
        for (const child of el.childNodes) {
            const before = child.previousSibling;
            // Two pieces side by side in the source stand apart there by their styles. Keep the words apart.
            if (before && wrapper.lastChild?.nodeType === 3 && (child.nodeType === 1 || before.nodeType === 1) && stand(before, child)) wrapper.append(' ');
            copy(child, wrapper);
        }
        const first = el.firstElementChild;
        const icon = measured && pressable && !card ? el.querySelector('svg') : null;
        const inkedIcon = icon && inked(icon);
        const mark = inkedIcon ? undefined : tag === 'a' && first && marks < 4 && el.closest('header,footer') && !first.matches('[hidden],[inert]')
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
        // An icon to press that has a name, like a social one or a button with an arrow.
        const alone = inkedIcon && !label(wrapper) && (el.getAttribute('aria-label') || el.getAttribute('title') || el.querySelector('svg title')?.textContent || '').trim().slice(0, 60);
        if (alone && address(el)) wrapper.textContent = alone;
        if (!wrapper.hasChildNodes()) return;
        if (pressable && !card && wrapper.childElementCount) {
            const texts = Array.from(wrapper.querySelectorAll('*')).flatMap(item => Array.from(item.childNodes)).concat(Array.from(wrapper.childNodes)).filter(node => node.nodeType === 3);
            const ordered = texts.sort((x, y) => (x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
            wrapper.replaceChildren(...ordered.flatMap(node => [node, document.createTextNode(' ')]));
        }
        const textOnly = !wrapper.childElementCount;
        const leaf =
            textOnly &&
            (/^(?:h[1-6]|p|figcaption|li|dt|dd|address|label|blockquote|summary)$/.test(tag) || inline.test(tag) || !!measured && !whole.test(tag));
        const isInline = inline.test(tag);
        if (tag === 'small' && el.closest('header a,footer a') && textOnly) wrapper.prepend(' ');
        const around = sentenceOf(el.parentElement);
        // What stands by itself in a card is a part of it, not a piece of a sentence.
        const stands = looksOf(el)?.some(look => look && !look.style.display.startsWith('inline'));
        // A line under a heading in much smaller or larger letters is a line of its own too.
        const size = (part: Element) => parseFloat(looksOf(part)?.find(Boolean)?.style['font-size'] ?? '') || 0;
        const other = around && /^h[1-6]$/.test(around.localName) && size(around) > 0 && size(el) > 0 && Math.max(size(el) / size(around), size(around) / size(el)) > 1.25;
        // A button that is all its line has is a button, and no words of a sentence.
        const sole = !!around && measured && pressable && running(around) && !address(el) && label(around) === label(el);
        const line = sole || around && stands && (cards.has(around) || running(around) || other) ? undefined : around;
        if (isInline && line && !textOnly && Array.from(wrapper.children).every(child => linked.has(child))) {
            target.appendChild(wrapper);
            return;
        }
        if (leaf && isInline && line) {
            const to = pressable ? address(el) : '';
            if (to && running(line) && label(wrapper).length <= 180) {
                const link = document.createElement('a');
                link.append(wrapper);
                merge(link);
                linked.add(link);
                if (measured) adorn(link, el, icon, inkedIcon, !!alone);
                point(link, to, el);
                target.appendChild(link);
                return;
            }
            if (to && !line.matches('a,button')) fates.set(el, { label: spoken(wrapper), kind: 'link', lost: to, reason: 'inside' });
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
            // Two words with room between them, or on two lines, are two words, whatever is written between them.
            const [a, b] = [el.previousElementSibling, el].map(part => part && looksOf(part)?.find(Boolean));
            const apart = stands || (el.previousSibling === el.previousElementSibling && a && b && (b.x - a.x - a.width >= 3 || b.y >= a.y + a.height - 2));
            if (apart && target.lastChild) target.appendChild(document.createTextNode(' '));
            target.appendChild(wrapper);
            if (stands) target.appendChild(document.createTextNode(' '));
            return;
        }
        if (running(el) && !textOnly && Array.from(wrapper.children).every(child => linked.has(child))) {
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
        if (link) adorn(next, el, icon, inkedIcon, !!alone);
        if (link && mark) {
            next.dataset.emblem = mark;
            marks++;
            note(t('Logo drawn again'));
        }
        if (!measured && link && !mark && first?.localName === 'svg' && icons.size < 16)
            icons.set(next, first);
        if (link) {
            const to = address(el);
            point(next, to, el);
            // Its colour can be that of the part that has all of its words.
            if (measured && !looksOf(el)?.some(look => look && drawn(look))) {
                const skin = Array.from(el.querySelectorAll('*')).find(one => label(one) === label(el) && label(el) && looksOf(one)?.some(look => look && drawn(look)));
                if (skin) from.set(next, skin);
            }
            // A link nobody can follow yet keeps its text and look, and says so in the report.
            if (!to) fates.set(el, { label: spoken(wrapper), kind: tag === 'a' ? 'link' : 'button', lost: el.getAttribute('href') ?? '', reason: 'address' });
        }
        if (el.id && name !== 'a' && !targets.has(el.id)) targets.set(el.id, next);
        if (leaf) {
            const text = (wrapper.textContent ?? '').replace(/\s+/g, ' ').trim();
            if (!text) return;
            next.append(wrapper);
            merge(next);
        } else {
            for (const item of Array.from(wrapper.childNodes)) {
                if (item.nodeType === 3 && mixed(el)) {
                    // All that runs on without a part between is one text.
                    if (!item.parentNode) continue;
                    const p = document.createElement('p');
                    for (let at: ChildNode | null = item; at?.nodeType === 3;) { const after: ChildNode | null = at.nextSibling; p.append(at); at = after; }
                    if (!label(p)) continue;
                    const own = new Set(sources(p)), places = Array.from(el.childNodes).flatMap((node, n) => sources(node).some(i => own.has(i)) ? [n] : []);
                    merge(p);
                    words.set(p, [el, places]);
                    next.append(p);
                } else if (item.nodeType === 3) {
                    if (!item.textContent?.trim()) continue;
                    // Words beside a photo in a heading: they are the heading.
                    const p = document.createElement(measured && /^h[1-6]$/.test(tag) && !next.querySelector(tag) ? tag : 'p');
                    const spot = spots.get(sources(item)[0]);
                    // Words in bold beside others, for one: they keep their own look.
                    if (spot && spot[0] !== el && looksOf(spot[0]) && spot[0].childNodes.length === 1) from.set(p, spot[0]);
                    else if (spot) words.set(p, spot);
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
                if (el !== hero && !measured && accents.length < 16) {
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
        if (measured) {
            next.removeAttribute('class');
            next.removeAttribute('data-cover');
            if (card) destination(el, next);
            target.appendChild(next);
            return;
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
    const shaped = measured && structure(frame, from, words, measured, link => (link.textContent ?? '').trim() + '|' + (links.get(link) ?? link.getAttribute('href') ?? ''));
    for (const [gone, link] of shaped?.twins ?? []) {
        const text = document.createTreeWalker(link, NodeFilter.SHOW_TEXT).nextNode();
        if (text) origins.set(text, [...sources(link), ...sources(gone)]);
    }
    for (const gone of shaped?.dropped ?? []) for (const part of [gone, ...gone.querySelectorAll('*')]) sketched.delete(from.get(part)!);
    for (const [label] of shaped?.gathered ?? []) keep.add(label.firstChild!);
    const mast = frame.querySelector<HTMLElement>('header[data-masthead]');
    let serial = 0;
    // Counted for the review: what the file has, and what the new page has of it.
    const lostTargets: [Element, string][] = [];
    for (const [link, key] of links) {
        let target = targets.get(key);
        if (!frame.contains(link)) continue;
        // A box that became the one part in it, or whose parts stand on their own now.
        const box = target && !frame.contains(target) && from.get(target);
        if (box) {
            const part = Array.from(frame.querySelectorAll<HTMLElement>('*')).find(el => box.contains(from.get(el) ?? null));
            const place = part?.closest('a')?.parentElement ?? (part?.localName === 'img' ? part.parentElement : part);
            if (place && place !== frame) targets.set(key, target = place);
        }
        if (!target || !frame.contains(target)) {
            lostTargets.push([link, key]);
            continue;
        }
        if (!target.dataset.anchor) target.dataset.anchor = 'sv-target-' + ++serial;
        link.setAttribute('href', '#' + target.dataset.anchor);
    }
    if (frame.childNodes.length === 0 || frame.firstChild?.nodeType === 3)
        throw Error(t('No text or image was found on this page. Choose a page visitors can read.'));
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
        note(t('Icon of a link drawn again'));
    }
    const patterns = frame.querySelectorAll('[data-flow]');
    if (patterns.length) notes.set(t('Section laid out again: check how it scrolls and how its images are cropped'), patterns.length);
    if (mast?.dataset.masthead) note(t('Menu for phones made'));
    let details = [...accents, ...hints.rules];
    let left = false;
    if (measured && shaped) {
        const dressed = dress(frame, from, behind, shaped, measured, selection.widths, 1000 - 3 * Object.keys(selection.design.text).length);
        left = dressed.left;
        details = dressed.css;
    }
    // Count what arrived on the finished page. Whatever isn't there is reported.
    const used = { text: new Set([...spent, ...sources(frame)]), images: new Set<number>() };
    for (const img of frame.querySelectorAll('img')) used.images.add(indices.get(img)!);
    // The same for links and buttons, whatever the reason: the words can arrive without what they did.
    const reached = new Set(Array.from(led).filter(([, next]) => frame.contains(next)).map(([el]) => address(el)));
    const goals = new Set(Array.from(reached, straight));
    // A hidden menu often has the same link once more: what says the same and leads to the same place works.
    const twin = (el: Element) => address(el) + ' ' + label(el).toLowerCase();
    const works = new Set(Array.from(led).filter(([, next]) => frame.contains(next)).map(([el]) => twin(el)));
    for (const el of root.querySelectorAll('a[href],button,[role=button]')) {
        const to = address(el);
        // What folds a text open says nothing more once the text is shown, and a text that isn't is listed itself.
        if (el.hasAttribute('aria-expanded') || fates.has(el) || frame.contains(led.get(el) ?? null) || barred(el)) continue;
        const words = sources(el);
        const photos = Array.from(el.querySelectorAll('img'));
        const name = el.getAttribute('aria-label')?.trim() || photos.map(img => img.getAttribute('alt')?.trim()).find(Boolean) || (photos.length ? t('Photo') : t('Icon'));
        if (words.some(i => used.text.has(i))) { if (!to || !works.has(twin(el))) fates.set(el, { label: spoken(el), kind: el.localName === 'a' ? 'link' : 'button', lost: to || (el.getAttribute('href') ?? ''), reason: 'inside' }); }
        else if (to && words.length === 0 && !reached.has(to)) fates.set(el, { label: name, kind: 'link', lost: to, reason: 'photo' });
    }
    // Its menu button works there too.
    if (burger) sketched.add(burger);
    const report = lossReport(root, indices, selection.values, styles, used, fates, id => !selection.fields[id], sketched, link => { const to = address(link); return to && !goals.has(straight(to)) ? to : ''; }, shaped?.away, svg => looksOf(svg)?.find(Boolean));
    for (const [link, key] of lostTargets) report.push({ status: 'todo', kind: 'link', what: spoken(link), where: t('Page'),
        todo: t('It jumped to “#:place”, which isn’t on the new page. Select it on the canvas, choose Link and say where it leads.', { place: key.slice(0, 40) }) });
    const texts = selection.values.map((value, i) => [value, i] as const).filter(([value]) => /[\p{L}\p{N}]/u.test(value));
    const pressed = Array.from(root.querySelectorAll('a,button')).filter(el => label(el) && !barred(el) && sources(el).length > 0);
    // What stands between the fields of a form stays behind with it, and counts.
    const forms = Array.from(root.querySelectorAll('form'));
    const inForms = forms.flatMap(between), offered = forms.flatMap(ways);
    const counts: Record<'texts' | 'photos' | 'links', [number, number]> = {
        texts: [texts.filter(([, i]) => used.text.has(i)).length, texts.length + inForms.length + offered.filter(link => plain(link.textContent)).length],
        photos: [used.images.size, Array.from(root.querySelectorAll('img')).filter(img => !img.closest(hard)).length],
        links: [pressed.filter(el => sources(el).some(i => used.text.has(i))).length, pressed.length + offered.length],
    };
    const held = popupsOf(root).map(el => popupWords(el));
    const popups: [number, number] = [held.length, held.reduce((sum, words) => sum + words, 0)];
    const plan = known && outline(root, frame, from, shaped?.boxes ?? new Map(), known);
    if (plan && shaped?.lost.length) plan.menuless = shaped.lost.map(link => (link.textContent ?? '').replace(/\s+/g, ' ').trim());
    const single = [...new Set(plan?.spots.filter(spot => spot.several && !spot.shy).map(spot => spot.name))];
    if (single.length) report.push({ status: 'todo', kind: 'text', what: single.slice(0, 12).join(' · ') + (single.length > 12 ? ' · ' + t('and :count more', { count: single.length - 12 }) : ''), where: t('Page'),
        todo: t('Some words in these texts had a colour, size or weight of their own. A text has one look here, so check that it is the one you want.') });
    return { root: out, keep, report, counts, popups, left, plan, styles: [(measured ? plainly : css) + details.join('')], warnings: [...notes].map(([k, n]) => k + ' × ' + n) };
}
