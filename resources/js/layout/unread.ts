// What the file gets from elsewhere, and is not to be seen in its own HTML and CSS: a stylesheet of another
// site, or what a script writes. Nothing is fetched and no script runs; their text is only looked through.

import type { Looks } from './measure';

/** Why the picture of the file isn't the page visitors know. `far`: it can’t be judged by that picture. */
export type Unread = { far: boolean; why: string };
/** A part that stands empty in the file, and that a script names. */
export type Slot = { el: Element; name: string; sure: boolean };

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
    return file.includes('.') ? '“' + file.slice(0, 60) + '” of ' + host.slice(0, 60) : '“' + (host + path).slice(0, 80) + '”';
}
const listed = (names: string[]) => { const all = [...new Set(names)]; return all.length > 3 ? all.slice(0, 2).join(', ') + ' and ' + (all.length - 2) + ' more' : all.length > 1 ? all.slice(0, -1).join(', ') + ' and ' + all.at(-1) : all[0]; };

export function elsewhere(sheets: string[]): Unread[] {
    const some = sheets.filter(sheet => extras.test(sheet)), most = sheets.filter(sheet => !extras.test(sheet));
    return [
        ...(most.length ? [{ far: true, why: 'Your file takes its look from ' + listed(most.map(naming)) + '. Nothing is fetched from other sites, so that look is missing. Save ' + (most.length > 1 ? 'those stylesheets' : 'that stylesheet') + ' in the folder, link to it in index.html, and choose the folder again.' }] : []),
        ...(some.length ? [{ far: false, why: 'Icons or movement come from ' + listed(some.map(naming)) + ', which is not fetched. Compare them with the real website.' }] : []),
    ];
}

/** Most classes of the page have no rule in the stylesheets of the file: something else gives them their look. */
export function classless(root: ParentNode, styles: string[]): boolean {
    const known = new Set(Array.from(styles.join('\n').matchAll(/\.([a-z_-][\w-]*)/gi), ([, name]) => name));
    // Those of icons don't count.
    const worn = new Set(Array.from(root.querySelectorAll('[class]')).filter(el => !el.closest('svg,template,i') && (el.childElementCount || el.textContent?.trim())).flatMap(el => Array.from(el.classList)));
    return worn.size >= 8 && Array.from(worn).filter(name => !known.has(name)).length > worn.size * 0.6;
}
export function dressedByScript(scripts: string[]): Unread {
    const from = scripts.filter(script => remote.test(script));
    return { far: true, why: 'Most of the look of your file is in none of its stylesheets. ' + (from.length ? 'It comes from a script, such as ' + naming(from.find(script => /css|tailwind|uno|twind/i.test(script)) ?? from[0]) + ', and scripts don’t run here' : 'It comes from a script or from a stylesheet that is not linked')
        + '. Save the finished stylesheet in the folder, link to it in index.html, and choose the folder again.' };
}

const boxes = 'div,ul,ol,main,section,article,aside,nav,header,footer,tbody,table';
const literal = (text: string) => text.replace(/[^\w-]/g, '\\$&');
const puts = '\\s*\\??\\.\\s*(?:(?:innerHTML|outerHTML|textContent|innerText)\\s*\\+?=(?!=)|(?:append|prepend|insertBefore|insertAdjacent|replaceChildren|replaceWith)\\w*\\s*\\(|html\\(\\s*(?!\\))|load\\()';
/** What only reads, watches, moves or dresses a part. */
const minds = '\\s*\\??\\.\\s*(?:style|classList|className|dataset|addEventListener|on\\w{1,20}\\s*[(=]|getBoundingClientRect|offset|client|scroll|setAttribute|removeAttribute|hidden|focus|animate|closest|getContext|child|matches|contains|(?:innerHTML|outerHTML|textContent|innerText)(?!\\s*\\+?=(?!=))|html\\(\\s*\\))';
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
        if (new RegExp(called + puts).test(after) || within(before) || /\bel\s*:\s*["'`]?$/.test(before)) return 'yes';
        const held = /([\w$]{1,60})\s*[=:]\s*[^=:;\n]{0,80}$/.exec(before)?.[1]?.replaceAll('$', '\\$');
        if (held) {
            // Until the name is given to something else: short names are used again and again.
            const rest = code.slice(from, from + 20000), whole = '(?<![\\w$])' + held + '(?![\\w$])';
            const scope = rest.slice(0, new RegExp(whole + '\\s*=(?![=>])').exec(rest)?.index);
            const put = scope.search(new RegExp(whole + puts + '|' + makers + '(?:[^;()]|\\([^;()]{0,60}\\)){0,80}?' + whole + '(?![^()]{0,60}\\)\\s*\\{)', 'i')), mind = scope.search(new RegExp(whole + minds + '|observe\\(\\s*' + whole));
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
    return found.filter(slot => !found.some(other => other !== slot && other.el.contains(slot.el))).slice(0, 40);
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
    const waiting = empty.map(slot => ({ ...slot, at: slot.el.localName.includes('-') ? slot.el.parentElement : slot.el })).filter(({ at }) => !at || (bare?.has(at) || looks(at)?.some(look => look && !look.loose && look.width > 200)) && !loose(at, looks));
    if (!waiting.length && !added.length) return;
    const where = (el: Element) => tidy(el.closest('section,article')?.querySelector('h1,h2,h3')?.textContent).slice(0, 48);
    const parts = [...new Set(waiting.map(({ el, name }) => where(el) ? 'in “' + where(el) + '”' : '“' + name + '”'))];
    const own = names.filter(name => !remote.test(name)).map(name => '“' + name.split('?')[0].slice(0, 60) + '”');
    // What only shows after a press, or lies over a picture as the pins of a map do, is a loss, but not the page.
    const small = !added.length && waiting.every(({ el, sure }) => !sure || el.closest('[hidden]') || Array.from(el.parentElement?.children ?? []).some(near => near !== el && near.matches('canvas,img,picture,video')));
    return { far: !small, why: 'A script' + (own.length ? ' (' + listed(own) + ')' : '') + (added.length || waiting.some(({ sure }) => sure) ? ' writes ' : ' may write ') + [
        ...(added.length ? ['the ' + listed(added) + ' of this page'] : []),
        ...(waiting.length ? [(waiting.length === 1 ? 'one part' : waiting.length + ' parts') + ' that ' + (waiting.length === 1 ? 'is' : 'are') + ' empty in the file: ' + listed(parts)] : []),
    ].join(', and ') + '. Scripts don’t run here, so that is missing, and not counted. Open the page in a browser, save it as a complete page, and import that as index.html.' };
}
function loose(el: Element, looks: (el: Element) => Looks | undefined): boolean {
    for (let at: Element | null = el; at; at = at.parentElement) {
        const own = looks(at)?.filter(look => !!look);
        if (own?.length && own.every(look => look.loose || look.faint)) return true;
    }
    return false;
}
