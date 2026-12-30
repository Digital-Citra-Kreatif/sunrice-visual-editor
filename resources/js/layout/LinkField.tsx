import { useId, useState } from 'react';
import { describeLink, linkHelp, readLink, storedLink } from './links';
import { t } from '../lib/i18n.ts';

type Props = {
    href: string;
    /** Places on this page a link can lead to: [link, name]. */
    places?: [string, string][];
    /** A built-in button always leads somewhere; an imported link may still wait for its address. */
    optional?: boolean;
    apply(href: string): void;
};

/** One field for every kind of link. Only a link the server accepts reaches the draft. */
export function LinkField({ href, places = [], optional, apply }: Props) {
    const shown = href.startsWith('mailto:') && !href.includes('?') ? href.slice(7) : href.startsWith('tel:') ? href.slice(4) : href;
    const [draft, setDraft] = useState({ from: href, text: shown });
    const [error, setError] = useState('');
    const id = useId();
    // Undo, or another layer: show what is stored now.
    if (draft.from !== href) {
        setDraft({ from: href, text: shown });
        setError('');
    }
    function commit() {
        if (draft.text.trim() === shown) return setError('');
        const link = readLink(draft.text);
        if ('error' in link) return setError(link.error);
        if (!link.href && !optional) return setError(t('A button needs a link.') + ' ' + linkHelp);
        setError('');
        setDraft({ from: href, text: link.href === href ? shown : draft.text });
        if (link.href !== href) apply(link.href);
    }
    const place = href.startsWith('#');
    const problem = error ? error + ' ' + t('The page keeps the link it had.') : href && !storedLink(href) ? t('This address can’t be used any more.') + ' ' + linkHelp : '';
    return <>
        {places.length > 0 && <label>{t('Leads to')}<select value={place ? href : ''} onChange={event => { setError(''); apply(event.target.value); }}>
            <option value="">{t('An address')}</option>
            {place && !places.some(([value]) => value === href) && <option value={href}>{t('A place that is no longer on this page')}</option>}
            {places.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select></label>}
        {!(place && places.length) && <label className="sv-alt">{t('Link')}<input type="text" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={600}
            placeholder={t('/visit, https://…, email or phone')} aria-invalid={!!error} aria-describedby={id} value={draft.text}
            onChange={event => setDraft({ ...draft, text: event.target.value })} onBlur={commit}
            onKeyDown={event => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); commit(); } }}/></label>}
        <p id={id} role={problem ? 'alert' : undefined}>{problem || describeLink(href)}</p>
    </>;
}
