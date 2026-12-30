import { t } from '../lib/i18n.ts';
import { layoutRequest, type Inline } from './model.ts';

// Hash locally. Only exact matches for used families may leave the browser.
export async function importFonts(files: Map<string, File>, families: string[], catalog: NonNullable<Inline['fontImport']>) {
    const pending = new Set(catalog.faces.filter(face => families.includes(face.family)).map(face => face.sha256));
    if (!pending.size) return [];
    if (new URL(catalog.url, location.href).origin !== location.origin) throw Error(t('The fonts could not be added. Reload the page and try again.'));
    let installed = 0, budget = 4 * 1024 * 1024;
    for (const [name, file] of files) {
        if (!pending.size || !crypto.subtle) break;
        if (!/\.woff2$/i.test(name) || file.size > 524288 || file.size < 48 || file.size > budget) continue;
        budget -= file.size;
        const bytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
        const hash = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
        if (!pending.delete(hash)) continue;
        const result = await layoutRequest<{ sha256: string }>(catalog.url, file);
        if (result.sha256 !== hash) throw Error(t('The fonts could not be added. Reload the page and try again.'));
        installed++;
    }
    return [
        ...(installed ? [t('Font files added to the site: :count', { count: installed })] : []),
        ...(pending.size ? [t('Font files not found in the folder: :count. Check how the text looks without them.', { count: pending.size })] : []),
    ];
}
