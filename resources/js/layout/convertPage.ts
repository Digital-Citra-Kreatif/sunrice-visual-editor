import { t } from '../lib/i18n.ts';
import type { LocalPage } from './localDocument';
import type { PageSelection } from './pageTransfer';

type Data = ReturnType<LocalPage['page']>;
/** Room for the changes people make to the page afterwards: a draft may be 262,144 bytes. */
const roomy = 230000;
const bytes = (value: string) => new TextEncoder().encode(value).length;

/**
 * The page as the server takes it. With the look of the file where that works, or else without it, and
 * then it says so: a page that is hard to look at, or has too many looks, can still be imported.
 */
export async function convertPage<T extends { tree?: unknown[] }>(doc: Pick<LocalPage, 'measure' | 'page'>, selection: PageSelection, send: (data: Data) => Promise<T>): Promise<{ data: Data; answer: T; notes: string[] }> {
    const attempt = async (look: boolean) => {
        const data = doc.page(selection, look);
        if (bytes(data.body) > 100000) throw Error(t('This page is too large to import at once. Split the file into two pages.'));
        return { data, answer: await send(data) };
    };
    if (!selection.adapt) return { ...await attempt(false), notes: [] };
    let sent = false;
    let note = t('The look of the file could not be read, so general colours and columns were used. Check them on the canvas.');
    try {
        await doc.measure(selection.widths);
        // A page that is too large keeps its columns and colours, and gives up most of its small drawings first.
        for (const paint of [undefined, 9000]) {
            const data = doc.page(selection, true, paint);
            if (bytes(data.body) > 100000) continue;
            sent = true;
            // A busy site can take too long once. The page would lose all of its look for that.
            const answer = await send(data).catch(async reason => {
                if ((reason as { status?: number }).status !== 503) throw reason;
                await new Promise(done => setTimeout(done, 1500));
                return send(data);
            });
            sent = false;
            if (bytes(JSON.stringify(answer.tree ?? [])) > roomy) continue;
            const notes = data.left ? [t('This page has more different looks than fit, so some parts have general colours and columns. Check them on the canvas, or split the file into two pages.')] : [];
            if (paint) notes.push(t('This page is large, so only its first small drawings and icons were taken along.'));
            return { data, answer, notes };
        }
        note = t('This page is too large to keep all its own colours and columns, so general ones were used. Check them on the canvas, or split the file into two pages.');
    } catch (reason) {
        // Signed out, no network or a site with a problem: that has nothing to do with the look. 503 is also
        // the answer when checking the page took the site too long.
        const status = (reason as { status?: number }).status;
        if (sent && ![413, 422, 503].includes(status ?? 0)) throw reason;
        if (sent) note = t('The site could not take the look of the file, so general colours and columns were used. Check them on the canvas.');
    }
    return { ...await attempt(false), notes: [note] };
}
