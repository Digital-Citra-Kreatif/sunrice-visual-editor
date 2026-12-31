import { Button } from '@imajiner/admin-sdk/ui';
import { Choice, Option } from './Choice';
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
import { t } from '../lib/i18n.ts';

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
            fail(e instanceof Error ? e.message : t('The saved changes can’t be read. Start again from the website folder.'));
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
            fail(t('The editor can’t be opened here. Discard the changes and use the list of texts.'));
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
                fail(t('That text was taken back: write between 1 and 10,000 characters.'));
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
                fail(t('A change could not be used and was taken back. Check the page and apply again.'));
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
                fail(t('The changes could not be applied. Check the length of the texts.'));
            }
        };
        // Opaque sandbox origins cannot be addressed by an origin string.
        // The handshake contains the colour of a line, and no admin data or capabilities.
        const mark = getComputedStyle(frame).getPropertyValue('--sv-mark');
        frame.contentWindow?.postMessage({ kind: 'sunrice-edit', mark, label: t('Edit website text') }, '*', [channel.port2]);
    }
    return (
        <>
            <div className="sv-row" inert={writing}>
                <Choice aria-label={t('Edit width')} value={width} onChange={nextValue => resize(+nextValue)}>
                    <Option value="1440">{t('Desktop · 1440')}</Option>
                    <Option value="768">{t('Tablet · 768')}</Option>
                    <Option value="390">{t('Mobile · 390')}</Option>
                </Choice>
                <span role="status">
                    {ready
                        ? t('Click a text to change it, or an image to select it. Enter keeps the text, Esc takes it back. Texts changed: :texts. Looks changed: :looks.', {
                              texts: count,
                              looks: Object.keys(design.images).length + Object.keys(design.text).length,
                          })
                        : t('Preparing editor…')}
                </span>
                <Button variant="outline" size="sm" disabled={busy} onClick={cancel}>
                    {t('Discard changes')}
                </Button>
                <Button size="sm" disabled={!ready || busy} onClick={() => apply(false)}>
                    {t('Apply to local preview')}
                </Button>
                {canSave && (
                    <Button size="sm" disabled={!ready || busy} onClick={() => apply(true)}>
                        {t('Save to CMS')}
                    </Button>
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
                    title={t('Edit website')}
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
