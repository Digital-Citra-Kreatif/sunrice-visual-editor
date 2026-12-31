import { Button } from '@imajiner/admin-sdk/ui';
import { Choice, Option } from './Choice';
import { PanelDialog } from './PanelDialog';
import { useEffect, useRef, useState } from 'react';
import { Cards, Element, edition, presentation } from './Canvas';
import { pictureOf } from './pictures';
import { resolved, presets, preset, upgrade, type Inline, type Section } from './model';
import { t } from '../lib/i18n.ts';
import { words } from './styleEdit';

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
                ? <img src={image.url} alt={item.decorative ? '' : item.alt ?? image.alt} /> : <p>{t('Image changed. Reload before importing.')}</p>}</figure>;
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
    const [visible, show] = useState(false);
    const [version, setVersion] = useState<1 | 2>(2);
    return <>
        <Button variant="secondary" aria-haspopup="dialog" className="sv-library-open" onClick={() => show(true)}>{t('＋ Sections')}</Button>
        <PanelDialog open={visible} close={() => show(false)} className="sv-library" title={t('Section library')}>
            <div className="sv-row"><h2>{t('Section library')}</h2><Button variant="outline" size="sm" onClick={() => show(false)}>{t('Close')}</Button></div>
            <div className="sv-row">{t('Adds a copy of its own under the selected section.')}
                <Choice aria-label={t('Look of this block')} value={version} onChange={nextValue => setVersion(nextValue === '1' ? 1 : 2)}>
                    <Option value="2">{t('Version 2')}</Option><Option value="1">{t('Version 1')}</Option>
                </Choice>
            </div>
            <div className="sv-catalog">{(Object.keys(presets) as (keyof typeof presets)[]).map(type => {
                const node = preset(type, version);
                const full = room < 1 + node.children.length;
                return <div key={type}>
                    <Sample node={node} inline={inline}/>
                    <div className="sv-row"><strong>{presets[type][0]}</strong>
                        <Button size="sm" aria-label={t('Insert :name', { name: presets[type][0] })} disabled={full}
                            onClick={() => { show(false); insert(preset(type, version)); }}>{full ? t('Limit reached') : t('Insert')}</Button>
                    </div>
                </div>;
            })}</div>
        </PanelDialog>
    </>;
}

export function Upgrade({ node, inline, apply }: { node: Section; inline: Inline; apply(next: Section): void }) {
    const [visible, show] = useState(false);
    const [choice, choose] = useState('');
    const definition = presets[node.type as keyof typeof presets];
    if (!definition) return null;
    const conflict = node.spacing === 'compact';
    const next = upgrade(node, choice !== 'replace');
    return <>
        <p>{t('Version :number · This copy keeps it until you upgrade it', { number: node.version! })}</p>
        {node.version === 1 && <>
            <Button variant="outline" size="sm" aria-haspopup="dialog" onClick={() => { choose(''); show(true); }}>{t('Preview upgrade')}</Button>
            <PanelDialog open={visible} close={() => show(false)} className="sv-library" title={t('Preview upgrade')}>
                <h2>{definition[0]} · {t('Upgrade this copy')}</h2>
                <p>{definition[3]} {t('Its spacing on a desktop goes from normal to roomy. Texts, content from the CMS and settings for tablet and phone stay as they are.')}</p>
                {node.hidden && <p>{t('This section will remain hidden.')}</p>}
                {conflict && <label>{t('Other settings decide the spacing')}{' '}<Choice value={choice} onChange={choose}>
                    <Option value="">{t('Choose spacing')}</Option><Option value="keep">{t('Keep compact')}</Option><Option value="replace">{t('Use roomy')}</Option>
                </Choice></label>}
                <div className="sv-catalog">{[node,next].map(item => <div key={item.version}>
                    <strong>{item.version === 1 ? t('Before') : t('After')} · {t('Version :number', { number: item.version! })} · {words[item.spacing]}</strong>
                    <Sample node={item} inline={inline}/>
                </div>)}</div>
                <div className="sv-row">
                    <Button variant="outline" size="sm" onClick={() => show(false)}>{t('Cancel')}</Button>
                    <Button size="sm" disabled={conflict && !choice} onClick={() => { show(false); apply(next); }}>{t('Apply version 2')}</Button>
                </div>
            </PanelDialog>
        </>}
    </>;
}
