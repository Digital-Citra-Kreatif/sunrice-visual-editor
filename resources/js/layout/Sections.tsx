import { useState } from 'react';
import { moveSection, type Section, type SectionType } from './model';

const names: Record<SectionType, string> = { hero: 'Hero', image: 'Image', 'card-group': 'Card group', card: 'Card' };

type Props = {
    tree: Section[];
    fields: Record<string, string>;
    media: Record<string, number>;
    cards?: boolean;
    onChange(next: Section[]): void;
};

export function Sections({ tree, fields, media, cards, onChange }: Props) {
    const [expanded, setExpanded] = useState<Record<string, boolean>>({});
    const add = (type: SectionType) => {
        const field = type === 'image' ? Object.keys(media)[0] ?? null : null;
        onChange([...tree, { id: crypto.randomUUID(), type, title: '', caption: '', field, media: field === null ? null : media[field], spacing: 'normal', children: [] }]);
    };
    return (
        <div className="sve-layout-sections">
            <div className="sve-layout-actions">
                {(cards ? ['card'] as const : ['hero', 'image', 'card-group'] as const).map(type => (
                    <button key={type} type="button" className="sve-button" disabled={tree.length >= (cards ? 24 : 500) || (type === 'image' && Object.keys(media).length === 0)} onClick={() => add(type)}>Add {names[type].toLowerCase()}</button>
                ))}
            </div>
            {tree.map((section, index) => {
                const patch = (data: Partial<Section>) => onChange(tree.map((node, at) => at === index ? { ...node, ...data } : node));
                const options = section.type === 'image' ? Object.keys(media) : Object.keys(fields).filter(field => fields[field] === 'text');
                return (
                    <details key={section.id} className="sve-layout-section" onToggle={event => {
                        const open = event.currentTarget.open;
                        setExpanded(previous => ({ ...previous, [section.id]: open }));
                    }}>
                        <summary>{names[section.type]} {index + 1}{section.title ? ' · ' + section.title : ''}</summary>
                        {expanded[section.id] && <div className="sve-layout-fields">
                            {section.type !== 'image' && <label>Heading<input maxLength={180} value={section.title} onChange={event => patch({ title: event.target.value })} /></label>}
                            {section.type !== 'card-group' && <label>Caption<textarea aria-label="Caption" maxLength={1000} value={section.caption} onChange={event => patch({ caption: event.target.value })} /></label>}
                            {options.length > 0 && <label>{section.type === 'image' ? 'Published image' : 'Published heading'}
                                <select value={section.field ?? ''} onChange={event => patch({ field: event.target.value || null, media: media[event.target.value] ?? null })}>
                                    {section.type !== 'image' && <option value="">Use the heading above</option>}
                                    {options.map(option => <option key={option}>{option}</option>)}
                                </select>
                            </label>}
                            <label>Spacing<select aria-label="Spacing" value={section.spacing} onChange={event => patch({ spacing: event.target.value as Section['spacing'] })}>
                                <option value="compact">Compact</option><option value="normal">Normal</option><option value="roomy">Roomy</option>
                            </select></label>
                            <div className="sve-layout-actions">
                                <button type="button" disabled={index === 0} onClick={() => onChange(moveSection(tree, index, -1))}>Move up</button>
                                <button type="button" disabled={index === tree.length - 1} onClick={() => onChange(moveSection(tree, index, 1))}>Move down</button>
                                <button type="button" onClick={() => onChange(tree.filter(node => node.id !== section.id))}>Remove</button>
                            </div>
                            {section.type === 'card-group' && <Sections cards tree={section.children} fields={fields} media={media} onChange={children => patch({ children })} />}
                        </div>}
                    </details>
                );
            })}
        </div>
    );
}
