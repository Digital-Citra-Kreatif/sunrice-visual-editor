import { t } from '../lib/i18n.ts';
import { layoutRequest, LayoutRequestError } from './model';
import { localPage, type LocalPage } from './localDocument';
import { fingerprint } from './canvasDraft';

function request<T>(endpoint: string, data: unknown) {
    const url = new URL(endpoint, location.href);
    url.searchParams.set('project', '1');
    return layoutRequest<T>(url.pathname + url.search, JSON.stringify(data), AbortSignal.timeout(45000));
}
export function projectError(e: unknown) {
    if (e instanceof LayoutRequestError) {
        if (e.status === 404) return t('No website is kept here yet. Choose the website folder to start.');
        if (e.status === 409)
            return t('Another website or draft is kept here. Open that one, or use a separate copy of the layout.');
        if (e.status === 413) return t('This website is too large to keep on the server. You can still save your changes.');
        if (e.status === 403) return t('You may not do this. Ask an administrator for access to page layouts and the media library.');
    }
    return t('The files of the website could not be loaded. Check your connection and try again.');
}
export async function storeProject(endpoint: string, doc: LocalPage, base: string, name: string) {
    const files: [string, string][] = [];
    for (const [name, file] of doc.files) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        let data = '';
        for (let i = 0; i < bytes.length; i += 16384) data += String.fromCharCode(...bytes.subarray(i, i + 16384));
        files.push([name, btoa(data)]);
    }
    return request<{ revision: string }>(endpoint, {
        action: 'store',
        name,
        cover: await thumbnail(doc),
        source: await fingerprint(doc),
        base,
        files,
    });
}
export async function openProject(endpoint: string) {
    const data = await request<{ revision: string; source: string; files: [string, string][] }>(endpoint, {
        action: 'open',
    });
    const files = data.files.map(([name, encoded]) => {
        const binary = atob(encoded);
        const buffer = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) buffer[i] = binary.charCodeAt(i);
        return new File([buffer], name);
    });
    // Always rebuild through the same inert local importer. Never render stored HTML directly.
    const doc = await localPage(files);
    if ((await fingerprint(doc)) !== data.source) throw Error();
    return { doc, revision: data.revision };
}
export function removeProject(endpoint: string, revision: string) {
    return request(endpoint, { action: 'remove', revision });
}

export type ProjectCard = { number: number; name: string; cover: string | null; revision: string };
export function spaceUrl(endpoint: string, space: number) {
    const url = new URL(endpoint, location.href);
    url.searchParams.set('space', String(space));
    return url.pathname + url.search;
}
export function listProjects(endpoint: string) {
    return request<{ projects: ProjectCard[] }>(endpoint, { action: 'list' });
}
export function manageProject(endpoint: string, item: ProjectCard, name: string, target?: number) {
    return request(spaceUrl(endpoint, item.number), {
        action: target === undefined ? 'rename' : 'duplicate',
        revision: item.revision,
        name,
        target,
    });
}
// Only the original local raster can become a cover. Never persist CMS library pixels.
async function thumbnail(doc: LocalPage) {
    const path = doc.images.find((i) => doc.assets.has(i.path))?.path;
    const url = path && doc.assets.get(path);
    if (!url || !/^data:image\/(jpeg|webp|png);base64,/.test(url)) return null;
    try {
        const img = new Image();
        img.src = url;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = 240;
        canvas.height = 135;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        const scale = Math.max(240 / img.naturalWidth, 135 / img.naturalHeight);
        const w = img.naturalWidth * scale,
            h = img.naturalHeight * scale;
        ctx.fillStyle = '#f0f4f2';
        ctx.fillRect(0, 0, 240, 135);
        ctx.drawImage(img, (240 - w) / 2, (135 - h) / 2, w, h);
        const jpeg = canvas.toDataURL('image/jpeg', 0.62);
        return jpeg.startsWith('data:image/jpeg;') && jpeg.length <= 16000 ? jpeg.split(',')[1] : null;
    } catch {
        return null;
    }
}
