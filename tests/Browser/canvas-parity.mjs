import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

// The canvas shows what visitors get: the same draft on the canvas and as the page renders it,
// layer by layer. Needs a disposable loopback layout lab with
// import and one published image field.
const site = process.env.BASE_URL;
if (!site || !['127.0.0.1', 'localhost'].includes(new URL(site).hostname)) throw new Error('Use a disposable loopback layout workbench.');
const layout = site + '/admin/visual-editor/layout';
const browser = await chromium.launch({ channel: 'chrome' });
try {
    const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    await page.goto(site + '/admin/login');
    await page.locator('#email').fill('designer@example.com');
    await page.locator('#password').fill('Sunrice-Demo-2026!');
    await Promise.all([page.waitForURL(url => !url.pathname.endsWith('/login')), page.locator('button[type=submit]').click()]);
    await page.goto(layout);

    // Each part is one the canvas used to draw differently: a preset over an imported style, the
    // phone menu, links that lead somewhere, and links side by side in a narrow column.
    const html = `<div><header data-masthead="inset"><a href="/">Sigana</a><nav><a href="/tentang">Tentang</a><a href="/layanan">Layanan</a></nav></header>
        <main><section data-cover="center"><img src="PHOTO" alt=""/><div><h2>Ruang kerja</h2><a href="/visit">Kunjungi</a></div></section>
        <div data-flow="steps"><article><h3>Satu</h3><p>Rencana</p></article><article><h3>Dua</h3><p>Bangun</p></article></div>
        <div class="near"><a href="/a">Gerbang tol</a><a href="/b">Pusat belanja</a><a href="/c">Rumah sakit terdekat</a><a href="">Tanpa alamat</a></div></main>
        <footer data-flow="directory"><div><p>Kontak</p><a href="tel:+628001000420">0800 1000 420</a></div></footer></div>`;
    const css = '*{margin:0} article{margin:0;padding:0} p{color:#334455} .near{padding:20px;font-size:21px} .near a{font-weight:600} @media (max-width:767px){.near{font-size:17px}}';
    const draft = await page.evaluate(async ([html, css]) => {
        const { props } = JSON.parse(document.querySelector('script[data-page]')?.textContent || document.querySelector('[data-page]').dataset.page);
        html = html.replace('PHOTO', Object.keys(props.inline.images)[0]);
        const xsrf = decodeURIComponent((document.cookie.match(/XSRF-TOKEN=([^;]+)/) ?? [])[1] ?? '');
        const body = JSON.stringify({ html: '<link rel="stylesheet" href="page.css"/>' + html, files: [{ name: 'page.css', css }] });
        const send = async ticket => (await fetch(location.pathname + '/import', { method: 'POST', body, headers: {
            'Content-Type': 'text/plain', Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest', 'X-XSRF-TOKEN': xsrf, ...(ticket && { 'X-Confirm-Import': ticket }),
        } })).json();
        const review = await send();
        if (!review.ticket) throw Error(review.message);
        const { workspace, revision } = await send(review.ticket);
        const get = async url => (await fetch(url, { headers: { Accept: 'application/json' } })).json();
        const { url } = await get(location.pathname + '/preview-link?copy=' + workspace + '&revision=' + revision);
        return { workspace, ...await get(url) };
    }, [html, css]);
    await page.goto(layout + '?copy=' + draft.workspace);
    await page.locator('.sv-stage .sv-element').first().waitFor();
    const visitor = await context.newPage();
    await visitor.goto(site + '/robots.txt');
    await visitor.setContent('<!doctype html><style>body{margin:0}' + draft.css + '</style>' + draft.html);

    const read = () => {
        const root = document.querySelector('.sv-stage .sve-sheet') ?? document.querySelector('.sve-sheet');
        let zoom = 1;
        for (let at = root; at; at = at.parentElement) zoom *= Number(getComputedStyle(at).zoom) || 1;
        return Array.from(root.querySelectorAll('.sv-element, .sv-menu, .sv-menu *')).filter(element => element.checkVisibility()).map(element => {
            const style = getComputedStyle(element);
            const keys = ['color', 'backgroundColor', 'fontSize', 'fontWeight', 'fontFamily', 'textAlign', 'textDecorationLine', 'display', 'paddingTop', 'paddingLeft', 'marginTop', 'marginBottom'];
            return { name: element.localName + ' “' + element.textContent.replace(/\s+/g, ' ').trim().slice(0, 20) + '”', height: element.getBoundingClientRect().height / zoom, ...Object.fromEntries(keys.map(key => [key, style[key]])) };
        });
    };
    // The canvas is drawn smaller to fit, and rounds each line: 2 px a layer, and 2 in a thousand.
    for (const width of [1440, 768, 390]) {
        await page.locator('select').filter({ has: page.locator('option[value="1440"]') }).first().selectOption(String(width));
        await visitor.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(500);
        if (width === 390) for (const menu of [page.locator('.sv-stage .sv-menu > summary'), visitor.locator('.sv-menu > summary')]) await menu.click();
        const [canvas, visited] = [await page.evaluate(read), await visitor.evaluate(read)];
        assert.equal(canvas.length, visited.length);
        canvas.forEach(({ height, ...style }, i) => {
            const { height: seen, ...public_ } = visited[i];
            assert.deepEqual(style, public_, width + ' px');
            assert.ok(Math.abs(height - seen) <= 2 + seen / 500, `${width} px, ${style.name}: ${height} on the canvas, ${seen} for visitors`);
        });
    }
    // A selected layer that inherits its size: the toolbar follows it to the next screen.
    await page.locator('.sv-stage').getByText('Gerbang tol').click();
    const size = page.getByRole('group', { name: 'Style on the canvas' }).getByLabel('Text size', { exact: true });
    for (const [width, seen] of [[1440, '21'], [390, '17'], [1440, '21']]) {
        await page.locator('select').filter({ has: page.locator('option[value="1440"]') }).first().selectOption(String(width));
        await page.waitForTimeout(300);
        assert.equal(await size.getAttribute('placeholder'), seen, 'The text size in the toolbar at ' + width + ' px.');
    }
    console.log('Canvas parity: the same look and height for every layer at 1440, 768 and 390 px.');
} finally {
    await browser.close();
}
