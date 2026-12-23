import { useEffect, useRef, useState } from 'react';
import { localPage, type LocalPage } from './localDocument';

function DocumentEditor({ doc }: { doc: LocalPage }) {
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
        const obs = new ResizeObserver(([e]) => zoom(Math.min(1, e.contentRect.width / size)));
        obs.observe(holder.current!);
        return () => obs.disconnect();
    }, [size]);
    function update(next: string[]) {
        try {
            preview(doc.render(next));
            search('');
            if (active < 0) select(0);
            setValues(next);
            fail('');
            change(false);
        } catch {
            fail('Check the text length before previewing.');
        }
    }
    async function restore(file: File) {
        try {
            if (file.size > 2000000) throw Error();
            const data = JSON.parse(await file.text());
            if (data.version !== 1 || data.source !== doc.source || !Array.isArray(data.values)) throw Error();
            update(data.values);
        } catch {
            fail('Choose a text draft saved for this index.html.');
        }
    }
    function save() {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(
            new Blob([JSON.stringify({ version: 1, source: doc.source, values })], { type: 'application/json' }),
        );
        link.download = 'sunrice-text.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    }
    return (
        <>
            <div className="sv-row">
                <select aria-label="Document width" value={size} onChange={(e) => resize(+e.target.value)}>
                    <option value="1440">Desktop · 1440</option>
                    <option value="768">Tablet · 768</option>
                    <option value="390">Phone · 390</option>
                </select>
                <label>
                    Restore text{' '}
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
                    Download text draft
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
                                const first = values.findIndex((v) => v.toLowerCase().includes(query.toLowerCase()));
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
        </>
    );
}

export function DocumentDialog({ disabled }: { disabled: boolean }) {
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
                    Static preview only. Scripts and navigation are off. Download your text before closing. Nothing is
                    published or uploaded to the CMS.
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
                {busy && <p role="status">Reading local files…</p>}
                {error && <p role="alert">{error}</p>}
                {doc && <DocumentEditor doc={doc} />}
            </dialog>
        </>
    );
}
