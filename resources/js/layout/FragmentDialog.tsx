import type { Destination } from './DocumentTransfer';
import { DocumentDialog } from './DocumentDialog';
import { SiteKit } from './SiteKit';
import { asPicture, libraryFields, libraryId, lookUp } from './pictures';
import { GuidedImport } from './GuidedImport';
import { useRef, useState } from 'react';
import { Sample } from './Library';
import { descendants, presets, layoutRequest, type Inline, type Section } from './model';

type Report = { count: number; warnings: string[]; tree: Section[]; ticket: string };

export function FragmentDialog({ url, inline, disabled, destination }: { destination: Destination; url: string; inline: Inline; disabled: boolean }) {
    const dialog = useRef<HTMLDialogElement>(null);
    const files = useRef<HTMLInputElement>(null);
    const source = useRef('');
    const [mapping, setMapping] = useState<Record<string,string>>();
    const [report, review] = useState<Report>();
    const [busy, pending] = useState(false);
    const [error, message] = useState('');
    const [kit, site] = useState(false);
    const [guided, guide] = useState(false);
    function reset() {
        guide(false);
        site(false);
        if (files.current) files.current.value = '';
        source.current = '';
        setMapping(undefined);
        review(undefined);
        message('');
    }
    async function convert(html: string) {
        if (busy) return;
        message('');
        if (!html || html.length > 100000 || new TextEncoder().encode(html).length > 100000) {
            message('Paste a non-empty fragment up to 100 KB.');
            return;
        }
        pending(true);
        try {
            if (report) {
                const { workspace } = await layoutRequest<{ workspace: string }>(url, html, undefined, report.ticket);
                reset();
                const next = new URL(location.href);
                next.searchParams.set('copy', workspace);
                location.assign(next);
            } else {
                const selected = Array.from(files.current?.files ?? []);
                if (selected.length > 8 || selected.reduce((sum,f) => sum + f.size, 0) > 100000) throw new Error('Choose up to eight files within 100 KB.');
                const decoder = new TextDecoder('utf-8', { fatal: true });
                const bundle = mapping ? JSON.parse(source.current) : {
                    html, files: await Promise.all(selected.map(async file => ({
                        name: file.name, css: decoder.decode(await file.arrayBuffer()),
                    }))),
                };
                if (mapping || selected.length) html = JSON.stringify({ ...bundle, images: mapping });
                if (new TextEncoder().encode(html).length > 100000) throw new Error('HTML, CSS and image mappings together must fit within 100 KB including encoding.');
                const result = await layoutRequest<Report | { paths: string[] }>(url, html, undefined, '');
                if ('paths' in result) {
                    source.current = JSON.stringify(bundle);
                    setMapping(Object.fromEntries(result.paths.map(path => [path, ''])));
                    return;
                }
                const images = descendants(result.tree).filter(n => n.type === 'image');
                // Pictures of the media library are no fields of the page. The server has checked them; fetch them to show.
                const library = libraryFields(result.tree).map(field => libraryId(field)!);
                for (let i = 0; inline.mediaLibrary && i < library.length; i += 100) {
                    for (const item of await lookUp(inline.mediaLibrary, library.slice(i, i + 100))) {
                        const picture = asPicture(item, inline.locale);
                        if (typeof picture !== 'string') inline.keep?.(picture);
                    }
                }
                if (images.some(n => libraryId(n.field) === undefined && inline.images[n.field!]?.id !== n.media)) {
                    throw new Error('Image options changed. Reload before importing.');
                }
                source.current = html;
                setMapping(undefined);
                review(result);
            }
        } catch (reason) {
            message(reason instanceof Error ? reason.message : 'Import failed. Please retry.');
        } finally {
            pending(false);
        }
    }
    return <>
        <button aria-haspopup="dialog" disabled={disabled} onClick={() => dialog.current?.showModal()}>Import HTML</button>
        <dialog className="sv-library sv-import" aria-label="Import HTML" ref={dialog} onClose={() => { if (!dialog.current?.open) reset(); }} onPaste={event => { if (!kit && !guided && !report && !mapping && !busy) { event.preventDefault(); void convert(event.clipboardData.getData('text/plain')); } }}
            onKeyDown={event => event.stopPropagation()} onCancel={event => { if (busy) event.preventDefault(); }}>
            <div className="sv-row"><h2>{guided ? 'Import a website' : kit ? 'Import several pages' : report ? 'Review conversion' : mapping ? 'Match images' : 'Import static HTML'}</h2><strong>{guided ? 'Private draft' : kit ? 'Private drafts' : report ? 'Private draft · 2 / 2' : 'Private draft · 1 / 2'}</strong></div>
            {guided ? <GuidedImport inline={inline} page={destination.page} disabled={disabled} pending={pending} back={() => guide(false)}/> : kit ? <SiteKit {...{url, inline, disabled, busy, pending}}/> : report ? <div className="sv-review">
                <div>
                    <h3>Proposed bindings</h3>
                    <p>Text stays local. No CMS fields change.</p>
                    {descendants(report.tree).filter(n => n.type === 'image').map(n => <p key={n.id}>Image → {n.field} · #{n.media}</p>)}
                    <h3>Conversion notes · {report.warnings.length}</h3>
                    {report.warnings.map((note, i) => <p key={i}>{note}</p>)}
                    <h3>{report.count} nodes → {descendants(report.tree).length} editable blocks</h3>
                    <ol>{descendants(report.tree).map(node => <li key={node.id}>{node.element || (node.type === 'image' || node.type === 'card' || node.type==='fragment' ? node.type : presets[node.type][0])} {node.version && '· v' + node.version}
                        {node.href && ' → ' + node.href}{node.children.length ? ' · ' + node.children.length + (node.children.length === 1 ? ' child' : ' children') : ''}</li>)}</ol>
                </div>
                <div className="sv-proof"><h3>Preview · {report.tree[0]?.element ? 'Imported styles' : 'Library styles'}</h3><Sample node={report.tree} inline={inline}/></div>
            </div> : mapping ? <>
                <p>Choose a published image for each path. Repeated paths use the same image. Files are never fetched.</p>
                {Object.entries(mapping).map(([path, field]) => <label key={path} style={{overflowWrap:'anywhere'}}>{path}
                    <select disabled={busy} value={field} onChange={event => setMapping({...mapping, [path]:event.target.value})}>
                        <option value="">Choose image…</option>
                        {Object.entries(inline.images).map(([key, image]) =>
                            <option key={key} value={key}>{key} · #{image.id} {image.alt}</option>)}
                    </select>
                </label>)}
            </> : <>
                <button className="sv-primary" disabled={busy} onClick={() => { reset(); guide(true); }}>Import a website folder</button>
                <p>A finished design with its photos, in three steps. You see what comes along before anything is made.</p>
                <button disabled={busy} onClick={() => {reset(); site(true);}}>Import several pages</button>
                <DocumentDialog destination={destination} disabled={busy || disabled}/>
                <h3>Paste HTML</h3>
                <p>Creates a separate copy. Your current draft stays here.</p>
                <label>Linked CSS files (optional)
                    <input ref={files} type="file" multiple accept=".css" disabled={busy} onChange={() => message('')}/>
                </label>
                <p>Choose all files first, then paste HTML including its stylesheet links. Filenames must match exactly. Links set the order. Nothing is fetched.</p>
                <button className="sv-paste" disabled={busy} onClick={event => event.currentTarget.focus()}>
                    {busy ? 'Checking fragment…' : 'Focus here and paste HTML with Ctrl + V or ⌘ V'}
                </button>
                <p>100 KB combined maximum · 500 parts · 20 levels</p>
                <p>Use closed, lowercase tags and quoted attributes. Pair a heading with a paragraph, group cards in articles or lists, and use local paths for links. Remove scripts. Simple linked and inline styles are mapped to editable blocks. Use hex colors, pixel lengths and auto-fit grids. Classes and IDs are used only for matching.</p>
                <p>{Object.keys(inline.images).length ? 'Use local image paths and match them after pasting, or write the name of an image of this page, such as ' : 'No published images available.'}
                    {Object.keys(inline.images).map(key => <code key={key}>{`<img src="${key}"> `}</code>)}</p>
            </>}
            {error && <p role="alert">{error}</p>}
            <div className="sv-row">
                <button disabled={busy} onClick={() => dialog.current?.close()}>{kit ? 'Close' : 'Cancel'}</button>
                {kit && <button disabled={busy} onClick={reset}>Start over</button>}
                {mapping && <><button disabled={busy} onClick={reset}>Paste again</button>
                    <button className="sv-primary" disabled={busy || disabled || Object.values(mapping).includes('')} onClick={() => void convert(source.current)}>Review matches</button></>}
                {report && <><button disabled={busy} onClick={reset}>Paste again</button>
                    <button className="sv-primary" disabled={busy || disabled} onClick={() => void convert(source.current)}>{busy ? 'Creating…' : 'Create private draft'}</button></>}
            </div>
        </dialog>
    </>;
}
