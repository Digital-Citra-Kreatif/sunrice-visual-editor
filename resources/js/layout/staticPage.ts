import { LayoutHints } from './layoutHints';
import { emblem, family, linkIcon } from './brand';
import { SectionFlow } from './sectionFlow';
import { readLink } from './links';
import type { PageSelection } from './pageTransfer';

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
a{text-decoration:underline}header a,footer a{color:#fff;text-decoration:none}header a{font-size:14px}.cover a{text-decoration:underline;padding:12px 20px}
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
const unlinked = 'Links that need an address · select each one on the canvas and choose Link';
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
) {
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
    function band(el: Element, next: HTMLElement) {
        const ink = next.localName === 'p';
        const color = Array.from(el.classList, (name) => (ink ? inks : bands).get(name)).find(Boolean);
        if (!color) return;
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
    out.append(frame);
    if (bodyFont || titleFont) {
        frame.dataset.fonts = [bodyFont ?? 'system-ui', titleFont].filter(Boolean).join(',');
        note('Uses site-approved fonts if available · ' + frame.dataset.fonts);
    }
    let marks = 0;
    const icons = new Map<Element, Element>();
    const skip =
        'script,template,meta,title,link,style,svg,iframe,object,embed,dialog,form,input,textarea,select,video,audio,canvas,noscript,[hidden],[inert],[aria-hidden="true"]';
    const targets = new Map<string, HTMLElement>();
    const links = new Map<Element, string>();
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
        if (el.namespaceURI !== 'http://www.w3.org/1999/xhtml' || el.matches(skip)) {
            if (!['link', 'meta', 'title', 'style'].includes(el.localName)) note('Omitted ' + el.localName);
            return;
        }
        const tag = el.localName;
        if (tag === 'br') {
            target.appendChild(document.createTextNode(' '));
            return;
        }
        if (tag === 'button') {
            // Preserve image cards as content, without recreating controls.
            if (!el.querySelector('img') || !el.querySelector('h2,h3,h4,h5,h6')) {
                note('Omitted button');
                return;
            }
            note('Converted image button to static content');
        }
        if (tag === 'img') {
            const id = indices.get(node);
            if (id === undefined) {
                note('Omitted unsupported image');
                return;
            }
            const img = document.createElement('img');
            indices.set(img, id);
            hints.apply(el,img);
            target.appendChild(img);
            return;
        }
        const wrapper = document.createDocumentFragment();
        for (const child of el.childNodes) copy(child, wrapper);
        const first = el.firstElementChild;
        const mark = tag === 'a' && first && marks < 4 && el.closest('header,footer') && !first.matches('[hidden],[inert]')
            ? first.localName === 'svg' ? emblem(first) : logos?.get(first)
            : undefined;
        if (mark && !wrapper.textContent?.trim() && !wrapper.childElementCount) {
            const alt = first?.getAttribute('alt') || el.getAttribute('aria-label');
            if (alt?.trim() && alt.length <= 60) wrapper.textContent = alt;
        }
        if (!wrapper.hasChildNodes()) return;
        const textOnly = !wrapper.childElementCount;
        const leaf =
            textOnly &&
            /^(?:h[1-6]|p|figcaption|a|li|dt|dd|b|strong|span|small|i|em|address|time|u|s|mark|label|blockquote)$/.test(
                tag,
            );
        const isInline = /^(b|strong|span|small|i|em|time|u|s|mark|a)$/.test(tag);
        if (tag === 'small' && el.closest('header a,footer a') && textOnly) wrapper.prepend(' ');
        if (leaf && isInline && el.parentElement?.closest('p,h1,h2,h3,h4,h5,h6,a,figcaption')) {
            // Separate a currency prefix and unit around a number, never decimal fragments.
            if (tag === 'strong' && el.parentElement?.localName === 'p' && el.childNodes.length === 3) {
                const [prefix, amount, unit] = Array.from(el.childNodes);
                const word = (n: ChildNode) => n.nodeName === 'SMALL' && /^[a-z]{1,16}$/i.test(n.textContent ?? '');
                if (word(prefix) && word(unit) && amount.nodeType === Node.TEXT_NODE &&
                    /^\d[\d.,]{0,31}$/.test(amount.textContent ?? '') &&
                    wrapper.textContent === el.textContent) {
                    wrapper.textContent = ['', prefix.textContent, amount.textContent, unit.textContent, ''].join(' ');
                }
            }
            target.appendChild(wrapper);
            return;
        }
        const href = (el.getAttribute('href') ?? '').trim();
        const link = leaf && tag === 'a' && Array.from(wrapper.textContent ?? '').length <= 180;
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
        if (link && mark) {
            next.dataset.emblem = mark;
            marks++;
            note('Reconstructed logo from static paths');
        }
        if (link && !mark && first?.localName === 'svg' && icons.size < 16)
            icons.set(next, first);
        if (tag === 'a' && !link) note('Converted link to plain content');
        if (link && href.startsWith('#')) links.set(next, href.slice(1));
        else if (link) {
            // Browsers forgive a space in an address. The server does not.
            const target = readLink(href.replace(/ /g, '%20'));
            // A link nobody can follow yet keeps its text and look, and says so in the review.
            if ('href' in target && target.href) next.setAttribute('href', target.href);
            else note(unlinked);
        }
        if (el.id && name !== 'a' && !targets.has(el.id)) targets.set(el.id, next);
        if (leaf) {
            const text = (wrapper.textContent ?? '').replace(/\s+/g, ' ').trim();
            if (!text) return;
            const id = indices.get(wrapper.firstChild!);
            next.textContent = text;
            if (id !== undefined && wrapper.childNodes.length === 1) indices.set(next.firstChild!, id);
            else keep.add(next.firstChild!);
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
    for (const [link, key] of links) {
        const target = targets.get(key);
        if (!target || !frame.contains(target)) {
            note(unlinked);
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
    return { root: out, keep, styles: [css + accents.join('') + hints.rules.join('')], warnings: [...notes].map(([k, n]) => k + ' × ' + n) };
}
