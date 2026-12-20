import { Head } from '@inertiajs/react';
import { useEffect, useState } from 'react';
import { useDraft } from './draft';
import { changes, layoutRequest, type Revision } from './model';
import { Sections } from './Sections';

type Props = {
    recoveryKey: string;
    page: string;
    locale: string;
    workspace: string;
    editable: boolean;
    locked: { path: string; reason: string };
    base: Revision;
    head: Revision;
    inbox: string[];
    fields: Record<string, string>;
    media: Record<string, number>;
    endpoints: { save: string; preview: string; review: string; source: string };
};
type PreviewData = { revision: string | null; html: string; css: string };

function usePreview(endpoint: string, revision: string | null, generation: number) {
    const [result, setResult] = useState<{ request: string; data?: PreviewData; error?: string; model?: Revision } | null>(null);
    const request = JSON.stringify([endpoint, revision, generation]);
    useEffect(() => {
        const cancel = new AbortController();
        const url = new URL(endpoint, location.origin);
        if (revision) url.searchParams.set('revision', revision);
        void (async () => {
            try {
                const link = await layoutRequest<{ url: string; revision: Revision }>(url.href, undefined, cancel.signal);
                const data = await layoutRequest<PreviewData>(link.url, undefined, cancel.signal);
                if (data.revision !== revision || link.revision.id !== revision) throw new Error('The preview returned a different revision.');
                if (!cancel.signal.aborted) setResult({ request, data, model: link.revision });
            } catch (failure) {
                if (!cancel.signal.aborted) setResult({ request, error: failure instanceof Error ? failure.message : 'Preview failed.' });
            }
        })();
        return () => cancel.abort();
    }, [endpoint, revision, request]);
    return result?.request === request ? result : null;
}

function Preview({ label, data, phone }: { label: string; data?: PreviewData; phone: boolean }) {
    const [loaded, setLoaded] = useState<string | null>(null);
    const version = data ? data.revision ?? 'Git baseline layout' : null;
    const document = data ? '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        + '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src ' + location.origin + '; base-uri \'none\'; form-action \'none\'">'
        + '<style>body{margin:0;font:16px/1.5 system-ui,sans-serif}' + data.css + '</style>' + data.html : null;
    return (
        <figure className="sve-layout-preview">
            <figcaption>{label} · {version && loaded === version ? version : 'Loading preview…'}</figcaption>
            {document && <iframe key={version} title={label} sandbox="" referrerPolicy="no-referrer" onLoad={() => setLoaded(version)} srcDoc={document} style={{ maxWidth: phone ? 390 : undefined }} />}
        </figure>
    );
}

export function Layouts(props: Props) {
    const { recoveryKey, page, locale, workspace, editable, base, head, inbox, fields, media, endpoints, locked } = props;
    const draft = useDraft('sunrice-layout:' + recoveryKey, editable, endpoints.save, workspace, head);
    const [selected, setSelected] = useState<string | null>(inbox[0] ?? null);
    const [phone, setPhone] = useState(false);
    const [generation, setGeneration] = useState(0);
    const [notice, setNotice] = useState('');
    const [requesting, setRequesting] = useState(false);
    const current = selected ?? draft.head.id;
    const before = usePreview(endpoints.preview, base.id, generation);
    const proposed = usePreview(endpoints.preview, current, generation);
    const after = selected ? proposed?.model?.tree : draft.tree;
    const diff = after ? changes(base.tree, after) : [];

    async function requestReview() {
        if (!draft.head.id || draft.dirty || requesting) return;
        setRequesting(true);
        try {
            await layoutRequest(endpoints.review, { revision: draft.head.id });
            setNotice('Review requested for revision ' + draft.head.id + '.');
        } catch (error) {
            setNotice(error instanceof Error ? error.message : 'The review request failed.');
        } finally {
            setRequesting(false);
        }
    }

    return (
        <main className="sve-layout-admin">
            <Head title="Layout drafts" />
            <header className="sve-layout-header">
                <div><a href={endpoints.source}>Visual editor</a><h1>Layout drafts</h1><p>{page} · {locale}{workspace === 'main' ? '' : ' · Private copy'}</p></div>
                <div className="sve-layout-actions">
                    <button type="button" aria-pressed={!phone} onClick={() => setPhone(false)}>Desktop</button>
                    <button type="button" aria-pressed={phone} onClick={() => setPhone(true)}>Phone</button>
                    <button type="button" onClick={() => setGeneration(value => value + 1)}>Refresh previews</button>
                </div>
            </header>
            <div className="sve-layout-body">
                <aside aria-label="Layout controls">
                    {inbox.length > 0 && <label>Review inbox<select value={selected ?? ''} onChange={event => setSelected(event.target.value || null)}>
                        <option value="">My draft or baseline</option>
                        {inbox.map(id => <option key={id} value={id}>{id}</option>)}
                    </select></label>}
                    <details className="sve-layout-section"><summary>Locked Blade · {locked.path}</summary><p>{locked.reason}</p></details>
                    {editable && selected === null && <>
                        <div className="sve-layout-actions">
                            <button type="button" disabled={!draft.canUndo} onClick={draft.undoEdit}>Undo</button>
                            <button type="button" disabled={!draft.canRedo} onClick={draft.redoEdit}>Redo</button>
                            <button type="button" disabled={!draft.dirty || draft.busy || !!draft.conflict} onClick={() => void draft.save()}>{draft.error ? 'Retry save' : 'Save draft'}</button>
                            <button type="button" disabled={!draft.head.id || draft.dirty || requesting} onClick={() => void requestReview()}>Request review</button>
                        </div>
                        <p role="status">{draft.busy ? 'Saving…' : draft.dirty ? 'Pending changes' : draft.head.id ? 'Draft saved' : 'Git baseline layout'}</p>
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
                        <Sections tree={draft.tree} fields={fields} media={media} onChange={draft.update} />
                    </>}
                    <p role="status">{notice}</p>
                    <details className="sve-layout-section" open={selected !== null}>
                        <summary>Change summary</summary>
                        {diff.length === 0 ? <p>No layout changes.</p> : <ul>{diff.map((entry, index) => <li key={index}>{entry}</li>)}</ul>}
                    </details>
                </aside>
                <section aria-label="Layout previews" className="sve-layout-comparison">
                    {before?.error ? <p role="alert">{before.error}</p> : <Preview key={'before-' + generation} label="Previous" phone={phone} data={before?.data} />}
                    {proposed?.error ? <p role="alert">{proposed.error}</p> : <Preview key={'proposed-' + generation + current} label="Proposed" phone={phone} data={proposed?.data} />}
                </section>
            </div>
        </main>
    );
}
