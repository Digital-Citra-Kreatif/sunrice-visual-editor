import { Button } from '@imajiner/admin-sdk/ui';
import { Choice, Option } from './Choice';
import { useEffect, useRef, useState } from 'react';
import { inherited, type Section, type Size } from './model';
import { hasToken, setToken, tokenAt, tokenNames, tokens, type Token, words } from './styleEdit';
import { t } from '../lib/i18n.ts';
import { deviceNames } from './names';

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
            setError(failure instanceof Error ? failure.message : t('The draft could not be saved.'));
        } finally {
            setBusy(false);
        }
    }
    return <div className="sve-inline">
        {buffer === null ? <>
            <span>{label}</span>
            <Button variant="outline" size="sm" ref={trigger} type="button" aria-label={t('Edit :name', { name: label })} onDoubleClick={() => setBuffer(value)}
                onClick={event => { if (!event.detail || event.nativeEvent instanceof PointerEvent && event.nativeEvent.pointerType === 'touch') setBuffer(value); }}>
                {value || t('Double-click or press Enter')}
            </Button>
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
                <Button variant="outline" size="sm" type="button" disabled={busy || (cms && !buffer.trim())} onClick={() => void commit()}>{cms ? t('Save CMS draft') : t('Apply')}</Button>
                <Button variant="outline" size="sm" type="button" disabled={busy} onClick={close}>{t('Cancel')}</Button>
            </div>
            {error && <p role="alert">{error}</p>}
        </>}
    </div>;
}

export function Styles({ node, widths, patch, current }: { current?: Size; node: Section; widths: Record<Size, number | null>; patch(data: Partial<Section>): void }) {
    const size = current ?? 'base';
    const device = deviceNames[size === 'base' ? 'desktop' : size];
    return <fieldset>
        <legend>{t('Styles')} · {device}</legend>
        <p>{widths[size] ? t('Only on screens up to :width px wide. Reset to follow the larger screen.', { width: widths[size] })
            : t('For every screen, unless tablet or phone has a value of its own.')}</p>
        {(Object.entries(tokens) as [Token, string[]][]).map(([key, choices]) => {
            if (!hasToken(node, key)) return null;
            const baseSpacing = key === 'spacing' && size === 'base';
            const value = tokenAt(node, size, key).own;
            const change = (next: string) => patch(setToken(node, size, key, next));
            return <div key={key} className="sve-layout-actions">
                <label>{tokenNames[key]}<Choice aria-label={tokenNames[key] + ' · ' + device} value={value} onChange={change}>
                    {!baseSpacing && <Option value="">{size === 'base' ? words[inherited(node, size, key)] : t('Same · :value', { value: words[inherited(node, size, key)] })}</Option>}
                    {choices.map(choice => <Option key={choice} value={choice}>{words[choice]}</Option>)}
                </Choice></label>
                <Button variant="outline" size="sm" type="button" disabled={!value || (baseSpacing && value === 'normal')} aria-label={t('Reset :name', { name: tokenNames[key].toLowerCase() })} onClick={() => change('')}>{t('Reset')}</Button>
            </div>;
        })}
    </fieldset>;
}
