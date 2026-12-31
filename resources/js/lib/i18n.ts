type Values = Record<string, string | number>;

/**
 * The panel's words in the reader's language, with the names in it (:title) filled in. The English
 * is the key, its Indonesian is in lang/id.json. Only for what is shown: what is saved, sent or
 * written into a page or template never goes through here.
 */
export function t(text: string, values: Values = {}): string {
    if (typeof Sunrice !== 'undefined') return Sunrice.t(text, values);
    // Without the panel, in the tests: the English.
    return text.replace(/:([a-z]+)/gi, (all, name: string) => Object.hasOwn(values, name) ? String(values[name]) : all);
}

/** What the reader's language calls these, one after the other: "Tablet and Phone". */
export function listed(items: string[]): string {
    return items.length < 2 ? items.join('') : t(':first and :last', { first: items.slice(0, -1).join(', '), last: items.at(-1)! });
}

/** A sentence with an element in the place of a name: "Press :key" with `key` a <kbd>. Each element has its own `key`. */
export function woven<Part>(sentence: string, parts: Record<string, Part>): (string | Part)[] {
    return sentence.split(/(:[a-z]+)/i).map((piece) => (piece.startsWith(':') && Object.hasOwn(parts, piece.slice(1)) ? parts[piece.slice(1)] : piece));
}
