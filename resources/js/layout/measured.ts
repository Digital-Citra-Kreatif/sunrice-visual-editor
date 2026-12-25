import { useLayoutEffect, useState } from 'react';
import type { Section } from './model';
import { sides } from './paint';

export type Measured = Record<string, number>;
const keys = ['font-size', 'font-weight', 'line-height', 'height', 'border-top-left-radius', ...sides.map(side => 'padding-' + side)];

export const selectedLayer = () => document.querySelector<HTMLElement>('.sv-stage [data-selected=true]');

// "rgb(1, 2, 3)" as one number, to compare with a hex value.
function shade(css: string): number | undefined {
    const parts = /^rgba?\((\d+), (\d+), (\d+)/.exec(css);
    return parts ? parseInt(parts[1]) * 65536 + parseInt(parts[2]) * 256 + parseInt(parts[3]) : undefined;
}

/** What the browser shows for the values a layer does not set itself: where a change starts from. */
export function measure(element: Element): Measured {
    const css = getComputedStyle(element);
    const result: Measured = {};
    for (const key of keys) {
        const value = parseFloat(css.getPropertyValue(key));
        if (!Number.isNaN(value)) result[key === 'border-top-left-radius' ? 'border-radius' : key] = Math.round(value);
    }
    for (const key of ['color', 'background-color'] as const) {
        const value = shade(css.getPropertyValue(key));
        if (value !== undefined) result[key] = value;
    }
    return result;
}

/** The same for the selected layer, read once the canvas has drawn this version of it. */
export function useMeasured(node: Section, width: number): Measured {
    const [measured, set] = useState<Measured>({});
    useLayoutEffect(() => {
        const element = node.element ? selectedLayer() : null;
        const next = element?.dataset.node === node.id ? measure(element) : {};
        set(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
    }, [node, width]);
    return measured;
}
