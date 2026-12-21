import type { Section } from './model';

type Props = { node: Section; patch(data: Partial<Section>): void };

function swatch(value: string) {
    if (value.length === 3) return value.split('').map(c=>c+c).join('');
    return value.slice(0,6);
}

export function ImportedStyles({ node, patch }: Props) {
    const paint = node.paint ?? {};
    const set = (key: string, value?: (string|number)[]) => {
        const next = { ...paint };
        if (value) next[key] = value;
        else delete next[key];
        patch({ paint: next });
    };
    return <fieldset>
        <legend>Imported styles</legend>
        {['color','background-color'].map(key => <div key={key}>
            <label>{key==='color'?'Text color':'Background'}
                <input type="color" disabled={!paint[key] && Object.keys(paint).length >= 32}
                    value={'#'+swatch(String(paint[key]?.[1] ?? '000000'))}
                    onChange={e=>set(key,['hex',e.target.value.slice(1)])}/>
            </label>
            {paint[key] ? <button type="button" onClick={()=>set(key)}>Clear {key==='color'?'text color':'background'}</button> : <small>Inherited or default</small>}
        </div>)}
        {node.type==='image' && <label>Image fit<select value={paint['object-fit']?.[1] ?? 'fill'}
            disabled={!paint['object-fit'] && Object.keys(paint).length >= 32}
            onChange={e=>set('object-fit',['choice',e.target.value])}>
            <option>fill</option><option>contain</option><option>cover</option>
        </select></label>}
        {Object.entries(paint).map(([name,parts])=> {
            if (parts[0]!=='px' || parts.includes('auto')) return null;
            const max = name==='font-size' ? 160 : /width|height/.test(name) ? 1920 : 320;
            return parts.slice(1).map((n,i)=><label key={name+i}>{name} {parts.length>2?i+1:''} · px
                <input type="number" value={n} min={name==='font-size'?8:0} max={max}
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
