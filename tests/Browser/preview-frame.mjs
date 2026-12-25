// The frame a preview is drawn in, in a real browser: a style attribute counts there, and neither
// it nor anything else in the page can load from another site or run a script.
//
//   npm run test:bridge
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const { outputFiles: [script] } = await build({ entryPoints: ['resources/js/layout/previewFrame.ts'], bundle: true, write: false, format: 'iife', globalName: 'frames' });
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const nonce = 'c2VjcmV0LW5vbmNl';
// The first is the site with its panel, the second is somebody else's, which hears of everything it is asked.
const asked = [[], []];
const [site, other] = await Promise.all(asked.map(async (list, index) => {
    const server = createServer((request, response) => {
        list.push(request.url);
        if (request.url.startsWith('/panel')) return response.writeHead(200, { 'Content-Type': 'text/html', ...(request.url === '/panel/strict' && {
            'Content-Security-Policy': `default-src 'self'; style-src 'self' 'nonce-${nonce}'; style-src-attr 'unsafe-inline'; script-src 'self' 'nonce-${nonce}'` }) }).end(`<!doctype html><script nonce="${nonce}">window.addEventListener('message', event => { window.heard = event.data; });${script.text}</script>`);
        response.writeHead(200, { 'Content-Type': 'image/png', 'Access-Control-Allow-Origin': '*' }).end(pixel);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    return { server, url: (index ? 'http://localhost:' : 'http://127.0.0.1:') + server.address().port };
}));

const ways = ['background:url(U)', 'background-image:image-set(url(U) 1x)', 'background-image:-webkit-image-set(url(U) 1x)', 'background-image:cross-fade(url(U), url(U), 50%)',
    'border:5px solid;border-image:url(U) 1', 'display:list-item;list-style-image:url(U)', 'cursor:url(U),auto', 'content:url(U)', 'mask-image:url(U)', '-webkit-mask-image:url(U)',
    '-webkit-box-reflect:below 0 url(U)', 'filter:url(U#f)', 'backdrop-filter:url(U#f)', 'clip-path:url(U#c)', 'float:left;shape-outside:url(U)', 'offset-path:url(U#p)', 'fill:url(U#p)', 'marker-start:url(U#m)',
    '--address:url(U);background:var(--address)', 'background:url(javascript:parent.postMessage(1,`*`))', 'width:expression(parent.postMessage(1,`*`))', 'behavior:url(U)', '-moz-binding:url(U#x)',
    '}</style><script>parent.postMessage(1,`*`)</script><style>*{background:url(U)', '@import url(U);color:red', 'src:url(U);font-family:x'];
const html = address => '<p><b id="logo" style="display:inline-block;width:20px;margin-inline-end:8px"></b><span id="after">Name</span></p>'
    + ways.map((way, index) => `<div class="way" style="${way.replaceAll('U', address + '/way-' + index)}">Text</div><svg width="9" height="9"><path d="M0 0h9v9" style="${way.replaceAll('U', address + '/svg-' + index)}"/></svg>`).join('')
    + `<img src="${address}/picture" onerror="parent.postMessage(1,'*')" onload="parent.postMessage(1,'*')"><img src=x onerror="parent.postMessage(1,'*')"><script>parent.postMessage(1,'*')</script><script src="${address}/script"></script>`
    + `<link rel="stylesheet" href="${address}/sheet"><style>body{background:url(${address}/own-style)}</style><a href="javascript:parent.postMessage(1,'*')" id="link">Link</a><iframe src="${address}/frame"></iframe>`;

const browser = await chromium.launch(process.env.BROWSER_CHANNEL === 'bundled' ? {} : { channel: process.env.BROWSER_CHANNEL ?? 'chrome' });
try {
    // With the panel's own policy around it; without one; and with the frame's policy alone, as if its sandbox let scripts run.
    for (const [path, sandbox] of [['/panel/strict', ''], ['/panel/open', ''], ['/panel/open', 'allow-scripts allow-same-origin']]) {
        const page = await browser.newPage();
        await page.goto(site.url + path);
        const draw = async address => {
            asked[0].length = asked[1].length = 0;
            await page.evaluate(({ html, nonce, sandbox }) => new Promise(resolve => {
                document.querySelector('iframe')?.remove();
                const frame = Object.assign(document.body.appendChild(document.createElement('iframe')), { width: 800, height: 1200, onload: resolve });
                frame.setAttribute('sandbox', sandbox);
                frame.srcdoc = frames.frameDocument({ html, css: '.way{height:9px}' }, location.origin, nonce);
            }), { html: html(address), nonce: path === '/panel/strict' ? nonce : '', sandbox });
            const frame = page.frames().find(item => item.parentFrame() === page.mainFrame());
            // Hovering asks for a pointer's picture.
            await page.locator('iframe').hover();
            await page.waitForTimeout(300);
            const gap = await frame.evaluate(() => document.querySelector('#after').getBoundingClientRect().left - document.querySelector('#logo').getBoundingClientRect().right);
            assert.equal(await page.evaluate(() => window.heard), undefined, 'No script ran');
            return gap;
        };
        assert.equal(await draw(other.url), 8, 'The space beside the logo is there: ' + path);
        assert.deepEqual(asked[1], [], 'Nothing was asked of another site');
        // The same ways do load the site's own pictures: they were real ways.
        await draw(site.url);
        assert.ok(asked[0].filter(url => /^\/(way|svg)-/.test(url)).length >= 8, 'Styles were read: ' + asked[0]);
        assert.deepEqual(asked[0].filter(url => /script|sheet|frame/.test(url)), []);
        await page.close();
    }
    console.log('A preview shows style attributes, and loads and runs nothing from outside.');
} finally {
    await browser.close();
    site.server.close();
    other.server.close();
}
