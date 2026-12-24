// Reconstruct a small decorative mark beside a real text link. No SVG markup survives.
function color(raw: string | null, fallback: string) {
    const value = raw?.match(/^var\(--[\w-]{1,32},\s*(#[a-f\d]{3,6})\)$/i)?.[1] ?? raw ?? fallback;
    return /^(none|currentColor|#[a-fA-F0-9]{3}(?:[a-fA-F0-9]{3})?)$/.test(value) ? value : null;
}

export function emblem(svg: Element): string | undefined {
    const box = svg.getAttribute('viewBox') ?? '';
    if (!/^-?\d{1,4} -?\d{1,4} [1-9]\d{0,3} [1-9]\d{0,3}$/.test(box) ||
        !svg.childElementCount || svg.childElementCount > 8) return;
    const size = ['width', 'height'].map(k => Number(svg.getAttribute(k) ?? 32));
    if (size.some(n => !Number.isInteger(n) || n < 8 || n > 128)) return;
    const paths = [];
    for (const child of svg.children) {
        const d = child.getAttribute('d')?.trim().replace(/\s+/g, ' ') ?? '';
        const inherited = (key: string) => child.getAttribute(key) ?? svg.getAttribute(key);
        const fill = color(inherited('fill'), '#000');
        const stroke = color(inherited('stroke'), 'none');
        const weight = Math.round(Number(inherited('stroke-width') ?? 1) * 10);
        if (child.localName !== 'path' || child.childElementCount || child.hasAttribute('transform') ||
            !/^[Mm][MmLlHhVvCcSsQqTtAaZz0-9., +\-]{1,2047}$/.test(d) || /\d{6}/.test(d) ||
            !fill || !stroke || (fill === 'none' && (stroke === 'none' || !weight)) || !Number.isInteger(weight) || weight < 0 || weight > 160) return;
        paths.push([d, fill, stroke, weight]);
    }
    const result = JSON.stringify([box, ...size, ...paths]);
    if (result.length <= 4096) return result;
}

export function family(input: string) {
    const key = input.split(',')[0].trim().replace(/^["']|["']$/g, '').toLowerCase().replace(/ +/g, '-');
    if (/^[a-z][a-z0-9-]{0,47}$/.test(key) && !['system-ui', 'sans-serif', 'serif', 'monospace', 'inherit'].includes(key)) return key;
}
