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
function appearance(styles: string[], hero?: Element) {
    if (styles.reduce((n, s) => n + s.length, 0) > 200000) throw Error('Use up to 200 KB of CSS for a static copy.');
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(styles.join('\n'));
    const result: string[] = [];
    let center = false,
        remaining = 1024;
    function read(rules: CSSRuleList, media = '') {
        for (const rule of rules) {
            if (--remaining < 0) throw Error('Simplify the stylesheets before conversion.');
            if (rule instanceof CSSMediaRule && !media && /^\((min|max)-width: \d{2,4}px\)$/.test(rule.conditionText)) {
                read(rule.cssRules, rule.conditionText);
            }
            if (!(rule instanceof CSSStyleRule)) continue;
            const style = rule.style;
            for (const raw of rule.selectorText.split(',')) {
                const name = raw.trim();
                if (
                    !media &&
                    hero &&
                    /^\.[\w-]+$/.test(name) &&
                    hero.classList.contains(name.slice(1)) &&
                    style.textAlign === 'center'
                )
                    center = true;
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
    return { center, css: base + result.join('\n') };
}

export function staticPage(
    root: DocumentFragment,
    indices: WeakMap<Node, number>,
    styles: string[],
    selection: PageSelection,
) {
    const hero = root.querySelector('h1')?.closest('section');
    const { center, css } = appearance(styles, hero ?? undefined);
    const notes = new Map<string, number>();
    function note(reason: string) {
        notes.set(reason, (notes.get(reason) ?? 0) + 1);
    }
    const keep = new WeakSet<Node>();
    const out = document.createDocumentFragment();
    const frame = document.createElement('div');
    frame.className = 'frame';
    out.append(frame);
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
            target.appendChild(img);
            return;
        }
        const wrapper = document.createDocumentFragment();
        for (const child of el.childNodes) copy(child, wrapper);
        if (!wrapper.hasChildNodes()) return;
        const textOnly = !wrapper.childElementCount;
        const leaf =
            textOnly &&
            /^(?:h[1-6]|p|figcaption|a|li|dt|dd|b|strong|span|small|i|em|address|time|u|s|mark|label|blockquote)$/.test(
                tag,
            );
        const isInline = /^(b|strong|span|small|i|em|time|u|s|mark|a)$/.test(tag);
        if (leaf && isInline && el.parentElement?.closest('p,h1,h2,h3,h4,h5,h6,a,figcaption')) {
            target.appendChild(wrapper);
            return;
        }
        const href = el.getAttribute('href') ?? '';
        const link =
            leaf &&
            tag === 'a' &&
            (/^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]*$/.test(href) || /^#[a-zA-Z0-9_-]{1,64}$/.test(href)) &&
            (wrapper.textContent?.length ?? 0) <= 60;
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
        if (tag === 'a' && !link) note('Converted link to plain content');
        if (link && href.startsWith('#')) links.set(next, href.slice(1));
        else if (link) next.setAttribute('href', href);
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
            if (el === hero && next.firstElementChild?.localName === 'img' && next.childElementCount > 1) {
                next.className = 'cover';
                next.setAttribute('data-cover', center ? 'center' : 'bottom');
            } else if (['ol', 'ul'].includes(tag) && next.querySelector('img')) next.className = 'grid';
        }
        target.appendChild(next);
    }
    for (const child of root.childNodes) copy(child, frame);
    let serial = 0;
    for (const [link, key] of links) {
        const target = targets.get(key);
        if (!target || !frame.contains(target)) {
            const text = document.createElement('p');
            text.append(...link.childNodes);
            link.replaceWith(text);
            note('Unmatched link converted to text');
            continue;
        }
        if (!target.dataset.anchor) target.dataset.anchor = 'sv-target-' + ++serial;
        link.setAttribute('href', '#' + target.dataset.anchor);
    }
    if (frame.childNodes.length === 0 || frame.firstChild?.nodeType === 3)
        throw Error('Use a website with structured visible content.');
    return { root: out, keep, styles: [css], warnings: [...notes].map(([k, n]) => k + ' × ' + n) };
}
