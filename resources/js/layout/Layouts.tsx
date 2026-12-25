import { Head } from '@inertiajs/react';
import { useMemo, useEffect, useRef, useState } from 'react';
import { useDraft } from './draft';
import { changes, layoutRequest, type Revision, type Inline, type EntryDraft } from './model';
import { usePictures } from './usePictures';
import { withFonts } from './previewFonts';
import { frameDocument, type FrameData } from './previewFrame';
import { moment, published, undoes, versionName, type Version } from './names';
import { AskForChanges, RequestReview, ReturnedNotice } from './ReviewNotes';
import { LiveNotice, NewerNotice, type Live, type Newer } from './LiveNotice';
import { PagePicker } from './PagePicker';
import { largePhotos, missingPictures, pageTitle, type PageLink } from './pages';
import { Sections } from './Sections';
import { Workspace } from './Workspace';

export type Props = {
    recoveryKey: string;
    page: string;
    /** What the CMS calls the page now. */
    title: string | null;
    locale: string;
    workspace: string;
    editable: boolean;
    /** An imported page on a site where imports are off: their copy of it, or without one the live page. */
    received: boolean;
    /** Where someone who has no draft beside a received page starts one of this site's own. */
    start: string | null;
    locked: { path: string; reason: string };
    base: Revision;
    head: Revision;
    /** The live page was published after this draft was started. `url` when it has to be opened as another draft. */
    newer: Newer | null;
    stage: 'Draft' | 'In review' | 'Changes asked for' | 'Approved' | 'Active' | null;
    /** Every page this person has a part in; empty when there is only this one. */
    pages: PageLink[];
    inbox: string[];
    /** The version of theirs that the reviewer sent back, until they send another. */
    returned: string | null;
    /** Every version named on this page. */
    versions: Record<string, Version>;
    fields: Record<string, string>;
    inline: Inline | null;
    media: Record<string, number>;
    release: {
        reviewer: boolean;
        publisher: boolean;
        readOnly: boolean;
        available: boolean;
        /** Why nothing can be published now, for who would. */
        refusal: string | null;
        epoch: string | null;
        active: string | null;
        /** What visitors get of the published version now. */
        live: Live | null;
        history: { id: string; revision: string; created_at: string; by: string | null }[];
        audit: { action: string; by: string; revision: string | null; occurred_at: string }[];
    };
    endpoints: { save: string; preview: string; review: string; approve: string; return: string; activate: string; source: string | null };
};
const actions: Record<string, string> = { approve: 'Approved', activate: 'Published', 'activate-over': 'Published over a newer page', rollback: 'Restored', return: 'Sent back', receive: 'Received from another copy of the site' };
/** Going back to the page as the developer made it, which has no release. */
const ORIGINAL = 'original';
type PreviewData = FrameData & { releaseEligible: boolean; publishable: boolean; imported: boolean; approvalReceipt: string | null; overtakes?: { release: string; at: string } | null; uncopied?: number; notes?: string[]; previous?: FrameData | null };

function usePreview(endpoint: string, revision: string | null, generation: number, enabled: boolean, needTree = false, compareBaseline = false, release: string | null = null) {
    const [result, setResult] = useState<{ request: string; data?: PreviewData; error?: string; model?: Revision } | null>(null);
    const request = JSON.stringify([endpoint, revision, generation, needTree, compareBaseline, release]);
    useEffect(() => {
        if (!enabled) return;
        const cancel = new AbortController();
        const url = new URL(endpoint, location.origin);
        if (compareBaseline) url.searchParams.set('compare', 'baseline');
        if (!needTree) url.searchParams.set('compact', '1');
        if (release) url.searchParams.set('release', release);
        else if (revision) url.searchParams.set('revision', revision);
        void (async () => {
            try {
                const link = await layoutRequest<{ url: string; revision: Revision | Pick<Revision, 'id'> }>(url.href, undefined, cancel.signal);
                const data = await layoutRequest<PreviewData>(link.url, undefined, cancel.signal);
                if (data.revision !== revision || link.revision.id !== revision || (compareBaseline && data.previous !== null && data.previous?.revision !== null)) throw new Error('The preview returned a different revision.');
                const { previous } = data;
                await Promise.all([withFonts(data.css).then(css => { data.css = css; }), previous && withFonts(previous.css).then(css => { previous.css = css; })]);
                if (!cancel.signal.aborted) setResult({ request, data, model: 'tree' in link.revision ? link.revision : undefined });
            } catch (failure) {
                if (!cancel.signal.aborted) setResult({ request, error: failure instanceof Error ? failure.message : 'Preview failed.' });
            }
        })();
        return () => cancel.abort();
    }, [endpoint, revision, request, enabled, needTree, compareBaseline, release]);
    return result?.request === request ? result : null;
}

function Preview({ label, name, data, width, shown }: { label: string; name: string; data?: FrameData; width: number; shown?(data?: FrameData): void }) {
    const container = useRef<HTMLDivElement>(null);
    const [scale, setScale] = useState(1);
    useEffect(() => {
        const observer = new ResizeObserver(([entry]) => setScale(Math.min(1, Math.max(1, entry.contentRect.width) / width)));
        if (container.current) observer.observe(container.current);
        return () => observer.disconnect();
    }, [width]);
    const [loaded, setLoaded] = useState<string | null>(null);
    const version = data ? data.revision ?? 'original' : null;
    // Each answer is drawn in a frame of its own. The same page again would not load again, and never count as drawn.
    const drawing = useRef({ data, turn: 0 });
    if (drawing.current.data !== data) drawing.current = { data, turn: drawing.current.turn + 1 };
    const panelNonce = window.document.querySelector<HTMLMetaElement>('meta[property="csp-nonce"]')?.nonce ?? '';
    const document = data ? frameDocument(data, location.origin, panelNonce) : null;
    return (
        <figure className="sve-layout-preview">
            <figcaption>{label === 'Previous' ? 'Live now' : label} · {version && loaded === version ? name : 'Loading preview…'}</figcaption>
            <div className="sve-layout-viewport" ref={container}>
                {document && <iframe key={drawing.current.turn} title={label} sandbox="" referrerPolicy="no-referrer" onLoad={() => { setLoaded(version); shown?.(data); }} srcDoc={document} style={{ width, height: (100 / scale) + '%', transform: 'scale(' + scale + ')' }} />}
            </div>
        </figure>
    );
}

/** The version to look at first: one that is neither live nor sent back, if there is one. */
const waiting = ({ inbox, versions, base }: Props) => inbox.find(id => id !== base.id && !versions[id]?.returned) ?? inbox[0] ?? null;

export function Layouts(props: Props) {
    const { recoveryKey, page, locale, workspace, editable, base, head, inbox, fields, media, endpoints, locked, release } = props;
    const pageLabel = pageTitle(props);
    const where = '“' + pageLabel + '” (' + page + ', ' + locale + ')';
    const [entry, setEntry] = useState(props.inline?.entry ?? null);
    const [entryNotice, setEntryNotice] = useState('');
    async function saveTitle(title: string) {
        if (!props.inline || !entry) throw new Error('Entry editing unavailable.');
        const saved = await layoutRequest<EntryDraft>(props.inline.saveTitle, { scope: props.inline.scope, version: entry.version, title });
        setEntry(saved);
        setEntryNotice('CMS draft saved. Preview uses published content until CMS review and publication.');
    }
    const draft = useDraft('sunrice-layout:' + recoveryKey, editable, endpoints.save, workspace, head, { release: release.active, tree: base.tree }, props.inline?.scope);
    const { pictures, keep } = usePictures(props.inline?.mediaLibrary, locale, draft.tree);
    const [requestedRevision, setRequestedRevision] = useState<string | null>(null);
    const [selected, setSelected] = useState<string | null>(props.inline ? null : waiting(props));
    const [width, setWidth] = useState(1024);
    const [generation, setGeneration] = useState(0);
    // The preview that has been drawn, and not another one of the same version: nobody approves or publishes a page they could not see yet.
    const [seen, setSeen] = useState<FrameData>();
    const [restore, setRestore] = useState('');
    const [notice, setNotice] = useState('');
    const [transitioning, setTransitioning] = useState(false);
    const [requesting, setRequesting] = useState(false);
    const named = (id: string | null) => versionName(id, props.versions[id ?? '']);
    // What this reviewer sent back, or approved after all, since the page was opened.
    const [answered, answer] = useState<Record<string, Version['returned']>>({});
    // The preview that was approved, by its receipt: a fresh one may show other content, and need approval again.
    const [approved, setApproved] = useState<string | null>(null);
    const [compare, setCompare] = useState(false);
    const [releases, setReleases] = useState(false);
    const restoreRevision = release.history.find(item => item.id === restore)?.revision;
    // Without a version chosen or a draft of their own, nothing is proposed: what is live is all there is to see.
    const current = restore === ORIGINAL ? null : restoreRevision ?? selected ?? draft.head.id ?? base.id;
    const inline = useMemo(() => props.inline && { ...props.inline, entry, pictures, keep }, [props.inline, entry, pictures, keep]);
    const studio = inline && !releases;
    const enabled = !studio || compare;
    const same = current === base.id;
    // A live version that can't be shown is drawn from its sections instead, so that it can be published again.
    const broken = release.live?.state === 'original';
    const candidate = restore === ORIGINAL ? null : restore || (same && !broken ? release.active : null);
    // A published version comes from its release, which has no original page beside it: that one is asked for on its own.
    const compareBaseline = current !== null && (broken || (!same && base.id === null)) && !candidate;
    const separate = usePreview(endpoints.preview, base.id, generation, enabled && !same && !broken && !compareBaseline, false, false, release.active);
    const proposed = usePreview(endpoints.preview, current, generation, enabled, !!(selected || restore), compareBaseline, candidate);
    const before = compareBaseline ? {
        data: proposed?.data?.previous ?? undefined,
        error: proposed?.data?.previous === null ? 'The original page could not be rendered.' : proposed?.error,
    } : broken ? { data: undefined, error: 'Visitors get the page as your developer built it. Open the site to see it.' } : same ? proposed : separate;
    const overtakes = selected && proposed?.data?.overtakes;
    // Whose version it would undo it with: the one that is looked at, or a received one of their own.
    const undone = overtakes ? undoes(overtakes.at, props.versions[selected], props.versions[base.id ?? ''])
        : !selected && props.received && props.newer ? undoes(props.newer.at, props.versions[head.id ?? ''], props.versions[base.id ?? '']) : null;
    // What is missing on an earlier version is known once it is drawn. One that can't be drawn, or not within ten seconds, doesn't hold up an emergency.
    const [waited, setWaited] = useState('');
    useEffect(() => {
        if (!restore) return;
        const timer = setTimeout(() => setWaited(restore), 10000);
        return () => { clearTimeout(timer); setWaited(''); };
    }, [restore]);
    const restoring = !!restore && restore !== ORIGINAL && !proposed && waited !== restore;
    const large = selected && !restore && proposed?.data?.uncopied ? largePhotos(proposed.data.uncopied) : null;
    const after = selected || restore ? proposed?.model?.tree : editable || draft.head.id ? draft.tree : base.tree;
    const diff = (!studio || compare) && after ? changes(base.tree, after) : [];

    /** Answers why it did not work, for the dialog that is still open then. */
    async function requestReview(name: string): Promise<string | undefined> {
        if (!draft.head.id || draft.dirty || requesting) return 'Your latest changes are still being saved. Try again in a moment.';
        setRequesting(true);
        try {
            await layoutRequest(endpoints.review, { revision: draft.head.id, name });
            setRequestedRevision(draft.head.id);
            setNotice('Sent for review. Visitors still see the live page until this is approved and published.');
        } catch (error) {
            return error instanceof Error ? error.message : 'The review request failed.';
        } finally {
            setRequesting(false);
        }
    }

    const returned = (id: string) => id in answered ? answered[id] : props.versions[id]?.returned ?? null;
    async function sendBack(note: string) {
        if (!selected || transitioning) return;
        setTransitioning(true);
        setNotice('');
        try {
            const back = await layoutRequest<{ returned: NonNullable<Version['returned']> }>(endpoints.return, { revision: selected, note });
            answer(value => ({ ...value, [selected]: back.returned }));
            setApproved(null);
            setGeneration(value => value + 1);
            setNotice('Sent back. The designer sees your note on the canvas.');
        } catch (error) {
            setNotice(error instanceof Error ? error.message : 'The version could not be sent back.');
        } finally {
            setTransitioning(false);
        }
    }

    async function transition(action: 'approve' | 'activate' | 'rollback') {
        if (transitioning) return;
        if (action === 'activate') {
            if (!release.publisher || !release.available || release.readOnly || restore || !selected ||
                !proposed?.data?.publishable || proposed.data.revision !== selected || draft.dirty || draft.busy || draft.conflict) return;
            if (!window.confirm('Publish the version from ' + named(selected) + ' on ' + where + '?\nVisitors see it at once, in place of the page that is live now.'
                + (undone ? '\n\n' + undone.title + ' ' + undone.text : '') + (large ? '\n\n' + large : ''))) return;
        }
        if (action === 'rollback' && restoring) return;
        if (action === 'rollback' && !window.confirm('Put ' + (restoreRevision ? 'the version from ' + named(restoreRevision) : 'the original page')
            + ' back on ' + where + '?\nVisitors see it at once, in place of the page that is live now.'
            + (restore === ORIGINAL ? '' : missingPictures(proposed)))) return;
        setTransitioning(true);
        setNotice('');
        try {
            if (action === 'approve') {
                await layoutRequest(endpoints.approve, { revision: current, expected: release.epoch, receipt: proposed?.data?.approvalReceipt, returned: current && returned(current)?.at });
                if (current) answer(value => ({ ...value, [current]: null }));
                setApproved(proposed?.data?.approvalReceipt ?? null);
                setNotice('Approved. ' + (release.publisher ? 'You can publish it now.' : 'Someone who may publish can now put it live.'));
                if (release.publisher) setGeneration(value => value + 1);
            } else {
                const result = await layoutRequest<{ release: string | null; visible: boolean }>(endpoints.activate, {
                    target: action === 'activate' ? current : restore === ORIGINAL ? null : restore,
                    expected: release.epoch,
                    rollback: action === 'rollback',
                    ...(action === 'activate' && overtakes ? { replace: overtakes.release } : {}),
                });
                try {
                    sessionStorage.setItem('sunrice-layout-release:' + recoveryKey, published(action === 'activate', result));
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

    const receipt = proposed?.data?.approvalReceipt;
    const standing = !!receipt && (receipt === approved || !!proposed?.data?.publishable);
    // The live page beside itself says nothing. Where visitors don't get it, it is what they would see.
    const single = same && !broken;
    const previews = <section aria-label="Layout previews" className="sve-layout-comparison">
        {before?.error ? <p role="alert">{before.error}</p> : <Preview name={named(before?.data?.revision ?? null)} key={'before-' + generation} label="Previous" width={width} data={before?.data} shown={single ? setSeen : undefined} />}
        {!single && (proposed?.error ? <p role="alert">{proposed.error}</p> : <Preview name={studio && proposed?.data?.revision ? 'Your saved draft' : named(proposed?.data?.revision ?? null)} key={'proposed-' + generation + current} label="Proposed" width={width} data={proposed?.data} shown={setSeen} />)}
    </section>;
    if (studio && inline) return <>
        <Head title="Visual editor" />
        {inline.fontCss && <style nonce={document.querySelector<HTMLMetaElement>('meta[property="csp-nonce"]')?.nonce}>{inline.fontCss}</style>}
        <Workspace {...{ props, draft, width, setWidth, compare, saveTitle }} inline={inline} newer={<>{props.returned && !requestedRevision && <ReturnedNotice version={props.versions[props.returned]} name={named(props.returned)} />}<NewerNotice newer={props.newer} draft={draft} base={base} release={release.active} /></>}
            showReleases={() => { setSelected(waiting(props)); setReleases(true); }}
            notice={[notice, entryNotice].filter(Boolean).join(' ')} toggle={() => { setCompare(!compare); setGeneration(value => value + 1); }}
            stage={draft.head.id && draft.head.id === requestedRevision ? 'In review' : draft.head.id === head.id ? props.stage ?? 'Draft' : 'Draft'}
            review={requestReview}>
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
                <div><a href={Sunrice.adminUrl()}><span aria-hidden>←</span> Admin</a><h1>Layout drafts</h1><p>{props.pages.length ? <PagePicker pages={props.pages} /> : pageLabel + ' · ' + locale.toUpperCase()}{workspace === 'main' ? '' : ' · Private copy'}</p></div>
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
                    {inbox.length > 0 && <label>Version to review<select value={selected ?? ''} onChange={event => setSelected(event.target.value || null)}>
                        <option value="">{editable ? 'My own draft' : 'Choose a version…'}</option>
                        {inbox.map(id => <option key={id} value={id}>{named(id)}{id === base.id ? ' · live now' : returned(id) ? ' · sent back' : ''}</option>)}
                    </select></label>}
                    {editable && !releases && selected === null && <>
                        <div className="sve-layout-actions">
                            <button type="button" disabled={!draft.canUndo} onClick={draft.undoEdit}>Undo</button>
                            <button type="button" disabled={!draft.canRedo} onClick={draft.redoEdit}>Redo</button>
                            <button type="button" disabled={!draft.dirty || draft.busy || !!draft.conflict} onClick={() => void draft.save()}>{draft.error ? 'Retry save' : 'Save draft'}</button>
                            <RequestReview label="Request review" disabled={!draft.head.id || draft.dirty || requesting} send={requestReview} />
                        </div>
                        <p role="status">{draft.busy ? 'Saving…' : draft.dirty ? 'Unsaved changes' : draft.head.id ? 'Draft saved' : 'No changes yet'}</p>
                        {draft.head.id && <p>Status · {draft.head.id === requestedRevision ? 'In review' : draft.head.id === head.id ? props.stage : 'Draft'}</p>}
                        {draft.error && <p role="alert">{draft.error}</p>}
                        {draft.recoveryUnavailable && <p role="alert">This browser could not store recovery data.</p>}
                        {draft.conflict && <section role="alert">
                            <p>Another tab saved a newer draft. Your edits are still here.</p>
                            <ul>{changes(draft.conflict.tree, draft.tree).map((entry, index) => <li key={index}>{entry}</li>)}</ul>
                            <div className="sve-layout-actions">
                                <button type="button" disabled={draft.busy} onClick={() => void draft.save(crypto.randomUUID())}>Save as private copy</button>
                                <button type="button" disabled={draft.busy} onClick={draft.useLatest}>Load latest draft</button>
                            </div>
                        </section>}
                        <Sections inline={null} saveTitle={saveTitle} tree={draft.tree} fields={fields} media={media} onChange={draft.update} />
                    </>}
                    {selected && proposed?.data?.releaseEligible === false && <p role="status">This version is a draft only and can’t be published.</p>}
                    {release.reviewer && selected !== null && <div className="sve-layout-actions">
                        <button type="button" disabled={!proposed?.data?.approvalReceipt || seen !== proposed.data || transitioning || standing} onClick={() => void transition('approve')}>{standing ? 'Approved' : 'Approve this version'}</button>
                        {!props.versions[selected]?.published && !returned(selected) && inbox.includes(selected) &&
                            <AskForChanges key={selected} disabled={!seen || seen !== proposed?.data || transitioning} approved={standing} send={sendBack} />}
                    </div>}
                    {selected && returned(selected) && <p role="status">Sent back to the designer: <span className="sve-review-note">{returned(selected)?.note}</span></p>}
                    {release.publisher && <section aria-label="Publishing" className="sve-layout-section">
                        <p>Live now · {release.live?.state === 'original' ? 'Original page' : named(base.id)}</p>
                        {release.readOnly && <p>Changes are switched off for now. The live page keeps working.</p>}
                        {!release.available && <p>{release.refusal ? release.refusal + ' Ask your developer.' : 'This page is published by your developer, not from here.'}</p>}
                        {release.available && !release.readOnly && <div className="sve-layout-fields">
                            {!restore && <div>
                                <p role="status">{!selected ? 'Choose a version to publish.' : !proposed?.data ? 'Loading the version…' :
                                    selected === base.id ? (release.live?.state === 'original' ? (proposed.data.publishable ? 'Approved again. Publish it to show it to visitors.' : 'This version is published, but visitors don’t see it. Ask a reviewer to approve it again, then publish it.') : 'This version is live.') :
                                    proposed.data.publishable ? 'Approved for ' + pageLabel + ' · ' + locale.toUpperCase() :
                                    'Can’t be published yet. It needs an approval from the last 24 hours, given after the latest change to the live page, its content or the sizes of its photos.'}</p>
                                {proposed?.data?.publishable && proposed.data.imported && <p>The imported page replaces the whole layout.</p>}
                                <button type="button" className="sve-publish" disabled={!selected || !proposed?.data?.publishable || proposed.data.revision !== selected || seen !== proposed.data || transitioning || draft.dirty || draft.busy || !!draft.conflict} onClick={() => void transition('activate')}>Publish now</button>
                            </div>}
                            <label>Go back to<select value={restore} onChange={event => setRestore(event.target.value)}>
                                <option value="">Choose a version…</option>
                                {release.history.filter(item => item.id !== release.active).map(item => <option key={item.id} value={item.id}>{named(item.revision)} · published {moment(item.created_at)}{item.by ? ' by ' + item.by : ''}</option>)}
                                {release.active && <option value={ORIGINAL}>Original page</option>}
                            </select></label>
                            <button type="button" disabled={transitioning || !restore || restoring} onClick={() => void transition('rollback')}>Restore this version</button>
                        </div>}
                        <details><summary>Publishing history</summary>
                            <ul>{release.audit.map((event, index) => <li key={index}>{moment(event.occurred_at)} · {actions[event.action] ?? event.action} · {event.by}{event.revision ? ' · ' + named(event.revision) : event.action === 'rollback' ? ' · Original page' : ''}</li>)}</ul>
                        </details>
                    </section>}
                    <p role="status" className="sve-layout-notice">{notice}</p>
                    <details className="sve-layout-section" open={selected !== null}>
                        <summary>Change summary</summary>
                        {diff.length === 0 ? <p>No layout changes.</p> : <ul>{diff.map((entry, index) => <li key={index}>{entry}</li>)}</ul>}
                    </details>
                    <details className="sve-layout-section"><summary>For developers</summary>
                        <p>{locked.path}. {locked.reason}</p>
                        {current && <p>Version {current}</p>}
                        {release.active && <p>Release {release.active}</p>}
                        {endpoints.source && <a href={endpoints.source}>Open the template editor</a>}
                    </details>
                </aside>
                <div><LiveNotice live={release.live} />
                    {props.received && <p className="sve-live-notice" role="status">This page was made on another copy of the site, so it is read only here. Change and publish it there, then ask your developer to send the new version.</p>}
                    {props.start && selected === null && <div className="sve-live-notice" role="status">
                        <p>You can also make a page of this site’s own. It starts without sections, and visitors keep the live page until yours is approved and published in its place.</p>
                        <div className="sve-layout-actions"><a href={props.start}>Start a new layout here</a></div>
                    </div>}
                    {undone ? <div className="sve-live-notice" role="alert"><strong>{undone.title}</strong><p>{undone.text} Compare both below.</p></div>
                        : !selected && editable && <NewerNotice newer={props.newer} draft={draft} base={base} release={release.active} />}
                    {large && <p className="sve-live-notice" role="status">{large}</p>}
                    {!inline && props.returned && !requestedRevision && <ReturnedNotice version={props.versions[props.returned]} name={named(props.returned)} />}
                    {previews}</div>
            </div>
        </main>
    );
}
