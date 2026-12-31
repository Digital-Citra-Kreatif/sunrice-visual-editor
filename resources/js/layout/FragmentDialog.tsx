import { Button } from '@imajiner/admin-sdk/ui';
import { Choice, Option } from './Choice';
import { PanelDialog } from './PanelDialog';
import type { Destination } from './DocumentTransfer';
import { DocumentDialog } from './DocumentDialog';
import { SiteKit } from './SiteKit';
import { asPicture, libraryFields, libraryId, lookUp } from './pictures';
import { GuidedImport } from './GuidedImport';
import { useRef, useState } from 'react';
import { Sample } from './Library';
import { descendants, layoutRequest, type Inline, type Section } from './model';
import { t } from '../lib/i18n.ts';
import { kind } from './names';

type Report = { count: number; warnings: string[]; tree: Section[]; ticket: string };

export function FragmentDialog({ url, inline, disabled, destination }: { destination: Destination; url: string; inline: Inline; disabled: boolean }) {
    const [visible, show] = useState(false);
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
            message(t('Paste HTML of up to 100 KB.'));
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
                if (selected.length > 8 || selected.reduce((sum,f) => sum + f.size, 0) > 100000) throw new Error(t('Choose up to eight files within 100 KB.'));
                const decoder = new TextDecoder('utf-8', { fatal: true });
                const bundle = mapping ? JSON.parse(source.current) : {
                    html, files: await Promise.all(selected.map(async file => ({
                        name: file.name, css: decoder.decode(await file.arrayBuffer()),
                    }))),
                };
                if (mapping || selected.length) html = JSON.stringify({ ...bundle, images: mapping });
                if (new TextEncoder().encode(html).length > 100000) throw new Error(t('The HTML, the CSS and the chosen images are too large together. 100 KB is the most.'));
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
                    throw new Error(t('Image options changed. Reload before importing.'));
                }
                source.current = html;
                setMapping(undefined);
                review(result);
            }
        } catch (reason) {
            message(reason instanceof Error ? reason.message : t('The import did not work. Try again.'));
        } finally {
            pending(false);
        }
    }
    return <>
        <Button variant="outline" size="sm" aria-haspopup="dialog" disabled={disabled} onClick={() => show(true)}>{t('Import HTML')}</Button>
        <PanelDialog open={visible} close={() => { show(false); reset(); }} busy={busy} className="sv-library sv-import" title={t('Import HTML')} onPaste={event => { if (!kit && !guided && !report && !mapping && !busy) { event.preventDefault(); void convert(event.clipboardData.getData('text/plain')); } }}>
            <div className="sv-row"><h2>{guided ? t('Import a website') : kit ? t('Import several pages') : report ? t('Review conversion') : mapping ? t('Match images') : t('Import HTML')}</h2><strong>{guided ? t('Private draft') : kit ? t('Private drafts') : report ? t('Private draft · 2 / 2') : t('Private draft · 1 / 2')}</strong></div>
            {guided ? <GuidedImport inline={inline} page={destination.page} disabled={disabled} pending={pending} back={() => guide(false)}/> : kit ? <SiteKit {...{url, inline, disabled, busy, pending}}/> : report ? <div className="sv-review">
                <div>
                    <h3>{t('Where the images come from')}</h3>
                    <p>{t('Text stays local. No CMS fields change.')}</p>
                    {descendants(report.tree).filter(n => n.type === 'image').map(n => <p key={n.id}>{t('Image')} → {n.field} · #{n.media}</p>)}
                    <h3>{t('Notes on the import')} · {report.warnings.length}</h3>
                    {report.warnings.map((note, i) => <p key={i}>{note}</p>)}
                    <h3>{t(':count parts of the file became :blocks editable blocks', { count: report.count, blocks: descendants(report.tree).length })}</h3>
                    <ol>{descendants(report.tree).map(node => <li key={node.id}>{kind(node)}
                        {node.href && ' → ' + node.href}{node.children.length ? ' · ' + (node.children.length === 1 ? t('1 block inside') : t(':count blocks inside', { count: node.children.length })) : ''}</li>)}</ol>
                </div>
                <div className="sv-proof"><h3>{t('Preview')} · {report.tree[0]?.element ? t('Imported styles') : t('Library styles')}</h3><Sample node={report.tree} inline={inline}/></div>
            </div> : mapping ? <>
                <p>{t('Choose a published image for each path. Repeated paths use the same image. Files are never fetched.')}</p>
                {Object.entries(mapping).map(([path, field]) => <label key={path} style={{overflowWrap:'anywhere'}}>{path}
                    <Choice disabled={busy} value={field} onChange={nextValue => setMapping({...mapping, [path]:nextValue})}>
                        <Option value="">{t('Choose image…')}</Option>
                        {Object.entries(inline.images).map(([key, image]) =>
                            <Option key={key} value={key}>{key} · #{image.id} {image.alt}</Option>)}
                    </Choice>
                </label>)}
            </> : <>
                <Button size="sm" disabled={busy} onClick={() => { reset(); guide(true); }}>{t('Import a website folder')}</Button>
                <p>{t('A finished design with its photos, in three steps. You see what comes along before anything is made.')}</p>
                <Button variant="outline" size="sm" disabled={busy} onClick={() => {reset(); site(true);}}>{t('Import several pages')}</Button>
                <DocumentDialog destination={destination} disabled={busy || disabled}/>
                <h3>{t('Paste HTML')}</h3>
                <p>{t('Creates a separate copy. Your current draft stays here.')}</p>
                <label>{t('Linked CSS files (optional)')}
                    <input ref={files} type="file" multiple accept=".css" disabled={busy} onChange={() => message('')}/>
                </label>
                <p>{t('Choose all files first, then paste HTML including its stylesheet links. Filenames must match exactly. Links set the order. Nothing is fetched.')}</p>
                <Button variant="outline" size="sm" className="sv-paste" disabled={busy} onClick={event => event.currentTarget.focus()}>
                    {busy ? t('Checking the HTML…') : t('Focus here and paste HTML with Ctrl + V or ⌘ V')}
                </Button>
                <details><summary>{t('More options')}</summary>
                    <p>{t('Up to 100 KB of HTML and CSS together. Scripts stay behind. A heading with a paragraph under it, cards in a list, and links to pages of this site come along best.')}</p>
                    <p>{Object.keys(inline.images).length ? t('Images are matched after pasting. Or write the name of an image of this page, such as:') : t('This page has no published images to match with.')}
                        {Object.keys(inline.images).map(key => <code key={key}>{`<img src="${key}"> `}</code>)}</p>
                </details>
            </>}
            {error && <p role="alert">{error}</p>}
            <div className="sv-row">
                <Button variant="outline" size="sm" disabled={busy} onClick={() => { show(false); reset(); }}>{kit ? t('Close') : t('Cancel')}</Button>
                {kit && <Button variant="outline" size="sm" disabled={busy} onClick={reset}>{t('Start over')}</Button>}
                {mapping && <><Button variant="outline" size="sm" disabled={busy} onClick={reset}>{t('Paste again')}</Button>
                    <Button size="sm" disabled={busy || disabled || Object.values(mapping).includes('')} onClick={() => void convert(source.current)}>{t('Review matches')}</Button></>}
                {report && <><Button variant="outline" size="sm" disabled={busy} onClick={reset}>{t('Paste again')}</Button>
                    <Button size="sm" disabled={busy || disabled} onClick={() => void convert(source.current)}>{busy ? t('Creating…') : t('Create private draft')}</Button></>}
            </div>
        </PanelDialog>
    </>;
}
