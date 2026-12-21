import { useEffect, useRef, useState } from 'react';
import { inherited, override, type Section, type Size } from './model';

type TextProps = { label: string; value: string; limit: number; cms?: boolean; apply(value: string): Promise<void> | void };

export function Text({ label, value, limit, apply, cms }: TextProps) {
    const [buffer, setBuffer] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const trigger = useRef<HTMLButtonElement>(null);
    const editing = buffer !== null;
    useEffect(() => {
        if (!editing) return;
        const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [editing]);
    function close() {
        setBuffer(null);
        setError('');
        requestAnimationFrame(() => trigger.current?.focus());
    }
    async function commit() {
        if (busy || buffer === null) return;
        setBusy(true);
        try {
            await apply(buffer);
            close();
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : 'Unable to save.');
        } finally {
            setBusy(false);
        }
    }
    return <div className="sve-inline">
        {buffer === null ? <>
            <span>{label}</span>
            <button ref={trigger} type="button" aria-label={'Edit ' + label} onDoubleClick={() => setBuffer(value)}
                onClick={event => { if (!event.detail || event.nativeEvent instanceof PointerEvent && event.nativeEvent.pointerType === 'touch') setBuffer(value); }}>
                {value || 'Double-click or press Enter'}
            </button>
        </> : <>
            <label>{label}<textarea autoFocus rows={limit > 300 ? 4 : 2} maxLength={limit} value={buffer} disabled={busy}
                onChange={event => setBuffer(event.target.value)}
                onKeyDown={event => {
                    if (event.nativeEvent.isComposing) return;
                    if (event.key === 'Escape') close();
                    if (event.key === 'Enter' && (limit === 180 || event.ctrlKey)) {
                        event.preventDefault();
                        void commit();
                    }
                }} /></label>
            <div className="sve-layout-actions">
                <button type="button" disabled={busy || (cms && !buffer.trim())} onClick={() => void commit()}>{cms ? 'Save CMS draft' : 'Apply'}</button>
                <button type="button" disabled={busy} onClick={close}>Cancel</button>
            </div>
            {error && <p role="alert">{error}</p>}
        </>}
    </div>;
}

const tokens = {
    spacing: ['compact', 'normal', 'roomy'], align: ['start', 'center', 'end'], scale: ['small', 'medium', 'large'],
    columns: ['one', 'two', 'three'], gap: ['small', 'medium', 'large'], fit: ['cover', 'contain'],
};

export function Styles({ node, widths, patch }: { node: Section; widths: Record<Size, number | null>; patch(data: Partial<Section>): void }) {
    const [size, setSize] = useState<Size>('base');
    return <fieldset>
        <legend>Responsive styles</legend>
        <div className="sve-layout-actions">{(['base', 'tablet', 'phone'] as const).map(mode =>
            <button type="button" key={mode} aria-pressed={mode === size} onClick={() => setSize(mode)}>{mode}{node.styles?.[mode] && ' •'}</button>)}</div>
        <p>{widths[size] ? 'Up to ' + widths[size] + ' px' : 'All widths'} · Reset to inherit</p>
        {Object.entries(tokens).map(([key, choices]) => {
            if ((key === 'fit' && node.type !== 'image') || (key === 'scale' && node.type === 'image')
                || (['gap', 'columns'].includes(key) && node.type !== 'card-group')) return null;
            const baseSpacing = key === 'spacing' && size === 'base';
            const value = baseSpacing ? node.spacing : node.styles?.[size]?.[key] ?? '';
            const change = (next: string) => patch(baseSpacing ? { spacing: (next || 'normal') as Section['spacing'] } : { styles: override(node.styles, size, key, next) });
            return <div key={key} className="sve-layout-actions">
                <label>{key}<select aria-label={size + ' ' + key} value={value} onChange={event => change(event.target.value)}>
                    {!baseSpacing && <option value="">Inherited · {inherited(node, size, key)}</option>}
                    {choices.map(choice => <option key={choice}>{choice}</option>)}
                </select></label>
                <button type="button" disabled={!value} aria-label={'Reset ' + key} onClick={() => change('')}>Reset</button>
            </div>;
        })}
    </fieldset>;
}
