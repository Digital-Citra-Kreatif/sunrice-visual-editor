import { Button } from '@imajiner/admin-sdk/ui';
import { PanelDialog } from './PanelDialog';
import { useState, type FormEvent } from 'react';
import { moment, type Version } from './names';
import { t } from '../lib/i18n.ts';

/** Sends the saved draft to the reviewer, with a name people will know it by later. */
export function RequestReview({ disabled, title, label, primary, send }: {
    disabled: boolean; title?: string; label: string; primary?: boolean; send(name: string): Promise<string | undefined>;
}) {
    const [visible, show] = useState(false);
    const [name, setName] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, fail] = useState('');
    async function submit(event: FormEvent) {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        const problem = await send(name.trim());
        setBusy(false);
        fail(problem ?? '');
        // The name stays for another try.
        if (problem) return;
        setName('');
        show(false);
    }
    return <>
        <Button variant={primary ? 'default' : 'outline'} type="button" disabled={disabled} title={title} onClick={() => show(true)}>{label}</Button>
        <PanelDialog open={visible} close={() => show(false)} busy={busy} className="sve-review-dialog" title={t('Send this draft for review')}>
            <form onSubmit={event => void submit(event)}>
                <h2 id="sve-review-title">{t('Send this draft for review')}</h2>
                <label>{t('Name of this version (optional)')}
                    <input value={name} maxLength={80} autoFocus placeholder={t('New prices for January')} onChange={event => setName(event.target.value)} />
                </label>
                <p>{t('The name, the time and who made it are shown wherever this version is listed.')}</p>
                {error && <p role="alert">{error}</p>}
                <div className="sve-layout-actions">
                    <Button variant="outline" size="sm" type="button" onClick={() => show(false)}>{t('Cancel')}</Button>
                    <Button type="submit" disabled={busy}>{busy ? t('Sending…') : t('Send for review')}</Button>
                </div>
            </form>
        </PanelDialog>
    </>;
}

/** A reviewer says what should change; the designer gets the words, and an approval given before is gone. */
export function AskForChanges({ disabled, approved, send }: { disabled: boolean; approved: boolean; send(note: string): Promise<void> }) {
    const [open, setOpen] = useState(false);
    const [note, setNote] = useState('');
    if (!open) return <Button variant="outline" size="sm" type="button" disabled={disabled} onClick={() => setOpen(true)}>{t('Ask for changes')}</Button>;
    return <form className="sve-layout-fields" onSubmit={event => {
        event.preventDefault();
        void send(note.trim());
    }}>
        <label>{t('What should change?')}
            <textarea value={note} maxLength={1000} rows={5} autoFocus required onChange={event => setNote(event.target.value)} />
        </label>
        <p>{t('The designer sees this on the canvas.')}{approved ? ' ' + t('The approval you gave this version is taken back.') : ''}</p>
        <div className="sve-layout-actions">
            <Button variant="outline" size="sm" type="button" onClick={() => setOpen(false)}>{t('Cancel')}</Button>
            <Button variant="outline" size="sm" type="submit" disabled={disabled || !note.trim()}>{t('Send back to the designer')}</Button>
        </div>
    </form>;
}

/** What the reviewer asked for, until a new version is sent. */
export function ReturnedNotice({ version, name }: { version?: Version; name: string }) {
    const [hidden, hide] = useState(false);
    if (!version?.returned || hidden) return null;
    return <div className="sve-live-notice" role="status">
        <strong>{t('The reviewer asked for changes.')}</strong>
        <p className="sve-review-note">{version.returned.note}</p>
        <p>{moment(version.returned.at)} · {name}<br/>{t('Change the draft and send it for review again.')}</p>
        <Button variant="outline" size="sm" type="button" onClick={() => hide(true)}>{t('Hide')}</Button>
    </div>;
}
