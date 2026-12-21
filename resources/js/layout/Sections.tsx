import { useState } from 'react';
import { Text, Styles } from './Inline';
import { duplicate, type Inline, moveSection, type Section, type SectionType } from './model';

const names: Record<SectionType, string> = { hero: 'Hero', image: 'Image', 'card-group': 'Card group', card: 'Card' };

type Props = {
    inline: Inline | null;
    saveTitle(title: string): Promise<void>;
    remaining?: number;
    tree: Section[];
    fields: Record<string, string>;
    media: Record<string, number>;
    cards?: boolean;
    onChange(next: Section[]): void;
};

export function Sections({ tree, fields, media, cards, inline, saveTitle, remaining, onChange }: Props) {
    const room = remaining ?? 500 - tree.reduce((sum, node) => sum + 1 + node.children.length, 0);
    const full = room <= 0 || (!!cards && tree.length >= 24);
    const [expanded, setExpanded] = useState<Record<string, boolean>>({});
    const add = (type: SectionType) => {
        const field = type === 'image' ? Object.keys(media)[0] ?? null : null;
        onChange([...tree, { id: crypto.randomUUID(), type, title: '', caption: '', field, media: field === null ? null : media[field], spacing: 'normal', children: [] }]);
    };
    return (
        <div className="sve-layout-sections">
            <div className="sve-layout-actions">
                {(cards ? ['card'] as const : ['hero', 'image', 'card-group'] as const).map(type => (
                    <button key={type} type="button" className="sve-button" disabled={full || (type === 'image' && Object.keys(media).length === 0)} onClick={() => add(type)}>Add {names[type].toLowerCase()}</button>
                ))}
            </div>
            {tree.map((section, index) => {
                const patch = (data: Partial<Section>) => onChange(tree.map((node, at) => at === index ? { ...node, ...data } : node));
                const options = section.type === 'image' ? Object.keys(media) : Object.keys(fields).filter(field => fields[field] === 'text');
                const image = inline?.images[section.field ?? ''];
                return (
                    <details key={section.id} className="sve-layout-section" onToggle={event => {
                        const open = event.currentTarget.open;
                        setExpanded(previous => ({ ...previous, [section.id]: open }));
                    }}>
                        <summary>{section.hidden && 'Hidden · '}{names[section.type]} {index + 1}{section.field ? ' · ' + section.field : section.title ? ' · ' + section.title.slice(0, 54) + (section.title.length > 54 ? '…' : '') : ''}</summary>
                        {expanded[section.id] && <div className="sve-layout-fields">
                            {inline && <>
                                {section.type !== 'image' && (!section.field
                                    ? <Text label="Heading" limit={180} value={section.title} apply={title => patch({ title })} />
                                    : section.field === 'title' && inline.entry
                                        ? <Text key={inline.entry.version} label={'CMS draft title · ' + inline.locale} limit={180} value={inline.entry.title} apply={saveTitle} cms />
                                        : <p>Published {section.field} · Edit in CMS</p>)}
                                {section.type !== 'card-group' && <Text label="Caption" limit={1000} value={section.caption} apply={caption => patch({ caption })} />}
                            </>}
                            {!inline && section.type !== 'image' && <label>Heading<input maxLength={180} value={section.title} onChange={event => patch({ title: event.target.value })} /></label>}
                            {!inline && section.type !== 'card-group' && <label>Caption<textarea aria-label="Caption" maxLength={1000} value={section.caption} onChange={event => patch({ caption: event.target.value })} /></label>}
                            {inline && section.type === 'image' && <fieldset>
                                <legend>Published image · {inline.locale}</legend>
                                <div className="sve-layout-picker">
                                    {Object.entries(inline.images).map(([field, choice]) => (
                                        <button key={field} type="button" aria-pressed={field === section.field && media[field] === section.media}
                                            onClick={() => {
                                                if (field !== section.field || media[field] !== section.media) {
                                                    patch({ field, media: media[field], alt: undefined, decorative: undefined });
                                                }
                                            }}>
                                            <img loading="lazy" src={choice.url} alt={choice.alt} />
                                            <strong>{field}</strong>
                                            <span>{choice.width && choice.height ? choice.width + ' × ' + choice.height : 'Dimensions unavailable'}</span>
                                        </button>
                                    ))}
                                </div>
                                {!image || media[section.field ?? ''] !== section.media ? <p role="alert">Select an available published image before saving.</p> : null}
                            </fieldset>}
                            {options.length > 0 && (!inline || section.type !== 'image') && <label>{section.type === 'image' ? 'Published image' : 'Published heading'}
                                <select value={section.field ?? ''} onChange={event => patch({ field: event.target.value || null, media: media[event.target.value] ?? null, alt: undefined, decorative: undefined })}>
                                    {section.type !== 'image' && <option value="">Use the heading above</option>}
                                    {options.map(option => <option key={option}>{option}</option>)}
                                </select>
                            </label>}
                            {inline && image && section.type === 'image' && <>
                                <label><input type="checkbox" checked={!!section.decorative} onChange={event => patch({ decorative: event.target.checked })} /> Decorative image</label>
                                {!section.decorative && <Text key={section.field} label="Alt text" limit={300} value={section.alt ?? image.alt} apply={alt => patch({ alt: alt.trim() || undefined })} />}
                            </>}
                            {inline ? <Styles node={section} widths={inline.widths} patch={patch} /> : <label>Spacing<select aria-label="Spacing" value={section.spacing} onChange={event => patch({ spacing: event.target.value as Section['spacing'] })}>
                                <option value="compact">Compact</option><option value="normal">Normal</option><option value="roomy">Roomy</option>
                            </select></label>}
                            <div className="sve-layout-actions">
                                <button type="button" disabled={index === 0} onClick={() => onChange(moveSection(tree, index, -1))}>Move up</button>
                                <button type="button" disabled={index === tree.length - 1} onClick={() => onChange(moveSection(tree, index, 1))}>Move down</button>
                                {inline && <>
                                    <button type="button" disabled={full || room < 1 + section.children.length} onClick={() => onChange([...tree.slice(0, index + 1), duplicate(section), ...tree.slice(index + 1)])}>Duplicate</button>
                                    <button type="button" onClick={() => patch({ hidden: !section.hidden })}>{section.hidden ? 'Show' : 'Hide'}</button>
                                </>}
                                <button type="button" onClick={() => onChange(tree.filter(node => node.id !== section.id))}>Remove</button>
                            </div>
                            {section.type === 'card-group' && <Sections cards inline={inline} saveTitle={saveTitle} remaining={room} tree={section.children} fields={fields} media={media} onChange={children => patch({ children })} />}
                        </div>}
                    </details>
                );
            })}
        </div>
    );
}
