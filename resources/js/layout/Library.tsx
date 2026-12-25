import { useEffect, useRef, useState } from 'react';
import { Cards, Element, edition, presentation } from './Canvas';
import { pictureOf } from './pictures';
import { resolved, presets, preset, upgrade, type Inline, type Section } from './model';

export function Sample({ node, inline, at }: { node: Section | Section[]; inline: Inline; /** Drawn for a screen this wide, whatever room there is. */ at?: number }) {
    const sample = useRef<HTMLDivElement>(null);
    const [measured, setWidth] = useState(390);
    const width = at ?? measured;
    const imported = Array.isArray(node) && !!node[0]?.element;
    useEffect(() => {
        if (!imported || at || !sample.current) return;
        const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
        observer.observe(sample.current);
        return () => observer.disconnect();
    }, [imported, at]);
    function draw(item: Section) {
        if (item.element) return <Element key={item.id} node={item} inline={inline} sampleWidth={width}/>;
        item = resolved(item, inline);
        if (item.type === 'image' && item.field) {
            const image = pictureOf(inline, item.field);
            return <figure key={item.id}>{image?.id === item.media
                ? <img src={image.url} alt={item.decorative ? '' : item.alt ?? image.alt} /> : <p>Image changed. Reload before importing.</p>}</figure>;
        }
        const Heading = item.type === 'card' ? 'h3' : item.type === 'hero' || item.type === 'article-header' ? 'h1' : 'h2';
        const Tag = item.type === 'card' ? 'article' : 'section';
        const style = presentation(item, 'base');
        return <Tag key={item.id} className={edition(item)} style={style.box}>
            <Heading>{item.field ? inline.published[item.field] : item.title}</Heading>
            {item.caption && <p>{item.caption}</p>}
            {item.label && <span className="preset-action">{item.label}</span>}
            {item.type === 'card-group' && <div className="cards" style={style.grid}><Cards node={item} inline={inline} render={draw}/></div>}
        </Tag>;
    }
    return <div className="sv-sample"><div ref={sample} className="sve-layout sve-inline-page">{Array.isArray(node)
        ? <div className="sve-sheet">{node.map(draw)}</div> : draw(node)}</div></div>;
}

export function Library({ inline, room, insert }: { inline: Inline; room: number; insert(node: Section): void }) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [open, setOpen] = useState(false);
    const [version, setVersion] = useState<1 | 2>(2);
    return <>
        <button aria-haspopup="dialog" className="sv-library-open" onClick={() => { setOpen(true); dialog.current?.showModal(); }}>＋ Sections</button>
        <dialog ref={dialog} className="sv-library" aria-label="Section library" onClose={() => setOpen(false)}>
            <div className="sv-row"><h2>Section library</h2><button onClick={() => dialog.current?.close()}>Close</button></div>
            <div className="sv-row">Adds a copy of its own under the selected section.
                <select aria-label="Preset version" value={version} onChange={e => setVersion(e.target.value === '1' ? 1 : 2)}>
                    <option value="2">Version 2</option><option value="1">Version 1</option>
                </select>
            </div>
            <div className="sv-catalog">{open && (Object.keys(presets) as (keyof typeof presets)[]).map(type => {
                const node = preset(type, version);
                const full = room < 1 + node.children.length;
                return <div key={type}>
                    <Sample node={node} inline={inline}/>
                    <div className="sv-row"><strong>{presets[type][0]}</strong>
                        <button className="sv-primary" aria-label={'Insert ' + presets[type][0]} disabled={full}
                            onClick={() => { dialog.current?.close(); insert(preset(type, version)); }}>{full ? 'Limit reached' : 'Insert'}</button>
                    </div>
                </div>;
            })}</div>
        </dialog>
    </>;
}

export function Upgrade({ node, inline, apply }: { node: Section; inline: Inline; apply(next: Section): void }) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [choice, choose] = useState('');
    const definition = presets[node.type as keyof typeof presets];
    if (!definition) return null;
    const conflict = node.spacing === 'compact';
    const next = upgrade(node, choice !== 'replace');
    return <>
        <p>Version {node.version} · Pinned to this copy</p>
        {node.version === 1 && <>
            <button aria-haspopup="dialog" onClick={() => { choose(''); dialog.current?.showModal(); }}>Preview upgrade</button>
            <dialog ref={dialog} className="sv-library" aria-label="Preview upgrade">
                <h2>{definition[0]} · Upgrade this copy</h2>
                <p>{definition[3]}. Desktop spacing changes from normal to roomy by default. Text, bindings and responsive overrides stay in place.</p>
                {node.hidden && <p>This section will remain hidden.</p>}
                {conflict && <label>Spacing conflict <select value={choice} onChange={e => choose(e.target.value)}>
                    <option value="">Choose spacing</option><option value="keep">Keep compact</option><option value="replace">Use roomy</option>
                </select></label>}
                <div className="sv-catalog">{[node,next].map(item => <div key={item.version}>
                    <strong>{item.version === 1 ? 'Before' : 'After'} · v{item.version} · {item.spacing}</strong>
                    <Sample node={item} inline={inline}/>
                </div>)}</div>
                <div className="sv-row">
                    <button onClick={() => dialog.current?.close()}>Cancel</button>
                    <button className="sv-primary" disabled={conflict && !choice} onClick={() => { dialog.current?.close(); apply(next); }}>Apply version 2</button>
                </div>
            </dialog>
        </>}
    </>;
}
