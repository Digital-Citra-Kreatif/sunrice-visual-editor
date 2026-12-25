import { Bindings } from './Bindings';
import { useState } from 'react';
import { ImportedStyles } from './ImportedStyles';
import { Text, Styles } from './Inline';
import { FromLibrary } from './FromLibrary';
import { LinkField } from './LinkField';
import { choices, libraryId, pictureOf } from './pictures';
import { describeImage, perDevice, setImage, setSource } from './styleEdit';
import { names } from './names';
import { descendants, duplicate, withChildren, type Change, type Inline, type Size, moveSection, type Section, type SectionType } from './model';

type Props = {
    inline: Inline | null;
    saveTitle(title: string): Promise<void>;
    remaining?: number;
    tree: Section[];
    fields: Record<string, string>;
    media: Record<string, number>;
    cards?: boolean;
    inspect?: { width: number; id: string; size: Size; select(id: string): void; remove(id: string): void; patch(id: string, data: Change): void };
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
                    <button key={type} type="button" disabled={full || (type === 'image' && Object.keys(media).length === 0)} onClick={() => add(type)}>Add {names[type].toLowerCase()}</button>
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
                const describe = (values: Pick<Section, 'alt' | 'decorative'>) => patch(describeImage(section, values));
                const image = inline && pictureOf(inline, source);
                const controls = <div className="sve-layout-fields">
                    {section.fonts && <button type="button" onClick={() => patch({ fonts: undefined })}>Remove site fonts ({section.fonts.split(',').join(', ')})</button>}
                    {section.emblem && <button type="button" onClick={() => patch({ emblem: undefined, quiet: undefined })}>Remove logo or icon</button>}
                    {section.flow && section.flow !== 'rail' && <button type="button" onClick={() => patch({ flow: undefined })}>Remove imported section layout</button>}
                    {section.cover && <button type="button" onClick={() => patch({ cover: undefined })}>Move cover image into page flow</button>}
                    {inline?.bindings && <Bindings node={section} inline={inline} patch={patch}/>}
                    {section.type === 'cta' && <>
                        <label>{section.element ? 'Link text' : 'Button label'}{section.bindings?.label && ' if the CMS has none'}<input maxLength={section.element ? 180 : 60} required value={section.label} onChange={e => patch({ label: e.target.value })}/></label>
                        <LinkField key={section.id} href={section.href ?? ''} optional={!!section.element} apply={href => patch({ href })}/>
                    </>}
                    {inline && (usesTitle || section.type !== 'image' && section.field) && (
                        usesTitle && inline.entry
                            ? <Text key={inline.entry.version} label={'CMS draft title · ' + inline.locale} limit={180} value={inline.entry.title} apply={saveTitle} cms />
                            : <p>This text comes from the page’s “{usesTitle ? 'title' : section.field}” field. Change it in the CMS.</p>
                    )}
                    {!inline && section.type !== 'image' && <label>Heading<input maxLength={180} value={section.title} onChange={event => patch({ title: event.target.value })} /></label>}
                    {!inline && section.type !== 'card-group' && <label>Caption<textarea aria-label="Caption" maxLength={1000} value={section.caption} onChange={event => patch({ caption: event.target.value })} /></label>}
                    {inline && section.type === 'image' && <fieldset>
                        <legend>Image · {inline.locale}</legend>
                        <div className="sve-layout-picker">
                            {choices(inline).map(([field, choice]) => (
                                <button key={field} type="button" aria-pressed={field === source && choice.id === pin}
                                    onClick={() => {
                                        const change = setImage(section, inline, field);
                                        if (change) patch(change);
                                    }}>
                                    <img loading="lazy" src={choice.url} alt={choice.alt} />
                                    <strong>{choice.name || field}</strong>
                                    <span>{choice.width && choice.height ? choice.width + ' × ' + choice.height : 'Dimensions unavailable'}</span>
                                </button>
                            ))}
                        </div>
                        <FromLibrary inline={inline} label="From the media library" pick={field => inspect?.patch(section.id, latest => setImage(latest, inline, field))}/>
                        {perDevice(section, inline) && <>
                            <p>Desktop is the default. Choose an override for each smaller screen.</p>
                            {(['tablet', 'phone'] as const).map(device => {
                                const current = section.sources?.[device];
                                const stale = current && pictureOf(inline, current.field)?.id !== current.id;
                                return <label key={device}>{device === 'tablet' ? 'Tablet' : 'Phone'} image
                                    <select value={stale ? '!' : current?.field ?? ''} onChange={event => patch(setSource(section, inline, device, event.target.value))}>
                                        <option value="">Use desktop</option>
                                        {stale && <option disabled value="!">Choose a replacement</option>}
                                        {choices(inline).map(([field, choice]) => <option key={field} value={field}>{choice.name || field}</option>)}
                                    </select>
                                </label>;
                            })}
                        </>}
                        {mapped && <button type="button" onClick={() => {
                            const bindings = { ...section.bindings };
                            delete bindings.image;
                            patch({ bindings: Object.keys(bindings).length ? bindings : undefined });
                        }}>Restore original image · {section.field}</button>}
                        {image?.id === pin ? null : image === undefined && libraryId(source) ? <p role="status">Loading the image…</p>
                            : <p role="alert">{image === null ? 'This image is no longer in the media library. Choose another before saving.' : 'Choose an available image before saving.'}</p>}
                    </fieldset>}
                    {!inline?.bindings && !section.element && (options.length > 0 || section.field) && (!inline || section.type !== 'image') && <label>{section.type === 'image' ? 'Published image' : 'Heading comes from'}
                        <select value={section.field ?? ''} onChange={event => patch({ field: event.target.value || null, media: media[event.target.value] ?? null, alt: undefined, decorative: undefined })}>
                            {section.type !== 'image' && <option value="">Typed on the page</option>}
                            {section.field && !options.includes(section.field) && <option disabled value={section.field}>{libraryId(section.field) ? 'Media library image' : section.field + ' · unavailable'}</option>}
                            {options.map(option => <option key={option} value={option}>{section.type === 'image' ? option : 'CMS field · ' + option}</option>)}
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
                        <button type="button" onClick={() => inspect ? inspect.remove(section.id) : onChange(tree.filter(node => node.id !== section.id))}>Remove</button>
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
