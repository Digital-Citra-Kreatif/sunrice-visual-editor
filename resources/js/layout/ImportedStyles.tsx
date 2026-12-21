import { activePaint } from './paint';
import type { Section } from './model';

type Props = { width?: number; node: Section; patch(data: Partial<Section>): void };

function swatch(value: string) {
    if (value.length === 3) return value.split('').map(c=>c+c).join('');
    return value.slice(0,6);
}

export function ImportedStyles({ node, patch, width }: Props) {
    const paint = activePaint(node, width);
    const overrides = node.paint ?? {};
    const set = (key: string, value?: (string|number)[]) => {
        const next = { ...overrides };
        if (value) next[key] = value;
        else delete next[key];
        patch({ paint: next });
    };
    return <fieldset>
        <legend>Imported styles</legend>
        {node.cascade && <p>Showing styles at {width} px. Edits override linked styles at all widths.</p>}
        {['color','background-color'].map(key => <div key={key}>
            <label>{key==='color'?'Text color':'Background'}
                <input type="color" disabled={!overrides[key] && Object.keys(overrides).length >= 32}
                    value={'#'+swatch(String(paint[key]?.[1] ?? '000000'))}
                    onChange={e=>set(key,['hex',e.target.value.slice(1)])}/>
            </label>
            {overrides[key] ? <button type="button" onClick={()=>set(key)}>Clear {key==='color'?'text color':'background'}</button> : <small>{paint[key] ? 'Linked stylesheet' : 'Inherited or default'}</small>}
        </div>)}
        {node.type==='image' && <label>Image fit<select value={paint['object-fit']?.[1] ?? 'fill'}
            disabled={!overrides['object-fit'] && Object.keys(overrides).length >= 32}
            onChange={e=>set('object-fit',['choice',e.target.value])}>
            <option>fill</option><option>contain</option><option>cover</option>
        </select></label>}
        {Object.entries(paint).map(([name,parts])=> {
            if (parts[0]!=='px' || parts.includes('auto')) return null;
            const max = name==='font-size' ? 160 : /width|height/.test(name) ? 1920 : 320;
            return parts.slice(1).map((n,i)=><label key={name+i}>{name} {parts.length>2?i+1:''} · px
                <input type="number" disabled={!overrides[name] && Object.keys(overrides).length >= 32} value={n} min={name==='font-size'?8:0} max={max}
                    onChange={e=>{
                        if (!e.target.value || !e.target.validity.valid) return;
                        const next = [...parts];
                        next[i+1] = e.target.valueAsNumber;
                        set(name,next);
                    }}/>
            </label>);
        })}
    </fieldset>;
}
