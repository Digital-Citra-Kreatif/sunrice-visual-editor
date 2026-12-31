import { t } from '../lib/i18n.ts';
// Only the parent may ask Sunrice for media. Drafts carry IDs and content
// fingerprints, never a fetch destination, credentials or image bytes.
export type Item = {
    id: number;
    filename: string;
    url: string;
    thumbnail?: string;
    mimeType: string;
    size: number;
    alt?: string;
    title?: string;
};
type Listing = { items: Item[]; folders?: { id: number; name: string }[]; nextPage?: number | null };
const maximum = 2000000;
const unavailable = t('This image can’t be used. Choose a PNG, JPEG or WebP of up to 2 MB.');
export function allowed(item: Item, origin: string) {
    if (
        !item ||
        !Number.isSafeInteger(item.id) ||
        item.id < 1 ||
        typeof item.url !== 'string' ||
        typeof item.filename !== 'string' ||
        !Number.isSafeInteger(item.size) ||
        item.size < 1 ||
        item.size > maximum
    )
        return false;
    try {
        const url = new URL(item.url, origin);
        return (
            url.origin === origin &&
            !url.username &&
            !url.password &&
            !url.hash &&
            /^\/storage\/(?:[\w-]+\/)*[\w.-]+\.(?:png|jpe?g|webp)$/i.test(url.pathname) &&
            (!url.search || /^\?v=[\w-]+(?:&size_revision=[\w-]+)?$/.test(url.search)) &&
            ['image/png', 'image/webp', 'image/jpeg'].includes(item.mimeType)
        );
    } catch {
        return false;
    }
}
export async function listMedia(picker: string, params: Record<string, string>, signal: AbortSignal) {
    const url = new URL(picker, location.origin);
    if (url.origin !== location.origin) throw Error(unavailable);
    url.search = new URLSearchParams({ 'types[]': 'image', ...params }).toString();
    const res = await fetch(url, {
        signal,
        redirect: 'error',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw Error(t('The media library could not be opened. Try again, or ask an administrator for access.'));
    const data: Listing = await res.json();
    if (!Array.isArray(data.items) || data.items.length > 30) throw Error(unavailable);
    return { ...data, items: data.items.filter((i) => allowed(i, location.origin)) };
}
export async function loadMedia(picker: string, id: number, signal: AbortSignal) {
    const { items } = await listMedia(picker, { 'ids[]': String(id) }, signal);
    const item = items.find((i) => i.id === id);
    if (!item) throw Error(unavailable);
    return readPhoto(item, signal, maximum);
}
export async function thumbnail(item: Item, signal: AbortSignal) {
    const limit = 200000;
    if (!item.thumbnail || (item.url === item.thumbnail && item.size > limit)) return;
    const thumb = { ...item, url: item.thumbnail };
    if (!allowed(thumb, location.origin)) return;
    return (await readPhoto(thumb, signal, limit)).data;
}
async function readPhoto(item: Item, signal: AbortSignal, limit: number) {
    const res = await fetch(new URL(item.url, location.origin), {
        signal,
        redirect: 'error',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
    });
    const reader = res.body?.getReader();
    if (
        !res.ok ||
        !reader ||
        res.headers.get('Content-Type')?.split(';')[0] !== item.mimeType ||
        Number(res.headers.get('Content-Length')) > limit
    ) {
        await reader?.cancel();
        throw Error(unavailable);
    }
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > limit) {
            await reader.cancel();
            throw Error(unavailable);
        }
        chunks.push(value.slice());
    }
    const bytes = await new Blob(chunks).arrayBuffer();
    const header = String.fromCharCode(...new Uint8Array(bytes).subarray(0, 12));
    if (!(
        (item.mimeType === 'image/png' && header.startsWith('\x89PNG\r\n\x1a\n')) ||
        (item.mimeType === 'image/jpeg' && header.startsWith('\xff\xd8\xff')) ||
        (item.mimeType === 'image/webp' && header.startsWith('RIFF') && header.slice(8) === 'WEBP')
    ))
        throw Error(unavailable);
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
        b.toString(16).padStart(2, '0'),
    ).join('');
    const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(Error(unavailable));
        reader.readAsDataURL(new Blob([bytes], { type: item.mimeType }));
    });
    const image = new Image();

    await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve();
        image.onerror = () => reject(Error(unavailable));
        image.src = data;
    });
    signal.throwIfAborted();
    if (image.naturalWidth * image.naturalHeight > 16000000) throw Error(unavailable);
    return { path: '@cms/' + item.id + '/' + hash, data, alt: item.alt?.slice(0, 500) ?? '' };
}
type Photos = Record<number, { path: string; devices?: Record<string, { path: string }> }>;
export function photoPaths(images: Photos) {
    return Object.values(images).flatMap((photo) => [
        photo.path,
        ...Object.values(photo.devices ?? {}).map((p) => p.path),
    ]);
}
export function mediaIds(images: Photos) {
    if (!images || typeof images !== 'object' || Object.keys(images).length > 500) throw Error(unavailable);
    const keys = new Set(photoPaths(images).filter((p) => p.startsWith('@cms/')));
    if (keys.size > 8) throw Error(t('Choose up to 8 different images from the media library.'));
    return Array.from(keys, (path) => {
        const match = /^@cms\/([1-9]\d{0,14})\/[a-f0-9]{64}$/.exec(path);
        if (!match) throw Error(unavailable);
        return { path, id: Number(match[1]) };
    });
}
