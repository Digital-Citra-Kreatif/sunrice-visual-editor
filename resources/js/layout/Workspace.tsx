import { Button } from '@imajiner/admin-sdk/ui';
import { Choice, Option } from './Choice';
import { storedLink } from './links';
import { appearance, withAppearance } from './appearance';
import { deviceAt } from './paint';
import { FragmentDialog } from './FragmentDialog';
import { memo, useCallback, useLayoutEffect, useEffect, useRef, useState, type ReactNode } from 'react';
import { Library, Upgrade } from './Library';
import { Canvas } from './Canvas';
import { LiveNotice } from './LiveNotice';
import { PagePicker } from './PagePicker';
import { FromLibrary } from './FromLibrary';
import { RequestReview } from './ReviewNotes';
import { Sections } from './Sections';
import { addNames, deviceNames, kind, layerName, names, ownDevices, stageNames } from './names';
import { descendants, publishedCards, changes, insertSection, removeSection, type Change, type Inline, type Section, type Size } from './model';
import type { useDraft } from './draft';
import type { Props } from './Layouts';
import { t } from '../lib/i18n.ts';

const paths = {
    fragment: 'M3 3h18v18H3z M3 9h18',
    Layers: 'M2 7l10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5',
    Desktop: 'M2 4h20v13H2z M12 17v4 M8 21h8',
    Tablet: 'M5 2h14v20H5z M11 19h2',
    Phone: 'M7 2h10v20H7z M11 19h2',
    Undo: 'M9 4L3 10l6 6 M3 10h11a7 7 0 010 14',
    Redo: 'M15 4l6 6-6 6 M21 10H10a7 7 0 000 14',
    cta: 'M2 6h20v12H2z M8 12h8 M13 9l3 3-3 3',
    'article-header': 'M3 4h18 M3 9h18 M3 14h12 M3 19h8',
    hero: 'M4 5h16v4 M12 5v15 M8 20h8',
    image: 'M3 4h18v16H3z M3 17l6-6 5 5 3-3 4 4 M16 8h1',
    'card-group': 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
    card: 'M3 4h18v16H3z M7 9h10 M7 13h6',
    Compare: 'M3 4h18v16H3z M12 2v20',
};
function Icon({ name }: { name: keyof typeof paths }) {
    return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" aria-hidden><path d={paths[name]} /></svg>;
}

const Layer = memo(function Layer({ node, name, level, selected, select }: {
    node: Section; name: string; level: number; selected: boolean; select(id: string): void;
}) {
    return <Button variant="outline" size="sm" style={level ? { paddingInlineStart: 10 + Math.min(level, 7) * 12 } : undefined} aria-pressed={selected} data-kind={node.type} onClick={() => {
        select(node.id);
    }}>
        <Icon name={node.type}/><span>{node.hidden && t('Hidden') + ' · '}{name}</span>
    </Button>;
});

export function Workspace({ props, draft, inline, width, setWidth, compare, toggle, review, saveTitle, children, notice, stage, showReleases, newer }: {
    newer: ReactNode;
    props: Props;
    draft: ReturnType<typeof useDraft>;
    inline: Inline;
    width: number;
    setWidth(width: number): void;
    compare: boolean;
    toggle(): void;
    review(name: string): Promise<string | undefined>;
    showReleases(): void;
    saveTitle(title: string): Promise<void>;
    children: ReactNode;
    notice: string;
    stage: keyof typeof stageNames;
}) {
    const [layers, setLayers] = useState(() => window.innerWidth > 760);
    const [zoom, setZoom] = useState(0);
    const [editing, setEditing] = useState(false);
    const [copied, copy] = useState<ReturnType<typeof appearance>>();
    const [selection, select] = useState('');
    const layerToggle = useRef<HTMLButtonElement>(null);
    const inspector = useRef<HTMLElement>(null);
    // In a small window, or a page enlarged to 200%, both side panels lie over the canvas and only when asked for.
    const [settings, setSettings] = useState(false);
    const inspect = () => {
        setSettings(true);
        requestAnimationFrame(() => inspector.current?.focus());
    };
    useEffect(() => {
        const small = window.matchMedia('(max-width: 760px)');
        const change = () => { setSettings(false); setLayers(!small.matches); };
        small.addEventListener('change', change);
        return () => small.removeEventListener('change', change);
    }, []);
    const { tree } = draft;
    const all = descendants(tree);
    const fallbackCards = new Set(all.flatMap(node => publishedCards(node, inline) ? node.children : []));
    const current = all.find(node => node.id === selection && !fallbackCards.has(node)) ?? tree[0];
    const id = current?.id ?? '';
    const invalid = all.find(node => (node.title.length > 180 && Array.from(node.title).length > 180)
        || (node.caption.length > 1000 && Array.from(node.caption).length > 1000));
    // Stored before the rules for links grew stricter: say which one, instead of a refused save.
    const badLink = all.find(node => node.type === 'cta' && !!node.href && !storedLink(node.href));
    const parent = all.find(group => group.children.includes(current));
    const status = draft.conflict ? t('Newer draft found')
        : invalid ? t('Text too long')
        : badLink ? t('Link to correct')
        : draft.busy ? t('Saving…')
        : draft.error ? t('Try saving again')
        : editing ? t('Editing')
        : draft.dirty ? t('Unsaved changes')
        : draft.head.id ? t('Draft saved') : t('No changes yet');
    const imported = props.workspace.startsWith('f5ed1700-');
    const localReview = imported && inline.importRelease && all.length > 0 && all.every(node =>
        node.element && node.id.startsWith('f5ed1700-') && !node.bindings && ((node.type === 'fragment' && !node.version) || (inline.pageRelease && (node.type === 'image' || (node.type === 'cta' && node.version === 2)))));
    const availableStyle = current?.element ? appearance(current, width, inline.widths) : {};
    const nextStyle = copied && current?.element ? withAppearance(current, width, inline.widths, copied) : undefined;
    const targetDevice = deviceAt(width, inline.widths);
    const phone = inline.widths.phone!;
    const tablet = inline.widths.tablet!;
    const size: Size = width <= phone ? 'phone' : width <= tablet ? 'tablet' : 'base';
    const scopes = ['desktop', 'tablet', 'phone'] as const;
    const devices = { Desktop: Math.max(1024, tablet + 1), Tablet: Math.min(tablet, Math.max(phone + 1, 768)), Phone: Math.min(390, phone) };
    const edges = all.flatMap(node => (node.cascade ?? []).flatMap(([min,max]) =>
        [min-1,min,...(max === null ? [] : [max,max+1])])).filter(n => n >= 320 && n <= 1920);
    const widths = [...new Set([320,390,768,1024,1440,phone,phone+1,tablet,tablet+1,...edges,...Object.values(devices)])].sort((a,b) => a-b);
    useEffect(() => {
        inspector.current?.scrollTo(0, 0);
        document.querySelector('.sv-layers [aria-pressed=true]')?.scrollIntoView({ block: 'nearest' });
    }, [id]);
    const own = ownDevices(current);
    const [removed, setRemoved] = useState<{ id: string; name: string; edit: number }>();
    // The offer to undo stands for a while, or until something else changes.
    const offer = removed?.edit === draft.edits && !compare ? removed : undefined;
    useEffect(() => {
        if (!removed) return;
        const timer = window.setTimeout(() => setRemoved(undefined), 12000);
        return () => window.clearTimeout(timer);
    }, [removed]);
    function remove(target: string) {
        const node = all.find(item => item.id === target);
        const left = node && removeSection(tree, target);
        if (!left) return;
        draft.update(left.tree);
        setRemoved({ id: target, name: layerName(node, inline), edit: draft.edits + 1 });
        reveal(left.next);
        requestAnimationFrame(focusSection);
    }
    function add(node: Section) {
        // The library may have been asked in between: add to what the page is now.
        latest.current.update(insertSection(latest.current.tree, selection, node));
        reveal(node.id);
    }
    // On the window: a click on a button that then goes away (Remove, Undo at its end) leaves the keyboard on the page itself.
    const keys = useRef<(event: KeyboardEvent) => void>(undefined);
    useLayoutEffect(() => {
        keys.current = event => {
            const target = event.target as HTMLElement;
            if (event.defaultPrevented || event.isComposing || document.querySelector('[role=dialog], [role=alertdialog], [role=listbox]')
                || target.closest?.('textarea,input,select,[contenteditable=plaintext-only]')) return;
            if ((event.ctrlKey || event.metaKey) && !event.altKey && ['z', 'y'].includes(event.key.toLowerCase())) {
                event.preventDefault();
                if (event.shiftKey || event.key.toLowerCase() === 'y') draft.redoEdit();
                else draft.undoEdit();
            } else if (event.key === 'Delete' && !compare && !editing && !event.repeat && target.closest?.('.sv-stage,.sv-layers button[aria-pressed=true]')) {
                event.preventDefault();
                remove(id);
            }
        };
    });
    useEffect(() => {
        const listen = (event: KeyboardEvent) => keys.current?.(event);
        window.addEventListener('keydown', listen);
        return () => window.removeEventListener('keydown', listen);
    }, []);
    useEffect(() => {
        if (!editing) return;
        const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [editing]);
    const reveal = useCallback((next: string) => {
        select(next);
        if (window.innerWidth <= 760) setLayers(false);
        requestAnimationFrame(() => document.querySelector('.sv-stage [data-selected=true]')?.scrollIntoView({ block: 'nearest' }));
    }, []);
    function focusSection() {
        document.querySelector<HTMLElement>('.sv-stage [data-selected=true][tabindex], .sv-stage [data-selected=true] > [tabindex]')?.focus();
    }
    const selectLayer = useCallback((next: string) => {
        reveal(next);
        if (!compare) requestAnimationFrame(focusSection);
    }, [compare, reveal]);
    // A memoized section can outlive several reorders and saves. Apply edits
    // against the latest committed draft, including its current undo history.
    const latest = useRef(draft);
    useLayoutEffect(() => { latest.current = draft; });
    const patch = useCallback((target: string, data: Change, step?: string) => {
        if (typeof data === 'function') {
            const node = descendants(latest.current.tree).find(item => item.id === target);
            const change = node && data(node);
            if (!change) return;
            data = change;
        }
        const update = (node: Section): Section => node.id === target ? { ...node, ...data }
            : node.children.length ? { ...node, children: node.children.map(update) } : node;
        latest.current.update(latest.current.tree.map(update), step && target + step);
    }, []);
    // The pre-order walk visits every parent before its children.
    const depth = new Map<string, number>();
    function layer(node: Section) {
        const level = depth.get(node.id) ?? 0;
        if (node.element) node.children.forEach(child => depth.set(child.id, level + 1));
        return <Layer key={node.id} node={node} name={layerName(node, inline)} level={level} selected={node.id === id} select={selectLayer}/>;
    }
    return <main className="sve-layout-admin sv-work" onKeyDown={event => {
        if ((event.target as HTMLElement).closest('[role=dialog], [role=listbox]')) return;
        if (event.key === 'Escape' && event.target === inspector.current) focusSection();
        if (event.key === 'Escape' && (event.target as HTMLElement).closest('.sv-layers')) {
            setLayers(false);
            layerToggle.current?.focus();
        }
        if (event.altKey && event.key === 'Enter' && (event.target as HTMLElement).closest('.sv-stage') && !editing) {
            event.preventDefault();
            inspect();
        }
    }}>
        <header>
            <a className="sv-back" href={Sunrice.adminUrl()} title={t('Back to the admin')}><span aria-hidden>←</span>{' '}{t('Admin')}</a>
            <Button variant="ghost" ref={layerToggle} title={t('Layers')} aria-label={t('Layers')} aria-pressed={layers} onClick={() => { setLayers(!layers); setSettings(false); }}><Icon name="Layers"/></Button>
            <h1>{props.pages.length ? <PagePicker pages={props.pages}/> : props.page === '/' ? t('Home') : props.page} <small>{props.pages.length ? '' : props.locale.toUpperCase() + ' · '}{props.workspace === 'main' ? t('Page layout') : imported && !localReview ? t('Private draft only') : t('Private copy')}{draft.head.id && (!imported || localReview) && stage !== 'Draft' && ' · ' + stageNames[stage]}</small></h1>
            {inline.library && !compare && <Library inline={inline} room={500-all.length} insert={add}/>}
            {inline.importUrl && !compare && <FragmentDialog destination={{page:props.page, inline, tree, saveTitle}} url={inline.importUrl} inline={inline} disabled={editing || draft.busy || draft.dirty || !!draft.conflict}/>}
            <Button variant="ghost" aria-label={t('Undo')} title={t('Undo')} disabled={!draft.canUndo && !editing} onClick={draft.undoEdit}><Icon name="Undo"/></Button>
            <Button variant="ghost" aria-label={t('Redo')} title={t('Redo')} disabled={!draft.canRedo} onClick={draft.redoEdit}><Icon name="Redo"/></Button>
            <div className="sv-devices">
                {(Object.keys(devices) as (keyof typeof devices)[]).map((device,index) =>
                    <Button variant="ghost" key={device} title={own.includes(scopes[index]) ? t(':device · the selected layer has its own settings here', { device: deviceNames[scopes[index]] }) : deviceNames[scopes[index]]} data-own={own.includes(scopes[index])} aria-label={deviceNames[scopes[index]]} aria-pressed={size === ['base','tablet','phone'][index]} onClick={() => setWidth(devices[device])}><Icon name={device}/></Button>)}
                <Choice aria-label={t('Preview width')} value={width} onChange={nextValue => setWidth(+nextValue)}>
                    {widths.map(n => <Option key={n} value={n}>{n} px</Option>)}
                </Choice>
                {!compare && <Choice aria-label={t('Zoom')} value={zoom} onChange={nextValue => setZoom(+nextValue)}>
                    {[0,.5,.75,1,1.25,1.5].map(n => <Option key={n} value={n}>{n ? n*100+'%' : t('Fit')}</Option>)}
                </Choice>}
            </div>
            <Button variant="ghost" className="sv-save" aria-label={status} data-warning={!!(draft.conflict || draft.error || invalid || badLink)}
                title={draft.dirty && !draft.error && !draft.conflict && !invalid && !badLink ? t('Saved by itself in a moment. Click to save now.') : undefined}
                disabled={!!invalid || !!badLink || !draft.dirty || draft.busy || !!draft.conflict} onClick={() => void draft.save()}>
                <span role="status">{status}</span>
            </Button>
            {!compare && <Button variant="ghost" className="sv-settings" aria-pressed={settings} onClick={() => {
                if (window.innerWidth <= 760) setLayers(false);
                setSettings(!settings);
            }}>{t('Settings')}</Button>}
            <Button variant="ghost" aria-pressed={compare} onClick={toggle}><Icon name="Compare"/>{t('Compare')}</Button>
            {props.release.publisher && props.release.available && !props.release.readOnly &&
                <Button variant="ghost" disabled={editing || draft.busy || draft.dirty || !!draft.conflict} onClick={showReleases}>{t('Publish')}</Button>}
            {(!imported || localReview) &&
                <RequestReview primary disabled={!draft.head.id || draft.dirty || editing || stage === 'In review'} title={!draft.head.id ? t('Change something first') : undefined} label={stage === 'In review' && !draft.dirty ? t('In review') : t('Request review')} send={review} />}
        </header>
        {imported && inline.importRelease && !localReview && <div className="sv-message" role="status">{inline.pageRelease ? t('This draft can only be sent for review with the imported blocks and published images. Take out the ready-made sections first.') : t('This draft can only be sent for review with imported text. Take out links, images, content from the CMS and ready-made sections first.')}</div>}
        <LiveNotice live={props.release.live} />
        {newer}
        {(invalid || badLink || notice || draft.error || draft.recoveryUnavailable || draft.conflict) && <div className="sv-message" role="alert">
            {invalid && <Button variant="outline" size="sm" onClick={() => reveal(invalid.id)}>{t('Shorten this section to 180 heading characters and 1,000 caption characters.')}</Button>}
            {badLink && <Button variant="outline" size="sm" onClick={() => reveal(badLink.id)}>{t('The link “:name” has an address that can’t be used. Nothing is saved until it has another one. Show it', { name: badLink.label ?? '' })}</Button>}
            {draft.error && <div><strong>{t('Layout draft not saved.')}{' '}</strong>{draft.error}</div>}
            {draft.recoveryUnavailable && <div>{t('This browser can’t keep a copy of unsaved changes.')}</div>}
            {notice && <div>{notice}</div>}
            {draft.conflict && <>{t('Another tab saved a newer draft. Your edits are still here.')}
                <details><summary>{t('Compare changes')}</summary>{changes(draft.conflict.tree, tree).map((line,i) => <p key={i}>{line}</p>)}</details>
                <Button variant="outline" size="sm" disabled={draft.busy} onClick={() => void draft.save(crypto.randomUUID())}>{t('Save as private copy')}</Button>
                <Button variant="outline" size="sm" disabled={draft.busy} onClick={draft.useLatest}>{t('Load latest draft')}</Button></>}
        </div>}
        <div className="sv-body">
            {layers && <aside className="sv-layers" aria-label={t('Page layers')}>
                <h2>{t('Layers')}</h2>
                {all.filter(node => !fallbackCards.has(node)).map(layer)}
                {(props.release.publisher || props.inbox.length > 0) && <Button variant="outline" size="sm" disabled={editing || draft.busy || draft.dirty || !!draft.conflict} onClick={showReleases}>{t('Review and releases')}</Button>}
                <details><summary>{t('For developers')}</summary>
                    {props.endpoints.source && <><a href={props.endpoints.source} target="_blank" rel="noreferrer">{t('Template code (for developers) ↗')}</a>
                        <p>{t('Opens the template behind this page. Changing it takes access to code.')}</p></>}
                    {props.locked.path}<p>{props.locked.reason}</p>
                </details>
            </aside>}
            {compare ? children : <Canvas current={current} siblings={parent?.children ?? tree} active={editing} update={draft.update}
                focus={focusSection} inspect={inspect} {...{ tree, inline, selected: id, select, patch, size, width, zoom, editing: setEditing }} />}
            {!compare && <aside ref={inspector} tabIndex={-1} aria-label={t('Settings of the selected layer')} data-open={settings}>
                <h2>{current && <Icon name={current.type}/>}{current ? kind(current) : t('Page')}</h2>
                {current && <>
                    <p>{current.hidden ? t('Hidden on the canvas.') : editing ? t('Enter to apply · Escape to cancel')
                        : current.bindings ? t('Shows content from the CMS')
                        : current.type === 'image' ? (current.element ? t('Choose an image below.') : t('Choose an image below or edit its caption on the canvas.'))
                        : current.type === 'cta' ? t('Edit the link below.')
                        : current.element && current.children.length ? t('Select something inside it to edit its content.')
                        : current.field ? t('This heading comes from the CMS.')
                        : t('Double-click text or press Enter to edit.')}</p>
                    <div className="sve-layout-actions">
                        {parent && <Button variant="outline" size="sm" onClick={() => reveal(parent.id)}>{t('Select group')}</Button>}
                        {!current.hidden && !parent?.hidden &&
                            <Button variant="outline" size="sm" onClick={focusSection} title={t('Alt + Enter on the canvas brings you back here')}>{t('Focus on canvas')}</Button>}
                    </div>
                </>}
                {current?.element && <div>
                    <div className="sve-layout-actions">
                        <Button variant="outline" size="sm" disabled={editing || !Object.keys(availableStyle).length} onClick={() => copy(availableStyle)}>{t('Copy style')}</Button>
                        <Button variant="outline" size="sm" disabled={editing || !nextStyle || draft.busy || !!draft.conflict}
                            onClick={() => nextStyle && patch(id, { edits: nextStyle })}>{t('Paste style')}</Button>
                    </div>
                    {copied && <small role="status">{nextStyle
                        ? t('Style copied: :count settings. Pasting changes :device only.', { count: Object.keys(copied).length, device: deviceNames[targetDevice].toLowerCase() })
                        : t('This layer has too many changes. Reset some first.')}</small>}
                </div>}
                {inline.library && current?.version && !current.element && <Upgrade key={current.id} inline={inline} node={current} apply={next => patch(current.id, next)}/>}
                <Sections inline={inline} inspect={{ id, width, size, select: reveal, remove, patch }} saveTitle={saveTitle} tree={tree} fields={props.fields} media={props.media} onChange={draft.update}/>
                {inline.entry && (current?.field === 'title' || Object.values(current?.bindings ?? {}).includes('title')) && <a href={inline.entry.review} target="_blank" rel="noreferrer">{t('Review in CMS ↗')}</a>}
                <h2>{t('Add section')}</h2>
                {current && selection && <p>{t('Goes under the selected section.')}</p>}
                <div className="sve-layout-actions">{(['hero','image','card-group'] as const).map(type =>
                    <Button variant="outline" size="sm" key={type} aria-label={addNames[type]} disabled={all.length >= 500 || (type === 'image' && !Object.keys(props.media).length)} onClick={() => {
                        const field = type === 'image' ? Object.keys(props.media)[0] : null;
                        add({ id: crypto.randomUUID(), type, title: '', caption: '', field, media: field ? props.media[field] : null, spacing: 'normal', children: [] });
                    }}><Icon name={type}/>{names[type]}</Button>)}</div>
                {all.length < 500 && <FromLibrary inline={inline} label={t('Image from the media library')} pick={(field, image) => add({ id: crypto.randomUUID(), type: 'image', title: '', caption: '', field, media: image.id, spacing: 'normal', children: [] })}/>}
            </aside>}
        </div>
        {/* Always there, so that a screen reader says what comes into it. */}
        <div className="sv-undo" role="status">{offer && <><span>{t('Removed “:name”', { name: offer.name })}</span><Button variant="outline" size="sm" onClick={() => { draft.undoEdit(); selectLayer(offer.id); }}>{t('Undo')}</Button></>}</div>
    </main>;
}
