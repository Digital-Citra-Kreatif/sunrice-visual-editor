import { MediaPickerInput } from '@imajiner/admin-sdk/ui';
import { useEffect, useMemo, useRef, useState, type SyntheticEvent } from 'react';
import { convertPage } from './convertPage';
import { importFonts } from './fontImport';
import { blankDesign, pictureAt, type LocalDesign } from './localDesign';
import { localPage, type LocalPage } from './localDocument';
import type { Loss } from './lossReport';
import { LookCompare } from './LookCompare';
import type { Outline, Verdict } from './compare';
import { LayoutRequestError, layoutRequest, type Inline, type Section } from './model';
import { look, photoPlaces, photoRows, same, searchName, type Look } from './photoMatch';
import { asPicture, choices, libraryField, lookUp, pictureOf, type LibraryItem } from './pictures';
import { t } from '../lib/i18n.ts';

type Proof = { ticket: string; tree: Section[]; warnings: string[]; /** Those of the notes that say how every import works. */ general?: string[]; body: string; report: Loss[]; counts?: Record<'texts' | 'photos' | 'links', [number, number]>; popups?: [number, number]; plan?: Outline; apart?: string[]; html: string };
type Opened = { doc: LocalPage; design: LocalDesign; values: string[] };
const steps = [t('File'), t('Photos'), t('Check')];
const kinds: Record<Loss['kind'], string> = {
    photo: t('Photos'), background: t('Background photos'), text: t('Texts'), button: t('Buttons'), link: t('Links'), form: t('Forms'), popup: t('Popups'),
    drawing: t('Drawings'), video: t('Video and sound'), embed: t('Embedded pages'), control: t('Script buttons'),
};
const groups: [Loss['status'], string, string][] = [
    ['missing', t('Not on the new page'), t('Decide for each whether the page needs it.')],
    ['todo', t('On the page, needs finishing'), t('Do these on the canvas after the import.')],
    ['repeat', t('Left out because it was there twice'), t('Nothing to do.')],
];
const stop = (event: SyntheticEvent) => event.stopPropagation();

/** The report as text, to keep beside the canvas while finishing the page. */
export function reportText(page: string, report: Loss[]): string {
    return [page, ...groups.flatMap(([status, title]) => {
        const lines = report.filter(line => line.status === status);
        return lines.length ? ['', title, ...lines.map(line => '- ' + kinds[line.kind] + ' · ' + line.where + ' · ' + line.what + '\n  ' + line.todo)] : [];
    })].join('\n') + '\n';
}

/** A website folder becomes a private page in three steps: the file, its photos, and what did not come along. */
export function GuidedImport({ inline, page, opened, disabled, pending, back }: {
    inline: Inline;
    page: string;
    /** A design that is open already, with the changes made to it. */
    opened?: Opened;
    disabled: boolean;
    pending(value: boolean): void;
    back(): void;
}) {
    const [source, open] = useState<Opened | undefined>(opened);
    const [fields, setFields] = useState<Record<string, string>>({});
    const [skipped, skip] = useState<Set<string>>(new Set());
    const [proof, prove] = useState<Proof>();
    const [busy, work] = useState('');
    const [error, fail] = useState('');
    const [strict, setStrict] = useState(false);
    const [read, setRead] = useState(false);
    const [verdict, judge] = useState<Verdict>();
    const title = useRef<HTMLHeadingElement>(null);
    const at = proof ? 2 : source ? 1 : 0;
    const locked = disabled || !!busy;
    // Tablet and phone photos chosen in the design come along as photos of their own.
    const photos = useMemo(() => source ? photoRows(source.doc.images.flatMap((image, i) => [1440, 768, 390].map(width => pictureAt(source.design.images[i] ?? image, width)))) : [], [source]);
    const waiting = photos.filter(photo => !fields[photo.path] && !skipped.has(photo.path));

    useEffect(() => { title.current?.focus(); }, [at]);
    async function run<T>(message: string, job: () => Promise<T>): Promise<T | undefined> {
        work(message);
        pending(true);
        fail('');
        try {
            return await job();
        } catch (reason) {
            fail(reason instanceof Error ? reason.message : t('That did not work. Nothing was saved. Try again.'));
        } finally {
            work('');
            pending(false);
        }
    }

    const looks = useRef(new Map<string, Look | undefined>());
    async function seen(key: string, url: string) {
        if (!looks.current.has(key)) looks.current.set(key, await look(url));
        return looks.current.get(key);
    }
    /** Match what is still open with these photos of the site, by what they show. */
    async function match(from: Opened, offered: [string, { url: string }][], taken: Record<string, string>, left?: Set<string>) {
        const known: [string, Look][] = [];
        for (const [key, picture] of offered) {
            const found = await seen(key, picture.url);
            if (found) known.push([key, found]);
        }
        const result = { ...taken };
        for (const photo of photoRows(from.doc.images.flatMap((image, i) => [1440, 768, 390].map(width => pictureAt(from.design.images[i] ?? image, width))))) {
            if (result[photo.path] || left?.has(photo.path)) continue;
            const data = from.doc.assets.get(photo.path);
            // By its content: another folder can hold another photo under the same name.
            const own = data && await seen(data, data);
            const key = own && same(own, known);
            if (key) result[photo.path] = key;
        }
        return result;
    }
    /** Photos of the same name in the library, checked by what they show. */
    async function search(from: Opened, taken: Record<string, string>) {
        const library = inline.mediaLibrary;
        const names = library ? [...new Set(photoRows(from.doc.images).filter(photo => !taken[photo.path]).map(photo => searchName(photo.path)))].slice(0, 80) : [];
        const found = new Map<number, LibraryItem>();
        const next = async (): Promise<void> => {
            const name = names.pop();
            if (name === undefined) return;
            const url = new URL(library!, location.origin);
            url.searchParams.set('search', name);
            url.searchParams.append('types[]', 'image');
            const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', redirect: 'error', headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' } });
            if (response.ok) for (const item of (await response.json() as { items?: LibraryItem[] }).items ?? []) if (searchName(item.filename).toLowerCase() === name.toLowerCase() || item.title === name) found.set(item.id, item);
            return next();
        };
        await Promise.all([next(), next(), next(), next()]);
        return offer(from, [...found.values()], taken);
    }
    async function offer(from: Opened, items: LibraryItem[], taken: Record<string, string>, left?: Set<string>) {
        const pictures = items.map(item => asPicture(item, inline.locale)).filter(picture => typeof picture !== 'string');
        const result = await match(from, pictures.map(picture => [libraryField(picture.id), picture]), taken, left);
        const used = new Set(Object.values(result));
        for (const picture of pictures) if (used.has(libraryField(picture.id))) inline.keep?.(picture);
        return result;
    }
    async function matchAll(from: Opened) {
        await run(t('Looking for the photos on this site…'), async () => {
            const published = await match(from, choices(inline), {});
            setFields(published);
            setFields(await search(from, published));
        });
    }
    const matched = useRef(false);
    useEffect(() => {
        if (opened && !matched.current) {
            matched.current = true;
            void matchAll(opened);
        }
    }, []);

    async function choose(files: File[]) {
        const from = await run(t('Reading the folder…'), async () => {
            const doc = await localPage(files);
            return { doc, design: blankDesign(), values: doc.parts.map(part => part.value) };
        });
        if (!from) return;
        open(from);
        skip(new Set());
        await matchAll(from);
    }
    async function pick(ids: number | number[] | null) {
        const list = typeof ids === 'number' ? [ids] : ids ?? [];
        if (!list.length || !source) return;
        await run(t('Matching the photos…'), async () => {
            const items: LibraryItem[] = [];
            for (let i = 0; i < list.length; i += 100) items.push(...await lookUp(inline.mediaLibrary!, list.slice(i, i + 100)));
            const next = await offer(source, items, fields, skipped);
            const added = Object.keys(next).length - Object.keys(fields).length;
            setFields(next);
            if (!added) fail(t('None of the chosen photos shows the same as one that is still open. Pick those by hand in the list.'));
        });
    }
    async function pickOne(path: string, id: number | number[] | null) {
        if (typeof id !== 'number') return;
        await run(t('Looking up the photo…'), async () => {
            const picture = asPicture((await lookUp(inline.mediaLibrary!, [id])).find(item => item.id === id), inline.locale);
            if (typeof picture === 'string') throw Error(picture);
            inline.keep?.(picture);
            setFields(now => ({ ...now, [path]: libraryField(picture.id) }));
        });
    }
    async function review() {
        if (!source) return;
        const result = await run(t('Converting the page…'), async () => {
            const { doc, design, values } = source;
            const { places, notes } = photoPlaces(doc.images.map((image, i) => design.images[i] ?? image), fields);
            // Without its look the page can still come along, with the general rules.
            let fonts: string[] | undefined;
            const { data, answer, notes: plain } = await convertPage(doc, { values, design, fields: places, widths: inline.widths, adapt: !strict },
                async ({ body, fonts: families }) => {
                    fonts ??= inline.fontImport ? await importFonts(doc.files, families, inline.fontImport) : [];
                    return layoutRequest<Omit<Proof, 'body' | 'report'>>(inline.importUrl!, body, undefined, '');
                });
            if (!answer.ticket || !answer.tree?.length) throw Error(t('Nothing on this page could be imported.'));
            // What the converter did on its way is in the pictures and in the list. Only the file's own CSS is told line by line.
            return { ...answer, body: data.body, report: [...notes, ...data.report], counts: data.counts, popups: data.popups, plan: data.plan, apart: data.plan ? [] : doc.apart, html: doc.picture(values, design, data.plan),
                warnings: [...plain, ...(fonts ?? []), ...doc.notes, ...(strict ? answer.warnings.filter(note => !answer.general?.includes(note)) : [])] };
        });
        if (result) {
            setRead(false);
            judge(undefined);
            prove(result);
        }
    }
    async function create() {
        if (!proof) return;
        await run(t('Creating the private draft…'), async () => {
            const { workspace } = await layoutRequest<{ workspace: string }>(inline.importUrl!, proof.body, undefined, proof.ticket).catch(reason => {
                // The site says why. When only a new review helps, go back to it instead of leaving a dead end.
                if (reason instanceof LayoutRequestError && reason.again) prove(undefined);
                throw reason;
            });
            const next = new URL(location.href);
            next.searchParams.set('copy', workspace);
            location.assign(next);
        });
    }
    function download() {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([reportText(t('Import of :page', { page }), proof!.report)], { type: 'text/plain;charset=utf-8' }));
        link.download = 'import-list.txt';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    }
    // This window is modal, and the browser keeps everything else under it, the media library too.
    // So it steps down while that is open, with the window it was opened from, and is modal again
    // after. Their close handlers look whether they are still open: nothing is thrown away.
    const stepDown = useRef<MutationObserver>(undefined);
    useEffect(() => () => stepDown.current?.disconnect(), []);
    function makeRoom(event: { target: EventTarget }) {
        const pressed = (event.target as Element).closest('button');
        const windows = Array.from(document.querySelectorAll<HTMLDialogElement>('dialog:modal'));
        if (!windows.length || !pressed) return;
        const again = (open: 'show' | 'showModal') => {
            for (const each of windows) if (each.open) { each.close(); each[open](); }
            pressed.focus();
        };
        again('show');
        let seen = false;
        stepDown.current?.disconnect();
        stepDown.current = new MutationObserver((_, observer) => {
            if (document.querySelector('[role=dialog]:not(dialog)')) seen = true;
            else if (seen) {
                observer.disconnect();
                again('showModal');
            }
        });
        stepDown.current.observe(document.body, { childList: true });
    }
    const picker = (label: string, id: string, multiple: boolean, change: (value: number | number[] | null) => void) => inline.mediaLibrary && <div className="sv-from-library" onClickCapture={makeRoom} onKeyDown={stop} onClick={stop} onFocus={stop} onPointerDown={stop}>
        <span id={id}>{label}</span>
        <MediaPickerInput id={id + '-input'} triggerLabelId={id} value={null} multiple={multiple} max={null} types={['image']} disabled={locked} invalid={false} onChange={change}/>
    </div>;
    const options = choices(inline);
    const count = (name: string, pair?: [number, number]) => pair && pair[1] > 0 && <li><strong>{t(':count of :total', { count: pair[0], total: pair[1] })}</strong> {name}</li>;

    return <section className="sv-guided" aria-label={t('Import a website')}>
        <ol className="sv-steps">{steps.map((name, i) => <li key={name} aria-current={i === at ? 'step' : undefined} data-done={i < at}>{i + 1}. {name}</li>)}</ol>
        <h3 ref={title} tabIndex={-1}>{[t('Choose the website’s folder'), t('Match the photos'), t('Check what comes along')][at]}</h3>
        {at === 0 && <>
            <p>{t('The folder needs index.html at its top, with its stylesheets and photos beside it. The files stay on this computer; scripts never run.')}</p>
            <label className="sv-drop">{t('Website folder')}
                <input type="file" disabled={locked} ref={input => { input?.setAttribute('webkitdirectory', ''); }} onChange={event => {
                    const files = Array.from(event.target.files ?? []);
                    event.target.value = '';
                    if (files.length) void choose(files);
                }}/>
            </label>
            <p>{t('Your page and your current draft stay as they are. The import makes a separate private draft.')}</p>
        </>}
        {at === 1 && source && <>
            {photos.length === 0 ? <p>{t('This page has no photos to match.')}</p> : <>
                <p role="status">{[t('Photos found on this site: :count of :total.', { count: photos.length - waiting.length - skipped.size, total: photos.length }),
                    waiting.length && t('Still open: :count.', { count: waiting.length }), skipped.size && t('Left out: :count.', { count: skipped.size })].filter(Boolean).join(' ')}</p>
                {waiting.length > 0 && inline.mediaLibrary && <div className="sv-note">
                    <p><strong>{t('Photos that aren’t on this site yet')}</strong><br/>{t('Upload them to the media library here and choose them all. Each goes to its place by what it shows.')}</p>
                    {picker(t('Upload or choose several photos'), 'sv-many', true, value => void pick(value))}
                </div>}
                {waiting.length > 0 && !inline.mediaLibrary && <p className="sv-note">{t('Ask someone who manages the media library to add the photos that are still open, or leave them out.')}</p>}
                <ul className="sv-photos">{photos.map((photo, i) => {
                    const key = fields[photo.path] ?? '';
                    const chosen = key ? pictureOf(inline, key) : undefined;
                    return <li key={photo.path} data-state={key ? 'matched' : skipped.has(photo.path) ? 'skipped' : 'open'}>
                        <figure><img loading="lazy" src={source.doc.assets.get(photo.path)} alt=""/><figcaption>{photo.path.split('/').pop()}</figcaption></figure>
                        <span aria-hidden="true">→</span>
                        <figure>{chosen ? <img loading="lazy" src={chosen.url} alt=""/> : <span className="sv-empty-photo">{skipped.has(photo.path) ? t('Left out') : t('Open')}</span>}</figure>
                        <div>
                            <strong>{photo.alt || t('Photo :number', { number: i + 1 })}</strong>
                            <select aria-label={t('Photo for :name', { name: photo.alt || photo.path })} disabled={locked} value={key || (skipped.has(photo.path) ? '-' : '')} onChange={event => {
                                const value = event.target.value;
                                setFields(({ [photo.path]: _, ...rest }) => value && value !== '-' ? { ...rest, [photo.path]: value } : rest);
                                skip(now => { const next = new Set(now); if (value === '-') next.add(photo.path); else next.delete(photo.path); return next; });
                            }}>
                                <option value="">{t('Choose a photo…')}</option>
                                <option value="-">{t('Leave this photo out')}</option>
                                {options.map(([name, picture]) => <option key={name} value={name}>{picture.name || picture.alt || name}</option>)}
                            </select>
                            {!key && !skipped.has(photo.path) && picker(t('or from the media library'), 'sv-photo-' + i, false, value => void pickOne(photo.path, value))}
                        </div>
                    </li>;
                })}</ul>
                {waiting.length > 1 && <button type="button" disabled={locked} onClick={() => skip(new Set([...skipped, ...waiting.map(photo => photo.path)]))}>{t('Leave out the :count open photos', { count: waiting.length })}</button>}
            </>}
            <details><summary>{t('More options')}</summary>
                <label><input type="checkbox" checked={strict} disabled={locked} onChange={event => setStrict(event.target.checked)}/>{' '}{t('Keep the file’s own CSS. Only for simple pages without buttons, forms or scripts.')}</label>
            </details>
            {inline.fontImport && <p>{t('Reviewing also puts the design’s fonts that this site allows on the site, even if you cancel later.')}</p>}
        </>}
        {at === 2 && proof && <div className="sv-review sv-compared">
            <LookCompare html={proof.html} plan={proof.plan} own={strict} tree={proof.tree} inline={inline} judged={judge}/>
            <div>
                {proof.counts && <ul className="sv-counts">{count('texts', proof.counts.texts)}{count('photos', proof.counts.photos)}{count(t('links and buttons'), proof.counts.links)}{proof.popups && proof.popups[1] > 0 && <li>{proof.popups[0] === 1 ? t('1 popup with :words words stays behind', { words: proof.popups[1] }) : t(':count popups with :words words stay behind', { count: proof.popups[0], words: proof.popups[1] })}</li>}</ul>}
                {strict && <p>{t('What the file itself holds came along, or the import would have stopped. Check the notes on styles below.')}</p>}
                {proof.apart?.map(line => <p key={line} role="alert">{line}</p>)}
                {groups.map(([status, name, help]) => {
                    const lines = proof.report.filter(line => line.status === status);
                    return lines.length > 0 && <details key={status} open={status !== 'repeat'}>
                        <summary>{name} · {lines.length}</summary>
                        <p>{help}</p>
                        {(Object.keys(kinds) as Loss['kind'][]).map(kind => {
                            const some = lines.filter(line => line.kind === kind);
                            return some.length > 0 && <section key={kind}><h4>{kinds[kind]}</h4>{[...new Set(some.map(line => line.todo))].map(todo => <div key={todo}><p>{todo}</p><ul>{some.filter(line => line.todo === todo).map((line, i) => <li key={i}><strong>{line.what}</strong> <span>{line.where}</span></li>)}</ul></div>)}</section>;
                        })}
                    </details>;
                })}
                {!strict && proof.report.length === 0 && <p>{t('Everything in the file came along.')}</p>}
                {proof.report.length > 0 && <button type="button" onClick={download}>{t('Save this list as a file')}</button>}
                {proof.warnings.length > 0 && <details><summary>{strict ? t('Notes on styles') : t('Good to know')} · {new Set(proof.warnings).size}</summary>{[...new Set(proof.warnings)].map(line => <p key={line}>{line}</p>)}</details>}
            </div>
        </div>}
        {at === 2 && proof && <label><input type="checkbox" checked={read} disabled={locked} onChange={event => setRead(event.target.checked)}/>{' '}{t('I have compared both pages on a computer and a phone, and read what is missing and what needs finishing')}</label>}
        <p role="status">{busy}</p>
        {error && <p role="alert">{error}</p>}
        <div className="sv-row sv-steps-foot">
            <button type="button" disabled={locked} onClick={() => { fail(''); if (proof) prove(undefined); else if (source && !opened) open(undefined); else back(); }}>{t('Back')}</button>
            {at === 1 && <button type="button" className="sv-primary" disabled={locked || waiting.length > 0} title={waiting.length ? t('Choose a photo for each open one, or leave it out') : undefined} onClick={() => void review()}>{t('Check what comes along')}</button>}
            {at === 2 && <button type="button" className="sv-primary" disabled={locked || (!!proof?.plan && !verdict) || !read} onClick={() => void create()}>{verdict?.level === 'far' ? t('Create the draft anyway') : t('Create private draft')}</button>}
        </div>
    </section>;
}
