import { Button } from '@imajiner/admin-sdk/ui';
import { Choice, Option } from './Choice';
import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import { Focus, Numeric } from './ImportedStyles';
import { useMeasured } from './measured';
import { resolved, type Change, type Inline, type Paint, type PaintScope, type Section, type Size } from './model';
import { FromLibrary } from './FromLibrary';
import { LinkField } from './LinkField';
import { asLink, asText, places } from './linkEdit';
import { choices, pictureOf } from './pictures';
import { cssValue, sides } from './paint';
import { setEverywhere } from './reach';
import { clearPaint, describeImage, fillsPlace, full, keeps, setFontSize, hasToken, overruled, paintAt, palette, perDevice, projectStyle, setImage, setPaint, setSource, setToken, settable, tokenAt, tokenNames, tokens, words, type Token } from './styleEdit';
import { listed, t } from '../lib/i18n.ts';
import { deviceNames, sideNames } from './names';

export type Row = '' | 'link' | 'image' | 'alt' | 'color' | 'background-color' | 'spacing' | 'corners' | 'crop' | 'why';
type Props = {
    node: Section;
    tree: Section[];
    inline: Inline;
    width: number;
    scope: PaintScope;
    /** The device on the canvas. The scope is that one, or all screens. */
    device: PaintScope;
    size: Size;
    open: Row;
    setOpen(row: Row): void;
    patch(id: string, data: Change, step?: string): void;
};

const weights: [number, string][] = [[300, t('Light weight')], [400, t('Normal weight')], [500, t('Medium weight')], [600, t('Semibold')], [700, t('Bold')], [900, t('Extra bold')]];
const aligned = [t('Align left'), t('Align center'), t('Align right')];
const paddings = ['padding', ...sides.map(side => 'padding-' + side)];

/**
 * What people change most, beside the selected layer and for the device on
 * the canvas. It makes the side panel's edits, and reads the same values.
 */
export const CanvasStyle = memo(function CanvasStyle({ node, tree, inline, width, scope, device: on, size, open, setOpen, patch }: Props) {
    const measured = useMeasured(node, width);
    const element = !!node.element;
    const paint = element ? paintAt(node, width, on) : {};
    const local = node.edits?.[scope] ?? {};
    const only = { all: t('All screens'), desktop: t('Desktop only'), tablet: t('Tablet only'), phone: t('Mobile only') };
    const others = element && scope === 'all' ? keeps(node, on) : [];
    const reach = element ? only[scope] : size === 'base' ? only.all : size === 'tablet' ? t('Tablet and phone') : only.phone;
    const apply = (key: string, value?: Paint[string]) => patch(node.id, key === 'font-size' ? setFontSize(node, scope, width, on, measured[key], value && Number(value[1]))
        : setPaint(node, scope, key, value, on), scope + key);
    const toggle = (row: Row) => (event: React.MouseEvent) => {
        setOpen(open === row ? '' : row);
        // From the keyboard, go on in what just opened.
        const bar = event.currentTarget.closest('.sv-style');
        if (!event.detail && open !== row) requestAnimationFrame(() => bar?.querySelector<HTMLElement>('.sv-style-row :is(button,input,select,a):not(:disabled)')?.focus());
    };
    function control(name: string, own: boolean, reset: () => void, children: ReactNode) {
        return <span className="sv-control" data-own={own} title={own ? t(':name is set here · :screens', { name, screens: reach }) : undefined}>
            {children}
            {own && <Button variant="outline" size="sm" type="button" className="sv-reset" aria-label={t('Reset :name', { name: name.toLowerCase() })} title={t('Reset :name', { name: name.toLowerCase() }) + ' · ' + reach} onClick={reset}>↶</Button>}
        </span>;
    }
    const opener = (row: Row, label: ReactNode, name?: string) =>
        <Button variant="outline" size="sm" type="button" data-row={row} aria-expanded={open === row} aria-label={name} title={name} onClick={toggle(row)}>{label}</Button>;

    function stepper(key: 'font-size', name: string, min: number, max: number) {
        const set = paint[key]?.[0] === 'px' ? Number(paint[key][1]) : undefined;
        const from = set ?? measured[key];
        const disabled = !settable(node, scope, key);
        const step = (by: number) => from !== undefined && apply(key, ['px', Math.max(min, Math.min(max, from + by))]);
        return control(name, !!local[key], () => apply(key), <>
            <Button variant="outline" size="sm" type="button" aria-label={t('Smaller text')} disabled={disabled || from === undefined || from <= min} onClick={() => step(-1)}>−</Button>
            <Numeric aria-label={name} min={min} max={max} step={1} disabled={disabled} value={set} shown={measured[key]} set={n => apply(key, ['px', n])}/>
            <Button variant="outline" size="sm" type="button" aria-label={t('Larger text')} disabled={disabled || from === undefined || from >= max} onClick={() => step(1)}>+</Button>
        </>);
    }
    function swatch(key: 'color' | 'background-color', name: string) {
        const hex = paint[key]?.[0] === 'hex' ? full(String(paint[key][1])) : '';
        return control(name, !!local[key], () => apply(key),
            opener(key, <><i className="sv-swatch" data-empty={!hex || hex.slice(6) === '00'} style={hex ? { background: '#' + hex } : undefined}/>{key === 'color' ? t('Text') : t('Fill')}</>, name));
    }
    function colors(key: 'color' | 'background-color') {
        const hex = paint[key]?.[0] === 'hex' ? full(String(paint[key][1])).slice(0, 6) : '';
        const disabled = !settable(node, scope, key);
        const gradient = key === 'background-color' && paint['background-image']?.[0] === 'gradient';
        return <>
            {palette(inline.projectStyles, tree).map(choice => <Button variant="outline" size="sm" key={choice.hex} type="button" className="sv-dot" disabled={disabled} aria-pressed={choice.hex === hex}
                aria-label={t('Use :name', { name: choice.name })} title={choice.name} style={{ background: '#' + choice.hex }} onClick={() => apply(key, ['hex', choice.hex])}/>)}
            <label>{t('Other')}<input type="color" disabled={disabled} value={'#' + (hex || '000000')} onChange={event => apply(key, ['hex', event.target.value.slice(1)])}/></label>
            {gradient && <><span>{t('A gradient covers the fill.')}</span>
                <Button variant="outline" size="sm" type="button" disabled={!settable(node, scope, 'background-image')} onClick={() => apply('background-image', ['choice', 'none'])}>{t('Hide gradient')}</Button></>}
        </>;
    }
    function token(key: Token) {
        const { own, shown } = tokenAt(node, size, key);
        const fixed = key === 'spacing' && size === 'base';
        return control(tokenNames[key], fixed ? own !== 'normal' : !!own, () => patch(node.id, setToken(node, size, key, '')),
            <label>{tokenNames[key]}<Choice aria-label={tokenNames[key]} value={own} onChange={nextValue => patch(node.id, setToken(node, size, key, nextValue))}>
                {!fixed && <Option value="">{size === 'base' ? t('Default') : t('Same · :value', { value: words[own ? tokenAt({ ...node, ...setToken(node, size, key, '') }, size, key).shown : shown] ?? shown })}</Option>}
                {tokens[key].map(value => <Option key={value} value={value}>{words[value]}</Option>)}
            </Choice></label>);
    }

    const picture = node.type === 'image' && resolved(node, inline);
    const own = picture && (scope === 'tablet' || scope === 'phone') ? node.sources?.[scope] : undefined;
    const shown = picture && pictureOf(inline, own?.field ?? picture.field);
    const align = String(paint['text-align']?.[1] ?? '').replace('start', 'left').replace('end', 'right');
    const weight = paint['font-weight']?.[0] === 'number' ? Number(paint['font-weight'][1]) : undefined;
    const radius = paint['border-radius'];
    const cropped = ['object-fit', 'height', 'object-position'].filter(key => local[key]);
    const height = paint.height;
    const fills = fillsPlace(paint);
    const spaced = paddings.filter(key => local[key]);
    return <>
        <div className="sv-style-main">
            {element ? <Choice className="sv-reach" aria-label={t('Changes count for')} title={t('Changes count for')} value={scope === 'all' ? 'all' : 'device'} onChange={nextValue => setEverywhere(nextValue === 'all')}>
                <Option value="device">{only[on]}</Option>
                <Option value="all">{t('All screens')}</Option>
            </Choice> : <span className="sv-reach" title={t('Changes here count for: :screens', { screens: reach })}>{reach}</span>}
            {picture && <>
                {control(t('Image'), !!own, () => patch(node.id, setSource(node, inline, scope as 'tablet' | 'phone')), opener('image', t('Replace')))}
                {shown && opener('alt', t('Alt text'))}
            </>}
            {(node.type === 'cta' || (inline.library && asLink(node, '/'))) && opener('link', t('Link'))}
            {!element && (['scale', 'align', 'columns', 'gap', 'fit'] as const).filter(key => hasToken(node, key)).map(key => <span key={key}>{token(key)}</span>)}
            {!element && <><span className="sv-control" data-own={size === 'base' ? node.spacing !== 'normal' : !!tokenAt(node, size, 'spacing').own}>{opener('spacing', t('Spacing'))}</span>{opener('why', t('Why fewer options?'))}</>}
            {element && <>
                {picture && control(t('Crop'), cropped.length > 0, () => patch(node.id, clearPaint(node, scope, cropped)), opener('crop', t('Crop')))}
                {!picture && !node.children.length && <>
                    {stepper('font-size', t('Text size'), 8, 160)}
                    {control(t('Font weight'), !!local['font-weight'], () => apply('font-weight'),
                        <Choice aria-label={t('Font weight')} value={weight ?? ''} disabled={!settable(node, scope, 'font-weight')}
                            onChange={nextValue => apply('font-weight', nextValue ? ['number', Number(nextValue)] : undefined)}>
                            {weight === undefined && <Option value="">{weights.find(([value]) => value === measured['font-weight'])?.[1] ?? measured['font-weight'] ?? t('Font weight')}</Option>}
                            {weight !== undefined && !weights.some(([value]) => value === weight) && <Option value={weight}>{weight}</Option>}
                            {weights.map(([value, label]) => <Option key={value} value={value}>{label}</Option>)}
                        </Choice>)}
                </>}
                {!picture && <>
                    {swatch('color', t('Text color'))}
                    {swatch('background-color', t('Fill color'))}
                    {control(t('Alignment'), !!local['text-align'], () => apply('text-align'), <span role="group" aria-label={t('Alignment')}>{['left', 'center', 'right'].map((side, index) =>
                        <Button variant="outline" size="sm" key={side} type="button" aria-label={aligned[index]} title={aligned[index]} aria-pressed={align === side} disabled={!settable(node, scope, 'text-align')}
                            onClick={() => apply('text-align', ['choice', side])}>
                            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" stroke="currentColor" strokeWidth="1.6"><path d={'M2 3h12 M' + [2, 5, 8][index] + ' 8h6 M2 13h12'}/></svg>
                        </Button>)}</span>)}
                </>}
                {control(t('Spacing'), spaced.length > 0, () => patch(node.id, clearPaint(node, scope, spaced)), opener('spacing', t('Spacing')))}
                {control(t('Corners'), !!local['border-radius'], () => apply('border-radius'), opener('corners', t('Corners')))}
                {!!inline.projectStyles?.length && <Choice aria-label={t('Apply a project style')} value="" onChange={nextValue => {
                    const change = projectStyle(node, scope, inline.projectStyles![Number(nextValue)].paint, on);
                    if (change) patch(node.id, change);
                }}>
                    <Option value="" disabled>{t('Style…')}</Option>
                    {inline.projectStyles.map((style, index) => <Option key={style.label} value={index} disabled={!projectStyle(node, scope, style.paint)}>{style.label}</Option>)}
                </Choice>}
            </>}
        </div>
        {element && overruled(local, measured) && <p className="sv-overruled" role="status">{t('This part’s page layout sets some of these values itself, so not all of your changes show.')}</p>}
        {others.length > 0 && <p className="sv-overruled" role="status">{others.length > 1 ? t(':devices keep some values of their own. Show them in the top bar to change those.', { devices: listed(others.map(other => deviceNames[other])) })
            : t(':device keeps some values of its own. Show it in the top bar to change those.', { device: deviceNames[others[0]] })}</p>}
        {open && <div className="sv-style-row">
            {(open === 'color' || open === 'background-color') && colors(open)}
            {open === 'spacing' && (element ? <>
                {sides.map(side => {
                    const value = paint['padding-' + side];
                    return <label key={side}>{sideNames[side as keyof typeof sideNames]}<Numeric aria-label={t('Space inside, :side', { side: sideNames[side as keyof typeof sideNames].toLowerCase() })} min={0} max={320} step={1} disabled={!settable(node, scope, 'padding-' + side)}
                        value={value?.[0] === 'px' && typeof value[1] === 'number' ? value[1] : undefined} shown={measured['padding-' + side]} set={n => apply('padding-' + side, ['px', n])}/></label>;
                })}
                <span>{t('px inside. Or drag the handles on the layer.')}</span>
            </> : <>{token('spacing')}<span>{t('Or drag the handles on the section.')}</span></>)}
            {open === 'crop' && <>
                <label>{t('Image fit')}<Choice aria-label={t('Image fit')} value={String(paint['object-fit']?.[1] ?? '')} disabled={!settable(node, scope, 'object-fit')}
                    onChange={nextValue => apply('object-fit', nextValue ? ['choice', nextValue] : undefined)}>
                    <Option value="">{t('Default')}</Option>
                    {['cover', 'contain', 'fill'].map(value => <Option key={value} value={value}>{words[value]}</Option>)}
                </Choice></label>
                <label>{t('Height')}<Numeric aria-label={t('Image height')} min={0} max={1920} step={1} disabled={!settable(node, scope, 'height') || fills}
                    value={height?.[0] === 'px' ? Number(height[1]) : undefined} shown={measured.height} set={n => apply('height', ['px', n])}/>px</label>
                <span>{t('Focus')}</span><Focus value={paint['object-position']} disabled={!settable(node, scope, 'object-position')} set={value => apply('object-position', value)}/>
                <p>{fills ? t('This image fills its place, so its height follows from what holds it. Set the height there. Focus is the part that stays in view.') : paint['object-fit']?.[1] === 'cover' ? t('Set the height here and the width with the handle on the image. Focus is the part that stays in view.') : t('To crop, choose Fill the frame, then set a height and a width. Focus is the part that stays in view.')}</p>
            </>}
            {open === 'corners' && <label>{t('Rounding')}<Numeric aria-label={t('Corner rounding')} min={0} max={320} step={1} disabled={!settable(node, scope, 'border-radius')}
                value={radius?.[0] === 'px' && radius.length === 2 ? Number(radius[1]) : undefined} shown={measured['border-radius']} set={n => apply('border-radius', ['px', n])}/>
                {radius && (radius[0] !== 'px' || radius.length > 2) ? cssValue(radius)?.replaceAll('cqw', 'vw') : 'px'}</label>}
            {open === 'link' && (node.type === 'cta' || asLink(node, '/')) && <>
                <span className="sv-reach">{t('On all screens')}</span>
                <LinkField key={node.id} href={node.href ?? ''} optional={element} places={element ? places(tree) : []}
                    apply={href => patch(node.id, latest => latest.type === 'cta' ? { href } : href ? asLink(latest, href) : undefined)}/>
                {asText(node) && <Button variant="outline" size="sm" type="button" onClick={() => patch(node.id, asText)}>{t('Turn into plain text')}</Button>}
            </>}
            {open === 'why' && <p>{t('This is a built-in section. It comes with ready-made choices, so it always fits the site’s design. Color, weight, free spacing and corners can be set on elements of an imported page.')}</p>}
            {open === 'image' && picture && <Pictures key={node.id} {...{ node, inline, scope, patch, setOpen }}/>}
            {open === 'alt' && shown && <Alt key={[picture.field, picture.alt, shown.id, shown.alt].join('|')} value={picture.alt ?? shown.alt} decorative={!!picture.decorative}
                set={values => patch(node.id, describeImage(node, values))}/>}
        </div>}
    </>;
});

function Pictures({ node, inline, scope, patch, setOpen }: Pick<Props, 'node' | 'inline' | 'scope' | 'patch' | 'setOpen'>) {
    const device = (scope === 'tablet' || scope === 'phone') && perDevice(node, inline) ? scope : undefined;
    const base = resolved(node, inline).field;
    const current = (device && node.sources?.[device]?.field) ?? base;
    // The library takes a moment to answer. Work from the layer as it is by then, and leave another one alone.
    const use = (field: string) => patch(node.id, latest => device
        ? setSource(latest, inline, device, field === resolved(latest, inline).field ? undefined : field) : setImage(latest, inline, field));
    const here = useRef(false);
    useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
    return <>
        <div className="sv-pictures">
            {choices(inline).map(([field, image]) => <Button variant="outline" size="sm" key={field} type="button" aria-pressed={field === current} title={image.alt || image.name || field}
                onClick={() => use(field)}><img loading="lazy" src={image.url} alt=""/><span>{image.name || field}</span></Button>)}
        </div>
        <p>{device ? t('For :device only. Pick the desktop’s image to use the same one.', { device: deviceNames[device].toLowerCase() }) : perDevice(node, inline) ? t('For every screen without an image of its own.') : t('For every screen.')}{' '}
            {inline.mediaLibrary ? t('Above are the images already on this page.') : inline.entry
                ? <>{t('These are the images published on this page. To use another, add it to the page in the CMS, publish, and reload.')} <a href={inline.entry.review} target="_blank" rel="noreferrer">{t('Open the page in the CMS')} ↗</a></>
                : t('These are the images published on this page. Others are added to the page in the CMS.')}</p>
        <FromLibrary inline={inline} label={t('Another image from the media library')} pick={(field, image) => {
            use(field);
            // A picture nobody has described yet: ask while it is in view.
            if (device || image.alt || !here.current) return;
            setOpen('alt');
            return () => document.querySelector<HTMLElement>('.sv-style .sv-alt input')?.focus();
        }}/>
    </>;
}

function Alt({ value, decorative, set }: { value: string; decorative: boolean; set(values: Pick<Section, 'alt' | 'decorative'>): void }) {
    const [text, setText] = useState(value);
    const commit = () => { if (text.trim() !== value) set({ alt: text.trim() || undefined }); };
    return <>
        <span className="sv-reach">{t('On all screens')}</span>
        {!decorative && <label className="sv-alt">{t('What the image shows')}<input maxLength={300} value={text} onChange={event => setText(event.target.value)} onBlur={commit}
            onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) commit(); }}/></label>}
        <label><input type="checkbox" checked={decorative} onChange={event => set({ decorative: event.target.checked })}/>{t('Decoration only, skip for screen readers')}</label>
    </>;
}
