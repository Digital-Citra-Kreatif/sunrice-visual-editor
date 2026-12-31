import { t } from '../lib/i18n.ts';
import { emblem } from './brand';
import {pageBundle,type PageSelection} from './pageTransfer';
import type { Outline } from './compare';
import {
    blankDesign,
    effective,
    pictureAt,
    typography,
    validateDesign,
    type LocalDesign,
    type Picture,
} from './localDesign';
import { documentBridge } from './documentBridge';
import { measure } from './measure';
import { formed, hard } from './lossReport';
import { classless, dressedByScript, elsewhere, filled, fontHosts, remote, slots, written, type Unread } from './unread';
// Local-only static preview. Never insert source nodes or CSS in the admin DOM.
const htmlTags = new Set(
    'form label textarea select option input a abbr address bdi bdo cite data del dfn hgroup ins kbd menu picture q samp search var fieldset legend output article aside b blockquote br button caption code dd details div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i img li main mark nav ol p s section small span strong sub summary sup table tbody td tfoot th thead time tr u ul'.split(
        ' ',
    ),
);
const vectors = new Set(
    'svg pattern path circle rect ellipse g defs linearGradient radialGradient stop clipPath line polygon polyline text textPath symbol use'.split(
        ' ',
    ),
);
const attributes = new Set(
    'placeholder rows checked selected textLength lengthAdjust clipPathUnits patternUnits class id lang dir hidden open width height alt role colspan rowspan datetime viewBox preserveAspectRatio d fill fill-rule fill-opacity stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray stroke-dashoffset stroke-opacity cx cy r rx ry x y x1 x2 y1 y2 points transform offset opacity stop-color stop-opacity font-size font-family font-weight letter-spacing text-anchor pathLength clip-path gradientUnits gradientTransform'.split(
        ' ',
    ),
);
const escape = (s: string) =>
    s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
/** The same look, whatever the height of its frame: that of a screen 900 px high. */
function screenHigh(look: string) {
    return look.replace(/@media[^{]*/gi, query => query
        .replace(/\(\s*(min|max)-height\s*:\s*(\d{1,6}(?:\.\d{1,6})?)(px|em|rem)\s*\)/gi, (_, side, size, unit) => {
            const high = Number(size) * (unit.toLowerCase() === 'px' ? 1 : 16);
            return (side.toLowerCase() === 'min' ? high <= 900 : high >= 900) ? '(min-width:0px)' : '(max-width:0px)';
        }).replace(/\(\s*height\s*>(=?)\s*(\d{1,6})px\s*\)/gi, (_, same, size) => Number(size) < 900 || (same && Number(size) === 900) ? '(min-width:0px)' : '(max-width:0px)')
        .replace(/\(\s*orientation\s*:\s*(portrait|landscape)\s*\)/gi, (_, way) => way.toLowerCase() === 'portrait' ? '(max-width:900px)' : '(min-width:901px)'))
        .replace(/data:[^"'()\s]*|(?<![\w.]|\w-)(-?(?:\d{1,6}(?:\.\d{1,9})?|\.\d{1,9}))(?:([sld]?vh)|(vmin)|(vmax))\b/g, (all, size, high, small) => {
            const px = Number(size) * 9 + 'px';
            return !size ? all : high ? px : (!!small === Number(size) >= 0 ? 'min(' : 'max(') + size + 'vw,' + px + ')';
        });
}
/** What stands before the policy in the page that is drawn. An attribute can't hold a “<”. */
const guard = '<meta http-equiv="Content-Security-Policy" content="';
const pathPattern = /^(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\/)*[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/;
// Resolve only inside the selected tree. Never fall back to browser URL resolution.
function local(path: string, sheet = '') {
    if (!path || path.length > 512 || path.startsWith('/') || /[:\\]/.test(path)) return '';
    const segments = sheet.split('/').slice(0, -1);
    for (const segment of path.split('/')) {
        if (segment === '.') continue;
        if (segment === '..') {
            if (!segments.length) return '';
            segments.pop();
        } else if (pathPattern.test(segment)) segments.push(segment);
        else return '';
    }
    return segments.join('/');
}
const policy =
    "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; object-src 'none'; connect-src 'none'";
export type TextPart = { tag: string; value: string; standalone?: boolean };
export type LocalPage = {
    /** Without `look`, what was measured is left aside. `paint` is the room for small drawings, in characters. */
    page(selection:PageSelection, look?: boolean, paint?: number):ReturnType<typeof pageBundle>;
    /** Looks at how the file is drawn, so that the page can have its colours, sizes and columns. */
    measure(widths: PageSelection['widths']): Promise<void>;
    files: Map<string, File>;
    parts: TextPart[];
    source: string;
    notes: string[];
    /** The look that comes from elsewhere, in words. */
    apart: string[];
    images: Picture[];
    assets: Map<string, string>;
    validate: (design: LocalDesign) => void;
    /** The file as visitors see it, on a screen as high as the one it was measured on, however high the frame is. */
    picture: (values: string[], design: LocalDesign, plan?: Outline) => string;
    render: (values: string[], edit?: boolean, design?: LocalDesign, width?: number) => string;
};

function encode(bytes: Uint8Array) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
    return btoa(binary);
}

export async function localPage(files: File[]): Promise<LocalPage> {
    if (files.length > 256) throw new Error(t('This folder has :count files. Choose the folder of one website, with at most 256 files.', { count: files.length }));
    const selected = new Map<string, File>();
    let total = 0;
    for (const f of files) {
        const name = f.webkitRelativePath ? f.webkitRelativePath.split('/').slice(1).join('/') : f.name;
        if (!/^(index\.html|.+\.(css|woff2|webp|png|jpg|jpeg|svg))$/i.test(name)) continue;
        if (name.length > 240 || !pathPattern.test(name) || selected.has(name))
            throw new Error(t('The name “:name” can’t be used. Give the file and its folders names with only letters without accents, digits, dots, hyphens and underscores, change them in index.html too, and choose the folder again.', { name: name.slice(0, 120) }));
        total += f.size;
        if (f.size > 2000000) throw new Error(t('“:name” is :size MB, and a file can be 2 MB at most. Make it smaller and choose the folder again.', { name, size: (f.size / 1000000).toFixed(1) }));
        if (total > 12000000) throw new Error(t('The photos, fonts and stylesheets of this folder are larger than 12 MB together. Make the photos smaller, or take out those the page doesn’t use, and choose the folder again.'));
        selected.set(name, f);
    }
    async function read(name: string) {
        const f = selected.get(name);
        const limit = name === 'index.html' ? 500 : 200;
        if (!f) throw new Error(t('“:name” isn’t in the folder. Choose the whole website folder, with index.html at its top.', { name }));
        if (f.size > limit * 1000) throw new Error(t('“:name” is larger than :limit KB. Make it smaller and choose the folder again.', { name, limit }));
        try { return new TextDecoder('utf-8', { fatal: true }).decode(await f.arrayBuffer()); }
        catch { throw new Error(t('“:name” holds letters that can’t be read. Save it as UTF-8 in your text editor and choose the folder again.', { name })); }
    }
    const source = await read('index.html');
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
    const template = document.createElement('template');
    template.innerHTML = source;
    const root = template.content;
    // A template drops the outer two tags, and with them the class that half a stylesheet can hang on.
    const outer = new DOMParser().parseFromString(source, 'text/html');
    if (root.querySelectorAll('*').length > 2000) throw new Error(t('index.html has :count elements, and 2,000 is the most. Split the page in two, or take out what is repeated.', { count: root.querySelectorAll('*').length }));
    if (!root.querySelector('main,section,header,h1,article,div,p'))
        throw new Error(t('index.html has nothing on it that visitors see. A script may write the page: open it in a browser, save it as a complete page, and import that as index.html.'));
    const logos = new WeakMap<Element, string>();
    const marks = new Map<string, string>();
    const assets = new Map<string, string>();
    const notes = new Set<string>();
    let remaining = 24000000;
    function asset(path: string, sheet = '') {
        if (path.startsWith('data:image/svg+xml,') && path.length <= 16000 && !assets.has(path)) {
            const written = path.slice('data:image/svg+xml,'.length);
            let markup = written;
            // “100%” in a drawing is no escape. Browsers draw it all the same.
            try { markup = decodeURIComponent(written); } catch { markup = written.replace(/%([0-7][0-9a-f])/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))); }
            const sanitized = vector(markup);
            if (sanitized) assets.set(path, sanitized);
        }
        const url = assets.get(path.startsWith('data:image/svg+xml,') ? path : local(path, sheet));
        if (!url) notes.add(path.startsWith('data:') ? t('A picture that is written in the file itself can’t be used here. Save it as a file in the folder.') : t('“:name” is not in the folder, or is no picture that can be used here.', { name: path.split(/[?#]/)[0].slice(-60) }));
        remaining -= url?.length ?? 0;
        if (remaining < 0) throw new Error(t('The photos and drawings of this page are too large together, counted each time they are used. Make them smaller and choose the folder again.'));
        return url ?? '';
    }
    /** Class names with a sign in them, like the “md:flex” that Tailwind writes, and a plain name for each. */
    const renamed = new Map<string, string>();
    /**
     * `.md\:flex` becomes `.md_x3a_flex`, here and in the page. So no “\” of a class name goes further, and what
     * is checked below reads what the browser reads. Only signs are taken: a “\” before a letter could hide a word.
     * Comments and texts stay as they are.
     */
    const plainNames = (text: string) => text.replace(/\/\*[^]*?(?:\*\/|$)|"(?:[^"\\\n]|\\[^])*"?|'(?:[^'\\\n]|\\[^])*'?|\.((?:[\w-]|\\[0-9a-f]{1,6}[ \t]?|\\[^\sa-z0-9])+)/gi, (raw, name: string | undefined, at: number) => {
        // A name that goes on with another sign was not read to its end.
        if (!name?.includes('\\') || /[^\0-\x7f]/.test(text[at + raw.length] ?? '')) return raw;
        let fit = true;
        const own = name.replace(/\\(?:([0-9a-f]{1,6})[ \t]?|(.))/gi, (_, hex, sign) => {
            const code = hex ? parseInt(hex, 16) : sign.charCodeAt(0), letter = String.fromCharCode(code);
            if (code < 0x21 || code > 0x7e || /[a-z\\<]/i.test(letter)) fit = false;
            return letter;
        });
        if (!fit) return raw;
        const plain = (/^-?\d/.test(own) ? '_' : '') + own.replace(/[^\w-]/g, sign => '_x' + sign.charCodeAt(0).toString(16) + '_');
        renamed.set(own, plain);
        return '.' + plain;
    // Tailwind says of what kind its own variables are, as “<length>”. Any kind will do.
    }).replace(/(@property\s+--[\w-]+\s*\{[^{}"]{0,200}?\bsyntax\s*:\s*)(?:"[^"\n]{1,80}"|'[^'\n]{1,80}')/gi, '$1"*"');
    /** Stylesheets of other sites, which are never fetched. */
    const outside: string[] = [];
    /** A fault as someone finds it again: the file, and the line in it. `first` is the line this CSS starts at. */
    const fault = (text: string, at: number, sheet: string, first: () => number, what: string) => {
        const line = first();
        const file = sheet || 'index.html';
        return new Error((line ? t('“:file”, line :line:', { file, line: line + text.slice(0, at).split('\n').length - 1 }) : '“' + file + '”:') + ' ' + what + ' ' + t('Then choose the folder again.'));
    };
    /** The line of index.html that holds this, asked for only when it is said. 0: it is written in another way there. */
    const lineOf = (text: string) => () => {
        const lined = source.replace(/\r\n?/g, '\n'), at = lined.indexOf(text);
        return at < 0 ? 0 : lined.slice(0, at).split('\n').length;
    };
    const top = () => 1;
    /** Without its comments, and without the stylesheets it asks other sites for. Every line stays where it was. */
    function bare(input: string, sheet = '', first = top) {
        // Scan once even on repeated unterminated comment openers.
        const pieces: string[] = [];
        let cursor = 0;
        for (;;) {
            const start = input.indexOf('/*', cursor);
            if (start < 0) break;
            const end = input.indexOf('*/', start + 2);
            if (end < 0) throw fault(input, start, sheet, first, t('a comment starts there with /* and never ends. Close it with */.'));
            pieces.push(input.slice(cursor, start), input.slice(start, end).replace(/[^\n]+/g, ''));
            cursor = end + 2;
        }
        const text = pieces.join('') + input.slice(cursor), kept: string[] = [];
        let from = 0;
        // One look at a short piece for each: a list without an end takes no longer than one with it.
        for (const { index } of text.matchAll(/@import\b/gi)) {
            if (index < from) continue;
            const found = /^@import\s*(?:url\(\s*(?:"([^"]*)"|'([^']*)'|([^\s"'()]+))\s*\)|"([^"]*)"|'([^']*)')[^;{}"']{0,200}(;|$)/i.exec(text.slice(index, index + 4000));
            const address = found?.slice(1, 6).find(part => part !== undefined)?.trim() ?? '';
            if (!found || !remote.test(address) || (!found[6] && index + found[0].length < text.length)) continue;
            if (!fontHosts.test(address)) outside.push(address);
            else notes.add(t('Fonts of :site are not fetched. The page uses fonts of this site.', { site: address.split('/')[2].slice(0, 60) }));
            kept.push(text.slice(from, index), found[0].replace(/[^\n]+/g, ''));
            from = index + found[0].length;
        }
        return kept.join('') + text.slice(from);
    }
    /** `written` has no comments left. */
    function css(written: string, sheet = '', first = top) {
        // A character written as its number, like a dash in a content rule. Never one CSS gives a meaning to.
        const input = written.replace(/\\([0-9a-f]{2,6})(?![0-9a-f])\s?/gi, (raw, hex) => {
            const code = parseInt(hex, 16);
            return code >= 0xa0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : raw;
        });
        if ((input.match(/url\(/gi)?.length ?? 0) > 256) throw fault(written, 0, sheet, first, t('this stylesheet uses more than 256 photos and drawings. Take out those the page doesn’t need.'));
        // A drawing written into the stylesheet is drawn again from its shapes, so its own markup goes no further.
        const drawn = input.replace(/url\((?:\s*"([^"]*)"\s*|\s*'([^']*)'\s*|([^()'"]*))\)/gi, (_, a, b, c) => {
            const path = (a ?? b ?? c).trim();
            if (/^#[\w-]+$/.test(path)) return 'url(' + path + ')';
            return 'url("' + asset(path, sheet) + '")' + path.replace(/[^\n]+/g, '');
        });
        for (const [sign, what] of [
            [/@import/i, t('it loads another stylesheet with @import. Put a link to that file in index.html instead, above this one, and take the @import out.')],
            [/</, t('there is a “<”, which can’t stand in a stylesheet here. Write a width as (max-width: 600px), and take out what isn’t CSS.')],
            [/\\/, t('there is a “\\”, which can’t be read. Write the sign itself, and use class names without it.')],
            [/@namespace/i, t('@namespace can’t be read. Take that line out.')],
            [/image-set\s*\(/i, t('image-set() can’t be read. Name one photo with url() instead.')],
            [/\/\*/, t('a comment can’t be read. Take it out.')],
        ] as const) {
            const at = drawn.search(sign);
            // Drawings are longer now than they were, but stand on the same lines.
            if (at >= 0) throw fault(drawn, at, sheet, first, what);
        }
        return drawn;
    }
    const indices = new WeakMap<Node,number>();
    // Every element of the preview by its number, to find what was measured again.
    const order: Element[] = [];
    let measured: Awaited<ReturnType<typeof measure>> | undefined;
    const styles:string[]=[];
    let unread: Unread[] = [];
    const code: string[] = [], scripts: string[] = [];
    const images: Picture[] = [];
    const presentAlt = new Set<number>();
    const positions = new Map<number, { start: number; id: number; slot: 'src' | 'alt' }[]>();
    const raster = new Map<string, string>();
    const parts: TextPart[] = [];
    const chunks: string[] = [''];
    function append(value: string) {
        chunks[chunks.length - 1] += value;
    }
    function visit(node: Node, depth: number, vectorOnly = false) {
        if (depth > 40) throw new Error(t('index.html has parts in parts more than 40 deep. Take out the boxes that only hold another box.'));
        if (node.nodeType === 3) {
            const value = node.textContent ?? '';
            if (!vectorOnly && value.trim() && !node.parentElement?.closest('svg,textarea,select') && !(node.parentElement && formed(node.parentElement))) {
                const tag = node.parentElement?.localName ?? 'text';
                indices.set(node,parts.length);
                parts.push({
                    tag,
                    value,
                    standalone:
                        node.parentElement?.childNodes.length === 1 && /^(p|div|h[1-6]|li|blockquote)$/.test(tag),
                });
                chunks.push('');
            } else append(escape(value));
            return;
        }
        if (node.nodeType !== 1) return;
        const el = node as Element;
        const tag = el.localName;
        const svg = el.namespaceURI === 'http://www.w3.org/2000/svg';
        if (
            !(svg
                ? vectors.has(tag)
                : !vectorOnly && el.namespaceURI === 'http://www.w3.org/1999/xhtml' && htmlTags.has(tag))
        ) {
            // What the list of the review names is not said here as well.
            if (!el.matches(hard) && !vectorOnly && !el.closest('svg') && (el.textContent?.trim() || el.querySelector('img'))) notes.add(t('Parts written as <:tag> can’t be read. Compare the page with your file, and add on the canvas what is missing.', { tag: tag.slice(0, 40) }));
            return;
        }
        const path = tag === 'img' ? local(el.getAttribute('src') ?? '') : '';
        const mark = marks.get(path);
        if (mark) logos.set(el, mark);
        const replaceable = raster.has(path);
        const id = images.length;
        if (replaceable) indices.set(node,id);
        if (replaceable) images.push({ path, alt: el.getAttribute('alt') ?? '' });
        function reserve(slot: 'src' | 'alt') {
            const chunk = chunks.length - 1;
            const list = positions.get(chunk) ?? [];
            list.push({ start: chunks[chunk].length, id, slot });
            positions.set(chunk, list);
        }
        append('<' + tag);
        if (!svg || (tag === 'svg' && !vectorOnly)) append(' data-sv-n="' + (order.push(el) - 1) + '"');
        if (['form', 'input', 'textarea', 'select'].includes(tag)) append(' inert autocomplete="off"');
        if (tag === 'svg') append(' xmlns="http://www.w3.org/2000/svg"');
        for (const { name, value } of Array.from(el.attributes)) {
            if (name === 'data-sv-picture' || name === 'data-sv-n') continue;
            if (replaceable && name === 'alt') {
                presentAlt.add(id);
                reserve('alt');
                continue;
            }
            if (name === 'type' && tag === 'input' && /^(radio|text|email|tel|search|checkbox)$/.test(value))
                append(' type="' + value + '"');
            else if (attributes.has(name) || /^(aria|data)-[a-z0-9-]+$/.test(name)) {
                if (/url\s*\(/i.test(value) && !/^url\(#[\w-]+\)$/.test(value)) continue;
                append(' ' + name + '="' + escape(value) + '"');
            } else if (name === 'style' && !vectorOnly) append(' style="' + escape(css(bare(value, '', lineOf(value)), '', lineOf(value))) + '"');
            else if (name === 'href' && svg && /^#[\w-]+$/.test(value)) append(' href="' + value + '"');
            else if (name === 'src' && tag === 'img') {
                const url = asset(value);
                if (replaceable) {
                    reserve('src');
                    if (!el.hasAttribute('alt')) reserve('alt');
                } else if (url.startsWith('data:image/')) append(' src="' + url + '"');
            }
        }
        append('>');
        if (['input', 'br', 'hr', 'img'].includes(tag)) return;
        for (const child of node.childNodes) visit(child, depth + 1, vectorOnly);
        append('</' + tag + '>');
    }
    /** What the page itself says about its look, without anything that runs. */
    function stance(el: Element) {
        return Array.from(el.attributes, ({ name, value }) => name === 'style' ? ' style="' + escape(css(bare(value, '', lineOf(value)), '', lineOf(value))) + '"'
            : /^(class|id|lang|dir)$/.test(name) || (/^(aria|data)-[a-z0-9-]+$/.test(name) && !name.startsWith('data-sv-')) ? ' ' + name + '="' + escape(value) + '"' : '').join('');
    }
    // Only serialize supported drawing primitives. Never reuse an SVG data
    // URI verbatim, or expose its scripts, links or foreign HTML to the frame.
    let drawings = 0;
    function vector(markup: string, name?: string) {
        if (++drawings > 128) throw new Error(t('The folder has more than 128 different drawings. Take out those the page doesn’t use.'));
        const holder = document.createElement('template');
        holder.innerHTML = markup;
        const svg = holder.content.querySelector('svg');
        if (!svg || holder.content.querySelectorAll('*').length > 2000) return '';
        chunks.push('');
        if (name) {
            const mark = emblem(svg);
            if (mark) marks.set(name, mark);
        }
        visit(svg, 0, true);
        return 'data:image/svg+xml;base64,' + encode(new TextEncoder().encode(chunks.pop()!));
    }
    for (const [name, file] of selected) {
        if (/\.(html|css)$/i.test(name)) continue;
        const ext = name.split('.').pop()!.toLowerCase();
        if (ext === 'svg') {
            const data = vector(await read(name), name);
            if (data) assets.set(name, data);
            continue;
        }
        const data = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).split(',')[1]);
            reader.onerror = () => reject(new Error(t('“:name” could not be read. Choose the folder again.', { name })));
            reader.readAsDataURL(file);
        });
        if (ext === 'woff2' && atob(data.slice(0, 8)).slice(0, 4) !== 'wOF2') throw new Error(t('“:name” is no WOFF2 font, whatever its name says. Replace it or take it out, and choose the folder again.', { name }));
        const type = ext === 'woff2' ? 'font/woff2' : 'image/' + (ext === 'jpg' ? 'jpeg' : ext);
        assets.set(name, 'data:' + type + ';base64,' + data);
    }
    // Only offer matching raster signatures. Selected folders must still be trusted.
    for (const [name, url] of assets) {
        if (!/\.(png|jpe?g|webp)$/i.test(name)) continue;
        const prefix = atob(url.slice(url.indexOf(',') + 1, url.indexOf(',') + 17));
        if (
            (url.startsWith('data:image/webp;') && prefix.startsWith('RIFF') && prefix.slice(8) === 'WEBP') ||
            (url.startsWith('data:image/jpeg;') && prefix.startsWith('\xff\xd8\xff')) ||
            (url.startsWith('data:image/png;') && prefix.startsWith('\x89PNG\r\n\x1a\n'))
        )
            raster.set(name, url);
    }
    const nonce = document.querySelector<HTMLMetaElement>('meta[property=csp-nonce]')?.nonce ?? '';
    const styleTag = /^[a-zA-Z0-9+/_=-]+$/.test(nonce) ? '<style nonce="' + nonce + '"' : '<style';
    const sheets = root.querySelectorAll('link[rel~=stylesheet]:not([rel~=alternate]),style');
    if (sheets.length > 8) throw new Error(t('index.html has :count stylesheets, and 8 is the most. Put some of them together in one file.', { count: sheets.length }));
    const opening = '<!doctype html><html' + stance(outer.documentElement) + '>';
    append(
        opening + '<head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
            policy +
            '"><meta name="viewport" content="width=device-width,initial-scale=1">',
    );
    for (const sheet of sheets) {
        // Fonts and styles of other sites are never fetched. The page falls back to its own.
        const address = sheet.getAttribute('href')?.trim() ?? '';
        if (sheet.localName === 'link' && remote.test(address)) {
            // One for paper only gives the page no look. Some switch to the screen once they are loaded.
            if (/^\s*(?:only\s+)?(?:print|speech)\b[^,]*$/i.test(sheet.getAttribute('media') ?? '') && !sheet.hasAttribute('onload')) continue;
            if (fontHosts.test(address)) notes.add(t('Fonts of :site are not fetched. The page uses fonts of this site.', { site: address.split('/')[2].slice(0, 60) }));
            else outside.push(address);
            continue;
        }
        const href = local(address);
        if (sheet.localName === 'link' && !/\.css$/i.test(href)) throw new Error(t('index.html links to the stylesheet “:address”, and that is no file of this folder. Write its place from index.html, such as “css/style.css”, and choose the folder again.', { address: address.slice(0, 120) }));
        const [name, raw] = sheet.localName === 'style' ? ['', sheet.textContent ?? ''] : [href, await read(href)], first = name ? top : lineOf(raw);
        const text = bare(plainNames(raw), name, first);
        const media = sheet.getAttribute('media');
        styles.push(media ? '@media '+media+'{'+text+'}' : text);
        const condition = media ? ' media="' + escape(media) + '"' : '';
        append(styleTag + condition + '>' + css(text, name, first) + '</style>');
    }
    if (renamed.size) {
        for (const el of [outer.documentElement, outer.body, ...root.querySelectorAll('[class]')])
            if (Array.from(el.classList).some(name => renamed.has(name))) el.setAttribute('class', [...el.classList, ...Array.from(el.classList).flatMap(name => renamed.get(name) ?? [])].join(' '));
        // The outer tag was written before the stylesheets were read.
        chunks[0] = '<!doctype html><html' + stance(outer.documentElement) + '>' + chunks[0].slice(opening.length);
    }
    unread = elsewhere(outside);
    for (const script of root.querySelectorAll('script')) {
        if (!/^(|module|text\/(java|babel)script|text\/babel|application\/javascript)$/i.test(script.type)) continue;
        const from = script.getAttribute('src')?.trim();
        if (from === undefined) { code.push(script.textContent ?? ''); continue; }
        scripts.push(from);
        // Only looked through for the parts it fills. It never runs.
        const file = files.find(one => (one.webkitRelativePath ? one.webkitRelativePath.split('/').slice(1).join('/') : one.name) === local(from.split(/[?#]/)[0]));
        if (file && file.size <= 1000000 && code.join('').length < 2000000) code.push(await file.text());
    }
    if (!unread.some(one => one.far) && classless(root, styles, renamed)) unread.push(dressedByScript(scripts));
    const script = code.join('\n'), empty = slots(root, script), added = written(root, script);
    append('</head><body' + stance(outer.body) + '>');
    for (const child of root.childNodes) visit(child, 0);
    append('</body></html>');
    const validate = (design: LocalDesign) => validateDesign(design, parts.length, images, raster, remaining);
    const opened: LocalPage = {
        images,
        assets: raster,
        files: selected,
        page(selection, look = true, paint){
            validate(selection.design);
            const data = pageBundle(root,indices,styles,images,selection,logos,look ? measured : undefined,measured,paint);
            if (data.plan) {
                const more = filled(empty, added, scripts, el => measured?.looks.get(el), measured?.bare);
                if (unread.length || more) data.plan.unread = [...unread, ...(more ? [more] : [])];
            }
            return data;
        },
        async measure(widths) {
            measured ??= await measure(opened.render(parts.map(part => part.value)), order, widths);
        },
        validate,
        picture(values, design, plan) {
            // In a frame as high as the page, a part “as high as the screen” would be as high as the page.
            const steady = opened.render(values, false, design).replace(/<style[^>]*>[^<]*|\sstyle="[^"]*"/g, screenHigh)
                .replace(/^(<!doctype html><html[^>]*? class=")([^"]*)|(<\/head><body[^>]*? class=")([^"]*)/g, (_, html, a, body, b) => (html ?? body) + (a ?? b).split(/\s+/).filter((name: string) => !measured?.asleep.includes(name)).join(' '));
            const full = styles.some(sheet => /(?:^|[},\s])(?:html|:root)(?![\w-])[^{}]{0,200}\{[^{}]*?(?<![\w-])height\s*:\s*100%/i.test(sheet)) ? 'html{height:900px!important}' : '';
            // Scripts don't run in it, so what they would bring into sight is shown.
            const shown = Array.from(plan?.revealed ?? [], el => order.indexOf(el)).filter(n => n >= 0).map(n => '[data-sv-n="' + n + '"]{opacity:1!important;transform:none!important}').join('');
            return steady.replace('</head>', () => styleTag + '>' + (measured?.woken ?? '') + full + shown + '</style></head>');
        },
        parts,
        source: encode(new Uint8Array(digest)),
        notes: [...notes],
        apart: unread.map(one => one.why),
        render(values, edit = false, design = blankDesign(), width = 1440) {
            validate(design);
            if (
                values.length !== parts.length ||
                values.some((v) => typeof v !== 'string') ||
                values.join('').length > 250000
            )
                throw new Error(t('The saved texts belong to another version of this page. Choose the folder again.'));
            if (edit && !/^[a-zA-Z0-9+/_=-]{16,128}$/.test(nonce))
                throw Error(t('This page can’t be edited here. Ask your developer to check the security settings of the admin.'));
            return chunks
                .map((chunk, i) => {
                    const list = positions.get(i);
                    if (list) {
                        let from = 0;
                        const out: string[] = [];
                        for (const { start, id, slot } of list) {
                            const picture = pictureAt(design.images[id] ?? images[id], width);
                            out.push(chunk.slice(from, start));
                            if (slot === 'src')
                                out.push(
                                    edit ? ' data-sv-picture="' + id + '"' : '',
                                    ' src="',
                                    raster.get(picture.path)!,
                                    '"',
                                );
                            else if (design.images[id] || presentAlt.has(id))
                                out.push(' alt="', escape(picture.alt), '"');
                            from = start;
                        }
                        chunk = out.join('') + chunk.slice(from);
                    }
                    if (edit && i === 0)
                        chunk = chunk
                            .replace(guard + policy, guard + policy.replace("script-src 'none'", "script-src 'nonce-" + nonce + "'"))
                            .replace(
                                '<meta name="viewport"',
                                () =>
                                    '<script nonce="' +
                                    nonce +
                                    '">' +
                                    documentBridge +
                                    '</script><meta name="viewport"',
                            );
                    const css = typography(effective(design.text[i] ?? {}, width), parts[i]?.standalone);
                    const content =
                        (edit && i < parts.length ? '<!--sv-text-' + i + '-->' : '') + escape(values[i] ?? '');
                    return chunk + (css ? '<span style="' + css + '">' + content + '</span>' : content);
                })
                .join('');
        },
    };
    return opened;
}
