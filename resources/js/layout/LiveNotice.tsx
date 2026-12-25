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
