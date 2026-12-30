import { t } from '../lib/i18n.ts';
export type KitPage = { name: string; html: string; files: { name: string; css: string }[] };

export async function readKit(input: File[]): Promise<KitPage[]> {
    if (!input.length || input.length > 18 || input.reduce((sum, file) => sum + file.size, 0) > 500000)
        throw new Error(t('Choose up to 500 KB of HTML and CSS.'));
    const names = new Set<string>();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const pages = new Map<string, string>();
    const sheets = new Map<string, string>();
    for (const file of input) {
        const key = file.name.toLowerCase();
        if (!/^[a-z0-9_-][a-z0-9_.-]{0,90}\.(html|css)$/i.test(file.name) || names.has(key) || !file.size || file.size > 100000)
            throw new Error(t('Choose HTML and CSS files of up to 100 KB each. Give every file its own name, with only letters, digits, dots, hyphens and underscores.'));
        names.add(key);
        const text = decoder.decode(await file.arrayBuffer()).trim();
        if (!text) throw new Error(t(':file is empty.', { file: file.name }));
        if (key.endsWith('.css')) sheets.set(file.name, text);
        else pages.set(file.name, text);
    }
    const header = pages.get('_header.html') ?? '';
    const footer = pages.get('_footer.html') ?? '';
    pages.delete('_header.html');
    pages.delete('_footer.html');
    if (!pages.size || pages.size > 8 || sheets.size > 8)
        throw new Error(t('Choose 1–8 pages and up to 8 stylesheets.'));
    const used = new Set<string>();
    const result = Array.from(pages, ([name, body]) => {
        const html = [header, body, footer].join('\n');
        // Only select candidate files. The isolated server parser validates every link and rule.
        const linked = new Set<string>();
        for (const [tag] of html.matchAll(/<link\b[^<>]*>/g)) {
            const href = /\shref\s*=\s*(["'])([^"']+)\1/.exec(tag)?.[2];
            if (href) linked.add(href.split('/').pop()!);
        }
        const files = [];
        for (const [filename, css] of sheets) {
            if (linked.has(filename)) {
                files.push({ name: filename, css });
                used.add(filename);
            }
        }
        return { name, html, files };
    });
    for (const file of sheets.keys()) if (!used.has(file)) throw new Error(t('No page uses :file. Take it out, or link to it from a page.', { file }));
    return result;
}

export function kitPayload(page: KitPage, paths: string[] = [], matches: Record<string,string> = {}) {
    const images = Object.fromEntries(paths.map(path => [path, matches[path]]));
    const payload = JSON.stringify({ html: page.html, files: page.files, images });
    if (new TextEncoder().encode(payload).length > 100000) throw new Error(t(':file is larger than 100 KB together with the files it shares.', { file: page.name }));
    return payload;
}
