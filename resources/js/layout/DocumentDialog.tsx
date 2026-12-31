import { useConfirm, DialogClose, Button } from '@imajiner/admin-sdk/ui';
import { Choice, Option } from './Choice';
import { PanelDialog } from './PanelDialog';
import { ProjectManager } from './ProjectManager';
import { spaceUrl, listProjects, type ProjectCard } from './canvasProject';
import { historyList, type Version } from './canvasDraft';
import { openProject, storeProject, removeProject, projectError } from './canvasProject';
import { canvasRequest, draftError } from './canvasDraft';
import { photoPaths, mediaIds, loadMedia } from './localMedia';
import { blankDesign, type LocalDesign } from './localDesign';
import { DirectDocument } from './DirectDocument';
import { DocumentTransfer, type Destination } from './DocumentTransfer';
import { descendants } from './model';
import { useEffect, useRef, useState } from 'react';
import { localPage, type LocalPage } from './localDocument';
import { t } from '../lib/i18n.ts';

function DocumentEditor({
    doc,
    space,
    changed,
    stored,
    setProject,
    destination,
    pending,
    locked,
}: {
    doc: LocalPage;
    space: number;
    changed(value: boolean): void;
    stored?: string;
    setProject(value?: string): void;
    destination: Destination;
    pending(value: boolean): void;
    locked: boolean;
}) {
    const endpoint = destination.inline.canvasDraft ? spaceUrl(destination.inline.canvasDraft, space) : undefined;
    const [name, setName] = useState('My website');
    const [versions, showVersions] = useState<Version[]>();
    async function history() {
        if (!endpoint) return;
        pending(true);
        fail('');
        try {
            showVersions((await historyList(endpoint, doc)).versions);
        } catch (e) {
            fail(draftError(e));
        } finally {
            pending(false);
        }
    }
    const project = stored;
    const [review, setReview] = useState(false);
    const [ask, question] = useConfirm();
    const total = Array.from(doc.files.values()).reduce((sum, file) => sum + file.size, 0);
    const [revision, remember] = useState<string | null>(null);
    const [status, report] = useState('');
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
    // A pending srcdoc navigation must not replace a newer restored revision.
    // Do not paint the unedited source while the private draft is loading.
    const [frame, setFrame] = useState(() => ({ html: stored ? '' : doc.render(values), id: 0 }));
    function preview(html: string) {
        setFrame((current) => (current.html === html ? current : { html, id: current.id + 1 }));
    }
    const [dirty, change] = useState(false);
    const [writing, setWriting] = useState(false);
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
            const keep = new Set(photoPaths(appearance.images));
            for (const key of doc.assets.keys()) if (key.startsWith('@cms/') && !keep.has(key)) doc.assets.delete(key);
            report('');
            setDesign(appearance);
            search('');
            if (active < 0) select(0);
            setValues(next);
            fail('');
            changed(true);
            change(false);
            return true;
        } catch {
            fail(t('Check the text length before previewing.'));
        }
    }
    async function saveCMS(next: string[], appearance: LocalDesign) {
        if (!endpoint) return;
        fail('');
        pending(true);
        setWriting(true);
        report(t('Saving private draft…'));
        try {
            const result = await canvasRequest(endpoint, doc, { base: revision, values: next, design: appearance });
            remember(result.revision);
            showVersions(undefined);
            if (direct) {
                setValues(next);
                setDesign(appearance);
            }
            changed(false);
            report(t('Private draft saved in Sunrice.'));
        } catch (e) {
            report('');
            fail(draftError(e));
        } finally {
            setWriting(false);
            if (!direct) pending(false);
        }
    }
    async function filesAction() {
        if (!endpoint) return;
        fail('');
        pending(true);
        try {
            if (project) {
                await removeProject(endpoint, project);
                setProject(undefined);
                report(t('Stored files removed. The private draft is unchanged.'));
            } else if (revision) {
                report(t('Storing project files…'));
                const result = await storeProject(endpoint, doc, revision, name.trim());
                setProject(result.revision);
                report(t('Project files saved. Open them again with Open a saved website.'));
            }
        } catch (e) {
            report('');
            fail(projectError(e));
        } finally {
            pending(false);
        }
    }
    const started = useRef(!stored);
    useEffect(() => {
        if (stored && !started.current) {
            started.current = true;
            void loadCMS(true);
        }
    }, [stored]);
    function replacePreview(previous?: string) {
        ask(previous
            ? t('Replace your preview with this revision? Save to CMS to make it current.')
            : t('Replace this preview with your private CMS draft and reload any library images?'),
            () => void loadCMS(false, previous), { label: t('Replace preview'), destructive: true });
    }
    async function loadCMS(resume = false, previous?: string) {
        if (!endpoint) return;
        fail('');
        pending(true);
        report(t('Loading private draft…'));
        try {
            const { revision, draft } = await canvasRequest(endpoint, doc, undefined, previous);
            if (!draft || draft.version !== 4) throw Error();
            const next = doc.parts.map((p) => p.value);
            for (const [index, value] of Object.entries(draft.changes)) {
                if (!/^(0|[1-9][0-9]*)$/.test(index) || +index >= next.length || typeof value !== 'string')
                    throw Error();
                next[+index] = value;
            }
            await restoreDesign(next, { text: draft.text, images: draft.images });
            if (!previous) remember(revision);
            changed(!!previous);
            showVersions(undefined);
            report(
                previous
                    ? t('Previous version loaded in preview. Save to CMS to make it current.')
                    : t('Private draft loaded.'),
            );
        } catch (e) {
            report('');
            if (resume && !frame.html) preview(doc.render(values));
            fail(draftError(e));
        } finally {
            pending(false);
        }
    }
    async function restore(file: File) {
        fail('');
        pending(true);
        try {
            if (file.size > 5000000) throw Error();
            const data = JSON.parse(await file.text());
            if (![1, 2, 3, 4].includes(data.version) || data.source !== doc.source || !Array.isArray(data.values))
                throw Error();
            if (data.version >= 2 && JSON.stringify(data.targets) !== JSON.stringify(doc.images.map((i) => i.path)))
                throw Error();
            const restored = data.version >= 2 ? data.design : blankDesign();
            const count = mediaIds(restored.images).length;
            if (count) {
                ask(t('Load :count images again from the media library?', { count }), () => {
                    pending(true);
                    void restoreDesign(data.values, restored)
                        .catch(() => fail(t('Choose a draft for this index.html with available, unchanged images and valid styles.')))
                        .finally(() => pending(false));
                }, { label: t('Reload images') });
            } else await restoreDesign(data.values, restored);
        } catch {
            fail(t('Choose a draft for this index.html with available, unchanged images and valid styles.'));
        } finally {
            pending(false);
        }
    }
    async function restoreDesign(next: string[], restored: LocalDesign) {
        const refs = mediaIds(restored.images);
        const picker = destination.inline.mediaPicker;
        const additions = new Map<string, string>();
        if (refs.length) {
            if (!picker) throw Error();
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
            if (!update(next, restored)) throw Error();
        } catch (e) {
            for (const key of added) doc.assets.delete(key);
            throw e;
        }
    }
    function save() {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(
            new Blob(
                [
                    JSON.stringify({
                        version: 4,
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
        changed(false);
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
                canSave={!!endpoint}
                writing={writing}
                message={status}
                saveError={error}
                clearReceipt={() => {
                    report('');
                    fail('');
                }}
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
                finish={(next, last, appearance, save) => {
                    if (save) {
                        void saveCMS(next, appearance);
                        return;
                    }
                    update(next, appearance);
                    if (last >= 0) select(last);
                    end();
                }}
            />
        );
    return (
        <>
            {question}
            {transfer && (
                <DocumentTransfer
                    {...{ destination, doc, design, parts: doc.parts, values, active, locked, pending }}
                    back={() => send(false)}
                />
            )}
            <fieldset className="sv-doc-edit" disabled={locked} hidden={transfer}>
                <div className="sv-row">
                    <Button size="sm"
                        disabled={locked || dirty || (!values.length && !doc.images.length)}
                        onClick={() => {
                            try {
                                edit(doc.render(values, true));
                                pending(true);
                                fail('');
                            } catch {
                                fail(t('The page can’t be edited directly here. Use the list of texts.'));
                            }
                        }}
                    >
                        {t('Edit on page')}
                    </Button>
                    <Button variant="outline" size="sm"
                        disabled={locked || dirty || active < 0 || !values[active]?.trim()}
                        onClick={() => send(true)}
                    >
                        {t('Use in Sunrice')}
                    </Button>
                    <Choice
                        aria-label={t('Document width')}
                        value={size}
                        onChange={nextValue => {
                            const width = +nextValue;
                            if (
                                Object.values(design.text).some((t) => t.devices) ||
                                Object.values(design.images).some((i) => i.devices)
                            )
                                preview(doc.render(values, false, design, width));
                            resize(width);
                        }}
                    >
                        <Option value="1440">{t('Desktop · 1440')}</Option>
                        <Option value="768">{t('Tablet · 768')}</Option>
                        <Option value="390">{t('Mobile · 390')}</Option>
                    </Choice>
                    <label>
                        {t('Restore draft')}{' '}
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
                    <Button size="sm" disabled={dirty} onClick={save}>
                        {t('Download local draft')}
                    </Button>
                    {endpoint && (
                        <>
                            {project ? (
                                <Button variant="outline" size="sm" onClick={() => ask(
                                    t('Remove the stored files? You will need the original folder to reopen your edits. The private draft will be kept.'),
                                    () => void filesAction(), { label: t('Remove stored files'), destructive: true },
                                )}>{t('Remove stored files')}</Button>
                            ) : (
                                <>
                                    <Button variant="outline" size="sm"
                                        disabled={!revision || dirty}
                                        title={t('Save your draft first')}
                                        onClick={() => setReview(true)}
                                    >
                                        {t('Store project files')}
                                    </Button>
                                    <PanelDialog open={review} close={() => setReview(false)} title={t('Store project files')} className="sv-library">
                                        <h3>{t('Keep a private copy in space :number', { number: space + 1 })}</h3>
                                        <label>
                                            {t('Project name')}{' '}
                                            <input
                                                value={name}
                                                maxLength={60}
                                                onChange={(e) => setName(e.target.value)}
                                            />
                                        </label>
                                        <p>
                                            {t('Includes original HTML, inline code, CSS, fonts and images, even unused assets. Check for confidential files. Scripts stay disabled.')}
                                        </p>
                                        <p>
                                            {t(':count files · :size KB of 4000 KB', { count: doc.files.size, size: Math.ceil(total / 1000) })}
                                        </p>
                                        <ul style={{ maxHeight: '35vh', overflow: 'auto' }}>
                                            {Array.from(doc.files.keys())
                                                .sort()
                                                .map((name) => (
                                                    <li key={name}>{name}</li>
                                                ))}
                                        </ul>
                                        {total > 4000000 && <p>{t('Use a smaller project or keep your folder locally.')}</p>}
                                        <div className="sv-row">
                                            <Button variant="outline" size="sm" onClick={() => setReview(false)}>{t('Cancel')}</Button>
                                            <Button size="sm"
                                                disabled={total > 4000000 || !name.trim()}
                                                onClick={() => {
                                                    setReview(false);
                                                    void filesAction();
                                                }}
                                            >
                                                {t('Store private copy')}
                                            </Button>
                                        </div>
                                    </PanelDialog>
                                </>
                            )}
                            {revision && (
                                <Button variant="outline" size="sm" disabled={dirty} onClick={() => void history()}>
                                    {t('History')}
                                </Button>
                            )}
                            <Button variant="outline" size="sm" disabled={dirty} onClick={() => replacePreview()}>
                                {t('Load CMS draft')}
                            </Button>
                            <Button size="sm"
                                disabled={dirty}
                                onClick={() => void saveCMS(values, design)}
                            >
                                {t('Save to CMS')}
                            </Button>
                        </>
                    )}
                </div>
                {versions && (
                    <div className="sv-row">
                        {versions.length ? (
                            <>
                                <label>
                                    {t('Previous saves')}{' '}
                                    <Choice
                                        aria-label={t('Saved version')}
                                        value=""
                                        onChange={value => { if (value) replacePreview(value); }}
                                    >
                                        <Option value="">{t('Choose a version to preview')}</Option>
                                        {versions.map((v, i) => (
                                            <Option key={v.revision} value={v.revision}>
                                                {i + 1} · {v.saved_at} · {v.revision.slice(0, 6)}
                                            </Option>
                                        ))}
                                    </Choice>
                                </label>
                            </>
                        ) : (
                            <p>{t('No previous versions yet.')}</p>
                        )}
                        <Button variant="outline" size="sm" onClick={() => showVersions(undefined)}>{t('Hide history')}</Button>
                    </div>
                )}
                {status && <p role="status">{status}</p>} {error && <p role="alert">{error}</p>}
                <div className="sv-doc-grid">
                    <div>
                        <label>
                            {t('Find text')}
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
                        {/* A scrolling listbox keeps neighbouring text blocks visible while editing. */}
                        <select
                            aria-label={t('Text blocks')}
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
                        {!matches.length && <p role="status">{t('No matching text')}</p>}
                        {doc.parts[active] && (
                            <>
                                <label>
                                    {t('Text')} · {doc.parts[active].tag}
                                    <textarea
                                        rows={4}
                                        maxLength={10000}
                                        value={values[active]}
                                        onChange={(e) => {
                                            search('');
                                            const next = values.slice();
                                            next[active] = e.target.value;
                                            report('');
                                            setValues(next);
                                            changed(true);
                                            change(true);
                                        }}
                                    />
                                </label>
                                {!!options.length && (
                                    <details>
                                        <summary>{t('Copy from current draft')}</summary>
                                        <Choice
                                            aria-label={t('Draft text')}
                                            value={source}
                                            onChange={pick}
                                        >
                                            <Option value="">{t('Select text…')}</Option>
                                            {options.map((v, i) => (
                                                <Option key={i} value={i}>
                                                    {i === 0 && destination.inline.entry ? t('CMS title') : t('Canvas')} ·{' '}
                                                    {v.slice(0, 80)}
                                                </Option>
                                            ))}
                                        </Choice>
                                        {source !== '' && <p>{options[+source]}</p>}
                                        <Button variant="outline" size="sm"
                                            disabled={dirty || source === '' || !options[+source]}
                                            onClick={() => {
                                                const next = values.slice();
                                                next[active] = options[+source];
                                                update(next);
                                                pick('');
                                            }}
                                        >
                                            {t('Use in local preview')}
                                        </Button>
                                    </details>
                                )}
                                <Button variant="outline" size="sm" disabled={!dirty} onClick={() => update(values)}>
                                    {t('Apply text')}
                                </Button>
                                <Button variant="outline" size="sm"
                                    onClick={() => {
                                        const next = values.slice();
                                        next[active] = doc.parts[active].value;
                                        update(next);
                                    }}
                                >
                                    {t('Reset block')}
                                </Button>
                            </>
                        )}
                        <p>{doc.notes.join(' · ')}</p>
                    </div>
                    <div ref={holder} className="sv-doc-frame">
                        <iframe
                            sandbox=""
                            title={t('Local document')}
                            referrerPolicy="no-referrer"
                            key={frame.id}
                            srcDoc={frame.html}
                            style={{ width: size, height: 100 / scale + '%', transform: 'scale(' + scale + ')' }}
                        />
                    </div>
                </div>
            </fieldset>
        </>
    );
}

export function DocumentDialog({ disabled, destination }: { disabled: boolean; destination: Destination }) {
    const [visible, show] = useState(false);
    const [unsaved, setUnsaved] = useState(false);
    function close() {
        setUnsaved(false);
        show(false);
        open(undefined);
        setStored(undefined);
        setSpace(0);
        setItems(undefined);
        fail('');
    }

    const [stored, setStored] = useState<string>();
    const endpoint = destination.inline.canvasDraft;
    const [items, setItems] = useState<ProjectCard[]>();
    const [space, setSpace] = useState(0);
    async function refresh() {
        if (!endpoint) return;
        wait(true);
        fail('');
        try {
            const { projects } = await listProjects(endpoint);
            setItems(projects);
            setSpace(Array.from({ length: 8 }, (_, i) => i).find((i) => !projects.some((c) => c.number === i)) ?? 0);
        } catch (e) {
            fail(projectError(e));
        } finally {
            wait(false);
        }
    }
    async function resume(item: ProjectCard) {
        if (!endpoint) return;
        wait(true);
        fail('');
        try {
            const result = await openProject(spaceUrl(endpoint, item.number));
            if (result.revision !== item.revision) throw Error();
            setSpace(item.number);
            setStored(result.revision);
            open(result.doc);
        } catch (e) {
            fail(projectError(e));
        } finally {
            wait(false);
        }
    }
    const [doc, open] = useState<LocalPage>();
    const [error, fail] = useState('');
    const [busy, wait] = useState(false);

    async function load(files: File[]) {
        wait(true);
        fail('');
        try {
            open(await localPage(files));
        } catch (e) {
            fail(e instanceof Error ? e.message : t('The folder could not be read.'));
        } finally {
            wait(false);
        }
    }
    return (
        <>
            <Button variant="outline" size="sm" disabled={disabled} aria-haspopup="dialog" onClick={() => show(true)}>
                {t('Open local website')}
            </Button>
            {endpoint && (
                <Button variant="outline" size="sm"
                    disabled={disabled || busy}
                    aria-haspopup="dialog"
                    onClick={() => {
                        show(true);
                        void refresh();
                    }}
                >
                    {t('Open a saved website')}
                </Button>
            )}
            <PanelDialog open={visible} busy={busy} unsaved={unsaved} close={close} className="sv-library sv-import sv-document"
                title={stored ? t('Saved website') : items && !doc ? t('My projects') : t('Local website')}
                onPaste={e => e.stopPropagation()}>
                <div className="sv-row">
                    <h2>{stored ? t('Saved website') : items && !doc ? t('My projects') : t('Local website')}</h2>
                    <DialogClose asChild><Button variant="outline" disabled={busy}>{t('Close website')}</Button></DialogClose>
                </div>
                <p>
                    {t('The website’s scripts and links don’t work here.')}{' '}
                    {stored
                        ? t('Save to CMS keeps your changes in a private draft. Your source files stay unchanged.')
                        : t('After Save to CMS, choose Store project files once to reopen without your folder.')}
                </p>
                {!doc && items && endpoint && (
                    <ProjectManager
                        items={items}
                        endpoint={endpoint}
                        pending={wait}
                        locked={disabled || busy}
                        resume={(item) => void resume(item)}
                        refresh={refresh}
                        space={space}
                        select={setSpace}
                    />
                )}
                {!doc && !busy && (!items || items.length < 8) && (
                    <label>
                        {t('Select a trusted folder with index.html, CSS, images and WOFF2 fonts (12 MB maximum).')}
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
                {busy && !doc && <p role="status">{t('Opening website…')}</p>}
                {error && <p role="alert">{error}</p>}
                {doc && (
                    <DocumentEditor
                        changed={setUnsaved}
                        space={space}
                        setProject={setStored}
                        stored={stored}
                        doc={doc}
                        destination={destination}
                        pending={wait}
                        locked={busy || disabled}
                    />
                )}
            </PanelDialog>
        </>
    );
}
