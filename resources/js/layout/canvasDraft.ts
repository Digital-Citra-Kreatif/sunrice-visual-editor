import { t } from '../lib/i18n.ts';
import { layoutRequest, LayoutRequestError } from './model';
import type { LocalPage } from './localDocument';
import type { LocalDesign } from './localDesign';

type Changes = LocalDesign & { version: 4; changes: Record<number, string> };
type Receipt = { revision: string; draft?: Changes };

// Keep source HTML and unedited copy in the browser. Include target order in
// the fingerprint so a missing local image cannot shift the saved indices.
export async function fingerprint(doc: LocalPage) {
    const input = JSON.stringify([doc.source, doc.images.map((i) => i.path), doc.parts.length]);
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
    return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
}
export async function canvasRequest(
    url: string,
    doc: LocalPage,
    save?: { values: string[]; design: LocalDesign; base: string | null },
    previous?: string,
) {
    const source = await fingerprint(doc);
    let body = JSON.stringify({ action: previous ? 'previous' : 'load', source, revision: previous });
    if (save) {
        const changes: Record<number, string> = {};
        save.values.forEach((value, i) => {
            if (value !== doc.parts[i].value) changes[i] = value;
        });
        body = JSON.stringify({
            action: 'save',
            source,
            base: save.base,
            draft: { version: 4, changes, text: save.design.text, images: save.design.images },
        });
        if (new TextEncoder().encode(body).length > 262144) throw Error(t('This draft is larger than 256 KB, so it can’t be saved in the CMS. Download a copy instead.'));
    }
    const result = await layoutRequest<Receipt>(url, body, AbortSignal.timeout(30000));
    if (!result.revision) throw Error();
    return result;
}
export function draftError(e: unknown) {
    if (e instanceof LayoutRequestError) {
        if (e.status === 409) return t('There is a newer draft in the CMS. Download your changes before you load it.');
        if (e.status === 404) return t('This website has no draft in the CMS yet.');
        if (e.status === 403) return t('You may not do this. Ask an administrator for access to page layouts and the media library.');
        if (e.status === 422) return t('The draft could not be saved. Check that every image from the media library is still there.');
    }
    return t('The draft in the CMS can’t be reached. Your work here is still there: try again, or download a copy.');
}
export type Version = { revision: string; saved_at: string };
export async function historyList(endpoint: string, doc: LocalPage) {
    return layoutRequest<{ versions: Version[] }>(
        endpoint,
        JSON.stringify({ action: 'history', source: await fingerprint(doc) }),
        AbortSignal.timeout(15000),
    );
}
