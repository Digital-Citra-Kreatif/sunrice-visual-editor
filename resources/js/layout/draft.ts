import { t } from '../lib/i18n.ts';
import { useMemo, useEffect, useRef, useState } from 'react';
import { copyIdentity, draftPayload, LayoutRequestError, layoutRequest, type PendingSave, type Revision, type Section } from './model';
import { proof, type LivePage } from './proof';

type Recovery = { base: string | null; tree: Section[]; pending: PendingSave | null; from?: string | null };
/** A page, and the published version it was started from. */
type Step = { tree: Section[]; from?: string | null };
type SaveAnswer = { revision?: Revision; conflict?: Revision };

function recover(key: string, editable: boolean): Recovery | null {
    if (!editable) return null;
    try {
        const raw = sessionStorage.getItem(key);
        return raw === null ? null : JSON.parse(raw) as Recovery;
    } catch {
        return null;
    }
}

export function useDraft(key: string, editable: boolean, url: string, workspace: string, initial: Revision, live: LivePage, scope?: string) {
    const [recovery] = useState(() => recover(key, editable));
    const [head, setHead] = useState(initial);
    const [base, setBase] = useState(() => recovery ? recovery.base : initial.id);
    const [tree, setTree] = useState(() => recovery?.tree ?? initial.tree);
    const [from, setFrom] = useState(() => recovery ? recovery.from : initial.release);
    const [pending, setPending] = useState<PendingSave | null>(() => recovery?.pending ?? null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [conflict, setConflict] = useState<Revision | null>(null);
    const [undo, setUndo] = useState<Step[]>([]);
    const [redo, setRedo] = useState<Step[]>([]);
    const [edits, setEdits] = useState(0);
    const saving = useRef(false);
    const unreachable = useRef(false);
    const leaving = useRef(false);
    /** The live version that could not be saved as it is. */
    const refused = useRef<string | null | undefined>(null);
    const dirty = useMemo(() => editable && (base !== head.id || pending !== null || (from !== undefined && from !== (head.release ?? null))
        || (tree !== head.tree && JSON.stringify(tree) !== JSON.stringify(head.tree))),
    [editable, base, from, head, pending, tree]);
    const [recoveryUnavailable, setRecoveryUnavailable] = useState(false);

    useEffect(() => {
        if (!editable) return;
        try {
            if (dirty) sessionStorage.setItem(key, JSON.stringify({ base, tree, pending, from }));
            else sessionStorage.removeItem(key);
        } catch {
            setRecoveryUnavailable(true);
        }
        if (!dirty) return;
        const warn = (event: BeforeUnloadEvent) => {
            if (leaving.current) return;
            event.preventDefault();
            event.returnValue = '';
        };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [base, dirty, editable, from, key, pending, tree]);

    async function save(copy?: string) {
        if (!editable || saving.current || !dirty) return;
        if (copy) copy = copyIdentity(workspace, copy);
        // The live page goes first where this work was started from it since the last save. What was made of it stays here, and is saved next.
        // A copy is opened in a page of its own, which needs this browser's storage to find the rest.
        const first = (from && refused.current === from) || (copy && recoveryUnavailable) ? null : proof(from, head, tree, live);
        const body = pending ?? { ...(copy ? { workspace: copy, operation: copy, base: null, source: workspace } : { workspace, base, operation: crypto.randomUUID(), source: null }), tree: first ?? tree, release: from };
        saving.current = true;
        setBusy(true);
        setError('');
        setPending(body);
        try {
            const result = await layoutRequest<SaveAnswer>(url, draftPayload(body, scope));
            if (result.conflict) {
                setConflict(result.conflict);
                setPending(null);
            } else if (result.revision) {
                if (body.workspace !== workspace) {
                    // The copy is acknowledged before navigation. Leave a later in-flight edit
                    // recoverable in the destination tab even if the user typed during the save.
                    const destinationKey = key.slice(0, -workspace.length) + body.workspace;
                    const latest = recover(key, editable)?.tree ?? body.tree;
                    try {
                        if (JSON.stringify(latest) !== JSON.stringify(body.tree)) {
                            sessionStorage.setItem(destinationKey, JSON.stringify({ base: result.revision.id, tree: latest, pending: null, from }));
                        }
                        sessionStorage.removeItem(key);
                    } catch {
                        // The committed copy can still be opened.
                    }
                    const destination = new URL(location.href);
                    destination.searchParams.set('copy', body.workspace);
                    leaving.current = true;
                    window.location.assign(destination);
                } else {
                    setHead(result.revision);
                    setBase(result.revision.id);
                    setTree(current => JSON.stringify(current) === JSON.stringify(body.tree) ? result.revision!.tree : current);
                    // The server may find that this is older work still, started from another version than was said.
                    setFrom(current => current === body.release ? result.revision!.release ?? null : current);
                    setPending(null);
                    setConflict(null);
                }
            }
        } catch (failure) {
            if (failure instanceof LayoutRequestError && [403, 413, 422].includes(failure.status) && first && JSON.stringify(body.tree) === JSON.stringify(first)) {
                // The live page itself can't be saved any more, say for a picture that is gone. Their work is saved without it, and who publishes is warned.
                refused.current = from;
                setPending(null);
                if (copy) window.setTimeout(() => void save(copy));
                return;
            }
            if (failure instanceof LayoutRequestError && [413, 422].includes(failure.status)) setPending(null);
            unreachable.current = failure instanceof TypeError;
            setError(failure instanceof TypeError ? t('The server can’t be reached. Your changes are still here: they are saved once the connection is back, or choose Try saving again.')
                : failure instanceof Error ? failure.message : t('The draft could not be saved.'));
        } finally {
            saving.current = false;
            setBusy(false);
        }
    }

    useEffect(() => {
        if (!dirty || busy || error || conflict) return;
        const timer = window.setTimeout(() => void save(), 750);
        return () => window.clearTimeout(timer);
    }, [dirty, busy, error, conflict, tree, base, pending]);

    // Back on the network: what could not be saved is saved now, without waiting for someone to press Retry.
    const again = useRef(() => {});
    again.current = () => { if (unreachable.current && dirty && !busy && !conflict) void save(); };
    useEffect(() => {
        const online = () => again.current();
        window.addEventListener('online', online);
        return () => window.removeEventListener('online', online);
    }, []);

    /** Quick changes to one value (a color being picked, a number stepped) share a name, and one Undo takes them back. */
    const last = useRef({ step: '', at: 0 });
    function update(next: Section[], step = '') {
        const more = step !== '' && step === last.current.step && Date.now() - last.current.at < 800;
        last.current = { step, at: Date.now() };
        if (!more) setUndo(previous => [...previous.slice(-29), { tree, from }]);
        setRedo([]);
        setTree(next);
        setEdits(edits + 1);
        if (!pending) setError('');
    }

    function undoEdit() {
        const previous = undo.at(-1);
        if (!previous) return;
        last.current.step = '';
        setRedo([...redo, { tree, from }]);
        setUndo(undo.slice(0, -1));
        setTree(previous.tree);
        setFrom(previous.from);
        setEdits(edits + 1);
    }

    function redoEdit() {
        const next = redo.at(-1);
        if (!next) return;
        last.current.step = '';
        setUndo([...undo, { tree, from }]);
        setRedo(redo.slice(0, -1));
        setTree(next.tree);
        setFrom(next.from);
        setEdits(edits + 1);
    }

    /** The published page in place of this draft; Undo brings the draft back. */
    function startFrom(published: Section[], release: string | null) {
        update(published);
        setFrom(release);
    }

    function useLatest() {
        if (!conflict) return;
        setHead(conflict);
        setBase(conflict.id);
        setTree(conflict.tree);
        setFrom(conflict.release);
        setConflict(null);
        setPending(null);
        setUndo([]);
        setRedo([]);
        setError('');
    }

    return { head, tree, from, startFrom, edits, busy, dirty, error, conflict, recoveryUnavailable, canUndo: undo.length > 0, canRedo: redo.length > 0, save, update, undoEdit, redoEdit, useLatest };
}
