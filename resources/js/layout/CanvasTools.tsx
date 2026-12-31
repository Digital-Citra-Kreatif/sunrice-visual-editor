import { Button } from '@imajiner/admin-sdk/ui';
import { edgeSpeed } from './appearance';
import { useCallback, useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { fluidWidth } from './paint';
import type { Change, Inline, PaintScope, Section, Size } from './model';
import { sides } from './paint';
import { CanvasStyle, type Row } from './CanvasStyle';
import { words, nearestSpacing, setPaint, setToken, settable, tokenAt, tokens } from './styleEdit';
import { deviceNames, sideNames, kind } from './names';
import { useEverywhere } from './reach';
import { t } from '../lib/i18n.ts';

type Props = {
    stage: RefObject<HTMLDivElement | null>;
    node: Section;
    siblings: Section[];
    device: PaintScope;
    scale: number;
    move(slot: number): void;
    patch(id: string, data: Change, step?: string): void;
    tree: Section[];
    inline: Inline;
    width: number;
    size: Size;
    focus(): void;
    inspect(): void;
};
// The toolbar needs the page for its colors and link places only. Without them, a reorder leaves it alone.
const none: Section[] = [];
const controls = ':is(button,input,select):not(:disabled)';
type Box = { left: number; top: number; width: number; height: number };
type Pointer = Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY'>;
type Guide = { box: Box; text: string; slot?: number; percent?: number; space?: number };

// Work in viewport pixels. Only the overlay's origin is subtracted, so
// neither CSS zoom nor scrolling is applied twice.
function measure(element: HTMLElement, scale: number) {
    const rect = element.getBoundingClientRect();
    const parent = element.parentElement!;
    const css = getComputedStyle(element);
    const container = getComputedStyle(parent);
    const padding = parseFloat(container.paddingLeft) + parseFloat(container.paddingRight);
    let basis = parent.clientWidth - padding;
    if (container.display === 'grid') {
        const tracks = container.gridTemplateColumns.split(' ').map(n => parseFloat(n));
        basis = tracks.every(n => Math.abs(n - tracks[0]) < 1) ? tracks[0] : 0;
    } else if (container.display !== 'block') basis = 0;
    const extra = css.boxSizing === 'border-box' ? 0 : element.offsetWidth - parseFloat(css.width);
    if ((css.display === 'inline' && element.tagName !== 'IMG') || extra > 1
        || parseFloat(css.marginLeft) || parseFloat(css.marginRight)
        || parseFloat(css.minWidth) > 0 || parseFloat(css.maxWidth) < basis && css.maxWidth !== '100%') basis = 0;
    return { rect, basis: basis * scale, space: sides.map(side => parseFloat(css.getPropertyValue('padding-' + side)) || 0) };
}

function destination(element: HTMLElement, siblings: Section[], source: number, x: number, y: number): Guide | undefined {
    const parent = element.parentElement!;
    const css = getComputedStyle(parent);
    const flex = css.display.includes('flex');
    const horizontal = flex ? css.flexDirection.startsWith('row')
        : css.display.includes('grid') && css.gridTemplateColumns.includes(' ');
    const reverse = flex && css.flexDirection.endsWith('reverse');
    let best = Infinity;
    let guide: Guide | undefined;
    for (const child of Array.from(parent.children)) {
        if (!(child instanceof HTMLElement) || !child.dataset.node) continue;
        const r = child.getBoundingClientRect();
        if (x < r.left - 12 || x > r.right + 12 || y < r.top - 12 || y > r.bottom + 12) continue;
        const index = siblings.findIndex(n => n.id === child.dataset.node);
        if (index < 0) continue;
        if (index === source && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return;
        const end = horizontal ? x > r.left + r.width / 2 : y > r.top + r.height / 2;
        const slot = index + Number(end !== reverse);
        const edge = horizontal ? end ? r.right : r.left : end ? r.bottom : r.top;
        const distance = Math.abs(edge - (horizontal ? x : y));
        if (distance >= best) continue;
        best = distance;
        guide = slot === source || slot === source + 1 ? undefined : {
            slot, text: end !== reverse ? t('After: :layer', { layer: kind(siblings[index]) }) : t('Before: :layer', { layer: kind(siblings[index]) }),
            box: horizontal ? { left: edge - 2, top: r.top, width: 4, height: r.height }
                : { left: r.left, top: edge - 2, width: r.width, height: 4 },
        };
    }
    return guide;
}

export function CanvasTools({ stage, node, siblings, device, scale, move, patch, focus, inspect, tree, inline, width, size }: Props) {
    const everywhere = useEverywhere();
    const scope: PaintScope = everywhere && node.element ? 'all' : device;
    const overlay = useRef<HTMLDivElement>(null);
    const [box, setBox] = useState<{ rect: DOMRect; basis: number; space: number[]; origin: DOMRect; bar: { width: number; height: number; docked: boolean } }>();
    const bar = useRef<HTMLDivElement>(null);
    const [opened, setOpened] = useState<{ id: string; row: Row }>();
    const open = opened?.id === node.id ? opened.row : '';
    const setOpen = useCallback((row: Row) => setOpened({ id: node.id, row }), [node.id]);
    const [guide, setGuide] = useState<Guide>();
    const drag = useRef<{ id: number; start: number; startY: number; resize: boolean; side?: number; space: number; target: HTMLElement; pointer?: Pointer } | undefined>(undefined);
    const index = siblings.indexOf(node);
    const local = node.edits?.[scope];
    const resizable = node.element && box?.basis && (local?.width || Object.keys(local ?? {}).length < 32);
    const selected = () => stage.current?.querySelector<HTMLElement>('[data-selected=true]');
    const origin = box?.origin;
    const position = (r: Box) => ({ left: r.left - origin!.left, top: r.top - origin!.top });
    const frame = useRef<number | undefined>(undefined);
    const side = useRef<'above' | 'below'>('above');
    const floated = useRef({ state: '', height: 0 });
    function stopScroll() {
        if (frame.current !== undefined) cancelAnimationFrame(frame.current);
        frame.current = undefined;
    }
    function follow(e: Pointer) {
        const active = drag.current;
        if (!active || active.id !== e.pointerId) return;
        active.pointer = { pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY };
        setGuide(preview(e));
        if (active.resize || active.side !== undefined || frame.current !== undefined) return;
        let last = performance.now();
        const tick = (now: number) => {
            frame.current = undefined;
            const area = stage.current;
            if (!area || active !== drag.current || !active.pointer) return;
            const {clientX, clientY} = active.pointer;
            const bounds = area.getBoundingClientRect();
            if (clientX < bounds.left || clientX > bounds.right) return;
            const y = clientY - bounds.top;
            if (Math.hypot(y + area.scrollTop - active.startY, clientX - bounds.left + area.scrollLeft - active.start) < 4) return;
            const speed = edgeSpeed(y, bounds.height);
            if (!speed) return;
            const before = area.scrollTop;
            area.scrollTop += Math.sign(speed) * Math.max(1, Math.abs(speed) * Math.min(32, Math.max(0, now-last)) / 1000);
            if (area.scrollTop === before) return;
            last = now;
            frame.current = requestAnimationFrame(tick);
        };
        frame.current = requestAnimationFrame(tick);
    }
    function cancel() {
        stopScroll();
        const active = drag.current;
        if (!active) return;
        drag.current = undefined;
        if (active.target.hasPointerCapture(active.id)) active.target.releasePointerCapture(active.id);
        setGuide(undefined);
    }
    // A successful autosave rehydrates the tree. Keep pointer capture when
    // identities and order are unchanged, but never carry it to a new target.
    const order = siblings.map(item => item.id).join(',');
    useLayoutEffect(() => cancel, [node.id, order, scale, scope]);
    useLayoutEffect(() => {
        const el = selected();
        const area = stage.current!;
        if (!el) { setBox(undefined); return; }
        const update = () => {
            const origin = overlay.current?.getBoundingClientRect();
            if (origin) {
                const next = { ...measure(el, scale), origin, bar: { width: bar.current!.offsetWidth, height: bar.current!.offsetHeight, docked: bar.current!.dataset.docked === 'true' } };
                setBox(previous => previous && JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
            }
            if (drag.current?.pointer) setGuide(preview(drag.current.pointer));
        };
        update();
        const observer = new ResizeObserver(update);
        observer.observe(area);
        observer.observe(el);
        observer.observe(area.firstElementChild!);
        observer.observe(overlay.current!);
        observer.observe(bar.current!);
        area.addEventListener('scroll', update);
        area.addEventListener('load', update, true);
        const pictures = () => {
            setOpen('image');
            requestAnimationFrame(() => bar.current?.querySelector<HTMLElement>('.sv-pictures button')?.focus());
        };
        const picture = (e: Event) => { if (e.target instanceof HTMLImageElement && el.contains(e.target)) pictures(); };
        area.addEventListener('dblclick', picture);
        const escape = (e: KeyboardEvent) => {
            if (area.contains(e.target as Node) && e.altKey && e.key === 'F10') {
                e.preventDefault();
                bar.current?.querySelector<HTMLElement>(controls)?.focus();
            } else if (e.key === 'Enter' && !e.altKey && e.target instanceof HTMLImageElement && el.contains(e.target)) {
                e.preventDefault();
                pictures();
            }
            if (drag.current && e.key === 'Escape') {
                e.preventDefault();
                cancel();
                focus();
            }
        };
        window.addEventListener('keydown', escape, true);
        window.addEventListener('blur', cancel);
        return () => {
            observer.disconnect();
            area.removeEventListener('scroll', update);
            area.removeEventListener('load', update, true);
            area.removeEventListener('dblclick', picture);
            window.removeEventListener('keydown', escape, true);
            window.removeEventListener('blur', cancel);
        };
    }, [siblings, node, scale, scope]);
    function apply(percent?: number) {
        if (percent !== undefined && local?.width?.[0] === '%' && local.width[1] === percent
            && !(scope === 'all' && node.edits?.[device]?.width)) return;
        patch(node.id, setPaint(node, scope, 'width', percent === undefined ? undefined : ['%',percent], device));
    }
    // An imported element takes any space on each side. A section has three choices, for all of them at once.
    function space(side: number, value: number) {
        const next = Math.max(0, Math.min(320, Math.round(value)));
        if (node.element) {
            if (next !== Math.round(box!.space[side])) patch(node.id, setPaint(node, scope, 'padding-' + sides[side], ['px', next], device), scope + 'padding-' + side);
        } else if (nearestSpacing(next) !== tokenAt(node, size, 'spacing').shown) patch(node.id, setToken(node, size, 'spacing', nearestSpacing(next)));
    }
    function nudge(side: number, by: number) {
        if (node.element) return space(side, box!.space[side] + by);
        const next = tokens.spacing[tokens.spacing.indexOf(tokenAt(node, size, 'spacing').shown) + Math.sign(by)];
        if (next) patch(node.id, setToken(node, size, 'spacing', next));
    }
    function begin(e: PointerEvent<HTMLButtonElement>, resize: boolean, side?: number) {
        if (e.button || !e.isPrimary || drag.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const area = stage.current!;
        const bounds = area.getBoundingClientRect();
        drag.current = {
            id: e.pointerId, resize, side, space: side === undefined ? 0 : box!.space[side], target: e.currentTarget,
            start: e.clientX - bounds.left + area.scrollLeft,
            startY: e.clientY - bounds.top + area.scrollTop,
        };
    }
    function preview(e: Pointer): Guide | undefined {
        const el = selected();
        const area = stage.current!;
        const bounds = area.getBoundingClientRect();
        const active = drag.current;
        if (!active || !el || active.id !== e.pointerId || e.clientY < bounds.top || e.clientY > bounds.bottom
            || e.clientX < bounds.left || e.clientX > bounds.right) return;
        active.pointer = { pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY };
        const dx = e.clientX - bounds.left + area.scrollLeft - active.start;
        const dy = e.clientY - bounds.top + area.scrollTop - active.startY;
        if (active.side !== undefined) return spaceGuide(el.getBoundingClientRect(), active.side, active.space + [dy, -dx, -dy, dx][active.side] / scale);
        if (!active.resize) {
            return Math.hypot(dx, dy) < 4 ? undefined : destination(el, siblings, index, e.clientX, e.clientY);
        }
        const { rect, basis } = measure(el, scale);
        if (!basis || Math.abs(dx) < 2) return;
        const percent = fluidWidth(100 * (rect.width + dx) / basis);
        if (Math.abs(rect.width - basis * percent / 100) < 0.5) return;
        return { percent, text: percent+'% · '+deviceNames[everywhere ? 'all' : device], box: { left: rect.left, top: rect.top, height: rect.height, width: basis * percent / 100 } };
    }
    function spaceGuide(rect: DOMRect, side: number, wanted: number): Guide {
        const value = Math.max(0, Math.min(320, Math.round(wanted)));
        const choice = nearestSpacing(value);
        const size = (node.element ? value : { compact: 12, normal: 24, roomy: 48 }[choice]) * scale;
        return { space: value, text: node.element ? sideNames[sides[side] as keyof typeof sideNames] + ' ' + value + ' px · ' + deviceNames[everywhere ? 'all' : device] : words[choice], box: side % 2
            ? { left: side === 1 ? rect.right - size : rect.left, top: rect.top, width: size, height: rect.height }
            : { left: rect.left, top: side ? rect.bottom - size : rect.top, width: rect.width, height: size } };
    }
    const value = box && box.basis ? fluidWidth(100 * box.rect.width / box.basis) : 100;
    const point = box && origin && position(box.rect);
    const visible = !!drag.current || box && origin && box.rect.bottom > origin.top && box.rect.top < origin.bottom
        && box.rect.right > origin.left && box.rect.left < origin.right;
    // Beside the layer and never over it: above, below, or else in a row of its own under the canvas.
    const place = (() => {
        if (!box || !origin || !visible || origin.width < 520) return;
        const { rect } = box;
        // Floating is narrower, so it can be taller. Docked, remember how tall, or the two would take turns.
        const state = [node.id, open, scope, origin.width].join();
        if (!box.bar.docked) floated.current = { state, height: box.bar.height };
        const height = Math.max(box.bar.height, floated.current.state === state ? floated.current.height : 0);
        const above = rect.top - origin.top - (siblings.length > 1 ? 30 : 8) - height;
        const below = rect.bottom - origin.top + 8;
        const fits = { above: above >= 0, below: below + height <= origin.height };
        side.current = fits[side.current] ? side.current : fits.above ? 'above' : 'below';
        return fits[side.current] ? { top: side.current === 'above' ? above : below, left: Math.max(4, Math.min(rect.left - origin.left, origin.width - box.bar.width - 4)) } : undefined;
    })();
    return <>
        <div className="sv-context" role="group" aria-label={t('Layer actions')}>
            <strong>{kind(node)}</strong>
            <span title={t('The order is the same on every screen')}>{t('Move')}</span>
            <Button variant="outline" size="sm" type="button" aria-label={t('Move earlier')} title={t('Alt + ↑')} disabled={index === 0} onClick={() => move(index-1)}>↑</Button>
            <Button variant="outline" size="sm" type="button" aria-label={t('Move later')} title={t('Alt + ↓')} disabled={index === siblings.length-1} onClick={() => move(index+2)}>↓</Button>
            {!!resizable && <>
                <span className="sv-device-width">{deviceNames[scope]} · {value}%</span>
                <Button variant="outline" size="sm" type="button" aria-label={t('Narrow layer')} disabled={value <= 10} onClick={() => apply(fluidWidth(value-5))}>−</Button>
                <Button variant="outline" size="sm" type="button" aria-label={t('Widen layer')} disabled={value >= 100} onClick={() => apply(fluidWidth(value+5))}>+</Button>
            </>}
            {node.element && local?.width && <Button variant="outline" size="sm" type="button" aria-label={t('Reset width') + ' · ' + deviceNames[scope]}
                title={t('Reset width') + ' · ' + deviceNames[scope]} onClick={() => { apply(); focus(); }}>↶<span>{t('Reset width')}</span></Button>}
            <Button variant="outline" size="sm" type="button" onClick={inspect} title={t('Settings of this layer · Alt + Enter')}>{t('Settings')}</Button>
        </div>
        <div className="sv-style" ref={bar} role="group" aria-label={t('Style on the canvas')} aria-keyshortcuts="Alt+F10"
            data-docked={!place} data-dragging={!!guide} style={place && { top: place.top + 44, left: place.left }}
            onKeyDown={e => {
                if (e.key !== 'Escape' || !open) return;
                e.stopPropagation();
                bar.current?.querySelector<HTMLElement>('[data-row="' + open + '"]')?.focus();
                setOpen('');
            }}>
            <CanvasStyle tree={open === 'link' || open === 'color' || open === 'background-color' ? tree : none} {...{ node, inline, width, scope, device, size, open, setOpen, patch }}/>
        </div>
        <div className="sv-overlay" ref={overlay} style={place || !box ? undefined : { bottom: box.bar.height }}
            onLostPointerCapture={cancel} onPointerCancel={cancel}
            onPointerMove={follow}
            onPointerUp={e => {
                if (drag.current?.id !== e.pointerId) return;
                const result = preview(e);
                const { side } = drag.current;
                cancel();
                if (result?.slot !== undefined) move(result.slot);
                else if (result?.percent) apply(result.percent);
                else if (result?.space !== undefined && side !== undefined) space(side, result.space);
                focus();
            }}>
            {visible && point && <div className="sv-selected" style={{ left: point.left, top: point.top, width: box!.rect.width, height: box!.rect.height }}/>}
            {visible && point && siblings.length > 1 && <button type="button" style={{ left: Math.max(0,point.left), top: Math.max(0,point.top-26) }}
                aria-label={t('Drag to reorder')} title={t('Drag to move, on all screens · Alt + ↑ or ↓')}
                onPointerDown={e => begin(e,false)} onClick={e => { if (!e.detail) focus(); }}>⠿</button>}
            {visible && point && (point.left+box!.rect.width <= origin!.width+1 || drag.current?.resize) && !!resizable && open !== 'spacing' && <button type="button" className="sv-resize"
                style={{ left: Math.min(point.left+box!.rect.width,origin!.width-22), top: point.top+box!.rect.height/2-14 }}
                aria-label={t('Change the width') + ' · ' + deviceNames[scope]} title={t('Drag or use ← and → · Shift for 10%')}
                onPointerDown={e => begin(e,true)} onKeyDown={e => {
                    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                        e.preventDefault();
                        apply(fluidWidth(value+(e.key === 'ArrowLeft' ? -1 : 1)*(e.shiftKey ? 10 : 1)));
                    }
                }}>↔</button>}
            {visible && point && open === 'spacing' && sides.map((name, side) => (node.element ? settable(node, scope, 'padding-' + name) : side % 2 === 0) &&
                <button key={name} type="button" className="sv-space" data-side={name} style={side % 2
                    ? { top: point.top + box!.rect.height / 2 - 12, left: point.left + (side === 1 ? box!.rect.width - box!.space[1] * scale : box!.space[3] * scale) - 12 }
                    : { left: point.left + box!.rect.width / 2 - 12, top: point.top + (side ? box!.rect.height - box!.space[2] * scale : box!.space[0] * scale) - 12 }}
                    aria-label={t('Handle for the space inside, :side', { side: sideNames[name as keyof typeof sideNames].toLowerCase() })} title={t('Drag or use the arrow keys · Shift for 10')}
                    onPointerDown={e => begin(e, false, side)} onKeyDown={e => {
                        const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
                        if (!by || e.altKey) return;
                        e.preventDefault();
                        nudge(side, by * (e.shiftKey ? 10 : 1));
                    }}/>)}
            {guide && origin && <div className="sv-guide" data-resize={guide.slot === undefined}
                style={{ ...guide.box, ...position(guide.box) }}><span>{guide.text}</span></div>}
        </div>
    </>;
}
