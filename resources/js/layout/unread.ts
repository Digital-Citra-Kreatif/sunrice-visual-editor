// What the file gets from elsewhere, and is not to be seen in its own HTML and CSS: a stylesheet of another
// site, or what a script writes. Nothing is fetched and no script runs; their text is only looked through.

import { listed as named, t } from '../lib/i18n.ts';
import type { Looks } from './measure';

/** Why the picture of the file isn't the page visitors know. `far`: it can’t be judged by that picture. */
export type Unread = { far: boolean; why: string };
/** A part that stands empty in the file, and that a script names. `few`: only a word or a number in a line. `more`: it is not empty, and a script puts something with it. `soft`: found by its class, so it is told as a part of the page and not as the page. */
export type Slot = { el: Element; name: string; sure: boolean; kind?: 'few' | 'more'; soft?: true };

/** Sites that only send fonts. Without them the letters differ, and nothing else. */
export const fontHosts = /^(?:https?:)?\/\/(?:fonts\.googleapis\.com|fonts\.bunny\.net|use\.typekit\.net|api\.fontshare\.com|rsms\.me)\//i;
/** Stylesheets that draw icons, or move what is there already. */
const extras = /^(?:https?:)?\/\/(?:[\w-]+\.)?fontawesome\.com\/|^(?:https?:)?\/\/[^/?#]+\/[^?#]*(?:\bicons?\b|(?<![a-z])icons?[._/-]|icons[._/-]|icon\.|awesome|symbols|\baos\b|\banimate\b|\bcursor\b)/i;
export const remote = /^(?:https?:)?\/\//i;
const tidy = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

/** “bootstrap.min.css” of cdn.jsdelivr.net */
export function naming(address: string): string {
    const [, host = '', path = ''] = /^(?:https?:)?\/\/([^/?#]+)([^?#]*)/i.exec(address.trim()) ?? [];
    const file = path.split('/').filter(Boolean).pop() ?? '';
    return file.includes('.') ? t('“:file” of :site', { file: file.slice(0, 60), site: host.slice(0, 60) }) : '“' + (host + path).slice(0, 80) + '”';
}
const listed = (names: string[]) => { const all = [...new Set(names)]; return all.length > 3 ? all.slice(0, 2).join(', ') + ' ' + t('and :count more', { count: all.length - 2 }) : named(all); };

export function elsewhere(sheets: string[]): Unread[] {
    const some = sheets.filter(sheet => extras.test(sheet)), most = sheets.filter(sheet => !extras.test(sheet));
    return [
        ...(most.length ? [{ far: true, why: most.length > 1 ? t('Your file takes its look from :files. Nothing is fetched from other sites, so that look is missing. Save those stylesheets in the folder, link to it in index.html, and choose the folder again.', { files: listed(most.map(naming)) })
            : t('Your file takes its look from :files. Nothing is fetched from other sites, so that look is missing. Save that stylesheet in the folder, link to it in index.html, and choose the folder again.', { files: listed(most.map(naming)) }) }] : []),
        ...(some.length ? [{ far: false, why: t('Icons or movement come from :files, which is not fetched. Compare them with the real website.', { files: listed(some.map(naming)) }) }] : []),
    ];
}

/** Most classes of the page have no rule in the stylesheets of the file: something else gives them their look. */
export function classless(root: ParentNode, styles: string[], renamed: ReadonlyMap<string, string> = new Map()): boolean {
    const known = new Set(Array.from(styles.join('\n').matchAll(/\.([a-z_-][\w-]*)/gi), ([, name]) => name));
    // Those of icons don't count, nor a name that stands there under its plain one as well.
    const worn = new Set(Array.from(root.querySelectorAll('[class]')).filter(el => !el.closest('svg,template,i') && (el.childElementCount || el.textContent?.trim())).flatMap(el => Array.from(el.classList)).filter(name => !renamed.has(name)));
    return worn.size >= 8 && Array.from(worn).filter(name => !known.has(name)).length > worn.size * 0.6;
}
export function dressedByScript(scripts: string[]): Unread {
    const from = scripts.filter(script => remote.test(script));
    return { far: true, why: t('Most of the look of your file is in none of its stylesheets.') + ' ' + (from.length ? t('It comes from a script, such as :file, and scripts don’t run here.', { file: naming(from.find(script => /css|tailwind|uno|twind/i.test(script)) ?? from[0]) }) : t('It comes from a script or from a stylesheet that is not linked.'))
        + ' ' + t('Save the finished stylesheet in the folder, link to it in index.html, and choose the folder again.') };
}

const boxes = 'div,ul,ol,main,section,article,aside,nav,header,footer,tbody,table';
const literal = (text: string) => text.replace(/[^\w-]/g, '\\$&');
const puts = '\\s*\\??\\.\\s*(?:(?:innerHTML|outerHTML|textContent|innerText)\\s*\\+?=(?!=)|(?:append|prepend|insertBefore|insertAdjacent|replaceChildren|replaceWith)\\w*\\s*\\(|(?:html|text)\\((?!\\s*\\))|load\\()';
/** A part found by its id: words from `.text(…)` are often only the answer of a form, which can't be told there. */
const fills = puts.replace('html|text', 'html');
/** What only reads, watches, moves or dresses a part. */
const minds = '\\s*\\??\\.\\s*(?:style|classList|className|dataset|addEventListener|on\\w{1,20}\\s*[(=]|getBoundingClientRect|offset|client|scroll|setAttribute|removeAttribute|hidden|focus|animate|closest|getContext|child|matches|contains|(?:innerHTML|outerHTML|textContent|innerText)(?!\\s*\\+?=(?!=))|(?:html|text)\\(\\s*\\))';
const makers = '(?:render|mount|fill|draw|build|insert|populate|hydrate|createRoot|createApp)\\w{0,40}\\(';
/** In the brackets of a call that makes something: `render(page, document.getElementById(`. Not after it, and not in a function of that name. */
const within = (before: string) => Array.from(before.matchAll(new RegExp(makers, 'gi'))).some(({ index, 0: call }) => {
    const rest = before.slice(index + call.length);
    if (/;|=>|\)\s*\{/.test(rest)) return false;
    let open = 1;
    for (const sign of rest) if (sign === '(') open++; else if (sign === ')' && !--open) return false;
    return true;
});
/** The part is looked up by its name, or its name is handed on: `load("header", "header.html")`. */
const taken = /(?:getElementById|querySelector|\$|jQuery)\(\s*["'`]?$|(?<!classList\.\w{1,12}|createElement|addEventListener|scrollTo|[gs]etItem)[([][^()[\]:{}]{0,80}$|\b(?:id|target|selector|container|element)\s*:\s*["'`]?$/;
/** Whether a script puts something into the part with this id. `may`: it takes the part, and what for can't be told. */
function writes(code: string, id: string): 'yes' | 'may' | undefined {
    const named = new RegExp('["\'`#]' + literal(id) + '["\'`\\s]', 'g');
    let may = false;
    for (let n = 0, hit = named.exec(code); hit && n < 6; hit = named.exec(code), n++) {
        const before = code.slice(Math.max(0, hit.index - 160), hit.index), from = hit.index + hit[0].length, after = code.slice(from, from + 60);
        const called = '^["\'`]?\\s*\\)*';
        if (new RegExp(called + minds).test(after) || /observe\([^;)]*$/.test(before)) continue;
        if (new RegExp(called + fills).test(after) || within(before) || /\bel\s*:\s*["'`]?$/.test(before)) return 'yes';
        const held = /([\w$]{1,60})\s*[=:]\s*[^=:;\n]{0,80}$/.exec(before)?.[1]?.replaceAll('$', '\\$');
        if (held) {
            // Until the name is given to something else: short names are used again and again.
            const rest = code.slice(from, from + 20000), whole = '(?<![\\w$])' + held + '(?![\\w$])';
            const scope = rest.slice(0, new RegExp(whole + '\\s*=(?![=>])').exec(rest)?.index);
            const put = scope.search(new RegExp(whole + fills + '|' + makers + '(?:[^;()]|\\([^;()]{0,60}\\)){0,80}?' + whole + '(?![^()]{0,60}\\)\\s*\\{)', 'i')), mind = scope.search(new RegExp(whole + minds + '|observe\\(\\s*' + whole));
            if (put >= 0 && (mind < 0 || put < mind)) return 'yes';
            // Looked at first, and then handed to a function that may fill it.
            const handed = new RegExp('(?<!(?:observe|getComputedStyle|contains|removeChild|\\b(?:if|while|switch|for|to|from))\\s{0,9})\\(\\s*' + whole + '\\s*[,)]');
            if (put < 0 && mind >= 0 && !handed.test(scope)) continue;
        }
        // “#name” is a part of a rule of a stylesheet too: then it is not all of the text.
        may ||= taken.test(before) && (hit[0][0] !== '#' || /[([,:]\s*["'`]$/.test(before) && /["'`]$/.test(hit[0]) || /(?:querySelector|\$|jQuery)\(\s*["'`]$/.test(before));
    }
    return may ? 'may' : undefined;
}
/** The parts that wait for a script to fill them. Whether they take part in the page is for the measuring to say. */
export function slots(root: ParentNode, code: string): Slot[] {
    const found: Slot[] = [];
    const words = Array.from(root.querySelectorAll('*')).filter(el => !el.matches('script,style,noscript,title')).flatMap(el => Array.from(el.childNodes)).filter(node => node.nodeType === 3).reduce((sum, node) => sum + (node.textContent?.match(/\S+/g)?.length ?? 0), 0);
    for (const el of root.querySelectorAll('*')) {
        if (el.closest('template,svg,dialog,[role=dialog],[aria-live],[role=status],[role=alert]')) continue;
        if (el.localName.includes('-') ? !new RegExp('define\\(\\s*["\'`]' + literal(el.localName) + '["\'`]').test(code) : !el.id || !el.matches(boxes)) continue;
        if (tidy(el.textContent) || el.querySelector('img,svg,video,iframe,canvas,input,textarea,select')) continue;
        // An element of its own name in a line of words or a button is an icon. On a page of almost no words it is the page.
        const own = el.localName.includes('-');
        if (own && el.parentElement?.closest('a,button,p,span,label,h1,h2,h3,h4,h5,h6') || own && el.parentElement?.localName === 'li' && tidy(el.parentElement.textContent)) continue;
        const how = own ? words < 40 ? 'yes' : 'may' : writes(code, el.id);
        if (how) found.push({ el, name: el.id || el.localName, sure: how === 'yes' });
    }
    for (const slot of [...looked(root, code), ...counted(root, code), ...joined(root, code)]) if (!found.some(({ el }) => el === slot.el)) found.push(slot);
    return found.filter(slot => !found.some(other => other !== slot && (other.kind !== 'more' || slot.kind === 'more') && other.el.contains(slot.el))).slice(0, 40);
}

/** Where a part is no part of the page that a reader reads: a message, a field, a word of a button. */
const apartFrom = 'template,svg,dialog,[role=dialog],[aria-live],[role=status],[role=alert],form,label,a,button';
const media = 'img,svg,video,iframe,canvas,input,textarea,select';
const hollow = (el: Element) => !tidy(el.textContent) && !el.querySelector(media) && !el.matches(media);
/** The name of a variable, and not a part of another name. */
const whole = (name: string) => '(?<![\\w$.])' + name.replaceAll('$', '\\$') + '(?![\\w$])';
/** Whether this place in a script waits for a press or a key: what it writes then is not on the page that someone opens. */
function pressed(code: string, at: number, deep = 0): boolean {
    const waits = /(?:addEventListener\(\s*["'`](?!DOMContentLoaded|load|readystatechange|pageshow)[\w:-]{1,40}["'`]\s*,|\.on(?!load|readystatechange)[a-z]{3,20}\s*=|\.(?:on\(\s*["'`][\w: .-]{1,60}["'`]\s*,|click\(|submit\(|change\())\s*(?:async\s*)?(?:function\b[^{};]{0,80}|\(?[^(){};]{0,60}\)?\s*=>[^{};]{0,300}|)$/;
    if (waits.test(code.slice(Math.max(0, at - 400), at))) return true;
    for (let i = at - 1, open = 0, end = Math.max(0, at - 20000); i >= end; i--) {
        if (code[i] === '}') open++;
        else if (code[i] === '{' && --open < 0) {
            open = 0;
            const head = code.slice(Math.max(0, i - 200), i);
            if (waits.test(head)) return true;
            // A function with a name, that only a press calls: `form.addEventListener('submit', send)`.
            const own = /(?:function\s+([\w$]{1,40})\s*\([^(){}]{0,100}\)|(?<![\w$.])([\w$]{1,40})\s*=\s*(?:async\s*)?(?:function\s*)?\(?[^(){}=]{0,100}\)?\s*(?:=>)?)\s*$/.exec(head), called = own && (own[1] ?? own[2]);
            if (!called || deep > 1) continue;
            const uses: number[] = [];
            for (const use of code.matchAll(new RegExp(whole(called), 'g'))) if (use.index < i - 200 || use.index > i) { uses.push(use.index); if (uses.length > 8) break; }
            if (uses.length && uses.length < 9 && uses.every(use => pressed(code, use, deep + 1))) return true;
        }
    }
    return false;
}
/** Only empty buttons and the like, as the dots under a slider: nothing to read is written. */
const marks = (text: string) => /createElement\(\s*["'`](?:button|i|b|span)["'`]|<(button|i|b|span)\b[^<>]{0,300}>\s*<\/\1>/.test(text) && !/\.\s*(?:textContent|innerText|innerHTML|append|insertAdjacent)|createElement\(\s*["'`](?!button|i["'`]|b["'`]|span)|<(?!\/?(?:button|i|b|span)\b)[a-z]|<(?:button|i|b|span)\b[^<>]{0,300}>\s*[^\s<]/.test(text);
/** What is written is the year or the time, or nothing: `x.textContent = new Date().getFullYear()`, `x.innerHTML = ''`. */
function slight(code: string, from: number): boolean {
    const value = code.slice(from, from + 160).split(/;|\n/)[0].trim();
    if (/\bDate\b|year/i.test(value) || /^(?:""|''|``)\s*(?:$|[,)}])/.test(value)) return true;
    const name = /^([\w$]{1,40})\s*(?:$|[,)}])/.exec(value)?.[1];
    if (marks(code[from - 1] === '(' ? inside(code, from) : code.slice(from, from + 400).split(';')[0])) return true;
    if (!name) return false;
    const made = new RegExp(whole(name) + '\\s*=(?![=>])\\s*([^;\\n]{0,120})').exec(code.slice(Math.max(0, from - 3000), from))?.[1] ?? '';
    return /\bDate\b/.test(made) || marks(made) && !new RegExp(whole(name) + '\\s*\\.\\s*(?:textContent|innerText|innerHTML|append|insertAdjacent|replaceChildren)').test(code.slice(Math.max(0, from - 3000), from))
        || new RegExp(whole(name) + '\\s*=\\s*[^;\\n]{0,60}\\bDate\\b').test(code);
}
/** Up to the bracket that closes what is open here. */
function inside(code: string, from: number): string {
    let open = 1, i = from;
    for (const end = Math.min(code.length, from + 6000); i < end && open; i++) if (code[i] === '(') open++; else if (code[i] === ')') open--;
    return code.slice(from, i);
}
/** Whether something is written into what has this name, or it is given to a function that may do so. */
function used(code: string, from: number, until: number, name: string, deep = 0): 'yes' | 'may' | undefined {
    const again = new RegExp(whole(name) + '\\s*=(?![=>])').exec(code.slice(from, until));
    const text = code.slice(from, again ? from + again.index : until);
    let n = 0;
    for (const hit of text.matchAll(new RegExp(whole(name) + '(?:\\[\\w{1,20}\\])?' + puts, 'g'))) {
        if (++n > 20) break;
        const at = from + hit.index;
        if (!slight(code, at + hit[0].length) && !pressed(code, at)) return 'yes';
    }
    if (deep < 2) for (const hit of text.matchAll(new RegExp(whole(name) + each, 'g'))) {
        if (++n > 20) break;
        const at = from + hit.index + hit[0].length, body = inside(code, at);
        for (const one of [hit[1], hit[2]]) { const how = one && used(code, at, at + body.length, one, deep + 1); if (how) return how; }
    }
    if (n) return;
    const handed = new RegExp('([\\w$.]{1,60})\\(\\s*' + whole(name) + '\\s*[,)]', 'g');
    for (const hit of text.matchAll(handed)) if (++n < 20 && !still.test(hit[1]) && !pressed(code, from + hit.index)) return 'may';
}
const each = '\\s*\\??\\.\\s*(?:forEach|each|map)\\(\\s*(?:async\\s*)?(?:function\\b[^(]{0,40})?\\(?\\s*([\\w$]{1,40})(?:\\s*,\\s*([\\w$]{1,40}))?(?:[^(){}=>]{0,80}\\)(?=\\s*(?:=>|\\{)))?';
/** Functions that watch, move or measure what they are given. */
const still = /(?:^|\.)(?:observe|unobserve|getComputedStyle|contains|removeChild|remove|if|while|switch|for|return|to|from|fromTo|set|timeline|animate|animation|log|push|add|has|delete|indexOf|includes|isArray|toArray|matches|closest|scrollTo|Array|Boolean|Number|String|Splide|Swiper|Flickity|create|refresh|splitText|SplitText|catch|then|resolve|get)$/i;
/** The dots under a slider and the like: they say where one is, and nothing more. */
const dots = /(?<![a-z])(?:dots?|pagination|pager|bullets?|indicators?|progress|cursor|marker)(?![a-z])/i;
/** Parts that a script finds by their class, an attribute or their place, and fills. */
function looked(root: ParentNode, code: string): Slot[] {
    const found: Slot[] = [];
    let known = 0;
    // `<div data-include="header.html">`: the file says itself what belongs there.
    for (const el of root.querySelectorAll(boxes)) if (found.length < 40 && hollow(el) && Array.from(el.attributes).some(({ name, value }) => /^(?:data-)?(?:\w+-)?(?:include|partial|component|hx-get|load)(?:-\w+)?$|^hx-get$/.test(name) && /^[^\s<>]{1,200}\.html?(?:[?#]|$)/.test(value))) found.push({ el, name: name(el), sure: true });
    for (const hit of code.matchAll(/([\w$]{1,40})\(\s*(["'`])([^\n]{1,120}?)\2/g)) {
        if (known > 200 || found.length > 40) break;
        const [all, call, , text] = hit, selector = (call === 'getElementsByClassName' ? '.' + text.trim().replace(/\s+/g, '.') : text).replace(/^(?:html|body)\s+(?:>\s*)?/, '');
        // A part with a name of its own is looked up above.
        if (/^#[\w-]+$/.test(selector) || !/^[.#[\w]/.test(selector) || (!/^(?:querySelector|querySelectorAll|getElementsByClassName|jQuery|\$+)$/.test(call) && !/^[.[]/.test(selector)) || still.test(call)) continue;
        let some: Element[];
        try { some = Array.from(root.querySelectorAll(selector)).slice(0, 200).filter(el => hollow(el) && !el.closest(apartFrom) && !dots.test(el.className + ' ' + el.id)); } catch { continue; }
        if (!some.length) continue;
        known++;
        const at = hit.index, from = at + all.length, before = code.slice(Math.max(0, at - 160), at), after = code.slice(from, from + 200), closed = '^\\s*[)\\]]*';
        let how: 'yes' | 'may' | undefined;
        const put = new RegExp(closed + puts).exec(after), one = new RegExp(closed + each).exec(after);
        const held = /\b([\w$]{1,40})\s+of\s+[\w$.]{0,60}$/.exec(before)?.[1] ?? /([\w$]{1,60})\s*[=:]\s*[^=:;\n]{0,60}$/.exec(before)?.[1];
        if (put) how = slight(code, from + put[0].length) || pressed(code, at) ? undefined : 'yes';
        else if (one) {
            const start = from + one[0].length, end = start + inside(code, start).length;
            how = [one[1], one[2]].map(name => name && used(code, start, end, name, 1)).find(Boolean) || undefined;
            if (!how && /\$\(\s*this\s*\)\s*\.\s*(?:html|text|load|append)\(\s*[^)\s]/.test(code.slice(start, end))) how = 'yes';
        } else if (held && !new RegExp(closed + minds).test(after)) how = used(code, from, Math.min(code.length, from + 20000), held);
        else if (new RegExp('^' + makers.slice(0, -2), 'i').test(call) && !pressed(code, at)) how = 'yes';
        if (how) for (const el of some) found.push({ el, name: name(el), sure: how === 'yes', soft: true, ...(el.matches(boxes) ? {} : { kind: 'few' }) });
    }
    // `$('.' + group).append(`: the script puts the name together. It can be any part whose name is a word of the script.
    const pieced = new RegExp('\\(\\s*(?:(["\'])[.#]\\1\\s*\\+|`[.#]\\$\\{)[^;\\n]{1,60}?' + puts, 'g');
    if (Array.from(code.matchAll(pieced)).slice(0, 20).some(hit => !pressed(code, hit.index))) for (const el of root.querySelectorAll(boxes))
        if (found.length < 40 && hollow(el) && !el.closest(apartFrom) && [el.id, ...el.classList].some(word => word.length > 2 && new RegExp('(?<![\\w$.-])' + literal(word) + '(?![\\w$-])').test(code))) found.push({ el, name: name(el), sure: false });
    return found;
}
const name = (el: Element) => el.id || Array.from(el.attributes).find(({ name, value }) => name.startsWith('data-') && /^[\w./-]{2,60}$/.test(value))?.value || Array.from(el.classList).filter(name => !/_x[0-9a-f]{2}_/.test(name)).pop() || el.localName;
/** Numbers that a script counts up to: the file has nothing there, or 0, and the number in an attribute. */
function counted(root: ParentNode, code: string): Slot[] {
    if (!/(?:textContent|innerText|innerHTML)\s*=(?!=)|\.(?:text|html)\(\s*[^)\s]|countup/i.test(code)) return [];
    // The number of the attribute goes into the text, soon after it was read. A bar that grows to it has no words.
    const known = new Map<string, boolean>();
    const told = (name: string) => {
        if (!known.has(name)) known.set(name, known.size < 40 && Array.from(code.matchAll(new RegExp('(?<![\\w-])' + name + '(?![\\w-])|(?:dataset\\s*\\.\\s*|data\\(\\s*["\'])' + name.slice(5).replace(/-(\w)/g, '-?$1') + '(?!\\w)', 'gi'))).slice(0, 12).some(({ index }) => {
            const start = Math.max(0, index - 200), near = code.slice(start, index + 1500);
            return Array.from(near.matchAll(/(?:textContent|innerText|innerHTML)\s*=(?!=)\s*|\.(?:text|html)\(\s*(?!\))|countup/gi)).some(put => !slight(code, start + put.index + put[0].length) && !pressed(code, start + put.index));
        }));
        return known.get(name)!;
    };
    return Array.from(root.querySelectorAll('*')).filter(el => !el.childElementCount && !dots.test(el.className + ' ' + el.id) && /^\D{0,3}(?:0(?:[.,]0+)?)?\D{0,3}$/.test(tidy(el.textContent)) && !/\p{L}{2}/u.test(el.textContent ?? '') && !el.closest(apartFrom) && !el.matches(media)
        && Array.from(el.attributes).some(({ name, value }) => /^data-[a-z-]{2,30}$/.test(name) && /^\s*[\d.,]{1,15}\s*\D{0,3}$/.test(value) && /[1-9]/.test(value)
            && !/index|delay|speed|duration|order|step|id$|aos|width|height|slide|depth|parallax|offset|scale|opacity|rotate|page|tab/.test(name) && told(name)))
        .map(el => ({ el, name: name(el), sure: true, kind: 'few' as const }));
}
/** What a script puts beside or into a part that has something in it already: more cards, or a whole section. */
function joined(root: ParentNode, code: string): Slot[] {
    const found: Slot[] = [];
    const find = (selector: string) => { try { return root.querySelector(selector.replace(/^(?:html|body)\s+(?:>\s*)?/, '')); } catch { return null; } };
    // Looked through once for each name: a script can be two million letters long.
    const origins = new Map<string, RegExpExecArray | null>();
    const origin = (held: string) => {
        if (!origins.has(held)) origins.set(held, origins.size > 60 ? null : new RegExp(whole(held) + '\\s*=\\s*[^;=\\n]{0,40}?([\\w$]{1,40})\\(\\s*(["\'`])([^\\n]{1,120}?)\\2\\s*\\)\\s*(?:[;,\\n]|$)').exec(code));
        return origins.get(held);
    };
    let n = 0;
    for (const hit of code.matchAll(/(?:([\w$]{1,60})|\(\s*(["'`])([^\n]{1,120}?)\2\s*\))\s*\??\.\s*(insertAdjacentHTML|append|appendChild|prepend|after|before)\(\s*/g)) {
        if (++n > 400 || found.length > 20) break;
        const [all, held, , text, how] = hit, at = hit.index, put = code.slice(at + all.length, at + all.length + 500);
        const known = held ? origin(held) : [, /([\w$]{1,40})$/.exec(code.slice(Math.max(0, at - 40), at))?.[1], , text];
        if (!known?.[1] || !known[3] || !/^(?:querySelector|getElementById|jQuery|\$|[a-z]{1,3})$/.test(known[1])) continue;
        const el = find((known[1] === 'getElementById' ? '#' : '') + known[3]);
        if (!el || hollow(el) || !el.matches(boxes) || el.closest('template,svg,dialog,[role=dialog],[aria-live],[role=status],[role=alert],form') || pressed(code, at)) continue;
        // A copy for a strip that never ends, a drawing, a spark under the pointer or a window that opens: nothing to read.
        if (/cloneNode|modal|popup|pop-up|dialog|overlay|drawer|toast|backdrop|cursor|ripple|loader|spinner|tooltip|progress|particle|cookie/i.test(put.split(';')[0])) continue;
        const word = /^([\w$]{1,40})\s*[,)]/.exec(put)?.[1], made = word && new RegExp(whole(word) + '\\s*=\\s*([^;\\n]{1,120})').exec(code)?.[1];
        if (made && /cloneNode|createElement\w*\(\s*[^)]{0,60}["'`](?:span|i|b|em|canvas|style|script|link|svg|path|source|option)["'`]/.test(made)) continue;
        if (how === 'insertAdjacentHTML' && /^["'`]\w+["'`]\s*,\s*["'`]/.test(put) && !/<(?:section|article|header|footer|main|h[1-6]|p|ul|ol|li|img|table|tr|figure|div|a)[\s>]/i.test(put)) continue;
        found.push({ el, name: name(el), sure: false, kind: 'more' });
    }
    return found;
}
/** A whole header or footer that the file doesn't have, and a script writes. */
export function written(root: ParentNode, code: string): string[] {
    // Into the page itself. In the window that a script opens there can be a header as well.
    if (!/document\.body\s*\.\s*(?:insertAdjacent|innerHTML|append|prepend|insertBefore|replaceChildren)|document\.write/.test(code)) return [];
    // The head of a section or a card is not the head of the page: that one stands near the top of the tree.
    const near = (el: Element) => !el.matches('h1,h2,h3,h4,h5,h6') && !el.parentElement?.closest('section,article,li') && !el.parentElement?.parentElement?.parentElement?.closest('body *');
    const role = { header: 'banner', main: 'main', footer: 'contentinfo' };
    return (['header', 'main', 'footer'] as const).filter(tag => !root.querySelector(tag + ',[role=' + role[tag] + ']')
        && !Array.from(root.querySelectorAll('[class~="' + tag + '" i],[class*="' + tag + '-" i],[class*="-' + tag + '" i],[id*="' + tag + '" i]')).some(near)
        // What is written begins with it, or with a box around it. One in a window that opens is not of the page.
        && new RegExp('["\'`]\\s*(?:<div(?![^>]{0,200}(?:modal|popup|pop-up|dialog|overlay|drawer|toast))[^>]{0,200}>\\s*){0,3}<' + tag + '[\\s>]', 'i').test(code));
}

/** What scripts add to the page, in words. The parts that take no place of their own in it, like the box of a message, don't count. */
export function filled(empty: Slot[], added: string[], names: string[], looks: (el: Element) => Looks | undefined, bare: Set<Element> | undefined): Unread | undefined {
    // One of its own name is never measured: the box around it is.
    const waiting = empty.map(slot => ({ ...slot, at: slot.el.localName.includes('-') ? slot.el.parentElement : slot.el })).filter(({ at, kind }) => !at || (bare?.has(at) || looks(at)?.some(look => look && !look.loose && look.width > 200) || kind === 'few' && [at, at.parentElement!].some(own => looks(own)?.some(Boolean))) && !loose(at, looks));
    if (!waiting.length && !added.length) return;
    const where = (el: Element) => tidy(el.closest('section,article')?.querySelector('h1,h2,h3')?.textContent).slice(0, 48);
    const parts = (kind?: Slot['kind']) => { const some = waiting.filter(slot => slot.kind === kind); return { n: some.length, at: some.length ? listed(some.map(({ el, name }) => where(el) ? t('in “:part”', { part: where(el) }) : kind ? t('in “:part”', { part: name }) : '“' + name + '”')) : '' }; };
    const [gaps, few, more] = [parts(), parts('few'), parts('more')];
    const own = names.filter(name => !remote.test(name)).map(name => '“' + name.split('?')[0].slice(0, 60) + '”');
    // What only shows after a press, or lies over a picture as the pins of a map do, is a loss, but not the page.
    const small = !added.length && waiting.every(({ el, sure, kind, soft }) => !sure || kind || soft || el.closest('[hidden]') || Array.from(el.parentElement?.children ?? []).some(near => near !== el && near.matches('canvas,img,picture,video')));
    const script = own.length ? t('A script (:files)', { files: listed(own) }) : t('A script'), written = [
        ...(added.length ? [t('the :parts of this page', { parts: listed(added) })] : []),
        ...(gaps.n ? [gaps.n === 1 ? t('one part that is empty in the file: :where', { where: gaps.at }) : t(':count parts that are empty in the file: :where', { count: gaps.n, where: gaps.at })] : []),
        ...(few.n ? [few.n === 1 ? t('a number or a word :where', { where: few.at }) : t(':count numbers or words :where', { count: few.n, where: few.at })] : []),
        ...(more.n ? [t('something more :where', { where: more.at })] : []),
    ].join(t(', and '));
    return { far: !small, why: (added.length || waiting.some(({ sure }) => sure) ? t(':script writes :parts.', { script, parts: written }) : t(':script may write :parts.', { script, parts: written }))
        + ' ' + t('Scripts don’t run here, so that is missing, and not counted. Open the page in a browser, save it as a complete page, and import that as index.html.') };
}
function loose(el: Element, looks: (el: Element) => Looks | undefined): boolean {
    for (let at: Element | null = el; at; at = at.parentElement) {
        const own = looks(at)?.filter(look => !!look);
        if (own?.length && own.every(look => look.loose || look.faint)) return true;
    }
    return false;
}
