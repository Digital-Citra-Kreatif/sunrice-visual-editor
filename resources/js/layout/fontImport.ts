import { layoutRequest, type Inline } from './model.ts';

// Hash locally. Only exact matches for used families may leave the browser.
export async function importFonts(files: Map<string, File>, families: string[], catalog: NonNullable<Inline['fontImport']>) {
    const pending = new Set(catalog.faces.filter(face => families.includes(face.family)).map(face => face.sha256));
    if (!pending.size) return [];
    if (new URL(catalog.url, location.href).origin !== location.origin) throw Error('Invalid font destination.');
    let installed = 0, budget = 4 * 1024 * 1024;
    for (const [name, file] of files) {
        if (!pending.size || !crypto.subtle) break;
        if (!/\.woff2$/i.test(name) || file.size > 524288 || file.size < 48 || file.size > budget) continue;
        budget -= file.size;
        const bytes = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
        const hash = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
        if (!pending.delete(hash)) continue;
        const result = await layoutRequest<{ sha256: string }>(catalog.url, file);
        if (result.sha256 !== hash) throw Error('Could not confirm font installation.');
        installed++;
    }
    return [
        ...(installed ? ['Installed approved font files: ' + installed] : []),
        ...(pending.size ? ['Missing approved font files: ' + pending.size + '. Check fallback typography.'] : []),
    ];
}
