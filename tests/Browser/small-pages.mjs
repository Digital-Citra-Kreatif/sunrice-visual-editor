// Small invented pages, each with one thing that used to go wrong when it was imported. For every
// text it compares where it stands and how it looks in the file and on the new page.
//
//   npm run test:bridge
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const base = '*{box-sizing:border-box;margin:0}body{font:16px/1.5 Arial,sans-serif;color:#223344}img,svg{display:block}ul{list-style:none;padding:0}';
const pages = {
    // A drawing beside one that is hidden, like a menu sign and a cross: only the one that shows comes along.
    drawings: {
        css: '.off{display:none}section{padding:60px;background:#ffeedd;color:#660022}h1{font-size:60px}.row{display:grid;grid-template-columns:1fr 1fr 1fr;gap:20px}.row div{background:#660022;color:#ffffff;padding:40px}',
        body: '<section><h1>Prices</h1><div class="row"><div><p>First</p></div><div><p>Second</p></div><div><p>Third</p></div></div><div><svg class="turn on" viewBox="0 0 40 40" width="40"><path d="M4 10h32v4H4zM4 26h32v4H4z"/></svg><svg class="turn off" viewBox="0 0 40 40" width="40"><path d="M4 4h6l26 32h-6z"/></svg></div></section>',
        check({ same, now, drawings }) {
            assert.equal(drawings, 1, 'The hidden drawing stays hidden');
            same(['Prices', 'First', 'Second', 'Third']);
            assert.ok(now.Second.x > now.First.x, 'Cards beside each other');
        },
        widths: [1440],
    },
};

const { outputFiles } = await build({
    stdin: { contents: `export { localPage } from './localDocument'; export { compare } from './compare';`, resolveDir: new URL('../../resources/js/layout', import.meta.url).pathname, loader: 'ts' },
    // As strict as the modules of the admin are.
    bundle: true, write: false, format: 'iife', globalName: 'editor', banner: { js: '"use strict";' },
});
// The stylesheet of the page format itself, on the parts as the import sends them.
const edition = readFileSync(new URL('../../resources/css/edition-3.css', import.meta.url), 'utf8')
    .replaceAll('.sve-layout.sve-inline-page', 'body').replace(/ ?> \.sve-sheet|\.sve-sheet /g, ' ').replaceAll('.sv-edition-3', '[data-edition="3"]').replaceAll('.sv-element', ':is(body *)').replaceAll('.sv-shape', '[data-shape]').replaceAll('.sv-flow-rail', '[data-flow=rail]');
const channel = process.env.BROWSER_CHANNEL ?? 'chrome';
const browser = await chromium.launch(channel === 'bundled' ? {} : { channel });
try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.route('**/*', route => route.request().url() === 'https://editor.test/' ? route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }) : route.abort());
    await page.goto('https://editor.test/');
    await page.addScriptTag({ content: outputFiles[0].text.replace('var editor', 'window.editor') });
    for (const [name, { css, body, check, head = '', files = {}, widths = [1440, 390] }] of Object.entries(pages)) {
        if (process.argv[2] && process.argv[2] !== name) continue;
        const seen = await page.evaluate(async ([css, body, head, extra, edition, widths]) => {
            const sheet = Object.assign(document.createElement('canvas'), { width: 1200, height: 800 });
            const pen = sheet.getContext('2d');
            pen.fillStyle = '#88aacc';
            pen.fillRect(0, 0, 1200, 800);
            const picture = await new Promise(done => sheet.toBlob(done, 'image/png'));
            const html = '<!doctype html><html><head>' + head + '<style>' + css + '</style></head><body>' + body + '</body></html>';
            const files = [new File([html], 'index.html', { type: 'text/html' }), new File([picture], 'a.png', { type: 'image/png' }), ...Object.entries(extra).map(([name, text]) => new File([text], name))];
            for (const file of files) Object.defineProperty(file, 'webkitRelativePath', { value: 'site/' + file.name });
            const doc = await window.editor.localPage(files), screens = { phone: 767, tablet: 1023 };
            await doc.measure(screens);
            const made = doc.page({ values: doc.parts.map(part => part.value), design: { text: {}, images: {} }, fields: Object.fromEntries(doc.images.map((_, i) => [i, 'photo' + i])), widths: screens, adapt: true });
            const { html: out, files: sheets } = JSON.parse(made.body);
            const draw = async (text, width) => {
                const frame = document.createElement('iframe');
                frame.style.cssText = 'width:' + width + 'px;height:900px;border:0';
                document.body.append(frame);
                const view = frame.contentDocument;
                view.write(text);
                for (const img of view.images) { img.src = sheet.toDataURL(); await img.decode(); }
                return frame;
            };
            // The site has the font of the file here, so that lines break where they did.
            const styles = 'body{margin:0}body *{font-family:Arial,sans-serif!important}' + edition + sheets[0].css.replace(/(grid-(?:row|column):\d+) (\d+)/g, '$1 / $2');
            const looks = frame => {
                const view = frame.contentDocument, found = {};
                for (const walk = view.createTreeWalker(view.body, 4); walk.nextNode();) {
                    const node = walk.currentNode, el = node.parentElement, text = node.data.replace(/\s+/g, ' ').trim();
                    if (!text || el.closest('style,script,svg') || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
                    const range = view.createRange();
                    range.selectNodeContents(node);
                    const box = range.getBoundingClientRect(), style = frame.contentWindow.getComputedStyle(el);
                    if (box.width < 2) continue;
                    el.scrollIntoView({ block: 'center' });
                    const line = range.getClientRects()[0], top = view.elementFromPoint(line.x + line.width / 2, line.y + line.height / 2);
                    frame.contentWindow.scrollTo(0, 0);
                    found[text] ??= { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height), color: style.color, size: parseFloat(style.fontSize), weight: Number(style.fontWeight), align: style.textAlign.replace('start', 'left'), under: !top || !(el.contains(top) || top.contains(el)), last: Math.round(range.getClientRects()[range.getClientRects().length - 1].x) };
                }
                return found;
            };
            const result = { report: made.report, counts: made.counts, notes: doc.notes, unread: made.plan?.unread, on: {} };
            for (const width of widths) {
                const [one, two] = [await draw(html, width), await draw('<!doctype html><style>' + styles + '</style>' + out.replace(/<link[^>]*>/, ''), width)];
                const view = two.contentDocument;
                result.on[width] = { was: looks(one), now: looks(two), long: [one, two].map(frame => frame.contentDocument.documentElement.scrollHeight), wide: view.documentElement.scrollWidth, drawings: view.querySelectorAll('[data-emblem]').length,
                    menu: Array.from(view.querySelectorAll('[data-menu]')).filter(el => el.offsetWidth).map(el => { const { x, y, width, height } = el.getBoundingClientRect(); return { x, y, width, height }; }) };
                one.remove(); two.remove();
            }
            return result;
        }, [base + css, body, head, files, edition, widths]);
        if (process.env.SHOW) console.log(name, JSON.stringify(seen, null, 1));
        for (const width of widths) {
            const own = seen.on[width], at = name + ' at ' + width + ': ';
            assert.ok(own.wide <= width, at + 'nothing beside the page');
            /** These words stand where they did, and look as they did. */
            const same = (texts, { move = 6 } = {}) => {
                for (const text of texts) {
                    const [a, z] = [own.was[text], own.now[text]];
                    assert.ok(a && z, at + '“' + text + '” is there');
                    assert.deepEqual([z.color, z.size, z.weight, z.under], [a.color, a.size, a.weight, a.under], at + 'the look of “' + text + '”');
                    assert.ok(Math.abs(a.x - z.x) <= move && Math.abs(a.y - z.y) <= move, at + '“' + text + '” stands at ' + [z.x, z.y] + ', and in the file at ' + [a.x, a.y]);
                }
            };
            check({ ...seen, ...own, width, at, same });
        }
    }
    // A frame that is wider than the window, sent by hand, is cut off at its edge.
    if (!process.argv[2]) {
        const published = ['layout-inline', 'fragment', 'edition-3'].map(name => readFileSync(new URL('../../resources/css/' + name + '.css', import.meta.url), 'utf8')).join('');
        const wide = await page.evaluate(css => {
            const frame = document.createElement('iframe');
            frame.style.cssText = 'width:390px;height:900px;border:0';
            document.body.append(frame);
            frame.contentDocument.write('<!doctype html><style>' + css + '</style><div class="sve-layout sve-inline-page"><div class="sve-sheet"><div class="sv-element sv-edition-3" style="width:1920px;margin-left:200px"><p class="sv-element">Text</p></div></div></div>');
            return frame.contentDocument.documentElement.scrollWidth;
        }, published);
        assert.equal(wide, 390, 'A wide frame does not make the page scroll sideways');
    }
    console.log('Small pages: ' + Object.keys(pages).length + ' faults of before stay away.');
} finally {
    await browser.close();
}
