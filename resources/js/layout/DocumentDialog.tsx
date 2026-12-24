import { mediaIds, loadMedia } from './localMedia';
import { blankDesign } from './localDesign';
import { DirectDocument } from './DirectDocument';
import { DocumentTransfer, type Destination } from './DocumentTransfer';
import { descendants } from './model';
import { useEffect, useRef, useState } from 'react';
import { localPage, type LocalPage } from './localDocument';

function DocumentEditor({
    doc,
    destination,
    pending,
    locked,
}: {
    doc: LocalPage;
    destination: Destination;
    pending(value: boolean): void;
    locked: boolean;
}) {
    const [design, setDesign] = useState(blankDesign);
    const [direct, edit] = useState('');
    const [transfer, send] = useState(false);
    const [source, pick] = useState('');
    const options = descendants(destination.tree).flatMap((n) =>
        [n.title, n.caption, n.label].filter((x): x is string => !!x),
    );
    if (destination.inline.entry) options.unshift(destination.inline.entry.title);
    const [values, setValues] = useState(() => doc.parts.map((p) => p.value));
    const [active, select] = useState(0);
    const [filter, search] = useState('');
    const [size, resize] = useState(1440);
    const [error, fail] = useState('');
    const [html, preview] = useState(() => doc.render(values));
    const [dirty, change] = useState(false);
    const holder = useRef<HTMLDivElement>(null);
    const matches = values.map((_, i) => i).filter((i) => values[i].toLowerCase().includes(filter.toLowerCase()));
    const [scale, zoom] = useState(1);
    useEffect(() => {
        if (direct) return;
        const obs = new ResizeObserver(([e]) => {
            if (e.contentRect.width) zoom(Math.min(1, e.contentRect.width / size));
        });
        obs.observe(holder.current!);
        return () => obs.disconnect();
    }, [size, direct]);
    function update(next: string[], appearance = design) {
        try {
            preview(doc.render(next, false, appearance, size));
            const keep = new Set(Object.values(appearance.images).map((p) => p.path));
            for (const key of doc.assets.keys()) if (key.startsWith('@cms/') && !keep.has(key)) doc.assets.delete(key);
            setDesign(appearance);
            search('');
            if (active < 0) select(0);
            setValues(next);
            fail('');
            change(false);
            return true;
        } catch {
            fail('Check the text length before previewing.');
        }
    }
    async function restore(file: File) {
        fail('');
        pending(true);
        try {
            if (file.size > 5000000) throw Error();
            const data = JSON.parse(await file.text());
            if (![1, 2, 3].includes(data.version) || data.source !== doc.source || !Array.isArray(data.values))
                throw Error();
            if (data.version >= 2 && JSON.stringify(data.targets) !== JSON.stringify(doc.images.map((i) => i.path)))
                throw Error();
            const restored = data.version >= 2 ? data.design : blankDesign();
            const refs = mediaIds(restored.images);
            const picker = destination.inline.mediaPicker;
            const additions = new Map<string, string>();
            if (refs.length) {
                if (!picker || !confirm('Reload ' + refs.length + ' image(s) from this CMS Media Library?'))
                    throw Error();
                const signal = AbortSignal.timeout(30000);
                for (const { path, id } of refs) {
                    const photo = await loadMedia(picker, id, signal);
                    if (path !== photo.path) throw Error();
                    additions.set(path, photo.data);
                }
            }
            const added = Array.from(additions.keys()).filter((k) => !doc.assets.has(k));
            additions.forEach((v, k) => doc.assets.set(k, v));
            try {
                if (!update(data.values, restored)) throw Error();
            } catch (e) {
                for (const key of added) doc.assets.delete(key);
                throw e;
            }
        } catch {
            fail('Choose a draft for this index.html with available, unchanged images and valid styles.');
        } finally {
            pending(false);
        }
    }
    function save() {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(
            new Blob(
                [
                    JSON.stringify({
                        version: 3,
                        source: doc.source,
                        targets: doc.images.map((i) => i.path),
                        values,
                        design,
                    }),
                ],
                { type: 'application/json' },
            ),
        );
        link.download = 'sunrice-design.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    }
    function end() {
        edit('');
        pending(false);
    }
    if (direct)
        return (
            <DirectDocument
                html={direct}
                picker={destination.inline.mediaPicker}
                doc={doc}
                initial={design}
                values={values}
                width={size}
                resize={resize}
                cancel={() => {
                    update(values);
                    end();
                }}
                finish={(next, last, appearance) => {
                    update(next, appearance);
                    if (last >= 0) select(last);
                    end();
                }}
            />
        );
    return (
        <>
            {transfer && (
                <DocumentTransfer
                    {...{ destination, parts: doc.parts, values, active, locked, pending }}
                    back={() => send(false)}
                />
            )}
            <fieldset className="sv-doc-edit" disabled={locked} hidden={transfer}>
                <div className="sv-row">
                    <button
                        className="sv-primary"
                        disabled={locked || dirty || (!values.length && !doc.images.length)}
                        onClick={() => {
                            try {
                                edit(doc.render(values, true));
                                pending(true);
                                fail('');
                            } catch {
                                fail('Direct editing unavailable. Use the text panel.');
                            }
                        }}
                    >
                        Edit on page
                    </button>
                    <button
                        disabled={locked || dirty || active < 0 || !values[active]?.trim()}
                        onClick={() => send(true)}
                    >
                        Use in Sunrice
                    </button>
                    <select
                        aria-label="Document width"
                        value={size}
                        onChange={(e) => {
                            const width = +e.target.value;
                            if (Object.values(design.text).some((t) => t.devices))
                                preview(doc.render(values, false, design, width));
                            resize(width);
                        }}
                    >
                        <option value="1440">Desktop · 1440</option>
                        <option value="768">Tablet · 768</option>
                        <option value="390">Phone · 390</option>
                    </select>
                    <label>
                        Restore draft{' '}
                        <input
                            type="file"
                            accept=".json"
                            onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                if (f) void restore(f);
                            }}
                        />
                    </label>
                    <button className="sv-primary" disabled={dirty} onClick={save}>
                        Download local draft
                    </button>
                </div>
                {error && <p role="alert">{error}</p>}
                <div className="sv-doc-grid">
                    <div>
                        <label>
                            Find text
                            <input
                                type="search"
                                value={filter}
                                onChange={(e) => {
                                    const query = e.target.value;
                                    search(query);
                                    const first = values.findIndex((v) =>
                                        v.toLowerCase().includes(query.toLowerCase()),
                                    );
                                    select(first);
                                }}
                            />
                        </label>
                        <select
                            aria-label="Text blocks"
                            size={8}
                            value={matches.includes(active) ? active : -1}
                            onChange={(e) => select(+e.target.value)}
                        >
                            {matches.map((i) => (
                                <option key={i} value={i}>
                                    {doc.parts[i].tag} · {values[i].slice(0, 80)}
                                </option>
                            ))}
                        </select>
                        {!matches.length && <p role="status">No matching text</p>}
                        {doc.parts[active] && (
                            <>
                                <label>
                                    Text · {doc.parts[active].tag}
                                    <textarea
                                        rows={4}
                                        maxLength={10000}
                                        value={values[active]}
                                        onChange={(e) => {
                                            search('');
                                            const next = values.slice();
                                            next[active] = e.target.value;
                                            setValues(next);
                                            change(true);
                                        }}
                                    />
                                </label>
                                {!!options.length && (
                                    <details>
                                        <summary>Copy from current draft</summary>
                                        <select
                                            aria-label="Draft text"
                                            value={source}
                                            onChange={(e) => pick(e.target.value)}
                                        >
                                            <option value="">Select text…</option>
                                            {options.map((v, i) => (
                                                <option key={i} value={i}>
                                                    {i === 0 && destination.inline.entry ? 'CMS title' : 'Canvas'} ·{' '}
                                                    {v.slice(0, 80)}
                                                </option>
                                            ))}
                                        </select>
                                        {source !== '' && <p>{options[+source]}</p>}
                                        <button
                                            disabled={dirty || source === '' || !options[+source]}
                                            onClick={() => {
                                                const next = values.slice();
                                                next[active] = options[+source];
                                                update(next);
                                                pick('');
                                            }}
                                        >
                                            Use in local preview
                                        </button>
                                    </details>
                                )}
                                <button disabled={!dirty} onClick={() => update(values)}>
                                    Apply text
                                </button>
                                <button
                                    onClick={() => {
                                        const next = values.slice();
                                        next[active] = doc.parts[active].value;
                                        update(next);
                                    }}
                                >
                                    Reset block
                                </button>
                            </>
                        )}
                        <p>{doc.notes.join(' · ')}</p>
                    </div>
                    <div ref={holder} className="sv-doc-frame">
                        <iframe
                            sandbox=""
                            title="Local document"
                            referrerPolicy="no-referrer"
                            srcDoc={html}
                            style={{ width: size, height: 100 / scale + '%', transform: 'scale(' + scale + ')' }}
                        />
                    </div>
                </div>
            </fieldset>
        </>
    );
}

export function DocumentDialog({ disabled, destination }: { disabled: boolean; destination: Destination }) {
    const dialog = useRef<HTMLDialogElement>(null);

    const [doc, open] = useState<LocalPage>();
    const [error, fail] = useState('');
    const [busy, wait] = useState(false);

    async function load(files: File[]) {
        wait(true);
        fail('');
        try {
            open(await localPage(files));
        } catch (e) {
            fail(e instanceof Error ? e.message : 'Unable to read folder.');
        } finally {
            wait(false);
        }
    }
    return (
        <>
            <button disabled={disabled} aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
                Open local website
            </button>
            <dialog
                ref={dialog}
                className="sv-library sv-import sv-document"
                aria-label="Local website"
                onKeyDown={(e) => e.stopPropagation()}
                onPaste={(e) => e.stopPropagation()}
                onCancel={(e) => {
                    if (busy) e.preventDefault();
                }}
                onClose={(e) => {
                    e.stopPropagation();
                    open(undefined);
                    fail('');
                }}
            >
                <div className="sv-row">
                    <h2>Local website</h2>
                    <button disabled={busy} onClick={() => dialog.current?.close()}>
                        Close website
                    </button>
                </div>
                <p>
                    Site scripts and navigation are off. Download local edits before closing. Media Library reads images
                    from Sunrice on request. Only selected text can be sent back.
                </p>
                {!doc && (
                    <label>
                        Select a trusted folder with index.html, CSS, images and WOFF2 fonts (12 MB maximum).
                        <input
                            ref={(el) => {
                                el?.setAttribute('webkitdirectory', '');
                            }}
                            type="file"
                            multiple
                            disabled={busy}
                            onChange={(e) => {
                                const files = Array.from(e.target.files ?? []);
                                e.target.value = '';
                                if (files.length) void load(files);
                            }}
                        />
                    </label>
                )}
                {busy && !doc && <p role="status">Reading local files…</p>}
                {error && <p role="alert">{error}</p>}
                {doc && <DocumentEditor doc={doc} destination={destination} pending={wait} locked={busy || disabled} />}
            </dialog>
        </>
    );
}
