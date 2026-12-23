import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
if (!process.argv[2] || !process.argv[3]) throw Error('Supply trusted fixture root and fresh output directory');
const compiled = await build({
    entryPoints: ['resources/js/layout/localDocument.ts'],
    bundle: true,
    globalName: 'Importer',
    write: false,
});
const root = path.resolve(process.argv[2]),
    out = process.argv[3];
if (fs.existsSync(out)) throw Error('Use a fresh output directory');
const sites = fs
    .readdirSync(root)
    .sort()
    .filter((name) => fs.existsSync(path.join(root, name, 'index.html')));
if (!sites.length) throw Error('No fixture sites');
for (const name of sites) {
    const dir = path.join(root, name);
    if (
        !/^[a-zA-Z0-9_-]+$/.test(name) ||
        fs.lstatSync(dir).isSymbolicLink() ||
        fs.readdirSync(dir, { recursive: true, withFileTypes: true }).some((e) => e.isSymbolicLink())
    )
        throw Error('Use simple names and no symlinks');
}
const b = await chromium.launch({ channel: 'chrome' });
try {
    fs.mkdirSync(out, { recursive: true });
    const host = await b.newPage();
    const unexpected = [];
    await host.route('**/*', (r) => {
        if (r.request().url() === 'https://host.invalid/')
            return r.fulfill({
                contentType: 'text/html',
                body: '<input type=file webkitdirectory><iframe sandbox=""></iframe>',
            });
        unexpected.push(true);
        return r.abort();
    });
    await host.goto('https://host.invalid/');
    await host.addScriptTag({ content: compiled.outputFiles[0].text });
    for (const name of sites) {
        const dir = path.join(root, name);
        await host.locator('input').setInputFiles(dir);
        const result = await host.evaluate(async () => {
            const start = performance.now(),
                p = await Importer.localPage([...document.querySelector('input').files]),
                v = p.parts.map((t) => t.value);
            const html = p.render(v);
            const i = p.parts.findIndex((t) => t.tag === 'h1');
            if (i >= 0) v[i] = 'Edited & <test>';
            if (i >= 0 && !p.render(v).includes('Edited &amp; &lt;test&gt;')) throw Error('Edit failed');
            window.output = html;
            return { ms: performance.now() - start, parts: v.length, bytes: html.length, warnings: p.notes.length };
        });
        const doc = await host.evaluate(() => window.output);
        const orig = await b.newPage({ javaScriptEnabled: false, reducedMotion: 'reduce' }),
            copy = await b.newPage({ javaScriptEnabled: false, reducedMotion: 'reduce' });
        await orig.route('**/*', (route) => {
            const url = new URL(route.request().url()),
                f = path.resolve(dir, '.' + decodeURIComponent(url.pathname));
            return url.origin === 'https://fixture.invalid' &&
                f.startsWith(dir + '/') &&
                fs.existsSync(f) &&
                fs.statSync(f).isFile()
                ? route.fulfill({ path: f })
                : route.abort();
        });
        await copy.route('**/*', (r) => {
            unexpected.push(true);
            return r.abort();
        });
        for (const [width, height] of [
            [1440, 900],
            [390, 844],
        ]) {
            await Promise.all(
                [orig, copy].map(async (p, i) => {
                    await p.setViewportSize({ width, height });
                    if (!i) await p.goto('https://fixture.invalid/index.html');
                    else await p.setContent(doc);
                    await p.evaluate(async () => {
                        for (const img of document.images) img.loading = 'eager';
                        await document.fonts.ready;
                        await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
                    });
                    await p.screenshot({
                        path: out + '/' + name + '-' + width + '-' + i + '.png',
                        fullPage: true,
                        animations: 'disabled',
                        timeout: 20000,
                    });
                }),
            );
        }
        await orig.close();
        await copy.close();
        console.log(JSON.stringify({ name, ...result, requests: unexpected.length }));
        if (unexpected.length) throw Error('Unexpected network access');
    }
} finally {
    await b.close();
}
