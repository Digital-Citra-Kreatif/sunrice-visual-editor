import type { Section } from './model';

export type LivePage = { release: string | null; tree: Section[] };

/**
 * What to save first when a draft now goes on from the live page: that page as it is. The server
 * believes the start of a draft from what is saved, not from what is said, and warns everybody
 * who publishes otherwise. Null when it knows already, or the draft wasn't started there.
 */
export function proof(from: string | null | undefined, saved: { id: string | null; release?: string | null }, tree: Section[], live: LivePage): Section[] | null {
    if (!from || from !== live.release || (saved.id !== null && saved.release === from)) return null;
    return JSON.stringify(tree) === JSON.stringify(live.tree) ? null : live.tree;
}
