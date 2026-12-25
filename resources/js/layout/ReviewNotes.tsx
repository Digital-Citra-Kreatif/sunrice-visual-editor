import { useRef, useState, type FormEvent } from 'react';
import { moment, type Version } from './names';

/** Sends the saved draft to the reviewer, with a name people will know it by later. */
export function RequestReview({ disabled, title, label, primary, send }: {
    disabled: boolean; title?: string; label: string; primary?: boolean; send(name: string): Promise<string | undefined>;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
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
        dialog.current?.close();
    }
    return <>
        <button type="button" className={primary ? 'sv-primary' : undefined} disabled={disabled} title={title} onClick={() => dialog.current?.showModal()}>{label}</button>
        <dialog ref={dialog} className="sve-review-dialog" aria-labelledby="sve-review-title" onKeyDown={event => event.stopPropagation()}>
            <form onSubmit={event => void submit(event)}>
                <h2 id="sve-review-title">Send this draft for review</h2>
                <label>Name of this version (optional)
                    <input value={name} maxLength={80} autoFocus placeholder="New prices for January" onChange={event => setName(event.target.value)} />
                </label>
                <p>The name, the time and who made it are shown wherever this version is listed.</p>
                {error && <p role="alert">{error}</p>}
                <div className="sve-layout-actions">
                    <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
                    <button type="submit" className="sv-primary" disabled={busy}>{busy ? 'Sending…' : 'Send for review'}</button>
                </div>
            </form>
        </dialog>
    </>;
}

/** A reviewer says what should change; the designer gets the words, and an approval given before is gone. */
export function AskForChanges({ disabled, approved, send }: { disabled: boolean; approved: boolean; send(note: string): Promise<void> }) {
    const [open, setOpen] = useState(false);
    const [note, setNote] = useState('');
    if (!open) return <button type="button" disabled={disabled} onClick={() => setOpen(true)}>Ask for changes</button>;
    return <form className="sve-layout-fields" onSubmit={event => {
        event.preventDefault();
        void send(note.trim());
    }}>
        <label>What should change?
            <textarea value={note} maxLength={1000} rows={5} autoFocus required onChange={event => setNote(event.target.value)} />
        </label>
        <p>The designer sees this on the canvas.{approved ? ' The approval you gave this version is taken back.' : ''}</p>
        <div className="sve-layout-actions">
            <button type="button" onClick={() => setOpen(false)}>Cancel</button>
            <button type="submit" disabled={disabled || !note.trim()}>Send back to the designer</button>
        </div>
    </form>;
}

/** What the reviewer asked for, until a new version is sent. */
export function ReturnedNotice({ version, name }: { version?: Version; name: string }) {
    const [hidden, hide] = useState(false);
    if (!version?.returned || hidden) return null;
    return <div className="sve-live-notice" role="status">
        <strong>The reviewer asked for changes.</strong>
        <p className="sve-review-note">{version.returned.note}</p>
        <p>{moment(version.returned.at)} · about {name}. Change the draft and send it for review again.</p>
        <button type="button" onClick={() => hide(true)}>Hide</button>
    </div>;
}
