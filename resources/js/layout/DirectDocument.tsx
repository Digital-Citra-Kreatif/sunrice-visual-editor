import { mediaIds, photoPaths } from './localMedia';
import { DesignTools, type Selection } from './DesignTools';
import {
    pictureAt,
    effective,
    typography,
    type LocalDesign,
    type ResponsivePhoto,
    type StyledText,
} from './localDesign';
import type { LocalPage } from './localDocument';
import { useEffect, useRef, useState } from 'react';

export function DirectDocument({
    html,
    doc,
    picker,
    canSave,
    writing,
    message,
    saveError,
    clearReceipt,
    initial,
    values,
    width,
    resize,
    finish,
    cancel,
}: {
    html: string;
    doc: LocalPage;
    canSave: boolean;
    writing: boolean;
    message: string;
    saveError: string;
    clearReceipt(): void;
    picker?: string | null;
    initial: LocalDesign;
    values: string[];
    width: number;
    resize(n: number): void;
    finish(next: string[], last: number, design: LocalDesign, save: boolean): void;
    cancel(): void;
}) {
    // The MessagePort survives width changes. Apply with the current preview width.
    const latestFinish = useRef(finish);
    latestFinish.current = finish;
    const current = useRef(initial);
    const [target, select] = useState<Selection | null>(null);
    const [design, setDesign] = useState(initial);
    function send({ kind, id }: Selection, includeImage = true) {
        if (kind === 'text')
            port.current?.postMessage({
                kind,
                id,
                css: typography(effective(current.current.text[id] ?? {}, width), doc.parts[id]?.standalone),
            });
        else {
            const pic = pictureAt(current.current.images[id] ?? doc.images[id], width);
            port.current?.postMessage({
                kind,
                id,
                url: includeImage ? doc.assets.get(pic.path) : undefined,
                alt: pic.alt,
            });
        }
    }
    function patch(selection: Selection, value: ResponsivePhoto | StyledText | null | undefined) {
        const { kind, id } = selection;
        if (value === undefined) {
            select(selection);
            port.current?.postMessage({ ...selection, focus: true });
            return;
        }
        clearReceipt();
        const previous = current.current.images[id] ?? doc.images[id];
        const changed = { ...current.current[kind] };
        if (value) changed[id] = value;
        else delete changed[id];
        const next = { ...current.current, [kind]: changed };
        try {
            mediaIds(next.images);
            doc.validate(next);
        } catch (e) {
            fail(e instanceof Error ? e.message : 'Invalid design.');
            return;
        } finally {
            if (kind === 'images') {
                const used = new Set([
                    ...photoPaths(initial.images),
                    ...photoPaths(current.current.images),
                    ...photoPaths(next.images),
                ]);
                for (const key of doc.assets.keys())
                    if (key.startsWith('@cms/') && !used.has(key)) doc.assets.delete(key);
            }
        }
        fail('');
        current.current = next;
        setDesign(next);
        send(
            selection,
            kind === 'images' &&
                pictureAt(previous, width).path !== pictureAt(next.images[id] ?? doc.images[id], width).path,
        );
    }
    const holder = useRef<HTMLDivElement>(null);
    const port = useRef<MessagePort | null>(null);
    const [scale, zoom] = useState(1);
    const [ready, enable] = useState(false);
    const [count, note] = useState(0);
    const [error, fail] = useState('');
    const [busy, wait] = useState(false);
    useEffect(() => {
        const observer = new ResizeObserver(([entry]) => {
            if (entry.contentRect.width) zoom(Math.min(1, entry.contentRect.width / width));
        });
        observer.observe(holder.current!);
        return () => observer.disconnect();
    }, [width]);
    useEffect(
        () => () => {
            port.current?.close();
            port.current = null;
        },
        [],
    );
    useEffect(() => {
        if (ready && !busy) return;
        const timer = setTimeout(() => {
            applying.current = false;
            fail('Editor unavailable. Discard this session and use the text panel.');
            wait(false);
        }, 10000);
        return () => clearTimeout(timer);
    }, [ready, busy]);
    useEffect(() => {
        for (const [id, style] of Object.entries(current.current.text))
            if (style.devices) send({ kind: 'text', id: +id });
        for (const [id, image] of Object.entries(current.current.images))
            if (image.devices) send({ kind: 'images', id: +id });
    }, [width]);
    const applying = useRef(false);
    const saving = useRef(false);
    function apply(save: boolean) {
        saving.current = save;
        applying.current = true;
        wait(true);
        port.current?.postMessage('apply');
    }
    function connect(frame: HTMLIFrameElement) {
        port.current?.close();
        const channel = new MessageChannel();
        const local = channel.port1;
        port.current = local;
        local.onmessage = ({ data }) => {
            if (local !== port.current || !data) return;
            if (data.ready === true) {
                for (const kind of ['text', 'images'] as const)
                    for (const key of Object.keys(current.current[kind])) send({ kind, id: +key });
                enable(true);
                fail('');
                return;
            }
            if (
                (data.kind === 'text' || data.kind === 'images') &&
                Number.isInteger(data.id) &&
                data.id >= 0 &&
                data.id < (data.kind === 'text' ? values.length : doc.images.length)
            ) {
                select({ kind: data.kind, id: data.id });
                return;
            }
            if (data.invalid === true) {
                fail('Empty or oversized edit reverted. Use 1–10,000 characters.');
                return;
            }
            if (Number.isInteger(data.count)) {
                clearReceipt();
                note(data.count);
                fail('');
                return;
            }
            if (!applying.current) return;
            applying.current = false;
            wait(false);
            if (data.retry === true) {
                fail('Invalid edit reverted. Check the page and apply again.');
                return;
            }
            try {
                const { edits, last } = data;
                if (!Array.isArray(edits) || edits.length > values.length) throw Error();
                const next = values.slice();
                for (const [i, text] of edits) {
                    if (
                        !Number.isInteger(i) ||
                        i < 0 ||
                        i >= next.length ||
                        typeof text !== 'string' ||
                        !text.trim() ||
                        text.length > 10000
                    )
                        throw Error();
                    next[i] = text;
                }
                if (next.join('').length > 250000) throw Error();
                latestFinish.current(
                    next,
                    Number.isInteger(last) && last >= 0 && last < next.length ? last : -1,
                    current.current,
                    saving.current,
                );
            } catch {
                fail('Unable to apply edits. Check text lengths.');
            }
        };
        // Opaque sandbox origins cannot be addressed by an origin string.
        // The handshake contains the colour of a line, and no admin data or capabilities.
        const mark = getComputedStyle(frame).getPropertyValue('--sv-mark');
        frame.contentWindow?.postMessage({ kind: 'sunrice-edit', mark }, '*', [channel.port2]);
    }
    return (
        <>
            <div className="sv-row" inert={writing}>
                <select aria-label="Edit width" value={width} onChange={(e) => resize(+e.target.value)}>
                    <option value="1440">Desktop · 1440</option>
                    <option value="768">Tablet · 768</option>
                    <option value="390">Phone · 390</option>
                </select>
                <span role="status">
                    {ready
                        ? 'Click text to edit or select an image. Enter keeps text, Esc reverts it. · ' +
                          count +
                          ' text edits · ' +
                          (Object.keys(design.images).length + Object.keys(design.text).length) +
                          ' overrides'
                        : 'Preparing editor…'}
                </span>
                <button disabled={busy} onClick={cancel}>
                    Discard session
                </button>
                <button className="sv-primary" disabled={!ready || busy} onClick={() => apply(false)}>
                    Apply to local preview
                </button>
                {canSave && (
                    <button className="sv-primary" disabled={!ready || busy} onClick={() => apply(true)}>
                        Save to CMS
                    </button>
                )}
            </div>
            {message && <span role="status">{message}</span>}
            {saveError && <p role="alert">{saveError}</p>}
            {ready && (
                <div style={{ display: 'contents' }} inert={writing}>
                    <DesignTools {...{ doc, target, design, patch, width, picker }} />
                </div>
            )}
            {error && <p role="alert">{error}</p>}
            <div className="sv-doc-frame sv-direct" inert={writing} ref={holder}>
                <iframe
                    title="Edit website"
                    sandbox="allow-scripts"
                    referrerPolicy="no-referrer"
                    srcDoc={html}
                    onLoad={(e) => connect(e.currentTarget)}
                    style={{ width, height: 100 / scale + '%', transform: 'scale(' + scale + ')' }}
                />
            </div>
        </>
    );
}
