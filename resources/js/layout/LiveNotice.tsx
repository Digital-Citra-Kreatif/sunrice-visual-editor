import { Button } from '@imajiner/admin-sdk/ui';
import { useState } from 'react';
import type { useDraft } from './draft';
import type { Revision } from './model';
import { moment } from './names';
import { t } from '../lib/i18n.ts';

export type Live = { state: 'shown' | 'partial' | 'outdated' | 'original'; notes: string[] };

/** Says so when visitors don't see the version that is live, or not all of it. */
export function LiveNotice({ live }: { live: Live | null }) {
    if (!live || (live.state === 'shown' && live.notes.length === 0)) return null;
    const alarm = live.state === 'original';
    return <div className="sve-live-notice" data-state={live.state} role={alarm ? 'alert' : 'status'}>
        <strong>{alarm ? t('Visitors see the original page, not the published version.')
            : live.state === 'partial' ? t('Part of the live page is missing.')
            : live.state === 'outdated' ? t('The live page shows older content.') : t('The live page changed in the CMS.')}</strong>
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
        <strong>{t('The live page is newer than your draft.')}</strong>
        <p>{t('It was published on :date, after this draft was started. Publishing this draft would undo what was changed there.', { date: moment(newer.at) })}{!newer.here && ' ' + t('The live page was made on another copy of the site, so it can’t be opened as a draft here: change it there and ask your developer to send the new version.')}</p>
        <div className="sve-layout-actions">
            {newer.here && (newer.url ? <a href={newer.url}>{t('Open the live page as a new draft')}</a>
                : <Button variant="outline" size="sm" type="button" disabled={draft.busy || !!draft.conflict} onClick={() => draft.startFrom(base.tree, release)}>{t('Start again from the live page')}</Button>)}
            <Button variant="outline" size="sm" type="button" onClick={() => keep(true)}>{t('Keep my draft')}</Button>
        </div>
    </div>;
}
