import { activePaint, cssValue, deviceAt } from './paint.ts';
import type { Inline, Paint, Section } from './model';

// Never transfer content, dimensions, grid placement, bindings or identifiers.
const transferable = new Set(('color background-color background-image font-family font-weight font-size font-style line-height letter-spacing text-align text-decoration text-transform text-wrap border-radius border border-top border-bottom border-left border-right border-color box-shadow').split(' '));

export function appearance(node: Section, width: number, widths: Inline['widths']): Paint {
    const values = activePaint(node, width, deviceAt(width, widths));
    return Object.fromEntries(Object.entries(values)
        .filter(([key, value]) => transferable.has(key) && cssValue(value))
        .map(([key, value]) => [key, [...value]]));
}

export function withAppearance(node: Section, width: number, widths: Inline['widths'], copied: Paint) {
    const scope = deviceAt(width, widths);
    const group = { ...node.edits?.[scope] };
    for (const [key, value] of Object.entries(copied)) {
        if (!transferable.has(key) || !cssValue(value)) continue;
        delete group[key];
        group[key] = [...value];
    }
    if (Object.keys(group).length > 32 || !Object.keys(group).length) return;
    return { ...node.edits, [scope]: group };
}

// Distance-based speed in CSS pixels per second, independent of refresh rate.
export function edgeSpeed(y: number, height: number) {
    if (y < 0 || y > height || height <= 0) return 0;
    const band = Math.min(52, height / 4);
    return 660 * (Math.max(0, y - height + band) - Math.max(0, band - y)) / band;
}
