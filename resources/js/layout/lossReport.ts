import { t } from '../lib/i18n.ts';
// What an imported page misses or needs, worked out from what arrived rather than from what
// the converter thinks it did: every text, photo, link and control of the file is accounted for.

export type Loss = {
    /** missing: not on the new page. todo: it is there, but someone has to finish it. repeat: left out on purpose. */
    status: 'missing' | 'todo' | 'repeat';
    kind: 'photo' | 'background' | 'text' | 'button' | 'link' | 'form' | 'popup' | 'drawing' | 'video' | 'embed' | 'control';
    what: string;
    where: string;
    todo: string;
};

/** What became of a link or button: its new text, and the address that got lost, if any. */
export type Fate = { label: string; kind: 'link' | 'button'; lost: string; reason: 'address' | 'inside' | 'photo' | 'popup' | 'filter' };

export const hard = 'script,template,meta,title,link,style,svg,iframe,object,embed,dialog,input,textarea,select,video,audio,canvas,noscript,[role=dialog],[role=alertdialog]';
/**
 * Whether this stays behind with its form. All of a form that is only fields does; of one with a heading of its own
 * only the fields and their names, for that is a section of the page like any other.
 */
export function formed(el: Element): boolean {
    const form = el.closest('form');
    if (!form) return false;
    if (!form.querySelector('h1,h2,h3,h4,h5,h6')) return true;
    const label = el.closest('label,legend');
    // One that opens the files of a visitor is drawn as a button. A heading is no name of a field.
    return !!label && !(label.localName === 'label' ? label.querySelector('input[type=file]') : label.querySelector('h1,h2,h3,h4,h5,h6'));
}
/** What an import never takes along. */
export const barred = (el: Element) => !!el.closest(hard) || formed(el);
const quiet = '[hidden],[inert],[aria-hidden="true"]';
const tidy = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
/** The words in it with a space between its parts, as someone reads them: “Service” and “from 200” in one card are two words. */
export function spoken(el: Node): string {
    let text = '', apart = false;
    (function walk(node: Node) {
        for (const child of node.childNodes) {
            if (child.nodeType === 3) {
                const own = child.textContent ?? '';
                if (!own) continue;
                text += (apart && text && !/^[\s.,;:!?)%\u2019\u201d]/.test(own) ? ' ' : '') + own;
                apart = false;
            } else if (child.nodeType === 1 && !(child as Element).matches('script,style')) {
                const plain = /^(a|b|strong|em|i|u|s|mark|sup|sub|small|abbr|time)$/.test((child as Element).localName);
                apart ||= !plain;
                walk(child);
                apart ||= !plain;
            }
        }
    })(el);
    return tidy(text);
}
const heard = (el: Element | null | undefined) => el ? spoken(el) : '';
const short = (text: string, limit = 90) => (text.length > limit ? text.slice(0, limit - 1).trimEnd() + '…' : text);
export const plain = (text: string | null) => (text ?? '').replace(/\s+/g, '').toLowerCase();

/** Where a link leads, however it is written. */
export const straight = (address: string) => address.trim().replace(/^\.\//, '').replace(/^index\.html(?=#|$)/, '').replace(/(?<=.)\/$/, '');
const goal = (el: Element) => {
    const to = el.localName === 'a' ? straight(el.getAttribute('href') ?? '') : '';
    return to && to !== '#' ? 'to:' + to : '';
};
/** The links that stay behind with a form, wherever they stand in it. */
export const ways = (form: Element) => Array.from(form.querySelectorAll('a[href]')).filter(link => formed(link) && !link.closest('svg,template,dialog,[role=dialog]') && (tidy(link.textContent) || link.getAttribute('aria-label')));
/** The words that stand between the fields of a form, and stay behind with it. */
export function between(form: Element): Text[] {
    const texts = document.createTreeWalker(form, NodeFilter.SHOW_TEXT), found: Text[] = [];
    while (texts.nextNode()) if (/[\p{L}\p{N}]/u.test(texts.currentNode.textContent ?? '') && formed(texts.currentNode.parentElement!) && !texts.currentNode.parentElement!.closest('a[href],label,button,select,textarea,script,style,svg,template,dialog,[role=button],[role=dialog]')) found.push(texts.currentNode as Text);
    return found;
}

/** Everything a visitor sees at once, so that a hidden second copy of it can be told apart from content of its own. */
export function visible(root: ParentNode): (el: Element) => boolean {
    const seen = new Set<string>();
    (function walk(node: Node) {
        if (node.nodeType === 3) seen.add(plain(node.textContent));
        else if (node.nodeType !== 1) node.childNodes.forEach(walk);
        else if (!(node as Element).matches(hard + ',' + quiet) && !formed(node as Element)) {
            if (goal(node as Element)) seen.add(goal(node as Element));
            if ((node as Element).localName === 'img') seen.add('src:' + (node as Element).getAttribute('src'));
            node.childNodes.forEach(walk);
        }
    })(root);
    return el => {
        const images = el.localName === 'img' ? [el] : Array.from(el.querySelectorAll('img'));
        if (images.some(img => !seen.has('src:' + img.getAttribute('src')))) return false;
        // The same words that lead elsewhere are another link.
        if ([el, ...el.querySelectorAll('a[href]')].some(link => goal(link) && !seen.has(goal(link)))) return false;
        const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        while (texts.nextNode()) if (!seen.has(plain(texts.currentNode.textContent))) return false;
        return true;
    };
}

const inner = (el: Element): ParentNode & Node => el.localName === 'template' ? (el as HTMLTemplateElement).content : el;
const said = (el: Element) => spoken(inner(el));
/** Popups that hold something. An empty shell a script fills says nothing by itself. */
export function popupsOf(root: DocumentFragment): Element[] {
    return Array.from(root.querySelectorAll('dialog,[role=dialog],[role=alertdialog],template')).filter(el => !el.parentElement?.closest('dialog,[role=dialog]')
        && (/[\p{L}\p{N}]{2}/u.test(said(el)) || inner(el).querySelector('img')));
}
/** How many words a popup has. */
export const popupWords = (el: Element) => {
    const texts = document.createTreeWalker(inner(el), NodeFilter.SHOW_TEXT);
    let count = 0;
    while (texts.nextNode()) if (!texts.currentNode.parentElement?.closest('style,script')) count += texts.currentNode.textContent!.match(/[\p{L}\p{N}][^\s]*/gu)?.length ?? 0;
    return count;
};

function where(el: Element): string {
    for (let at: Element | null = el; at; at = at.parentElement) {
        if (at.localName === 'header' && !at.parentElement?.closest('main,section,article')) return t('Header');
        if (at.localName === 'footer') return t('Footer');
        if (!/^(section|article|aside|main|dialog)$/.test(at.localName)) continue;
        const heading = heard(at.querySelector('h1,h2,h3,h4,h5,h6'));
        if (heading) return '“' + short(heading, 48) + '”';
    }
    return t('Page');
}

function file(path: string | null): string {
    const name = (path ?? '').split(/[?#]/)[0].split('/').pop() || 'image';
    // “100%.png” is a file name, and no escape.
    try { return decodeURIComponent(name).slice(0, 80); } catch { return name.slice(0, 80); }
}

/** What a button without words is called: what it says to people who can't see it. */
const named = (el: Element) => short(tidy(el.getAttribute('aria-label') || el.getAttribute('title') || el.querySelector('svg title')?.textContent || el.querySelector('img')?.getAttribute('alt')) || (el.querySelector('img') ? t('Photo without a name') : t('Icon without a name')), 80);

export function lossReport(root: DocumentFragment, indices: WeakMap<Node, number>, values: string[], styles: string[],
    used: { text: Set<number>; images: Set<number> }, fates: Map<Element, Fate>, unmatched: (id: number) => boolean, sketched = new Set<Element>(), elsewhere: (link: Element) => string = () => '', away: Element[] = [], size: (el: Element) => { width: number; height: number } | undefined = () => undefined): Loss[] {
    const found = new Map<string, Loss & { parts: string[] }>();
    // One line for each thing that is gone, not one for each of its words.
    function add(status: Loss['status'], kind: Loss['kind'], what: string, at: Element, todo: string, group?: Element) {
        const place = where(at);
        const key = group ? kind + status + id(group) : [status, kind, what, place].join('|');
        const line = found.get(key);
        if (line) {
            if (!line.parts.includes(what)) line.parts.push(what);
        } else found.set(key, { status, kind, what: '', where: place, todo, parts: [what] });
    }
    const ids = new Map<Element, number>();
    const id = (el: Element) => ids.get(el) ?? (ids.set(el, ids.size), ids.size - 1);
    const arrived = new Set<string>();
    for (const i of used.text) arrived.add(plain(values[i]));

    const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
        const i = indices.get(texts.currentNode);
        if (i === undefined || used.text.has(i) || !/[\p{L}\p{N}]/u.test(values[i])) continue;
        const el = texts.currentNode.parentElement;
        const popup = el?.closest('dialog,[role=dialog],[role=alertdialog]');
        if (!el || popup) continue;
        const cause = el.closest(quiet);
        const text = tidy(values[i]);
        const link = el.closest('a[href]'), lost = link && elsewhere(link);
        if (lost && arrived.has(plain(text))) add('missing', 'link', short(text) + ' → ' + short(lost, 60), el, t('These words are on the page, but this link leads elsewhere. Add it on the canvas.'), link);
        else if (arrived.has(plain(text))) add('repeat', 'text', text, el, t('It was in the file twice, so it is on the page once.'), cause ?? el);
        else if (cause) add('missing', 'text', text, el, t('The file hides this text. If visitors should read it, add it on the canvas.'), cause);
        else if (link && tidy(link.textContent) === text && /^(?!#$|javascript:)./i.test(link.getAttribute('href')!.trim())) add('missing', 'link', short(text) + ' → ' + short(link.getAttribute('href')!, 60), el, t('Add this link on the canvas.'), link);
        else add('missing', 'text', text, el, t('Add this text on the canvas.'), el.closest('button,a,p,li') ?? el);
    }
    // What waits for the pointer on a computer and stands there on a phone.
    for (const el of away) if (!away.some(other => other !== el && other.contains(el)) && (el.matches('img,svg') || el.querySelector('img,svg') || /[\p{L}\p{N}]/u.test(el.textContent ?? '')))
        add('todo', el.localName === 'img' ? 'photo' : 'text', el.localName === 'img' ? tidy(el.getAttribute('alt')) || file(el.getAttribute('src')) : short(spoken(el)) || named(el), el,
            t('The file shows this on some screens only under the pointer, or on the card that is chosen. There it isn’t on the page. If visitors should always see it, add it on the canvas.'), el.closest('section,header,footer') ?? el);
    const shown = new Set(Array.from(root.querySelectorAll('img')).filter(img => used.images.has(indices.get(img) ?? -1)).map(img => img.getAttribute('src')));
    for (const img of root.querySelectorAll('img')) {
        const i = indices.get(img);
        const name = tidy(img.getAttribute('alt')) || file(img.getAttribute('src'));
        if (i !== undefined && used.images.has(i)) continue;
        if (img.closest('dialog,template,[role=dialog]')) continue;
        if (sketched.has(img)) continue;
        if (formed(img)) add('missing', 'photo', name, img, t('It stood in a form, and forms can’t be imported. Add it on the canvas.'));
        else if (i !== undefined && unmatched(i)) add('missing', 'photo', name, img, t('No photo was chosen for it. Go back to Photos and pick one, or add an image on the canvas.'));
        else if (i !== undefined && shown.has(img.getAttribute('src'))) add('repeat', 'photo', name, img, t('The same photo is on the page once already.'));
        else if (i !== undefined) add('missing', 'photo', name, img, t('The file hides this photo. If visitors should see it, add it on the canvas.'));
        else add('missing', 'photo', name, img, /\.svg$|^data:image\/svg/i.test(img.getAttribute('src') ?? '')
            ? t('Drawings can’t be imported. Upload it as PNG or WebP and add it on the canvas.')
            : t('The file isn’t in the folder, or isn’t a JPG, PNG or WebP. Upload it and add it on the canvas.'));
    }
    const backgrounds = new Set<string>();
    const sheets = [...styles, ...Array.from(root.querySelectorAll('[style]'), el => el.getAttribute('style')!)].map(sheet => sheet.replace(/\/\*[\s\S]*?\*\//g, ''));
    for (const sheet of sheets) {
        for (const [, a, b, c] of sheet.matchAll(/url\(\s*(?:"([^"]+)"|'([^']+)'|([^"')\s]+))\s*\)/gi)) {
            const path = a ?? b ?? c;
            if (/^[^?#]+\.(?:jpe?g|png|webp|avif|gif|svg)(?:[?#]|$)/i.test(path) && !/^data:/i.test(path)) backgrounds.add(file(path));
        }
        // Words that only the stylesheet has: “New” on a card.
        for (const [, a, b] of sheet.matchAll(/[{;\s]content\s*:\s*(?:"([^"\\]*)"|'([^'\\]*)')/gi)) {
            const text = tidy(a ?? b);
            if (/\p{L}{2}/u.test(text) && !arrived.has(plain(text))) add('missing', 'text', text, document.body, t('The stylesheet adds this text. Add it on the canvas if visitors need it.'));
        }
    }
    for (const name of backgrounds) add('missing', 'background', name, document.body, t('The stylesheet draws this photo behind a section. Add it as an image on the canvas.'));

    for (const [el, fate] of fates) {
        if (el.closest('dialog,[role=dialog]')) continue;
        fate.label ||= named(el);
        if (fate.reason === 'popup') add('todo', 'button', fate.label, el, t('This opened a popup. The card is on the page without it; give it a link if visitors need more.'), el.closest('ul,ol,section') ?? el);
        else if (fate.reason === 'filter') add('todo', 'button', fate.label, el, t('This switched what the page showed. Everything is shown now, so remove it if it says nothing more.'), el.parentElement ?? el);
        else if (fate.reason === 'photo') add('todo', 'link', short(fate.label, 80) + ' → ' + short(fate.lost, 60), el, fate.label === t('Icon') || !el.querySelector('img') ? t('An icon led there. Add a line of text beside it on the canvas and choose Link.') : t('The photo led there. Add a line of text beside it on the canvas and choose Link.'));
        else if (fate.reason === 'inside') add('todo', fate.kind, short(fate.label) + (fate.lost ? ' → ' + short(fate.lost, 60) : ''), el, t('The words are on the page, but pressing them does nothing. Add a line of text there and choose Link.'));
        else add('todo', fate.kind, fate.label, el, fate.lost
            ? t('The address “:address” can’t be used here. Select it on the canvas, choose Link and give it one.', { address: short(fate.lost, 60) })
            : t('It has no address. Select it on the canvas, choose Link and say where it leads.'));
    }
    for (const el of root.querySelectorAll('button,[role=button]')) {
        if (fates.has(el) || sketched.has(el) || formed(el) || el.closest('dialog,[role=dialog]') || plain(el.textContent)) continue;
        const name = named(el);
        add('missing', 'control', name, el, t('Buttons that run a script stay behind. The page works without it.'));
    }
    for (const el of root.querySelectorAll('form')) {
        const fields = Array.from(el.querySelectorAll('label,[placeholder],[aria-label]'), item => spoken(item) || item.getAttribute('placeholder') || item.getAttribute('aria-label') || '').filter(Boolean);
        add('missing', 'form', short(fields.join(', ') || t('Form'), 140), el, t('Forms can’t be imported. Link to a page with a form, to WhatsApp or to an email address instead.'));
        const todo = t('It stood in a form, and forms can’t be imported. Add it on the canvas if visitors still need it.');
        for (const text of between(el)) add('missing', 'text', tidy(text.textContent), el, todo, el);
        for (const link of ways(el)) add('missing', 'link', short(spoken(link) || link.getAttribute('aria-label')!) + ' → ' + short(link.getAttribute('href')!, 60), el, todo, el);
    }
    for (const el of root.querySelectorAll('input:not([type=hidden]),select,textarea')) {
        if (el.closest('form,dialog,[role=dialog],template')) continue;
        const name = heard(el.closest('label')) || heard(Array.from(root.querySelectorAll('label[for]')).find(item => el.id && item.getAttribute('for') === el.id))
            || el.getAttribute('aria-label') || el.getAttribute('placeholder') || t('Field');
        add('missing', 'form', short(name), el, t('Fields can’t be imported. Link to a page with a form, to WhatsApp or to an email address instead.'), el.closest('section,header,footer') ?? root.firstElementChild ?? el);
    }
    for (const el of popupsOf(root)) {
        const name = heard(inner(el).querySelector('h1,h2,h3,h4,h5,h6')) || el.getAttribute('aria-label') || short(said(el), 60) || t('Popup');
        const photos = inner(el).querySelectorAll('img').length, words = popupWords(el);
        const size = [words && (words === 1 ? t('1 word') : t(':count words', { count: words })), photos && (photos === 1 ? t('1 photo') : t(':count photos', { count: photos }))].filter(Boolean).join(', ');
        add('missing', 'popup', name + (size ? ' (' + size + ')' : ''), el, t('Popups can’t be imported. Put this content on a page of its own and link to it.'));
    }
    let nameless = 0;
    for (const el of root.querySelectorAll('svg')) {
        // An icon in a button is named by its button; words drawn in it are not.
        if (sketched.has(el) || el.parentElement?.closest('svg,dialog') || (el.closest('a,button') && !el.querySelector('text'))) continue;
        const text = tidy(el.getAttribute('aria-label') || el.querySelector('title')?.textContent || Array.from(el.querySelectorAll('text'), item => item.textContent).join(' '));
        const big = size(el);
        // A map or an illustration is a part of the page, and no small sign beside words.
        if (!text && big && Math.min(big.width, big.height) >= 100) add('missing', 'drawing', t('A drawing of :width × :height px', { width: Math.round(big.width), height: Math.round(big.height) }), el, t('Drawings of this size can’t be imported. Save it as PNG or WebP and add it on the canvas.'));
        else if (!text) nameless++;
        else if (!arrived.has(plain(text))) add('missing', 'drawing', short(text), el, t('Drawings can’t be imported. Upload it as PNG or WebP and add it on the canvas.'));
    }
    if (nameless) add('missing', 'drawing', nameless === 1 ? t('One icon or small drawing without a name') : t(':count icons and small drawings without a name', { count: nameless }), document.body, t('Drawings can’t be imported. Compare with the original page, and add the ones that say something as PNG or WebP.'));
    for (const el of root.querySelectorAll('video,audio,canvas')) add('missing', 'video', tidy(el.getAttribute('aria-label')) || file(el.getAttribute('src') ?? el.querySelector('source')?.getAttribute('src') ?? el.localName), el, t('Moving content can’t be imported. Use a photo, or link to the video.'));
    for (const el of root.querySelectorAll('iframe,object,embed')) add('missing', 'embed', tidy(el.getAttribute('title')) || t('Embedded content'), el, t('Maps and other embedded pages can’t be imported. Link to it instead.'));
    return Array.from(found.values(), ({ parts, ...line }) => ({ ...line, what: parts.join(' · ') }));
}
