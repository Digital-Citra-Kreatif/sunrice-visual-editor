import { useEffect, useRef, useState } from 'react';
import { inherited, type Section, type Size } from './model';
import { hasToken, setToken, tokenAt, tokenNames, tokens, type Token, words } from './styleEdit';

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

export function Styles({ node, widths, patch, current }: { current?: Size; node: Section; widths: Record<Size, number | null>; patch(data: Partial<Section>): void }) {
    const size = current ?? 'base';
    return <fieldset>
        <legend>Styles · {size === 'base' ? 'Desktop' : size === 'phone' ? 'Phone' : 'Tablet'}</legend>
        <p>{widths[size] ? 'Only on screens up to ' + widths[size] + ' px wide. Reset to follow the larger screen.'
            : 'For every screen, unless tablet or phone has a value of its own.'}</p>
        {(Object.entries(tokens) as [Token, string[]][]).map(([key, choices]) => {
            if (!hasToken(node, key)) return null;
            const baseSpacing = key === 'spacing' && size === 'base';
            const value = tokenAt(node, size, key).own;
            const change = (next: string) => patch(setToken(node, size, key, next));
            return <div key={key} className="sve-layout-actions">
                <label>{tokenNames[key]}<select aria-label={size + ' ' + (key === 'scale' || key === 'align' || key === 'gap' || key === 'fit' ? tokenNames[key] : key)} value={value} onChange={event => change(event.target.value)}>
                    {!baseSpacing && <option value="">{size === 'base' ? words[inherited(node, size, key)] : 'Same · ' + words[inherited(node, size, key)]}</option>}
                    {choices.map(choice => <option key={choice} value={choice}>{words[choice]}</option>)}
                </select></label>
                <button type="button" disabled={!value || (baseSpacing && value === 'normal')} aria-label={'Reset ' + tokenNames[key].toLowerCase()} onClick={() => change('')}>Reset</button>
            </div>;
        })}
    </fieldset>;
}
