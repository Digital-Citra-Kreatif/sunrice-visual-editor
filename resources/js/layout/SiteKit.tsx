import { Button } from '@imajiner/admin-sdk/ui';
import { Choice, Option } from './Choice';
import { useState } from 'react';
import { Sample } from './Library';
import { descendants, LayoutRequestError, layoutRequest, type Inline, type Section } from './model';
import { readKit, kitPayload, type KitPage } from './kitFiles';
import { t } from '../lib/i18n.ts';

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
        catch (reason) { fail(reason instanceof Error ? reason.message : t('The import did not work. Try again.')); }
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
                ? t('The review is out of date. Check which drafts were made, then start over with the missing pages only.')
                : reason instanceof Error ? reason.message : t('The import did not work. Try again.');
            throw new Error(item.page.name + ' · ' + detail);
        }
    }

    async function prepare(files: File[]) {
        const pages = await readKit(files);
        const targets = inline.kitUrl ? await layoutRequest<Record<string, Target>>(inline.kitUrl) : null;
        const items = pages.map(page => {
            const target = targets?.[page.name];
            if (targets && !target) throw new Error(t(':file has no page to go to. Check the file name, and whether you may open that page.', { file: page.name }));
            return { page, target, paths: [] };
        });
        await inspect(items, false);
    }

    async function inspect(items: Entry[], mapped: boolean) {
        const checked: Entry[] = [];
        for (const item of items) {
            announce(t('Checking :file…', { file: item.page.name }));
            const result = await request<Proof | { paths: string[] }>(item);
            if ('paths' in result) {
                if (mapped) throw new Error(t('Image paths changed. Choose files again.'));
                checked.push({ ...item, paths: result.paths });
            } else {
                if (descendants(result.tree).some(n => n.type === 'image' && (item.target?.images ?? inline.images)[n.field!]?.id !== n.media))
                    throw new Error(t('Image options changed. Reload before importing.'));
                checked.push({ ...item, proof: result });
            }
        }
        if (new Set(checked.flatMap(item => item.paths)).size > 24) throw new Error(t('These pages use more than 24 different images. Choose fewer pages at once.'));
        setEntries(checked);
    }

    async function create() {
        for (const [i, item] of entries.entries()) {
            if (item.href || !item.proof) continue;
            announce(t('Making a draft of :file…', { file: item.page.name }));
            const result = await request<{ workspace: string }>(item, item.proof.ticket);
            const next = new URL(location.href);
            if (item.target) next.searchParams.set('kit', item.target.key);
            next.searchParams.set('copy', result.workspace);
            setEntries(list => list.map((entry, j) => j === i ? { ...entry, href: next.href } : entry));
        }
    }

    return <>
        <p>{t('Choose 1–8 HTML files together with the CSS files they link to, 8 at most. If there is a _header.html or a _footer.html, every page gets it. Use the same image addresses in every file.')}</p>
        <p>{inline.kitUrl ? t('Filenames must match configured CMS pages. Drafts stay private.') : t('Each page becomes an independent private copy of this layout.')} {t('No pages are added to the CMS. Confirm within 3 minutes, and keep the links to the drafts before you close this.')}</p>
        {!entries.length && <label>{t('Website files · 500 KB together · 100 KB per page')}
            <input type="file" multiple accept=".html,.css" disabled={locked} onChange={event => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = '';
                if (files.length) void run(() => prepare(files));
            }}/>
        </label>}
        {current && !ready && <>
            <h3>{t('Match shared images')}</h3>
            {Array.from(paths, ([id, {path, target}]) => <label key={id}>{target && target.path + ' · '}{path}
                <Choice disabled={locked} value={matches[id] ?? ''} onChange={nextValue => setMatches({...matches, [id]:nextValue})}>
                    <Option value="">{t('Choose image…')}</Option>
                    {Object.entries(target?.images ?? inline.images).map(([key, image]) => <Option key={key} value={key}>{key} · #{image.id} {image.alt}</Option>)}
                </Choice>
            </label>)}
            <Button variant="outline" size="sm" disabled={locked || [...paths.keys()].some(id => !matches[id])} onClick={() => void run(() => inspect(entries, true))}>{t('Review pages')}</Button>
        </>}
        {ready && current.proof && <>
            <div className="sv-review">
                <div>
                    <h3>{t('Drafts made: :count of :total', { count: complete, total: entries.length })}</h3>
                    {entries.map(({ page, href, target }, i) => <div className="sv-row" key={page.name}>
                        <Button variant="outline" size="sm" aria-pressed={index === i} disabled={busy} onClick={() => select(i)}>{page.name}</Button>
                        {target && <span>→ {target.path} · {target.locale}</span>}
                        {href && <a href={href} target="_blank" rel="noopener noreferrer">{t('Open draft ↗')}</a>}
                    </div>)}
                    {current.paths.map(path => <p key={path}>{path} → {matches[(current.target?.key ?? '') + path]}</p>)}
                    {current.proof.warnings.map((note, i) => <p key={i}>{note}</p>)}
                </div>
                <div className="sv-proof"><h3>{t('Preview')} · {current.page.name}</h3><Sample key={index} node={current.proof.tree} inline={current.target ? {...inline, images:current.target.images} : inline}/></div>
            </div>
            {complete < entries.length && <Button size="sm" disabled={locked} onClick={() => void run(create)}>
                {complete ? t('Retry remaining drafts') : t('Create private drafts')}
            </Button>}
        </>}
        <p role="status">{status}</p>
        {error && <p role="alert">{error}</p>}
    </>;
}
