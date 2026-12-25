import { useState } from 'react';
import type { useDraft } from './draft';
import type { Revision } from './model';
import { moment } from './names';

export type Live = { state: 'shown' | 'partial' | 'outdated' | 'original'; notes: string[] };

/** Says so when visitors don't see the version that is live, or not all of it. */
export function LiveNotice({ live }: { live: Live | null }) {
    if (!live || (live.state === 'shown' && live.notes.length === 0)) return null;
    const alarm = live.state === 'original';
    return <div className="sve-live-notice" data-state={live.state} role={alarm ? 'alert' : 'status'}>
        <strong>{alarm ? 'Visitors see the original page, not the published version.'
            : live.state === 'partial' ? 'Part of the live page is missing.'
            : live.state === 'outdated' ? 'The live page shows older content.' : 'The live page changed in the CMS.'}</strong>
        {live.notes.map((note, index) => <p key={index}>{note}</p>)}
    </div>;
}

/** `here`: whether the live page can be worked on here. If not, it came from another copy of the site. */
export type Newer = { at: string; here: boolean; url: string | null };

/** Someone else published after this draft was started: the way to get their work, before it is overwritten. */
export function NewerNotice({ newer, draft, base, release }: { newer: Newer | null; draft: ReturnType<typeof useDraft>; base: Revision; release: string | null }) {
    const [kept, keep] = useState(false);
    if (!newer || kept || draft.from === release) return null;
    return <div className="sve-live-notice" role="status">
        <strong>The live page is newer than your draft.</strong>
        <p>It was published {moment(newer.at)}, after this draft was started. Publishing this draft would undo what was changed there.{!newer.here && ' The live page was made on another copy of the site, so it can’t be opened as a draft here: change it there and ask your developer to send the new version.'}</p>
        <div className="sve-layout-actions">
            {newer.here && (newer.url ? <a href={newer.url}>Open the live page as a new draft</a>
                : <button type="button" disabled={draft.busy || !!draft.conflict} onClick={() => draft.startFrom(base.tree, release)}>Start again from the live page</button>)}
            <button type="button" onClick={() => keep(true)}>Keep my draft</button>
        </div>
    </div>;
}
