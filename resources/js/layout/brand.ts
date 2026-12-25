// Reconstruct a small decorative mark beside a real text link. No SVG markup survives.
function color(raw: string | null, fallback: string) {
    const value = raw?.match(/^var\(--[\w-]{1,32},\s*(#[a-f\d]{3,6})\)$/i)?.[1] ?? raw ?? fallback;
    return /^(none|currentColor|#[a-fA-F0-9]{3}(?:[a-fA-F0-9]{3})?)$/.test(value) ? value : null;
}

function shape(el: Element) {
    const n = (key: string) => Number(el.getAttribute(key) ?? 0);
    switch (el.localName) {
        case 'path': return el.getAttribute('d')?.trim().replace(/\s+/g, ' ');
        case 'rect': {
            const w = n('width'), h = n('height');
            if (w <= 0 || h <= 0 || n('rx') || n('ry')) return;
            return `M${n('x')} ${n('y')}h${w}v${h}h${-w}Z`;
        }
        case 'ellipse':
        case 'circle': {
            const x = el.localName === 'circle' ? n('r') : n('rx');
            const y = el.localName === 'circle' ? x : n('ry');
            if (x <= 0 || y <= 0) return;
            return `M${n('cx') - x} ${n('cy')}a${x} ${y} 0 1 0 ${2*x} 0a${x} ${y} 0 1 0 ${-2*x} 0Z`;
        }
        case 'polygon':
        case 'polyline':
            return 'M' + (el.getAttribute('points') ?? '').trim().replace(/\s+/g, ' ') + (el.localName === 'polygon' ? 'Z' : '');
    }
}

// Keep only object-bounding-box gradients. Never carry over a source ID or URL.
function gradient(el: Element) {
    const radial = el.localName === 'radialGradient';
    if ((!radial && el.localName !== 'linearGradient') || el.hasAttribute('href') ||
        el.hasAttribute('gradientTransform') || el.hasAttribute('xlink:href') ||
        (el.getAttribute('gradientUnits') ?? 'objectBoundingBox') !== 'objectBoundingBox' ||
        el.childElementCount < 2 || el.childElementCount > 6) return;
    const percent = (raw: string) => {
        const n = raw.endsWith('%') ? Number(raw.slice(0,-1)) : Number(raw)*100;
        if (!Number.isFinite(n) || n < 0 || n > 100) throw Error();
        return String(Math.round(n * 10) / 10) + '%';
    };
    const coordinates = radial ? ['cx','cy','r'] : ['x1','y1','x2','y2'];
    const values = coordinates.map(key => percent(el.getAttribute(key) ?? (radial ? '50%' : key === 'x2' ? '100%' : '0%')));
    const stops = [];
    for (const stop of el.children) {
        const paint = color(stop.getAttribute('stop-color'), '#000');
        if (stop.localName !== 'stop' || !paint || paint === 'none' || stop.hasAttribute('style') || stop.hasAttribute('stop-opacity')) return;
        stops.push(percent(stop.getAttribute('offset') ?? '0') + ':' + paint);
    }
    return [radial ? 'radial' : 'linear', ...values, ...stops].join('|');
}

export function transform(raw: string) {
    if (raw.length > 256) throw Error();
    let result = '';
    while (raw.trim()) {
        const match = /^\s*(translate|scale|rotate|matrix)\(([^()]{1,90})\)\s*,?/.exec(raw);
        if (!match) throw Error();
        const args = match[2].trim().split(/[ ,]+/);
        const count = match[1] === 'matrix' ? [6] : match[1] === 'rotate' ? [1,3] : [1,2];
        if (!count.includes(args.length) || args.some(a => !/^-?(?:\d{1,4}(?:\.\d{1,5})?|\.\d{1,5})$/.test(a))) throw Error();
        result += match[1] + '(' + args.join(' ') + ')';
        if (result.length > 192) throw Error();
        raw = raw.slice(match[0].length);
    }
    return result;
}

export function emblem(svg: Element): string | undefined {
    const box = svg.getAttribute('viewBox')?.trim().replace(/[\s,]+/g, ' ') ?? '';
    if (!/^-?\d{1,4} -?\d{1,4} [1-9]\d{0,3} [1-9]\d{0,3}$/.test(box) ||
        !svg.childElementCount || svg.childElementCount > 32) return;
    const size = ['width', 'height'].map(k => Number(svg.getAttribute(k) ?? 32));
    if (size.some(n => !Number.isInteger(n) || n < 8 || n > 128)) return;
    const paths: (string|number)[][] = [];
    const paints = new Map<string,string>();
    let remaining = 48;
    function walk(parent: Element, depth: number, chain: string) {
        if (depth > 4) throw Error();
        const inherited = (child: Element, key: string) => {
            for (let node: Element | null = child; node; node = node.parentElement) {
                if (node.hasAttribute(key)) return node.getAttribute(key);
                if (node === svg) break;
            }
            return null;
        };
        for (const child of parent.children) {
            if (--remaining < 0) throw Error();
            if (['title','desc','defs'].includes(child.localName)) continue;
            const matrix = chain + transform(child.getAttribute('transform') ?? '');
            if (matrix.length > 192 || child.matches('[filter],[clip-path],[mask],[opacity],[style]')) throw Error();
            if (child.localName === 'g') {
                walk(child, depth + 1, matrix);
                continue;
            }
            const d = shape(child) ?? '';
            const raw = inherited(child,'fill');
            const ref = raw && /^url\(#([\w-]{1,48})\)$/.exec(raw);
            const fill = ref ? paints.get(ref[1]) : color(raw, '#000');
            const stroke = color(inherited(child,'stroke'), 'none');
            const weight = Math.round(Number(inherited(child,'stroke-width') ?? 1) * 10);
            if (child.childElementCount || paths.length >= 24 ||
                !/^[Mm][MmLlHhVvCcSsQqTtAaZz0-9., +\-]{1,2047}$/.test(d) || /\d{6}/.test(d) ||
                !fill || !stroke || (fill === 'none' && (stroke === 'none' || !weight)) ||
                !Number.isInteger(weight) || weight < 0 || weight > 160) throw Error();
            const rule = inherited(child,'fill-rule') === 'evenodd' ? 'evenodd' : 'nonzero';
            paths.push([d,fill,stroke,weight,...(matrix || rule === 'evenodd' ? [matrix,rule] : [])]);
        }
    }
    try {
        for (const defs of svg.children) if (defs.localName === 'defs') {
            if (defs.childElementCount > 8) return;
            for (const el of defs.children) {
                const value = gradient(el);
                if (!value || !el.id || paints.has(el.id) || paints.size >= 8) return;
                paints.set(el.id,value);
            }
        }
        walk(svg,0,transform(svg.getAttribute('transform') ?? ''));
    } catch { return; }
    const result = JSON.stringify([box, ...size, ...paths]);
    if (paths.length && result.length <= 4096) return result;
}

export function family(input: string) {
    const key = input.split(',')[0].trim().replace(/^["']|["']$/g, '').toLowerCase().replace(/ +/g, '-');
    if (/^[a-z][a-z0-9-]{0,47}$/.test(key) && !['system-ui', 'sans-serif', 'serif', 'monospace', 'inherit'].includes(key)) return key;
}

// Decorative leading icon only. Never bring across SVG markup, styles or events.
export function linkIcon(svg: Element) {
    if (svg.localName !== 'svg' || svg.getAttribute('aria-hidden') !== 'true' ||
        svg.hasAttribute('hidden') || svg.hasAttribute('inert') || svg.childElementCount > 4 ||
        svg.matches('[filter],[mask],[style],[clip-path]') ||
        !['width', 'height'].every(key => /^(?:[89]|[12]\d|3[0-2])$/.test(svg.getAttribute(key) ?? '')) ||
        !Array.from(svg.children).every(child => child.localName === 'path')) return;
    return emblem(svg);
}
