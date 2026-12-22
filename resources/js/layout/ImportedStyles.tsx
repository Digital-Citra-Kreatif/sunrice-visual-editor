import { useState, type ReactNode } from 'react';
import { activePaint, cssValue, deviceAt, editPaint, expandSpacing, sides } from './paint';
import type { Inline, Paint, PaintScope, Section } from './model';

type Props = { styles?: Inline['projectStyles']; widths: Inline['widths']; width?: number; node: Section; patch(data: Partial<Section>): void };

const labels = { phone: 'Phone', tablet: 'Tablet', desktop: 'Desktop', all: 'All widths' };
function Numeric({ value, set, ...props }: { value?: number; step: number; set(n: number): void; min: number; max: number; 'aria-label': string; disabled: boolean }) {
    const [partial, setPartial] = useState<string>();
    return <input type="number" {...props} value={partial ?? value ?? ''} placeholder="—"
        onBlur={() => setPartial(undefined)} onChange={({ target }) => {
            if (!target.value || !target.validity.valid) return setPartial(target.value);
            setPartial(undefined);
            set(target.valueAsNumber);
        }}/>;
}

export function ImportedStyles({ node, patch, width = 1024, widths, styles = [] }: Props) {
    const [choiceIndex, choose] = useState('');
    const chosen = choiceIndex ? styles[Number(choiceIndex)] : undefined;
    const device = deviceAt(width, widths);
    const [all, setAll] = useState(false);
    const scope: PaintScope = all ? 'all' : device;
    const ranges = { phone: '≤ '+widths.phone, tablet: (widths.phone!+1)+'–'+widths.tablet, desktop: '≥ '+(widths.tablet!+1), all: '' };
    const paint = expandSpacing(activePaint(node, width, scope));
    const local = node.edits?.[scope] ?? {};
    const global = node.edits?.all ?? {};
    const full = Object.keys(local).length >= 32;
    const set = (key?: string, value?: Paint[string]) => patch({ edits: editPaint(node, scope, key, value) });
    const row = (key: string, name: string, control: ReactNode, detail?: string) => {
        const source = local[key] ? 'Overridden' : global[key] ? 'From all widths' : paint[key] ? 'Imported'
            : /^(color|font-|text-|line-height|letter-spacing)/.test(key) ? 'Inherited / default' : 'Default';
        const masked = all && node.edits?.[device]?.[key];
        return <div className="sv-property" key={key} data-edited={!!local[key]}>
            <div>{name}<small>{masked ? labels[device]+' wins' : source}</small>{detail && <small>{detail}</small>}</div>
            {control}
            {local[key] && <button type="button" aria-label={'Reset '+name} title={'Reset '+name} onClick={() => set(key)}>↶</button>}
        </div>;
    };
    const disabled = (key: string) => full && !local[key];
    function color(key: string, name: string) {
        const hex = String(paint[key]?.[1] ?? '000000');
        const rgb = hex.length === 3 ? hex.split('').map(c => c+c).join('') : hex.slice(0,6);
        return row(key, name, <input type="color" data-empty={!paint[key] || hex.endsWith('00') && hex.length === 8} aria-label={name} disabled={disabled(key)} value={'#'+rgb}
            onChange={e => set(key, ['hex', e.target.value.slice(1)])}/>, paint[key] ? '#'+hex : undefined);
    }
    function number(key: string, name: string, min = 0, max = 320, kind = 'px') {
        const token = paint[key];
        const raw = token && (token[0] !== kind || token.length > 2 || token[1] === 'auto') ? cssValue(token)?.replaceAll('cqw','vw') : undefined;
        return row(key, name+(kind === 'px' ? ' · px' : ''), <Numeric aria-label={key+(kind === 'px' ? ' · px' : '')}
            min={min} max={max} step={key === 'letter-spacing' ? 0.01 : 1} disabled={disabled(key)} value={!raw && token?.[0] === kind && typeof token[1] === 'number' ? token[1] : undefined}
            set={n => set(key, [kind,n])} key={scope+key}/>, raw);
    }
    function percent(key: string, name: string) {
        const value = paint[key];
        return row(key, name+' · %', <Numeric aria-label={key+' · %'} min={10} max={100} step={1}
            disabled={disabled(key)} value={value?.[0] === '%' ? Number(value[1]) : undefined}
            set={n => set(key, ['%',n])} key={scope+key}/>, value && value[0] !== '%' ? cssValue(value) : undefined);
    }
    function choice(key: string, name: string, options: string[]) {
        return row(key, name, <select aria-label={name} value={paint[key]?.[1] ?? ''} disabled={disabled(key)}
            onChange={e => set(key, ['choice', e.target.value])}>
            <option value="" disabled>Default</option>
            {options.map(value => <option key={value}>{value}</option>)}
        </select>);
    }
    const merged = { ...local };
    for (const [key, value] of Object.entries(chosen?.paint ?? {})) {
        delete merged[key];
        merged[key] = value;
    }
    const text = !['img','figure'].includes(node.element ?? '');
    return <fieldset className="sv-import-styles">
        <legend>Imported styles</legend>
        <label>Edit scope<select value={scope} onChange={e => setAll(e.target.value === 'all')}>
            <option value={device}>{labels[device]} only · {ranges[device]} px</option>
            <option value="all">All widths</option>
        </select></label>
        <p>{all ? 'Device overrides take priority.' : 'Switch preview width to edit another device.'}</p>
        {styles.length > 0 && <>
            <label>Project style<select value={choiceIndex} onChange={e => choose(e.target.value)}>
                <option value="">Choose a style…</option>
                {styles.map(({label, version}, i) => <option key={label} value={i}>{label} · v{version}</option>)}
            </select></label>
            {chosen && <>
                <p>{Object.entries(chosen.paint).map(([name, token]) => name + ' ' + cssValue(token)?.replaceAll('cqw','vw')).join(' · ')}</p>
                <button type="button" disabled={Object.keys(merged).length > 32}
                    onClick={() => patch({ edits: { ...node.edits, [scope]: merged } })}>Apply to {labels[scope]}</button>
                {Object.keys(merged).length > 32 && <p role="alert">Reset some overrides before applying this style.</p>}
            </>}
        </>}
        {node.edits && <p>Edited for {(Object.keys(labels) as PaintScope[]).filter(key => node.edits?.[key]).map(key => labels[key].toLowerCase()).join(', ')}.</p>}
        {Object.keys(local).length > 0 && <button type="button" onClick={() => set()}>Reset {labels[scope].toLowerCase()} edits</button>}
        {node.edits && <button type="button" onClick={() => patch({ edits: undefined })} title="Remove all overrides on this layer at every width">Restore imported styles</button>}
        {full && <p role="alert">32 overrides reached. Reset one to add another.</p>}
        {text && color('color','Text color')}
        {color('background-color','Background')}
        {paint['background-image']?.[0] === 'gradient' && <p>The gradient covers the background color.</p>}
        {paint['background-image']?.[0] === 'gradient' &&
            row('background-image','Gradient', <button type="button" disabled={disabled('background-image')}
                onClick={() => set('background-image', ['choice','none'])}>Hide</button>)}
        {local['background-image']?.[1] === 'none' && row('background-image','Gradient', <span>Hidden</span>)}
        {node.type === 'image' && choice('object-fit','Image fit',['fill','contain','cover'])}
        {text && <>
            {number('font-size','Font size',8,160)}
            {number('font-weight','Weight',100,999,'number')}
            {number('line-height','Line height',8,240)}
            {number('letter-spacing','Tracking',-4,16)}
            {choice('text-align','Align',['left','center','right','start','end','justify'])}
        </>}
        <details><summary>Spacing{Object.keys(local).some(k => /margin|padding|gap/.test(k)) && ' · overridden'}</summary>
            {['padding','margin'].flatMap(name => sides.map(side => number(name+'-'+side,name+' '+side)))}
            {number('row-gap','Row gap')}
            {number('column-gap','Column gap')}
        </details>
        <details><summary>Size and layout{Object.keys(local).some(k => /^(min-|max-|width|height|border-radius|display|flex-|grid-)/.test(k)) && ' · overridden'}</summary>
            {percent('width','Fluid width')}
            {percent('max-width','Fluid cap')}
            {['width','height','min-width','max-width','min-height','max-height'].map(key => number(key,key,0,1920))}
            {number('border-radius','Corner radius')}
            {choice('display','Display',['block','inline-block','flex','inline-flex','grid','inline-grid'])}
            {choice('flex-direction','Direction',['row','column','row-reverse','column-reverse'])}
            {number('grid-template-columns','Columns',1,6,'columns')}
        </details>
    </fieldset>;
}
