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
        if (new TextEncoder().encode(body).length > 262144) throw Error('Draft exceeds 256 KB. Download a local copy.');
    }
    const result = await layoutRequest<Receipt>(url, body, AbortSignal.timeout(30000));
    if (!result.revision) throw Error();
    return result;
}
export function draftError(e: unknown) {
    if (e instanceof LayoutRequestError) {
        if (e.status === 409) return 'A newer CMS draft exists. Download your edits before loading it.';
        if (e.status === 404) return 'No CMS draft found for this website and workspace.';
        if (e.status === 403) return 'Check your canvas and media permissions.';
        if (e.status === 422) return 'Check your edits and make sure all library images are available and unchanged.';
    }
    return 'CMS draft unavailable. Your local preview is unchanged. Download a copy or retry.';
}
export type Version = { revision: string; saved_at: string };
export async function historyList(endpoint: string, doc: LocalPage) {
    return layoutRequest<{ versions: Version[] }>(
        endpoint,
        JSON.stringify({ action: 'history', source: await fingerprint(doc) }),
        AbortSignal.timeout(15000),
    );
}
