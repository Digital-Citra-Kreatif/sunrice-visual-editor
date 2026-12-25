// Compile a bounded subset from the inert CSSOM. Never evaluate project selectors.
export function tracks(raw: string) {
    if (raw.length > 160) return;
    const simple = raw.replace(/\s+/g, '').match(/^repeat\(([1-6]),(?:1fr|minmax\(0(?:px)?,1fr\))\)$/);
    if (simple) return 'repeat(' + simple[1] + ',1fr)';
    const tokens = raw.replace(/minmax\(0(?:px)?,\s*(\d+(?:\.\d{1,2})?fr)\)/g, '$1').split(' ');
    if (tokens.length > 4) return;
    if (tokens.every((t) => /^\d{1,2}(?:\.\d{1,2})?fr$/.test(t) && parseFloat(t) >= 0.1 && parseFloat(t) <= 12))
        return tokens.length === 1 ? '1fr' : tokens.join(' ');
    // Preserve ratios instead of imposing fixed widths on the canvas.
    if (tokens.length < 2 || !tokens.every((t) => /^[1-9]\d{1,3}px$/.test(t))) return;
    const sizes = tokens.map((t) => parseInt(t, 10));
    const largest = Math.max(...sizes);
    if (Math.min(...sizes) * 10 < largest) return;
    return sizes.map((v) => Number((v / largest).toFixed(2)) + 'fr').join(' ');
}

export function focusPoint(raw: string) {
    if (raw.length > 16) return;
    const values = raw.split(' ').map((v) => (v === '0px' ? '0%' : v));
    if (values.length === 2 && values.every((v) => /^(?:100|\d{1,2})%$/.test(v))) return values.join(' ');
}

const small = /^(?:\d|[1-9]\d)px$/;
const spacing = /^(?:0|[1-9]\d?|1\d\d)px$/;
type Hint = {
    tag?: string;
    item: boolean;
    list?: string;
    nth: number;
    direct: boolean;
    media: string;
    important: boolean;
    specificity: number;
    order: number;
    css: string;
    grid: string;
    section: string;
    image: string;
};

export class LayoutHints {
    private index = new Map<string, Hint[]>();
    private count = 0;
    private compiled = new Map<string, string>();
    readonly rules: string[] = [];

    inspect(name: string, style: CSSStyleDeclaration, media: string) {
        if (this.count >= 128 || name.length > 72) return;
        const match =
            /^([.#][a-zA-Z][\w-]{0,39})(?:( > | )(?:(?:(ul|ol) > )?(li)(?::nth-child\(([1-9])\))? > )?(img|dl|ul|ol|div|li|article))?$/.exec(
                name,
            );
        if (!match) return;
        const [, key, join, list, item, nth, tag] = match;
        if (item && tag !== 'img') return;
        let css = '',
            grid = '',
            section = '',
            image = '';
        const cols = style.gridTemplateColumns && tracks(style.gridTemplateColumns);
        if (tag === 'li' && /^[2-6][0-9]{2}px$/.test(style.height) && style.position === 'relative')
            css += 'min-height:' + style.height + ';';
        if (!style.display || style.display === 'grid') {
            if (style.display === 'grid') grid += 'display:grid;';
            if (cols) grid += 'grid-template-columns:' + cols + ';';
            if (small.test(style.columnGap)) grid += 'column-gap:' + style.columnGap + ';';
            if (small.test(style.rowGap)) grid += 'row-gap:' + style.rowGap + ';';
        }
        if (tag === 'ul' && join === ' > ' && small.test(style.marginTop) && small.test(style.marginBottom))
            css += 'margin-top:' + style.marginTop + ';margin-bottom:' + style.marginBottom + ';';
        if (tag === 'dl' && media && small.test(style.marginTop))
            css += 'padding-top:' + style.marginTop + ';padding-bottom:0px;';
        if (small.test(style.borderRadius)) css += 'border-radius:' + style.borderRadius + ';';
        // Browser-normalized single shadow. No spread, URL, custom properties or filter.
        const shadow = /^(rgba?\([\d., ]{5,28}\)) (-?\d{1,2}px) (-?\d{1,2}px) (\d{1,2}px)(?: 0px)?$/.exec(style.boxShadow);
        if (shadow && parseInt(shadow[4]) <= 32)
            css += 'box-shadow:' + shadow.slice(2).join(' ') + ' ' + shadow[1] + ';';
        const point = style.objectPosition && focusPoint(style.objectPosition);
        if (point) image = 'object-position:' + point + ';';
        if (style.objectFit === 'cover' || style.objectFit === 'contain')
            image += 'object-fit:' + style.objectFit + ';';
        // Only size list photos with an explicit crop, never a background layer.
        if (item && style.position !== 'absolute' && style.position !== 'fixed' &&
            ((/^[1-6]\d{2}px$/.test(style.height) && ['cover', 'contain'].includes(style.objectFit)) ||
                style.height === 'auto'))
            image += 'height:' + style.height + ';';
        const pad = style.padding.length > 100 ? [] : style.padding.split(' ');
        const top = style.paddingBlockStart || style.paddingTop || pad[0];
        const bottom = style.paddingBlockEnd || style.paddingBottom || pad[2] || pad[0];
        if (spacing.test(top)) section += 'padding-top:' + top + ';';
        if (spacing.test(bottom)) section += 'padding-bottom:' + bottom + ';';
        if (!css && !grid && !section && !image) return;
        const entries = this.index.get(key) ?? [];
        // Split only our generated declarations, never source CSS. Priority
        // changes the cascade order without leaking !important into the editor.
        const normal = { css: '', grid: '', section: '', image: '' };
        const priority = { ...normal };
        const parts = { css, grid, section, image };
        for (const part of ['css', 'grid', 'section', 'image'] as const) {
            for (const declaration of parts[part].split(';')) {
                if (!declaration) continue;
                const property = declaration.slice(0, declaration.indexOf(':'));
                let source = property;
                if (property === 'min-height') source = 'height';
                if (part === 'css' && tag === 'dl') source = 'margin-top';
                if (part === 'section' && property === 'padding-top' && style.paddingBlockStart)
                    source = 'padding-block-start';
                if (part === 'section' && property === 'padding-bottom' && style.paddingBlockEnd)
                    source = 'padding-block-end';
                const dest = style.getPropertyPriority?.(source) === 'important' ? priority : normal;
                dest[part] += declaration + ';';
            }
        }
        const groups = [normal, priority].filter((group) => Object.values(group).some(Boolean));
        if (this.count + groups.length > 128) return;
        for (const group of groups) {
            entries.push({
                tag,
                item: !!item,
                list,
                nth: Number(nth || 0),
                direct: join === ' > ',
                media,
                important: group === priority,
                specificity: (key.startsWith('#') ? 100 : 10) + (nth ? 10 : 0) + Number(!!tag) + Number(!!item) + Number(!!list),
                order: this.count++,
                ...group,
            });
        }
        this.index.set(key, entries);
    }

    // Reuse the read-only index, never the output of a previous conversion.
    forPage() {
        const page = new LayoutHints();
        page.index = this.index;
        page.count = this.count;
        return page;
    }

    apply(el: Element, next: HTMLElement) {
        if (!this.count || next.dataset.masthead) return;
        const matches: Hint[] = [];
        for (let node: Element | null = el, depth = 0; node && depth <= 3; node = node.parentElement, depth++) {
            const keys = [];
            for (let i = 0; i < Math.min(16, node.classList.length); i++) keys.push('.' + node.classList[i]);
            if (node.id) keys.push('#' + node.id);
            for (const key of keys)
                for (const h of this.index.get(key) ?? []) {
                    if (depth === 0) {
                        if (!h.tag) matches.push(h);
                        continue;
                    }
                    const distance = h.list ? 3 : h.item ? 2 : 1;
                    if (h.list && el.parentElement?.parentElement?.localName !== h.list) continue;
                    if (h.tag !== el.localName || depth < distance || (h.direct && depth !== distance))
                        continue;
                    if (h.item && el.parentElement?.localName !== 'li') continue;
                    if (h.nth && el.parentElement?.parentElement?.children[h.nth - 1] !== el.parentElement) continue;
                    matches.push(h);
                }
        }
        if (!matches.length) return;
        const grid =
            next.childElementCount >= 2 &&
            !next.dataset.cover &&
            ['div', 'section'].includes(next.localName) &&
            (!next.dataset.flow || next.dataset.flow === 'metrics') &&
            matches.some((h) => !h.media && h.grid.includes('display:grid;')) &&
            matches.some((h) => !h.media && h.grid.includes('grid-template-columns:'));
        const sections = next.localName === 'section' && !next.dataset.cover && !next.dataset.flow;
        const blocks = matches
            .sort((a, b) => Number(a.important) - Number(b.important) || a.specificity - b.specificity || a.order - b.order)
            .map((h) => [
                h.media,
                h.css + (grid ? h.grid : '') + (sections ? h.section : '') + (next.localName === 'img' ? h.image : ''),
            ])
            .filter(([, body]) => body);
        if (!blocks.length || blocks.length > 12) return;
        const key = JSON.stringify([grid, blocks]);
        let token = this.compiled.get(key);
        if (!token) {
            if (this.rules.length + blocks.length + 1 > 64) return;
            token = 'detail' + this.compiled.size;
            this.compiled.set(key, token);
            for (const [media, body] of blocks) {
                const rule = '.' + token + '{' + body + '}';
                this.rules.push(media ? '@media ' + media + '{' + rule + '}' : rule);
            }
            // The media condition already passed the width-only check in staticPage.
            if (grid && !matches.some((h) => h.grid.includes('grid-template-columns:') && h.media.startsWith('(max-width:')))
                this.rules.push('@media (max-width:600px){.' + token + '{grid-template-columns:1fr}}');
        }
        if (grid) next.classList.remove('split', 'items', 'grid');
        next.classList.add(token);
    }
}
