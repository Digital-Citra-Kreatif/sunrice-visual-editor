import { useState } from 'react';
import { Sample } from './Library';
import { descendants, LayoutRequestError, layoutRequest, type Inline, type Section } from './model';
import { readKit, kitPayload, type KitPage } from './kitFiles';

type Proof = { tree: Section[]; warnings: string[]; ticket: string };
type Target = { key: string; path: string; locale: string; images: Inline['images'] };
type Entry = { target?: Target; page: KitPage; paths: string[]; proof?: Proof; href?: string };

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
    const paths = new Map<string, { path: string; target?: Target }>();
    for (const { paths: local, target } of entries) {
        for (const path of local) paths.set((target?.key ?? '') + path, { path, target });
    }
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
            const endpoint = new URL(url, location.origin);
            if (item.target) endpoint.searchParams.set('kit', item.target.key);
            const fields = Object.fromEntries(item.paths.map(path => [path, matches[(item.target?.key ?? '') + path]]));
            return await layoutRequest<T>(endpoint.href, kitPayload(item.page, item.paths, fields), undefined, ticket);
        } catch (reason) {
            const detail = reason instanceof LayoutRequestError && reason.status === 409
                ? 'Review changed or expired. Check saved copies, then start over with missing pages only.'
                : reason instanceof Error ? reason.message : 'Import failed.';
            throw new Error(item.page.name + ' · ' + detail);
        }
    }

    async function prepare(files: File[]) {
        const pages = await readKit(files);
        const targets = inline.kitUrl ? await layoutRequest<Record<string, Target>>(inline.kitUrl) : null;
        const items = pages.map(page => {
            const target = targets?.[page.name];
            if (targets && !target) throw new Error(page.name + ' has no available CMS destination. Check the filename and page access.');
            return { page, target, paths: [] };
        });
        await inspect(items, false);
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
                if (descendants(result.tree).some(n => n.type === 'image' && (item.target?.images ?? inline.images)[n.field!]?.id !== n.media))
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
            if (item.target) next.searchParams.set('kit', item.target.key);
            next.searchParams.set('copy', result.workspace);
            setEntries(list => list.map((entry, j) => j === i ? { ...entry, href: next.href } : entry));
        }
    }

    return <>
        <p>Select 1–8 HTML fragments and up to 8 linked CSS files together. Optional _header.html and _footer.html wrap each page. Use the same relative paths throughout.</p>
        <p>{inline.kitUrl ? 'Filenames must match configured CMS pages. Drafts stay private.' : 'Each page becomes an independent private copy of this layout.'} No routes or CMS pages are created. Confirm within 3 minutes. Save draft links before closing.</p>
        {!entries.length && <label>Site files · 500 KB total · 100 KB per assembled page
            <input type="file" multiple accept=".html,.css" disabled={locked} onChange={event => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = '';
                if (files.length) void run(() => prepare(files));
            }}/>
        </label>}
        {current && !ready && <>
            <h3>Match shared images</h3>
            {Array.from(paths, ([id, {path, target}]) => <label key={id}>{target && target.path + ' · '}{path}
                <select disabled={locked} value={matches[id] ?? ''} onChange={event => setMatches({...matches, [id]:event.target.value})}>
                    <option value="">Choose image…</option>
                    {Object.entries(target?.images ?? inline.images).map(([key, image]) => <option key={key} value={key}>{key} · #{image.id} {image.alt}</option>)}
                </select>
            </label>)}
            <button disabled={locked || [...paths.keys()].some(id => !matches[id])} onClick={() => void run(() => inspect(entries, true))}>Review pages</button>
        </>}
        {ready && current.proof && <>
            <div className="sv-review">
                <div>
                    <h3>Pages · {complete} of {entries.length} created</h3>
                    {entries.map(({ page, href, target }, i) => <div className="sv-row" key={page.name}>
                        <button aria-pressed={index === i} disabled={busy} onClick={() => select(i)}>{page.name}</button>
                        {target && <span>→ {target.path} · {target.locale}</span>}
                        {href && <a href={href} target="_blank" rel="noopener noreferrer">Open draft ↗</a>}
                    </div>)}
                    {current.paths.map(path => <p key={path}>{path} → {matches[(current.target?.key ?? '') + path]}</p>)}
                    {current.proof.warnings.map((note, i) => <p key={i}>{note}</p>)}
                </div>
                <div className="sv-proof"><h3>Preview · {current.page.name}</h3><Sample key={index} node={current.proof.tree} inline={current.target ? {...inline, images:current.target.images} : inline}/></div>
            </div>
            {complete < entries.length && <button className="sv-primary" disabled={locked} onClick={() => void run(create)}>
                {complete ? 'Retry remaining drafts' : 'Create private drafts'}
            </button>}
        </>}
        <p role="status">{status}</p>
        {error && <p role="alert">{error}</p>}
    </>;
}
