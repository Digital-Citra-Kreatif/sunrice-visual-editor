import type { CSSProperties } from 'react';
import type { Section } from './model';

// Recovery may come from session storage. Keep both property names and
// constructors closed, even for a draft the server hasn't checked yet.
const properties = new Set(('display flex-direction flex-wrap justify-content align-items object-fit text-align font-style text-decoration text-transform box-sizing font-family background-color color border-color font-weight line-height letter-spacing grid-template-columns border border-top border-bottom border-left border-right box-shadow width height min-width max-width min-height max-height font-size margin margin-top margin-bottom margin-left margin-right padding padding-left padding-right padding-top padding-bottom gap row-gap column-gap border-radius').split(' '));
const fonts = ['georgia,serif','system-ui,sans-serif','arial,sans-serif','serif','sans-serif','monospace','system-ui','georgia','arial'];

function value(parts: (string | number)[]) {
    if (!Array.isArray(parts) || parts.length > 5 || parts.some(x => typeof x === 'number'
        ? !Number.isFinite(x) || x < -100 || x > 1920 : typeof x !== 'string' || !/^[a-z0-9%-]{1,24}$/.test(x))) return;
    const [kind,a,b,c,d] = parts;
    switch (kind) {
        case 'choice': case 'number': return String(a);
        case 'font': return fonts[Number(a)];
        case 'hex': return '#' + a;
        case 'edge': return a+'px '+b+' #'+c;
        case 'shadow': return a+'px '+b+'px '+c+'px #'+d;
        case 'fluid': return 'clamp('+a+'px,'+b+'cqw,'+c+'px)';
        case 'fit': return 'repeat(auto-fit,minmax(min(100%,'+a+'px),1fr))';
        case 'columns': return 'repeat('+a+',minmax(0,1fr))';
        case 'px': return parts.slice(1).map(x=>x==='auto'?'auto':x+'px').join(' ');
        case 'ch': case 'vh': case 'em': case '%': return String(a)+kind;
    }
}

// Preserve declaration order across layers, including repeated shorthands.
export function activePaint(node: Section, width = 390) {
    const map: NonNullable<Section['paint']> = Object.create(null);
    for (const layer of [...(node.cascade ?? []).filter(([min,max]) => width >= min && (max === null || width <= max)).map(rule => rule[2]), node.paint ?? {}]) {
        for (const [name, parts] of Object.entries(layer)) {
            delete map[name];
            map[name] = parts;
        }
    }
    return map;
}

// React only updates changed properties. Expand overlapping shorthands in
// source order so a changed shorthand cannot erase an unchanged longhand.
export function paint(node: Section, width?: number): CSSProperties {
    const style: Record<string, string | undefined> = {};
    const sides = ['Top', 'Right', 'Bottom', 'Left'];
    for (const [key, parts] of Object.entries(activePaint(node, width))) {
        if (!properties.has(key)) continue;
        const name = key.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        const css = value(parts);
        if (css && (name === 'margin' || name === 'padding')) {
            const [top, right = top, bottom = top, left = right] = css.split(' ');
            const edges = [top, right, bottom, left];
            sides.forEach((side, i) => { style[name + side] = edges[i]; });
        } else if (css && name === 'gap') {
            const [row, column = row] = css.split(' ');
            style.rowGap = row;
            style.columnGap = column;
        } else if (css && name === 'borderColor') {
            for (const side of sides) style['border' + side + 'Color'] = css;
        } else if (css && parts[0] === 'edge') {
            const [width, line, color] = css.split(' ');
            for (const side of name === 'border' ? sides : [name.slice(6)]) {
                style['border' + side + 'Width'] = width;
                style['border' + side + 'Style'] = line;
                style['border' + side + 'Color'] = color;
            }
        } else {
            style[name] = css;
        }
    }
    return style;
}
