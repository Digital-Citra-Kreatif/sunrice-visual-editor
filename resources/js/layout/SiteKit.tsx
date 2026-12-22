import { useState } from 'react';
import { Sample } from './Library';
import { descendants, LayoutRequestError, layoutRequest, type Inline, type Section } from './model';
import { readKit, kitPayload, type KitPage } from './kitFiles';

type Proof = { tree: Section[]; warnings: string[]; ticket: string };
type Entry = { page: KitPage; paths: string[]; proof?: Proof; href?: string };

export function SiteKit({ url, inline, disabled, busy, pending }: {
    url: string; inline: Inline; disabled: boolean; busy: boolean; pending: (value: boolean) => void;
}) {
    const [entries, setEntries] = useState<Entry[]>([]);
    const [matches, setMatches] = useState<Record<string,string>>({});
    const [index, select] = useState(0);
    const [status, announce] = useState('');
    const [error, fail] = useState('');
    const current = entries[index];
    const complete = entries.filter(entry => entry.href).length;
    const paths = [...new Set(entries.flatMap(entry => entry.paths))];
    const ready = entries.length > 0 && entries.every(entry => entry.proof);
    const locked = busy || disabled;

    async function run(operation: () => Promise<void>) {
        if (locked) return;
        pending(true);
        fail('');
        try { await operation(); }
        catch (reason) { fail(reason instanceof Error ? reason.message : 'Import failed.'); }
        finally { pending(false); announce(''); }
    }

    async function request<T>(item: Entry, ticket = '') {
        try {
            return await layoutRequest<T>(url, kitPayload(item.page, item.paths, matches), undefined, ticket);
        } catch (reason) {
            const detail = reason instanceof LayoutRequestError && reason.status === 409
                ? 'Review changed or expired. Check saved copies, then start over with missing pages only.'
                : reason instanceof Error ? reason.message : 'Import failed.';
            throw new Error(item.page.name + ' · ' + detail);
        }
    }

    async function inspect(items: Entry[], mapped: boolean) {
        const checked: Entry[] = [];
        for (const item of items) {
            announce('Checking ' + item.page.name);
            const result = await request<Proof | { paths: string[] }>(item);
            if ('paths' in result) {
                if (mapped) throw new Error('Image paths changed. Choose files again.');
                checked.push({ ...item, paths: result.paths });
            } else {
                if (descendants(result.tree).some(n => n.type === 'image' && inline.images[n.field!]?.id !== n.media))
                    throw new Error('Image options changed. Reload before importing.');
                checked.push({ ...item, proof: result });
            }
        }
        if (new Set(checked.flatMap(item => item.paths)).size > 24) throw new Error('Use up to 24 distinct image paths per kit.');
        setEntries(checked);
    }

    async function create() {
        for (const [i, item] of entries.entries()) {
            if (item.href || !item.proof) continue;
            announce('Creating ' + item.page.name);
            const result = await request<{ workspace: string }>(item, item.proof.ticket);
            const next = new URL(location.href);
            next.searchParams.set('copy', result.workspace);
            setEntries(list => list.map((entry, j) => j === i ? { ...entry, href: next.href } : entry));
        }
    }

    return <>
        <p>Select 1–8 HTML fragments and up to 8 linked CSS files together. Optional _header.html and _footer.html wrap each page. Use the same relative paths throughout.</p>
        <p>Each page becomes an independent private copy of this layout. No routes or CMS pages are created. Confirm within 3 minutes. Save draft links before closing.</p>
        {!entries.length && <label>Site files · 500 KB total · 100 KB per assembled page
            <input type="file" multiple accept=".html,.css" disabled={locked} onChange={event => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = '';
                if (files.length) void run(async () => inspect((await readKit(files)).map(page => ({ page, paths: [] })), false));
            }}/>
        </label>}
        {current && !ready && <>
            <h3>Match shared images</h3>
            {paths.map(path => <label key={path}>{path}
                <select disabled={locked} value={matches[path] ?? ''} onChange={event => setMatches({...matches, [path]:event.target.value})}>
                    <option value="">Choose image…</option>
                    {Object.entries(inline.images).map(([key, image]) => <option key={key} value={key}>{key} · #{image.id} {image.alt}</option>)}
                </select>
            </label>)}
            <button disabled={locked || paths.some(path => !matches[path])} onClick={() => void run(() => inspect(entries, true))}>Review pages</button>
        </>}
        {ready && current.proof && <>
            <div className="sv-review">
                <div>
                    <h3>Pages · {complete} of {entries.length} created</h3>
                    {entries.map(({ page, href }, i) => <div className="sv-row" key={page.name}>
                        <button aria-pressed={index === i} disabled={busy} onClick={() => select(i)}>{page.name}</button>
                        {href && <a href={href} target="_blank" rel="noopener noreferrer">Open draft ↗</a>}
                    </div>)}
                    {current.paths.map(path => <p key={path}>{path} → {matches[path]}</p>)}
                    {current.proof.warnings.map((note, i) => <p key={i}>{note}</p>)}
                </div>
                <div className="sv-proof"><h3>Preview · {current.page.name}</h3><Sample key={index} node={current.proof.tree} inline={inline}/></div>
            </div>
            {complete < entries.length && <button className="sv-primary" disabled={locked} onClick={() => void run(create)}>
                {complete ? 'Retry remaining drafts' : 'Create private drafts'}
            </button>}
        </>}
        <p role="status">{status}</p>
        {error && <p role="alert">{error}</p>}
    </>;
}
