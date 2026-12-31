import { Button } from '@imajiner/admin-sdk/ui';
import { Choice, Option } from './Choice';
import { Bindings } from './Bindings';
import { useState } from 'react';
import { ImportedStyles } from './ImportedStyles';
import { Text, Styles } from './Inline';
import { FromLibrary } from './FromLibrary';
import { LinkField } from './LinkField';
import { choices, libraryId, pictureOf } from './pictures';
import { describeImage, perDevice, setImage, setSource } from './styleEdit';
import { addNames, names } from './names';
import { descendants, duplicate, withChildren, type Change, type Inline, type Size, moveSection, type Section, type SectionType } from './model';
import { t } from '../lib/i18n.ts';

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
                    <Button variant="outline" size="sm" key={type} type="button" disabled={full || (type === 'image' && Object.keys(media).length === 0)} onClick={() => add(type)}>{addNames[type]}</Button>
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
                    {section.fonts && <Button variant="outline" size="sm" type="button" onClick={() => patch({ fonts: undefined })}>{t('Remove site fonts')} ({section.fonts.split(',').join(', ')})</Button>}
                    {section.emblem && <Button variant="outline" size="sm" type="button" onClick={() => patch({ emblem: undefined, quiet: undefined })}>{t('Remove logo or icon')}</Button>}
                    {section.flow && section.flow !== 'rail' && <Button variant="outline" size="sm" type="button" onClick={() => patch({ flow: undefined })}>{t('Remove the imported layout of this section')}</Button>}
                    {section.cover && <Button variant="outline" size="sm" type="button" onClick={() => patch({ cover: undefined })}>{t('Put the cover image between the other parts')}</Button>}
                    {inline?.bindings && <Bindings node={section} inline={inline} patch={patch}/>}
                    {section.type === 'cta' && <>
                        <label>{section.element ? t('Link text') : t('Button label')}{section.bindings?.label && ' ' + t('if the CMS has none')}<input maxLength={section.element ? 180 : 60} required value={section.label} onChange={e => patch({ label: e.target.value })}/></label>
                        <LinkField key={section.id} href={section.href ?? ''} optional={!!section.element} apply={href => patch({ href })}/>
                    </>}
                    {inline && (usesTitle || section.type !== 'image' && section.field) && (
                        usesTitle && inline.entry
                            ? <Text key={inline.entry.version} label={t('Title of the draft in the CMS') + ' · ' + inline.locale} limit={180} value={inline.entry.title} apply={saveTitle} cms />
                            : <p>{t('This text comes from the page’s “:field” field. Change it in the CMS.', { field: usesTitle ? 'title' : section.field! })}</p>
                    )}
                    {!inline && section.type !== 'image' && <label>{t('Heading')}<input maxLength={180} value={section.title} onChange={event => patch({ title: event.target.value })} /></label>}
                    {!inline && section.type !== 'card-group' && <label>{t('Caption')}<textarea aria-label={t('Caption')} maxLength={1000} value={section.caption} onChange={event => patch({ caption: event.target.value })} /></label>}
                    {inline && section.type === 'image' && <fieldset>
                        <legend>{t('Image')} · {inline.locale}</legend>
                        <div className="sve-layout-picker">
                            {choices(inline).map(([field, choice]) => (
                                <Button variant="outline" size="sm" key={field} type="button" aria-pressed={field === source && choice.id === pin}
                                    onClick={() => {
                                        const change = setImage(section, inline, field);
                                        if (change) patch(change);
                                    }}>
                                    <img loading="lazy" src={choice.url} alt={choice.alt} />
                                    <strong>{choice.name || field}</strong>
                                    <span>{choice.width && choice.height ? choice.width + ' × ' + choice.height : t('Dimensions unavailable')}</span>
                                </Button>
                            ))}
                        </div>
                        <FromLibrary inline={inline} label={t('From the media library')} pick={field => inspect?.patch(section.id, latest => setImage(latest, inline, field))}/>
                        {perDevice(section, inline) && <>
                            <p>{t('Every screen shows the desktop’s image. Choose another one for a tablet or a phone here.')}</p>
                            {(['tablet', 'phone'] as const).map(device => {
                                const current = section.sources?.[device];
                                const stale = current && pictureOf(inline, current.field)?.id !== current.id;
                                return <label key={device}>{device === 'tablet' ? t('Image on a tablet') : t('Image on a phone')}
                                    <Choice value={stale ? '!' : current?.field ?? ''} onChange={nextValue => patch(setSource(section, inline, device, nextValue))}>
                                        <Option value="">{t('Use desktop')}</Option>
                                        {stale && <Option disabled value="!">{t('Choose a replacement')}</Option>}
                                        {choices(inline).map(([field, choice]) => <Option key={field} value={field}>{choice.name || field}</Option>)}
                                    </Choice>
                                </label>;
                            })}
                        </>}
                        {mapped && <Button variant="outline" size="sm" type="button" onClick={() => {
                            const bindings = { ...section.bindings };
                            delete bindings.image;
                            patch({ bindings: Object.keys(bindings).length ? bindings : undefined });
                        }}>{t('Restore the original image')} · {section.field}</Button>}
                        {image?.id === pin ? null : image === undefined && libraryId(source) ? <p role="status">{t('Loading the image…')}</p>
                            : <p role="alert">{image === null ? t('This image is no longer in the media library. Choose another before saving.') : t('Choose an available image before saving.')}</p>}
                    </fieldset>}
                    {!inline?.bindings && !section.element && (options.length > 0 || section.field) && (!inline || section.type !== 'image') && <label>{section.type === 'image' ? t('Published image') : t('Heading comes from')}
                        <Choice value={section.field ?? ''} onChange={nextValue => patch({ field: nextValue || null, media: media[nextValue] ?? null, alt: undefined, decorative: undefined })}>
                            {section.type !== 'image' && <Option value="">{t('Typed on the page')}</Option>}
                            {section.field && !options.includes(section.field) && <Option disabled value={section.field}>{libraryId(section.field) ? t('Media library image') : section.field + ' · unavailable'}</Option>}
                            {options.map(option => <Option key={option} value={option}>{section.type === 'image' ? option : t('CMS field') + ' · ' + option}</Option>)}
                        </Choice>
                    </label>}
                    {inline && image && section.type === 'image' && <>
                        <label><input type="checkbox" checked={!!description.decorative} onChange={event => describe({ decorative: event.target.checked })} />{' '}{t('Decorative image')}</label>
                        {!description.decorative && <Text key={source} label={t('Alt text')} limit={300} value={description.alt ?? image.alt} apply={alt => describe({ alt: alt.trim() || undefined })} />}
                    </>}
                    {section.element && inline ? <ImportedStyles styles={inline.projectStyles} key={section.id + inspect?.size} widths={inline.widths} width={inspect?.width} node={section} patch={patch}/> : inline ? <Styles current={inspect?.size} node={section} widths={inline.widths} patch={patch} /> : <label>{t('Spacing')}<Choice aria-label={t('Spacing')} value={section.spacing} onChange={nextValue => patch({ spacing: nextValue as Section['spacing'] })}>
                        <Option value="compact">{t('Compact')}</Option><Option value="normal">{t('Normal')}</Option><Option value="roomy">{t('Roomy')}</Option>
                    </Choice></label>}
                    <div className="sve-layout-actions">
                        <Button variant="outline" size="sm" type="button" disabled={index === 0} onClick={() => onChange(moveSection(tree, index, -1))}>{t('Move up')}</Button>
                        <Button variant="outline" size="sm" type="button" disabled={index === tree.length - 1} onClick={() => onChange(moveSection(tree, index, 1))}>{t('Move down')}</Button>
                        {inline && <>
                            <Button variant="outline" size="sm" type="button" disabled={full || room < descendants([section]).length} onClick={() => {
                                const copy = duplicate(section);
                                inspect?.select(copy.id);
                                onChange([...tree.slice(0, index + 1), copy, ...tree.slice(index + 1)]);
                            }}>{t('Duplicate')}</Button>
                            <Button variant="outline" size="sm" type="button" onClick={() => patch({ hidden: !section.hidden })}>{section.hidden ? t('Show') : t('Hide')}</Button>
                        </>}
                        <Button variant="outline" size="sm" type="button" onClick={() => inspect ? inspect.remove(section.id) : onChange(tree.filter(node => node.id !== section.id))}>{t('Remove')}</Button>
                    </div>
                    {section.type === 'card-group' && !section.bindings?.cards && <Sections cards inspect={inspect} inline={inline} saveTitle={saveTitle} remaining={room} tree={section.children} fields={fields} media={media} onChange={children => patch({ children })} />}
                </div>;
                if (inspect) return <div key={section.id}>{controls}</div>;
                return (
                    <details key={section.id} className="sve-layout-section" onToggle={event => {
                        const open = event.currentTarget.open;
                        setExpanded(previous => ({ ...previous, [section.id]: open }));
                    }}>
                        <summary>{section.hidden && t('Hidden') + ' · '}{names[section.type]} {index + 1}{section.field ? ' · ' + section.field : section.title ? ' · ' + section.title.slice(0, 54) + (section.title.length > 54 ? '…' : '') : ''}</summary>
                        {expanded[section.id] && controls}
                    </details>
                );
            })}
        </div>
    );
}
