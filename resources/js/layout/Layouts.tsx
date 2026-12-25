import { Head } from '@inertiajs/react';
import { useMemo, useEffect, useRef, useState } from 'react';
import { useDraft } from './draft';
import { changes, layoutRequest, type Revision, type Inline, type EntryDraft } from './model';
import { usePictures } from './usePictures';
import { Sections } from './Sections';
import { Workspace } from './Workspace';

export type Props = {
    recoveryKey: string;
    page: string;
    locale: string;
    workspace: string;
    editable: boolean;
    locked: { path: string; reason: string };
    base: Revision;
    head: Revision;
    stage: 'Draft' | 'In review' | 'Approved' | 'Active' | null;
    inbox: string[];
    fields: Record<string, string>;
    inline: Inline | null;
    media: Record<string, number>;
    release: {
        reviewer: boolean;
        publisher: boolean;
        readOnly: boolean;
        available: boolean;
        epoch: string | null;
        active: string | null;
        history: { id: string; revision: string; created_at: string }[];
        audit: { action: string; actor: string; revision: string | null; to_release: string | null; occurred_at: string }[];
    };
    endpoints: { save: string; preview: string; review: string; approve: string; activate: string; source: string };
};
type FrameData = { revision: string | null; html: string; css: string };
type PreviewData = FrameData & { releaseEligible: boolean; publishable: boolean; imported: boolean; approvalReceipt: string | null; previous?: FrameData | null };

function usePreview(endpoint: string, revision: string | null, generation: number, enabled: boolean, needTree = false, compareBaseline = false) {
    const [result, setResult] = useState<{ request: string; data?: PreviewData; error?: string; model?: Revision } | null>(null);
    const request = JSON.stringify([endpoint, revision, generation, needTree, compareBaseline]);
    useEffect(() => {
        if (!enabled) return;
        const cancel = new AbortController();
        const url = new URL(endpoint, location.origin);
        if (compareBaseline) url.searchParams.set('compare', 'baseline');
        if (!needTree) url.searchParams.set('compact', '1');
        if (revision) url.searchParams.set('revision', revision);
        void (async () => {
            try {
                const link = await layoutRequest<{ url: string; revision: Revision | Pick<Revision, 'id'> }>(url.href, undefined, cancel.signal);
                const data = await layoutRequest<PreviewData>(link.url, undefined, cancel.signal);
                if (data.revision !== revision || link.revision.id !== revision || (compareBaseline && data.previous !== null && data.previous?.revision !== null)) throw new Error('The preview returned a different revision.');
                if (!cancel.signal.aborted) setResult({ request, data, model: 'tree' in link.revision ? link.revision : undefined });
            } catch (failure) {
                if (!cancel.signal.aborted) setResult({ request, error: failure instanceof Error ? failure.message : 'Preview failed.' });
            }
        })();
        return () => cancel.abort();
    }, [endpoint, revision, request, enabled, needTree, compareBaseline]);
    return result?.request === request ? result : null;
}

function Preview({ label, data, width, compact }: { compact?: boolean; label: string; data?: FrameData; width: number }) {
    const container = useRef<HTMLDivElement>(null);
    const [scale, setScale] = useState(1);
    useEffect(() => {
        const observer = new ResizeObserver(([entry]) => setScale(Math.min(1, Math.max(1, entry.contentRect.width) / width)));
        if (container.current) observer.observe(container.current);
        return () => observer.disconnect();
    }, [width]);
    const [loaded, setLoaded] = useState<string | null>(null);
    const version = data ? data.revision ?? 'Git baseline layout' : null;
    const panelNonce = window.document.querySelector<HTMLMetaElement>('meta[property="csp-nonce"]')?.nonce ?? '';
    const nonce = /^[a-zA-Z0-9+/_=-]+$/.test(panelNonce) ? panelNonce : '';
    const styleSource = nonce ? "'nonce-" + nonce + "'" : "'unsafe-inline'";
    const document = data ? '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        + '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src ' + styleSource + '; font-src ' + location.origin + '/sve-fonts/; img-src ' + location.origin + '; base-uri \'none\'; form-action \'none\'">'
        + '<style' + (nonce ? ' nonce="' + nonce + '"' : '') + '>body{margin:0;font:16px/1.5 system-ui,sans-serif}' + data.css + '</style>' + data.html : null;
    return (
        <figure className="sve-layout-preview">
            <figcaption>{label} · {version && loaded === version ? compact && data?.revision ? 'Saved revision' : version : 'Loading preview…'}</figcaption>
            <div className="sve-layout-viewport" ref={container}>
                {document && <iframe key={version} title={label} sandbox="" referrerPolicy="no-referrer" onLoad={() => setLoaded(version)} srcDoc={document} style={{ width, height: (100 / scale) + '%', transform: 'scale(' + scale + ')' }} />}
            </div>
        </figure>
    );
}

export function Layouts(props: Props) {
    const { recoveryKey, page, locale, workspace, editable, base, head, inbox, fields, media, endpoints, locked, release } = props;
    const pageLabel = page === '/' ? 'Home' : page;
    const [entry, setEntry] = useState(props.inline?.entry ?? null);
    const [entryNotice, setEntryNotice] = useState('');
    async function saveTitle(title: string) {
        if (!props.inline || !entry) throw new Error('Entry editing unavailable.');
        const saved = await layoutRequest<EntryDraft>(props.inline.saveTitle, { scope: props.inline.scope, version: entry.version, title });
        setEntry(saved);
        setEntryNotice('CMS draft saved. Preview uses published content until CMS review and publication.');
    }
    const draft = useDraft('sunrice-layout:' + recoveryKey, editable, endpoints.save, workspace, head, props.inline?.scope);
    const { pictures, keep } = usePictures(props.inline?.mediaLibrary, locale, draft.tree);
    const [requestedRevision, setRequestedRevision] = useState<string | null>(null);
    const [selected, setSelected] = useState<string | null>(props.inline ? null : inbox[0] ?? null);
    const [width, setWidth] = useState(1024);
    const [generation, setGeneration] = useState(0);
    const [restore, setRestore] = useState('');
    const [notice, setNotice] = useState('');
    const [transitioning, setTransitioning] = useState(false);
    const [requesting, setRequesting] = useState(false);
    const restoreRevision = release.history.find(item => item.id === restore)?.revision;
    const current = restoreRevision ?? selected ?? draft.head.id;
    const [compare, setCompare] = useState(false);
    const [releases, setReleases] = useState(false);
    const inline = useMemo(() => props.inline && { ...props.inline, entry, pictures, keep }, [props.inline, entry, pictures, keep]);
    const studio = inline && !releases;
    const enabled = !studio || compare;
    const same = current === base.id;
    const compareBaseline = !same && base.id === null;
    const separate = usePreview(endpoints.preview, base.id, generation, enabled && !same && !compareBaseline);
    const proposed = usePreview(endpoints.preview, current, generation, enabled, !!(selected || restoreRevision), compareBaseline);
    const before = same ? proposed : compareBaseline ? {
        data: proposed?.data?.previous ?? undefined,
        error: proposed?.data?.previous === null ? 'The Git baseline could not be rendered.' : proposed?.error,
    } : separate;
    const after = selected || restoreRevision ? proposed?.model?.tree : draft.tree;
    const diff = (!studio || compare) && after ? changes(base.tree, after) : [];

    async function requestReview() {
        if (!draft.head.id || draft.dirty || requesting) return;
        setRequesting(true);
        try {
            await layoutRequest(endpoints.review, { revision: draft.head.id });
            setRequestedRevision(draft.head.id);
            setNotice(props.inline ? 'Review requested.' : 'Review requested for revision ' + draft.head.id + '.');
        } catch (error) {
            setNotice(error instanceof Error ? error.message : 'The review request failed.');
        } finally {
            setRequesting(false);
        }
    }

    async function transition(action: 'approve' | 'activate' | 'rollback') {
        if (transitioning) return;
        if (action === 'activate') {
            if (!release.publisher || !release.available || release.readOnly || restore || !selected ||
                !proposed?.data?.publishable || proposed.data.revision !== selected || draft.dirty || draft.busy || draft.conflict) return;
            if (!window.confirm('Publish the proposed layout for ' + pageLabel + ' (' + locale + ')?\nRevision ' + selected + '\nThis will replace the current layout for visitors.')) return;
        }
        setTransitioning(true);
        setNotice('');
        try {
            if (action === 'approve') {
                await layoutRequest(endpoints.approve, { revision: current, expected: release.epoch, receipt: proposed?.data?.approvalReceipt });
                setNotice('Approved revision ' + current + '.');
                if (release.publisher) setGeneration(value => value + 1);
            } else {
                const result = await layoutRequest<{ release: string | null }>(endpoints.activate, {
                    target: action === 'activate' ? current : restore || null,
                    expected: release.epoch,
                    rollback: action === 'rollback',
                });
                try {
                    sessionStorage.setItem('sunrice-layout-release:' + recoveryKey, result.release ? 'Active release ' + result.release + '.' : 'Git baseline restored.');
                } catch {
                    // The release state is persisted independently of the banner.
                }
                location.reload();
            }
        } catch (error) {
            setNotice(error instanceof Error ? error.message : 'The release request failed.');
        } finally {
            setTransitioning(false);
        }
    }

    useEffect(() => {
        const key = 'sunrice-layout-release:' + recoveryKey;
        try {
            const message = sessionStorage.getItem(key);
            if (message) {
                setNotice(message);
                sessionStorage.removeItem(key);
            }
        } catch {
            // The current release is shown from the server's page props.
        }
    }, [recoveryKey]);

    const previews = <section aria-label="Layout previews" className="sve-layout-comparison">
        {before?.error ? <p role="alert">{before.error}</p> : <Preview compact={!!studio} key={'before-' + generation} label="Previous" width={width} data={before?.data} />}
        {proposed?.error ? <p role="alert">{proposed.error}</p> : <Preview compact={!!studio} key={'proposed-' + generation + current} label="Proposed" width={width} data={proposed?.data} />}
    </section>;
    if (studio && inline) return <>
        <Head title="Layout drafts" />
        {inline.fontCss && <style nonce={document.querySelector<HTMLMetaElement>('meta[property="csp-nonce"]')?.nonce}>{inline.fontCss}</style>}
        <Workspace {...{ props, draft, width, setWidth, compare, saveTitle }} inline={inline}
            showReleases={() => { setSelected(inbox[0] ?? null); setReleases(true); }}
            notice={[notice, entryNotice].filter(Boolean).join(' ')} toggle={() => { setCompare(!compare); setGeneration(value => value + 1); }}
            stage={draft.head.id && draft.head.id === requestedRevision ? 'In review' : draft.head.id === head.id ? props.stage ?? 'Draft' : 'Draft'}
            review={() => void requestReview()}>
            <div className="sv-proof">
                <button onClick={() => setGeneration(value => value + 1)}>Refresh previews</button>
                <details><summary>Change summary</summary>{diff.map((line,index) => <p key={index}>{line}</p>)}</details>
                {draft.dirty && <p>Comparison shows the last saved draft.</p>}
                {previews}
            </div>
        </Workspace>
    </>;

    return (
        <main className="sve-layout-admin">
            <Head title="Layout drafts" />
            <header className="sve-layout-header">
                <div><a href={endpoints.source}>Visual editor</a><h1>Layout drafts</h1><p>{page} · {locale}{workspace === 'main' ? '' : ' · Private copy'}</p></div>
                <div className="sve-layout-actions">
                    <button type="button" aria-pressed={width >= 1024} onClick={() => setWidth(1024)}>Desktop</button>
                    <button type="button" aria-pressed={width === 768} onClick={() => setWidth(768)}>Tablet</button>
                    <button type="button" aria-pressed={width <= 390} onClick={() => setWidth(390)}>Phone</button>
                    <select aria-label="Preview width" value={width} onChange={event => setWidth(Number(event.target.value))}>
                        {[320, 390, 768, 1024, 1440].map(size => <option key={size} value={size}>{size} px</option>)}
                    </select>
                    <button type="button" onClick={() => setGeneration(value => value + 1)}>Refresh previews</button>
                </div>
            </header>
            <div className="sve-layout-body">
                <aside aria-label="Layout controls">
                    {props.inline && <button onClick={() => {
                        setSelected(null);
                        setRestore('');
                        setReleases(false);
                    }}>Back to canvas</button>}
                    {inbox.length > 0 && <label>Layout revisions<select value={selected ?? ''} onChange={event => setSelected(event.target.value || null)}>
                        <option value="">My draft or baseline</option>
                        {inbox.map(id => <option key={id} value={id}>{id}</option>)}
                    </select></label>}
                    <details className="sve-layout-section"><summary>Locked Blade · {locked.path}</summary><p>{locked.reason}</p></details>
                    {editable && !releases && selected === null && <>
                        <div className="sve-layout-actions">
                            <button type="button" disabled={!draft.canUndo} onClick={draft.undoEdit}>Undo</button>
                            <button type="button" disabled={!draft.canRedo} onClick={draft.redoEdit}>Redo</button>
                            <button type="button" disabled={!draft.dirty || draft.busy || !!draft.conflict} onClick={() => void draft.save()}>{draft.error ? 'Retry save' : 'Save draft'}</button>
                            <button type="button" disabled={!draft.head.id || draft.dirty || requesting} onClick={() => void requestReview()}>Request review</button>
                        </div>
                        <p role="status">{draft.busy ? 'Saving…' : draft.dirty ? 'Pending changes' : draft.head.id ? 'Draft saved' : 'Git baseline layout'}</p>
                        {draft.head.id && <p>Revision status · {draft.head.id === requestedRevision ? 'In review' : draft.head.id === head.id ? props.stage : 'Draft'}</p>}
                        {draft.error && <p role="alert">{draft.error}</p>}
                        {draft.recoveryUnavailable && <p role="alert">This browser could not store recovery data.</p>}
                        {draft.conflict && <section role="alert">
                            <p>Another tab saved revision {draft.conflict.id}. Your edits are still here.</p>
                            <ul>{changes(draft.conflict.tree, draft.tree).map((entry, index) => <li key={index}>{entry}</li>)}</ul>
                            <div className="sve-layout-actions">
                                <button type="button" disabled={draft.busy} onClick={() => void draft.save(crypto.randomUUID())}>Save as private copy</button>
                                <button type="button" disabled={draft.busy} onClick={draft.useLatest}>Load latest draft</button>
                            </div>
                        </section>}
                        <Sections inline={null} saveTitle={saveTitle} tree={draft.tree} fields={fields} media={media} onChange={draft.update} />
                    </>}
                    {selected && proposed?.data?.releaseEligible === false && <p role="status">Draft only · this revision cannot be activated.</p>}
                    {release.reviewer && selected !== null && <div className="sve-layout-actions">
                        <button type="button" disabled={!proposed?.data?.approvalReceipt || transitioning} onClick={() => void transition('approve')}>Approve revision</button>
                    </div>}
                    {release.publisher && <section aria-label="Publishing" className="sve-layout-section">
                        <p>{release.active ? 'Active release · ' + release.active : 'Active release · Git baseline'}</p>
                        {release.readOnly && <p>Read-only emergency mode</p>}
                        {!release.available && <p>Deployment through Git</p>}
                        {release.available && !release.readOnly && <div className="sve-layout-fields">
                            {!restore && <div>
                                <p role="status">{!selected ? 'Choose a reviewed revision.' : !proposed?.data ? 'Check the proposed preview.' :
                                    proposed.data.publishable ? 'Approved for ' + pageLabel + ' · ' + locale :
                                    'Publication unavailable. Check approval, changes and release settings.'}</p>
                                {proposed?.data?.publishable && proposed.data.imported && <p>This replaces the managed layout with the proposed import.</p>}
                                <button type="button" className="sve-publish" disabled={!selected || !proposed?.data?.publishable || proposed.data.revision !== selected || transitioning || draft.dirty || draft.busy || !!draft.conflict} onClick={() => void transition('activate')}>Publish now</button>
                            </div>}
                            <label>Restore layout<select value={restore} onChange={event => setRestore(event.target.value)}>
                                <option value="">Git baseline</option>
                                {release.history.filter(item => item.id !== release.active).map(item => <option key={item.id} value={item.id}>{item.created_at} · {item.id}</option>)}
                            </select></label>
                            <button type="button" disabled={transitioning || (!release.active && !restore)} onClick={() => void transition('rollback')}>Restore selected release</button>
                        </div>}
                        <details><summary>Release audit</summary>
                            <ul>{release.audit.map((event, index) => <li key={index}>{event.occurred_at} · {event.action} · account {event.actor}{event.revision ? ' · ' + event.revision : ''}</li>)}</ul>
                        </details>
                    </section>}
                    <p role="status">{notice}</p>
                    <details className="sve-layout-section" open={selected !== null}>
                        <summary>Change summary</summary>
                        {diff.length === 0 ? <p>No layout changes.</p> : <ul>{diff.map((entry, index) => <li key={index}>{entry}</li>)}</ul>}
                    </details>
                </aside>
                {previews}
            </div>
        </main>
    );
}
