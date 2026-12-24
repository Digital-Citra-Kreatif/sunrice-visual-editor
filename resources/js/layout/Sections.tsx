import { Bindings } from './Bindings';
import { useState } from 'react';
import { ImportedStyles } from './ImportedStyles';
import { Text, Styles } from './Inline';
import { descendants, duplicate, withChildren, type Inline, type Size, moveSection, type Section, type SectionType } from './model';

const names: Record<SectionType, string> = { fragment:'Imported block', cta: 'Call to action', 'article-header': 'Article header', hero: 'Hero', image: 'Image', 'card-group': 'Card group', card: 'Card' };

type Props = {
    inline: Inline | null;
    saveTitle(title: string): Promise<void>;
    remaining?: number;
    tree: Section[];
    fields: Record<string, string>;
    media: Record<string, number>;
    cards?: boolean;
    inspect?: { width: number; id: string; size: Size; select(id: string): void };
    onChange(next: Section[]): void;
};

export function Sections({ tree, fields, media, cards, inline, saveTitle, remaining, onChange, inspect }: Props) {
    const room = remaining ?? 500 - descendants(tree).length;
    const full = room <= 0 || ((cards || remaining !== undefined) && tree.length >= 24);
    const [expanded, setExpanded] = useState<Record<string, boolean>>({});
    const add = (type: SectionType) => {
        const field = type === 'image' ? Object.keys(media)[0] ?? null : null;
        const id = crypto.randomUUID();
        inspect?.select(id);
        onChange([...tree, { id, type, title: '', caption: '', field, media: field === null ? null : media[field], spacing: 'normal', children: [] }]);
    };
    return (
        <div className="sve-layout-sections">
            {(!inspect || cards) && <div className="sve-layout-actions">
                {(cards ? ['card'] as const : ['hero', 'image', 'card-group'] as const).map(type => (
                    <button key={type} type="button" className="sve-button" disabled={full || (type === 'image' && Object.keys(media).length === 0)} onClick={() => add(type)}>Add {names[type].toLowerCase()}</button>
                ))}
            </div>}
            {tree.map((section, index) => {
                const patch = (data: Partial<Section>) => onChange(tree.map((node, at) => at === index ? (data.children ? withChildren(node, data.children) : { ...node, ...data }) : node));
                if (inspect && inspect.id !== section.id) {
                    return descendants(section.children).some(child => child.id === inspect.id)
                        ? <Sections key={section.id} cards={section.type==='card-group'} inspect={inspect} inline={inline} saveTitle={saveTitle} remaining={room} tree={section.children} fields={fields} media={media} onChange={children => patch({ children })} />
                        : null;
                }
                const options = section.type === 'image' ? Object.keys(media) : inline ? Object.keys(inline.published) : Object.keys(fields).filter(field => fields[field] === 'text');
                const mapped = section.bindings?.image;
                const usesTitle = section.field === 'title' || Object.values(section.bindings ?? {}).includes('title');
                const source = mapped?.field ?? section.field;
                const pin = mapped?.id ?? section.media;
                const description = mapped ?? section;
                const describe = (values: Pick<Section, 'alt' | 'decorative'>) => mapped
                    ? patch({ bindings: { ...section.bindings, image: { ...mapped, ...values } } }) : patch(values);
                const image = inline?.images[source ?? ''];
                const controls = <div className="sve-layout-fields">
                    {section.fonts && <button type="button" onClick={() => patch({ fonts: undefined })}>Remove site fonts ({section.fonts.split(',').join(', ')})</button>}
                    {section.emblem && <button type="button" onClick={() => patch({ emblem: undefined })}>Remove vector logo</button>}
                    {section.flow && <button type="button" onClick={() => patch({ flow: undefined })}>Remove imported section layout</button>}
                    {section.cover && <button type="button" onClick={() => patch({ cover: undefined })}>Move cover image into page flow</button>}
                    {inline?.bindings && <Bindings node={section} inline={inline} patch={patch}/>}
                    {section.type === 'cta' && <>
                        <label>{section.bindings?.label ? 'Local button label' : 'Button label'}<input maxLength={60} required value={section.label} onChange={e => patch({ label: e.target.value })}/></label>
                        <label>Local path<input maxLength={240} required placeholder="/visit" value={section.href} onChange={e => patch({ href: e.target.value })}/></label>
                    </>}
                    {inline && (usesTitle || section.type !== 'image' && section.field) && (
                        usesTitle && inline.entry
                            ? <Text key={inline.entry.version} label={'CMS draft title · ' + inline.locale} limit={180} value={inline.entry.title} apply={saveTitle} cms />
                            : <p>Published {usesTitle ? 'title' : section.field} · Edit in CMS</p>
                    )}
                    {!inline && section.type !== 'image' && <label>Heading<input maxLength={180} value={section.title} onChange={event => patch({ title: event.target.value })} /></label>}
                    {!inline && section.type !== 'card-group' && <label>Caption<textarea aria-label="Caption" maxLength={1000} value={section.caption} onChange={event => patch({ caption: event.target.value })} /></label>}
                    {inline && section.type === 'image' && <fieldset>
                        <legend>Published image · {inline.locale}</legend>
                        <div className="sve-layout-picker">
                            {Object.entries(inline.images).map(([field, choice]) => (
                                <button key={field} type="button" aria-pressed={field === source && media[field] === pin}
                                    onClick={() => {
                                        if (field === source && choice.id === pin) return;
                                        if (section.element && inline.pageRelease && !mapped) {
                                            patch({ field, media: choice.id });
                                        } else if (inline.bindings && (mapped || inline.images[section.field ?? '']?.id === section.media)) {
                                            patch({ bindings: { ...section.bindings, image: { field, id: choice.id} } });
                                        } else {
                                            patch({ field, media: media[field], alt: undefined, decorative: undefined });
                                        }
                                    }}>
                                    <img loading="lazy" src={choice.url} alt={choice.alt} />
                                    <strong>{field}</strong>
                                    <span>{choice.width && choice.height ? choice.width + ' × ' + choice.height : 'Dimensions unavailable'}</span>
                                </button>
                            ))}
                        </div>
                        {inline.pageRelease && section.element === 'img' && !mapped && <>
                            <p>Desktop is the default. Choose an override for each smaller screen.</p>
                            {(['tablet', 'phone'] as const).map(device => {
                                const current = section.sources?.[device];
                                const stale = current && inline.images[current.field]?.id !== current.id;
                                return <label key={device}>{device === 'tablet' ? 'Tablet' : 'Phone'} image
                                    <select value={stale ? '!' : current?.field ?? ''} onChange={event => {
                                        const field = event.target.value;
                                        const sources = { ...section.sources };
                                        if (field) sources[device] = { field, id: inline.images[field].id };
                                        else delete sources[device];
                                        patch({ sources: Object.keys(sources).length ? sources : undefined });
                                    }}>
                                        <option value="">Use desktop</option>
                                        {stale && <option disabled value="!">Choose a replacement</option>}
                                        {Object.keys(inline.images).map(field => <option key={field}>{field}</option>)}
                                    </select>
                                </label>;
                            })}
                        </>}
                        {mapped && <button type="button" onClick={() => {
                            const bindings = { ...section.bindings };
                            delete bindings.image;
                            patch({ bindings: Object.keys(bindings).length ? bindings : undefined });
                        }}>Restore original image · {section.field}</button>}
                        {!image || media[source ?? ''] !== pin ? <p role="alert">Select an available published image before saving.</p> : null}
                    </fieldset>}
                    {!inline?.bindings && !section.element && (options.length > 0 || section.field) && (!inline || section.type !== 'image') && <label>{section.type === 'image' ? 'Published image' : 'Published heading'}
                        <select value={section.field ?? ''} onChange={event => patch({ field: event.target.value || null, media: media[event.target.value] ?? null, alt: undefined, decorative: undefined })}>
                            {section.type !== 'image' && <option value="">Local heading</option>}
                            {section.field && !options.includes(section.field) && <option disabled value={section.field}>{section.field} · unavailable</option>}
                            {options.map(option => <option key={option}>{option}</option>)}
                        </select>
                    </label>}
                    {inline && image && section.type === 'image' && <>
                        <label><input type="checkbox" checked={!!description.decorative} onChange={event => describe({ decorative: event.target.checked })} /> Decorative image</label>
                        {!description.decorative && <Text key={source} label="Alt text" limit={300} value={description.alt ?? image.alt} apply={alt => describe({ alt: alt.trim() || undefined })} />}
                    </>}
                    {section.element && inline ? <ImportedStyles styles={inline.projectStyles} key={section.id + inspect?.size} widths={inline.widths} width={inspect?.width} node={section} patch={patch}/> : inline ? <Styles current={inspect?.size} node={section} widths={inline.widths} patch={patch} /> : <label>Spacing<select aria-label="Spacing" value={section.spacing} onChange={event => patch({ spacing: event.target.value as Section['spacing'] })}>
                        <option value="compact">Compact</option><option value="normal">Normal</option><option value="roomy">Roomy</option>
                    </select></label>}
                    <div className="sve-layout-actions">
                        <button type="button" disabled={index === 0} onClick={() => onChange(moveSection(tree, index, -1))}>Move up</button>
                        <button type="button" disabled={index === tree.length - 1} onClick={() => onChange(moveSection(tree, index, 1))}>Move down</button>
                        {inline && <>
                            <button type="button" disabled={full || room < descendants([section]).length} onClick={() => {
                                const copy = duplicate(section);
                                inspect?.select(copy.id);
                                onChange([...tree.slice(0, index + 1), copy, ...tree.slice(index + 1)]);
                            }}>Duplicate</button>
                            <button type="button" onClick={() => patch({ hidden: !section.hidden })}>{section.hidden ? 'Show' : 'Hide'}</button>
                        </>}
                        <button type="button" onClick={() => onChange(tree.filter(node => node.id !== section.id))}>Remove</button>
                    </div>
                    {section.type === 'card-group' && !section.bindings?.cards && <Sections cards inspect={inspect} inline={inline} saveTitle={saveTitle} remaining={room} tree={section.children} fields={fields} media={media} onChange={children => patch({ children })} />}
                </div>;
                if (inspect) return <div key={section.id}>{controls}</div>;
                return (
                    <details key={section.id} className="sve-layout-section" onToggle={event => {
                        const open = event.currentTarget.open;
                        setExpanded(previous => ({ ...previous, [section.id]: open }));
                    }}>
                        <summary>{section.hidden && 'Hidden · '}{names[section.type]} {index + 1}{section.field ? ' · ' + section.field : section.title ? ' · ' + section.title.slice(0, 54) + (section.title.length > 54 ? '…' : '') : ''}</summary>
                        {expanded[section.id] && controls}
                    </details>
                );
            })}
        </div>
    );
}
