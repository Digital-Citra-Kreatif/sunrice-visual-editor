/** The panel's `Sunrice.t` for someone who reads English: the text itself, with the names in it filled in. */
export const t = (text, values = {}) => text.replace(/:([a-z]+)/gi, (all, name) => (Object.hasOwn(values, name) ? String(values[name]) : all));
