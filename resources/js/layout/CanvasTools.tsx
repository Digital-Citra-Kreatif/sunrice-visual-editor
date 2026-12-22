import { edgeSpeed } from './appearance';
import { useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';
import { editPaint, fluidWidth } from './paint';
import type { PaintScope, Section } from './model';

type Props = {
    stage: RefObject<HTMLDivElement | null>;
    node: Section;
    siblings: Section[];
    scope: PaintScope;
    scale: number;
    move(slot: number): void;
    patch(id: string, data: Partial<Section>): void;
    focus(): void;
    inspect(): void;
};
type Box = { left: number; top: number; width: number; height: number };
type Pointer = Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY'>;
type Guide = { box: Box; text: string; slot?: number; percent?: number };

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
    return { rect, basis: basis * scale };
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
            slot, text: (end !== reverse ? 'After ' : 'Before ') + (siblings[index].element || siblings[index].type),
            box: horizontal ? { left: edge - 2, top: r.top, width: 4, height: r.height }
                : { left: r.left, top: edge - 2, width: r.width, height: 4 },
        };
    }
    return guide;
}

export function CanvasTools({ stage, node, siblings, scope, scale, move, patch, focus, inspect }: Props) {
    const overlay = useRef<HTMLDivElement>(null);
    const [box, setBox] = useState<{ rect: DOMRect; basis: number; origin: DOMRect }>();
    const [guide, setGuide] = useState<Guide>();
    const drag = useRef<{ id: number; start: number; startY: number; resize: boolean; target: HTMLElement; pointer?: Pointer } | undefined>(undefined);
    const index = siblings.indexOf(node);
    const local = node.edits?.[scope];
    const resizable = node.element && box?.basis && (local?.width || Object.keys(local ?? {}).length < 32);
    const selected = () => stage.current?.querySelector<HTMLElement>('[data-selected=true]');
    const origin = box?.origin;
    const position = (r: Box) => ({ left: r.left - origin!.left, top: r.top - origin!.top });
    const frame = useRef<number | undefined>(undefined);
    function stopScroll() {
        if (frame.current !== undefined) cancelAnimationFrame(frame.current);
        frame.current = undefined;
    }
    function follow(e: Pointer) {
        const active = drag.current;
        if (!active || active.id !== e.pointerId) return;
        active.pointer = { pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY };
        setGuide(preview(e));
        if (active.resize || frame.current !== undefined) return;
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
            if (origin) setBox({ ...measure(el, scale), origin });
            if (drag.current?.pointer) setGuide(preview(drag.current.pointer));
        };
        update();
        const observer = new ResizeObserver(update);
        observer.observe(area);
        observer.observe(el);
        observer.observe(area.firstElementChild!);
        area.addEventListener('scroll', update);
        area.addEventListener('load', update, true);
        const escape = (e: KeyboardEvent) => {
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
            window.removeEventListener('keydown', escape, true);
            window.removeEventListener('blur', cancel);
        };
    }, [siblings, node, scale, scope]);
    function apply(percent?: number) {
        if (percent !== undefined && local?.width?.[0] === '%' && local.width[1] === percent) return;
        patch(node.id, { edits: editPaint(node, scope, 'width', percent === undefined ? undefined : ['%',percent]) });
    }
    function begin(e: PointerEvent<HTMLButtonElement>, resize: boolean) {
        if (e.button || !e.isPrimary || drag.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const area = stage.current!;
        const bounds = area.getBoundingClientRect();
        drag.current = {
            id: e.pointerId, resize, target: e.currentTarget,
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
        if (!active.resize) {
            const dy = e.clientY - bounds.top + area.scrollTop - active.startY;
            return Math.hypot(dx, dy) < 4 ? undefined : destination(el, siblings, index, e.clientX, e.clientY);
        }
        const { rect, basis } = measure(el, scale);
        if (!basis || Math.abs(dx) < 2) return;
        const percent = fluidWidth(100 * (rect.width + dx) / basis);
        if (Math.abs(rect.width - basis * percent / 100) < 0.5) return;
        return { percent, text: percent+'% · '+scope, box: { left: rect.left, top: rect.top, height: rect.height, width: basis * percent / 100 } };
    }
    const value = box && box.basis ? fluidWidth(100 * box.rect.width / box.basis) : 100;
    const point = box && origin && position(box.rect);
    const visible = !!drag.current || box && origin && box.rect.bottom > origin.top && box.rect.top < origin.bottom
        && box.rect.right > origin.left && box.rect.left < origin.right;
    return <>
        <div className="sv-context" role="group" aria-label="Layer actions">
            <strong>{node.element || node.type}</strong>
            <span>Order · all widths</span>
            <button type="button" aria-label="Move earlier" title="Alt + ↑" disabled={index === 0} onClick={() => move(index-1)}>↑</button>
            <button type="button" aria-label="Move later" title="Alt + ↓" disabled={index === siblings.length-1} onClick={() => move(index+2)}>↓</button>
            {!!resizable && <>
                <span className="sv-device-width">{scope} · {value}%</span>
                <button type="button" aria-label="Narrow layer" disabled={value <= 10} onClick={() => apply(fluidWidth(value-5))}>−</button>
                <button type="button" aria-label="Widen layer" disabled={value >= 100} onClick={() => apply(fluidWidth(value+5))}>+</button>
            </>}
            {node.element && local?.width && <button type="button" aria-label={'Reset '+scope+' width'}
                title={'Reset '+scope+' width'} onClick={() => { apply(); focus(); }}>↶<span>Reset width</span></button>}
            <button type="button" onClick={inspect} title="Alt + Enter">Inspect</button>
        </div>
        <div className="sv-overlay" ref={overlay}
            onLostPointerCapture={cancel} onPointerCancel={cancel}
            onPointerMove={follow}
            onPointerUp={e => {
                if (drag.current?.id !== e.pointerId) return;
                const result = preview(e);
                cancel();
                if (result?.slot !== undefined) move(result.slot);
                else if (result?.percent) apply(result.percent);
                focus();
            }}>
            {visible && point && siblings.length > 1 && <button type="button" style={{ left: Math.max(0,point.left), top: Math.max(0,point.top-26) }}
                aria-label="Drag to reorder" title="Drag among siblings · all widths · Alt + ↑ or ↓"
                onPointerDown={e => begin(e,false)} onClick={e => { if (!e.detail) focus(); }}>⠿</button>}
            {visible && point && (point.left+box!.rect.width <= origin!.width+1 || drag.current?.resize) && !!resizable && <button type="button" className="sv-resize"
                style={{ left: Math.min(point.left+box!.rect.width,origin!.width-22), top: point.top+box!.rect.height/2-14 }}
                aria-label={'Resize '+scope+' width'} title="Drag or use ← and → · Shift for 10%"
                onPointerDown={e => begin(e,true)} onKeyDown={e => {
                    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                        e.preventDefault();
                        apply(fluidWidth(value+(e.key === 'ArrowLeft' ? -1 : 1)*(e.shiftKey ? 10 : 1)));
                    }
                }}>↔</button>}
            {guide && origin && <div className="sv-guide" data-resize={!!guide.percent}
                style={{ ...guide.box, ...position(guide.box) }}><span>{guide.text}</span></div>}
        </div>
    </>;
}
