import { Button } from '@imajiner/admin-sdk/ui';
import { Choice, Option } from './Choice';
import { useState, type ReactNode } from 'react';
import { cssValue, deviceAt, expandSpacing, sides } from './paint';
import { full as sixDigits, limit, paintAt, projectStyle, setFontSize, setPaint, settable, words } from './styleEdit';
import { setEverywhere, useEverywhere } from './reach';
import { useMeasured } from './measured';
import type { Inline, Paint, PaintScope, Section } from './model';
import { t } from '../lib/i18n.ts';
import { deviceNames, onlyNames } from './names';

type Props = { styles?: Inline['projectStyles']; widths: Inline['widths']; width?: number; node: Section; patch(data: Partial<Section>): void };

export function Numeric({ value, set, shown, ...props }: { value?: number; shown?: number; step: number; set(n: number): void; min: number; max: number; 'aria-label': string; disabled: boolean }) {
    const [partial, setPartial] = useState<string>();
    return <input type="number" {...props} value={partial ?? value ?? ''} placeholder={shown === undefined ? '—' : String(shown)}
        onBlur={() => setPartial(undefined)} onChange={({ target }) => {
            if (!target.value || !target.validity.valid) return setPartial(target.value);
            setPartial(undefined);
            set(target.valueAsNumber);
        }}/>;
}

const focused = [[t('Top left'), t('Top'), t('Top right')], [t('Left'), t('Middle'), t('Right')], [t('Bottom left'), t('Bottom'), t('Bottom right')]];
/** What the choices of a stylesheet do. */
const choices: Record<string, string> = {
    fill: words.fill, contain: words.contain, cover: words.cover,
    left: words.start, center: words.center, right: words.end, start: t('Start of the line'), end: t('End of the line'), justify: t('Both sides'),
    block: t('A line of its own'), 'inline-block': t('In the line'), flex: t('A flexible row'), 'inline-flex': t('A flexible row in the line'), grid: t('A grid'), 'inline-grid': t('A grid in the line'),
    row: t('Side by side'), column: t('Below each other'), 'row-reverse': t('Side by side, last one first'), 'column-reverse': t('Below each other, last one first'),
};
const spaces = {
    padding: { top: t('Space inside, top'), right: t('Space inside, right'), bottom: t('Space inside, bottom'), left: t('Space inside, left') },
    margin: { top: t('Space outside, top'), right: t('Space outside, right'), bottom: t('Space outside, bottom'), left: t('Space outside, left') },
};
const measures = { width: t('Width'), height: t('Height'), 'min-width': t('Smallest width'), 'max-width': t('Largest width'), 'min-height': t('Smallest height'), 'max-height': t('Largest height') };
/** The part of an image that stays in view when its frame cuts some off: one of nine places. Without a value, the middle. */
export function Focus({ value, disabled, set }: { value?: Paint[string]; disabled: boolean; set(value: Paint[string]): void }) {
    const [x, y] = value?.[0] === 'focus' ? value.slice(1) : [50, 50];
    return <span className="sv-focus" role="group" aria-label={t('Focus')}>{focused.flatMap((row, j) => row.map((place, i) =>
        <Button variant="outline" size="sm" key={place} type="button" disabled={disabled} aria-pressed={x === i * 50 && y === j * 50}
            aria-label={t('Focus: :place', { place: place.toLowerCase() })} title={place} onClick={() => set(['focus', i * 50, j * 50])}/>))}</span>;
}

export function ImportedStyles({ node, patch, width = 1024, widths, styles = [] }: Props) {
    const [choiceIndex, choose] = useState('');
    const chosen = choiceIndex ? styles[Number(choiceIndex)] : undefined;
    const device = deviceAt(width, widths);
    const all = useEverywhere();
    const scope: PaintScope = all ? 'all' : device;
    const ranges = { phone: '≤ '+widths.phone, tablet: (widths.phone!+1)+'–'+widths.tablet, desktop: '≥ '+(widths.tablet!+1), all: '' };
    const paint = paintAt(node, width, scope);
    const measured = useMeasured(node, width);
    const local = node.edits?.[scope] ?? {};
    const global = node.edits?.all ?? {};
    const full = Object.keys(local).length >= limit;
    const set = (key?: string, value?: Paint[string]) => patch(key === 'font-size' ? setFontSize(node, scope, width, device, measured[key], value && Number(value[1]))
        : setPaint(node, scope, key, value, device));
    const row = (key: string, name: string, control: ReactNode, detail?: string) => {
        const source = local[key] ? t('Changed here') : global[key] ? t('Changed for all screens') : paint[key] ? t('From the import')
            : /^(color|font-|text-|line-height|letter-spacing)/.test(key) ? t('Follows the page') : t('Not set');
        const masked = all && expandSpacing(node.edits?.[device] ?? {})[key];
        return <div className="sv-property" key={key} data-edited={!!local[key]}>
            <div>{name}<small>{masked ? t('The value for :device counts here', { device: deviceNames[device].toLowerCase() }) : source}</small>{detail && <small>{detail}</small>}</div>
            {control}
            {local[key] && <Button variant="outline" size="sm" type="button" aria-label={t('Reset :name', { name: name.toLowerCase() })} title={t('Reset :name', { name: name.toLowerCase() })} onClick={() => set(key)}>↶</Button>}
        </div>;
    };
    const disabled = (key: string) => !settable(node, scope, key);
    function color(key: string, name: string) {
        const hex = String(paint[key]?.[1] ?? '000000');
        const rgb = sixDigits(hex).slice(0,6);
        return row(key, name, <input type="color" data-empty={!paint[key] || hex.endsWith('00') && hex.length === 8} aria-label={name} disabled={disabled(key)} value={'#'+rgb}
            onChange={e => set(key, ['hex', e.target.value.slice(1)])}/>, paint[key] ? '#'+hex : undefined);
    }
    function number(key: string, name: string, min = 0, max = 320, kind = 'px') {
        const token = paint[key];
        const raw = token && (token[0] !== kind || token.length > 2 || token[1] === 'auto') ? cssValue(token)?.replaceAll('cqw','vw') : undefined;
        return row(key, name+(kind === 'px' ? ' · px' : ''), <Numeric aria-label={name+(kind === 'px' ? ' · px' : '')}
            min={min} max={max} step={key === 'letter-spacing' ? 0.01 : 1} disabled={disabled(key)} value={!raw && token?.[0] === kind && typeof token[1] === 'number' ? token[1] : undefined}
            shown={measured[key]} set={n => set(key, [kind,n])} key={scope+key}/>, raw);
    }
    function percent(key: string, name: string) {
        const value = paint[key];
        return row(key, name+' · %', <Numeric aria-label={name+' · %'} min={10} max={100} step={1}
            disabled={disabled(key)} value={value?.[0] === '%' ? Number(value[1]) : undefined}
            set={n => set(key, ['%',n])} key={scope+key}/>, value && value[0] !== '%' ? cssValue(value) : undefined);
    }
    function choice(key: string, name: string, options: string[]) {
        return row(key, name, <Choice aria-label={name} value={paint[key]?.[1] ?? ''} disabled={disabled(key)}
            onChange={nextValue => set(key, ['choice', nextValue])}>
            <Option value="" disabled>{t('Default')}</Option>
            {options.map(value => <Option key={value} value={value}>{choices[value]}</Option>)}
        </Choice>);
    }
    const styled = chosen && projectStyle(node, scope, chosen.paint, device);
    const text = !['img','figure'].includes(node.element ?? '');
    return <fieldset className="sv-import-styles">
        <legend>{t('Styles')} · {deviceNames[scope]}</legend>
        <label>{t('Change it on')}<Choice value={scope} onChange={nextValue => setEverywhere(nextValue === 'all')}>
            <Option value={device}>{onlyNames[device]} · {ranges[device]} px</Option>
            <Option value="all">{t('All screens')}</Option>
        </Choice></label>
        <p>{all ? t('A value another device has of its own still wins there.') : t('Pick another device in the top bar to change it there.')}</p>
        {styles.length > 0 && <>
            <label>{t('Project style')}<Choice value={choiceIndex} onChange={choose}>
                <Option value="">{t('Choose a style…')}</Option>
                {styles.map(({label, version}, i) => <Option key={label} value={i}>{label} · v{version}</Option>)}
            </Choice></label>
            {chosen && <>
                <details><summary>{t('For developers')}</summary><p>{Object.entries(chosen.paint).map(([name, token]) => name + ' ' + cssValue(token)?.replaceAll('cqw','vw')).join(' · ')}</p></details>
                <Button variant="outline" size="sm" type="button" disabled={!styled}
                    onClick={() => styled && patch(styled)}>{t('Apply')} · {deviceNames[scope]}</Button>
                {!styled && <p role="alert">{t('This layer has too many changes. Reset some first.')}</p>}
            </>}
        </>}
        {node.edits && <p>{t('Changed for: :screens.', { screens: (['phone', 'tablet', 'desktop', 'all'] as const).filter(key => node.edits?.[key]).map(key => deviceNames[key]).join(', ') })}</p>}
        {Object.keys(local).length > 0 && <Button variant="outline" size="sm" type="button" onClick={() => set()}>{t('Reset these changes')} · {deviceNames[scope]}</Button>}
        {node.edits && <Button variant="outline" size="sm" type="button" onClick={() => patch({ edits: undefined })} title={t('Takes back every change to this layer, on all screens')}>{t('Restore imported styles')}</Button>}
        {full && <p role="alert">{t('32 changes reached. Reset one to make another.')}</p>}
        {text && color('color',t('Text color'))}
        {color('background-color',t('Background'))}
        {paint['background-image']?.[0] === 'gradient' && <p>{t('The gradient covers the background color.')}</p>}
        {paint['background-image']?.[0] === 'gradient' &&
            row('background-image',t('Gradient'), <Button variant="outline" size="sm" type="button" disabled={disabled('background-image')}
                onClick={() => set('background-image', ['choice','none'])}>{t('Hide')}</Button>)}
        {local['background-image']?.[1] === 'none' && row('background-image',t('Gradient'), <span>{t('Hidden')}</span>)}
        {node.type === 'image' && choice('object-fit',t('Image fit'),['fill','contain','cover'])}
        {node.type === 'image' && row('object-position',t('Focus'), <Focus value={paint['object-position']} disabled={disabled('object-position')} set={value => set('object-position', value)}/>)}
        {text && <>
            {number('font-size',t('Font size'),8,160)}
            {number('font-weight',t('Font weight'),100,999,'number')}
            {number('line-height',t('Line height'),8,240)}
            {number('letter-spacing',t('Letter spacing'),-4,16)}
            {choice('text-align',t('Align'),['left','center','right','start','end','justify'])}
        </>}
        <details><summary>{t('Spacing')}{Object.keys(local).some(k => /margin|padding|gap/.test(k)) && ' · ' + t('changed')}</summary>
            {(['padding','margin'] as const).flatMap(name => sides.map(side => number(name+'-'+side, spaces[name][side as keyof typeof spaces.padding])))}
            {number('row-gap',t('Row gap'))}
            {number('column-gap',t('Column gap'))}
        </details>
        <details><summary>{t('Size and layout')}{Object.keys(local).some(k => /^(min-|max-|width|height|border-radius|display|flex-|grid-)/.test(k)) && ' · ' + t('changed')}</summary>
            {percent('width',t('Width of its place'))}
            {percent('max-width',t('Largest width of its place'))}
            {Object.entries(measures).map(([key, name]) => number(key,name,0,1920))}
            {number('border-radius',t('Corner radius'))}
            {choice('display',t('Arrangement'),['block','inline-block','flex','inline-flex','grid','inline-grid'])}
            {choice('flex-direction',t('Direction'),['row','column','row-reverse','column-reverse'])}
            {number('grid-template-columns',t('Columns'),1,6,'columns')}
        </details>
    </fieldset>;
}
