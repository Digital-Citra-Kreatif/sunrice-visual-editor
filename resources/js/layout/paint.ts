import type { CSSProperties } from 'react';
import type { Inline, Paint, PaintScope, Section } from './model';

// Recovery may come from session storage. Keep both property names and
// constructors closed, even for a draft the server hasn't checked yet.
const properties = new Set(('justify-self grid-column grid-row grid-template-rows z-index opacity white-space align-self text-wrap overflow-wrap background-image display flex-direction flex-wrap justify-content align-items object-fit object-position text-align font-style text-decoration text-transform box-sizing font-family background-color color border-color font-weight line-height letter-spacing grid-template-columns border border-top border-bottom border-left border-right box-shadow width height min-width max-width min-height max-height font-size margin margin-top margin-bottom margin-left margin-right padding padding-left padding-right padding-top padding-bottom gap row-gap column-gap border-radius').split(' '));
const fonts = ['georgia,serif','system-ui,sans-serif','arial,sans-serif','serif','sans-serif','monospace','system-ui','georgia','arial','georgia,times,serif','system-ui,arial,sans-serif','ui-sans-serif,system-ui,sans-serif','helvetica,arial,sans-serif'];

export function cssValue(parts: (string | number)[]) {
    if (!Array.isArray(parts) || parts.length > (parts[0] === 'rows' ? 25 : parts[0] === 'spans' ? 13 : 6) || parts.some(x => typeof x === 'number'
        ? !Number.isFinite(x) || x < -100 || x > (parts[0] === 'rows' ? 20000 : 1920) : typeof x !== 'string' || !/^[a-z0-9%-]{1,24}$/.test(x))) return;
    const [kind,a,b,c,d] = parts;
    switch (kind) {
        case 'choice': case 'number': return String(a);
        case 'font': return fonts[Number(a)];
        case 'hex': return '#' + a;
        case 'edge': return a+'px '+b+' #'+c;
        case 'focus': return parts.length === 3 && [a,b].every(v=>typeof v==='number' && Number.isInteger(v) && v>=0 && v<=100) ? a+'% '+b+'%' : undefined;
        case 'shadow': return a+'px '+b+'px '+c+'px #'+d;
        case 'gradient': {
            const hex = /^(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/;
            if (parts.length === 4 && typeof a === 'number' && Number.isInteger(a) && a >= 0 && a <= 360
                && typeof b === 'string' && hex.test(b) && typeof c === 'string' && hex.test(c)) {
                return 'linear-gradient('+a+'deg,#'+b+',#'+c+')';
            }
            return;
        }
        // Several colours, each at its place (FragmentStyle::format).
        case 'blend': return parts.slice(2).every(stop => /^(?:[0-9a-f]{6}|[0-9a-f]{8})-\d{1,3}$/.test(String(stop)))
            ? 'linear-gradient(' + a + 'deg,' + parts.slice(2).map(stop => '#' + String(stop).replace('-', ' ') + '%').join(',') + ')' : undefined;
        case 'lines': return a + ' / ' + b;
        case 'rows': return parts.slice(1).map(row => typeof row === 'number' ? 'minmax(' + row + 'px,auto)' : row.endsWith('fr') ? 'minmax(' + row.replace('-', 'px,') + ')' : row).join(' ');
        case 'spans': return parts.slice(1).map(track => String(track).endsWith('fr') ? 'minmax(0,' + track + ')' : track).join(' ');
        case 'vw': return String(a)+'cqw';
        case 'fluid': return 'clamp('+a+'px,'+b+'cqw,'+c+'px)';
        case 'fit': return 'repeat(auto-fit,minmax(min(100%,'+a+'px),1fr))';
        case 'tracks': {
            const weights = parts.slice(1);
            if (weights.length < 2 || weights.some(w => typeof w !== 'number' || !Number.isInteger(w) || w < 10 || w > 1200)) return;
            return weights.map(w => 'minmax(0,' + Number(w)/100 + 'fr)').join(' ');
        }
        case 'columns': return 'repeat('+a+',minmax(0,1fr))';
        case 'px': return parts.slice(1).map(x=>x==='auto'?'auto':x+'px').join(' ');
        case 'ch': case 'vh': case 'em': case '%': return String(a)+kind;
    }
}

export function deviceAt(width: number, widths: Inline['widths']): PaintScope {
    return width <= widths.phone! ? 'phone' : width <= widths.tablet! ? 'tablet' : 'desktop';
}

export function editPaint(node: Section, scope: PaintScope, key?: string, parts?: Paint[string]): Section['edits'] {
    const edits = { ...node.edits };
    const group = { ...edits[scope] };
    if (key) {
        delete group[key];
        if (parts) group[key] = parts;
    }
    if (key && Object.keys(group).length) edits[scope] = group;
    else delete edits[scope];
    return Object.keys(edits).length ? edits : undefined;
}

// Preserve declaration order across layers, including repeated shorthands.
export function activePaint(node: Section, width = 390, scope?: PaintScope): Paint {
    const map: Paint = Object.create(null);
    const layers = (node.cascade ?? []).filter(([min,max]) => width >= min && (max === null || width <= max)).map(rule => rule[2]);
    layers.push(node.paint ?? {}, node.edits?.all ?? {});
    if (scope && scope !== 'all') layers.push(node.edits?.[scope] ?? {});
    for (const layer of layers) {
        for (const [name, parts] of Object.entries(layer)) {
            delete map[name];
            map[name] = parts;
        }
    }
    return map;
}

export const sides = ['top', 'right', 'bottom', 'left'];

// Inspect individual edges. Editing a shorthand directly can silently replace
// a later padding-left or row-gap from a more specific rule.
export function expandSpacing(paint: Paint) {
    const values: Paint = Object.create(null);
    for (const [key, token] of Object.entries(paint)) {
        if (!Array.isArray(token)) continue;
        if (!['margin','padding','gap'].includes(key)) {
            values[key] = token;
            continue;
        }
        const [kind, top, right = top, bottom = top, left = right] = token;
        const names = key === 'gap' ? ['row-gap','column-gap'] : sides.map(side => key+'-'+side);
        names.forEach((name, i) => {
            values[name] = kind === 'px' ? ['px', [top,right,bottom,left][i]] : token;
        });
    }
    return values;
}

// React only updates changed properties. Expand overlapping shorthands in
// source order so a changed shorthand cannot erase an unchanged longhand.
export function paint(node: Section, width?: number, scope?: PaintScope): CSSProperties {
    const style: Record<string, string | undefined> = {};
    const borderSides = ['Top', 'Right', 'Bottom', 'Left'];
    for (const [key, parts] of Object.entries(expandSpacing(activePaint(node, width, scope)))) {
        if (!properties.has(key)) continue;
        const name = key.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        const css = cssValue(parts);
        if (name === 'objectPosition' && parts?.[0] !== 'focus') continue;
        if (name === 'backgroundImage' && css !== 'none' && !['gradient', 'blend'].includes(String(parts?.[0]))) continue;
        if (css && name === 'borderColor') {
            for (const side of borderSides) style['border' + side + 'Color'] = css;
        } else if (css && parts[0] === 'edge') {
            const [width, line, color] = css.split(' ');
            for (const side of name === 'border' ? borderSides : [name.slice(6)]) {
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

export function fluidWidth(value: number) {
    return Math.max(10, Math.min(100, Math.round(value)));
}
