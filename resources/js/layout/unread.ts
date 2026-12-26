// What the file gets from elsewhere, and is not to be seen in its own HTML and CSS: a stylesheet of another
// site, or what a script writes. Nothing is fetched and no script runs; their text is only looked through.

import type { Looks } from './measure';

/** Why the picture of the file isn't the page visitors know. `far`: it can’t be judged by that picture. */
export type Unread = { far: boolean; why: string };
/** A part that stands empty in the file, and that a script names. */
export type Slot = { el: Element; name: string };

/** Sites that only send fonts. Without them the letters differ, and nothing else. */
export const fontHosts = /^(?:https?:)?\/\/(?:fonts\.googleapis\.com|fonts\.bunny\.net|use\.typekit\.net|api\.fontshare\.com|rsms\.me)\//i;
/** Stylesheets that draw icons, or move what is there already. */
const extras = /^(?:https?:)?\/\/(?:[\w-]+\.)?fontawesome\.com\/|^(?:https?:)?\/\/[^/?#]+\/[^?#]*(?:\bicons?\b|icons?[._/-]|awesome|symbols|\baos\b|\banimate\b|\bcursor\b)/i;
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
const puts = '\\s*\\??\\.\\s*(?:innerHTML|outerHTML|textContent|innerText|append|prepend|insertBefore|insertAdjacent|replaceChildren|replaceWith|html\\()';
const makers = '(?:render|mount|fill|draw|build|insert|populate|hydrate|createRoot|createApp)\\w*\\(';
/** Whether a script puts something into the part with this id. One that only watches, moves or dresses it doesn't. */
function writes(code: string, id: string): boolean {
    const named = new RegExp('["\'`#]' + literal(id) + '["\'`\\s]', 'g');
    for (let n = 0, hit = named.exec(code); hit && n < 6; hit = named.exec(code), n++) {
        const before = code.slice(Math.max(0, hit.index - 160), hit.index), after = code.slice(hit.index + hit[0].length, hit.index + hit[0].length + 60);
        if (new RegExp('^["\'`]?\\s*\\)*' + puts).test(after) || new RegExp(makers + '[^;]*$', 'i').test(before)) return true;
        const held = /([\w$]{1,60})\s*=\s*[^=;\n]{0,80}$/.exec(before)?.[1];
        if (held && (new RegExp('(?:^|[^\\w$])' + held.replaceAll('$', '\\$') + puts).test(code) || new RegExp(makers + '[^;)]{0,80}(?<![\\w$])' + held.replaceAll('$', '\\$') + '(?![\\w$])', 'i').test(code))) return true;
    }
    return false;
}
/** The parts that wait for a script to fill them. Whether they take part in the page is for the measuring to say. */
export function slots(root: ParentNode, code: string): Slot[] {
    const found: Slot[] = [];
    for (const el of root.querySelectorAll('*')) {
        if (el.closest('template,svg,dialog,[role=dialog],[aria-live],[role=status],[role=alert]')) continue;
        if (el.localName.includes('-') ? !new RegExp('define\\(\\s*["\'`]' + literal(el.localName) + '["\'`]').test(code) : !el.id || !el.matches(boxes)) continue;
        if (tidy(el.textContent) || el.querySelector('img,svg,video,iframe,canvas,input,textarea,select')) continue;
        if (!el.localName.includes('-') && !writes(code, el.id)) continue;
        found.push({ el, name: el.id || el.localName });
    }
    return found.filter(slot => !found.some(other => other !== slot && other.el.contains(slot.el))).slice(0, 40);
}
/** A whole header or footer that the file doesn't have, and a script writes. */
export function written(root: ParentNode, code: string): string[] {
    // Into the page itself. In the window that a script opens there can be a header as well.
    if (!/document\.body\s*\.\s*(?:insertAdjacent|innerHTML|append|prepend|insertBefore|replaceChildren)|document\.write/.test(code)) return [];
    return ['header', 'main', 'footer'].filter(tag => !root.querySelector(tag + ',[class~="' + tag + '" i],[class*="' + tag + '-" i],[class*="-' + tag + '" i],[id*="' + tag + '" i],[role=' + ({ header: 'banner', main: 'main', footer: 'contentinfo' })[tag] + ']') && new RegExp('<' + tag + '[\\s>]', 'i').test(code));
}

/** What scripts add to the page, in words. The parts that take no place of their own in it, like the box of a message, don't count. */
export function filled(empty: Slot[], added: string[], names: string[], looks: (el: Element) => Looks | undefined, bare: Set<Element> | undefined): Unread | undefined {
    const waiting = empty.filter(({ el }) => (bare?.has(el) || looks(el)?.some(look => look && !look.loose && look.width > 200)) && !loose(el, looks));
    if (!waiting.length && !added.length) return;
    const where = (el: Element) => tidy(el.closest('section,article')?.querySelector('h1,h2,h3')?.textContent).slice(0, 48);
    const parts = [...new Set(waiting.map(({ el, name }) => where(el) ? 'in “' + where(el) + '”' : '“' + name + '”'))];
    const own = names.filter(name => !remote.test(name)).map(name => '“' + name.split('?')[0].slice(0, 60) + '”');
    // What only shows after a press, or lies over a picture as the pins of a map do, is a loss, but not the page.
    const small = !added.length && waiting.every(({ el }) => el.closest('[hidden]') || Array.from(el.parentElement?.children ?? []).some(near => near !== el && near.matches('canvas,img,picture,video')));
    return { far: !small, why: 'A script' + (own.length ? ' (' + listed(own) + ')' : '') + ' writes ' + [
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
