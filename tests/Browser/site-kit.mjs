import { selectChoice } from './panel.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium, firefox, webkit } from 'playwright-core';

const base = process.env.BASE_URL;
if (!base || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Use a disposable loopback import fixture.');
const dir = process.env.EVIDENCE_DIR ?? '/tmp/sve-import';
await mkdir(dir, { recursive: true });
const engine = process.env.KIT_BROWSER ?? 'chrome';
assert.ok(['chrome', 'firefox', 'webkit'].includes(engine));
const browser = engine === 'chrome' ? await chromium.launch({ channel: 'chrome' })
    : await (engine === 'firefox' ? firefox : webkit).launch();
const viewport = { width: 1440, height: 940 };
const auth = await browser.newPage();
try {
    await auth.goto(base + '/admin/login');
    await auth.locator('#email').fill('designer@example.com');
    await auth.locator('#password').fill('Sunrice-Demo-2026!');
    await Promise.all([auth.waitForURL(url => !url.pathname.endsWith('/login')), auth.locator('button[type=submit]').click()]);
    const page = await browser.newPage({ viewport, storageState: await auth.context().storageState(),
        ...(process.env.RECORD_IMPORT && { recordVideo: { dir, size: viewport } }) });
    page.setDefaultTimeout(30000);
    const shot = async name => {
        await page.screenshot({ path: dir + '/' + name + '.png' });
        if (process.env.RECORD_IMPORT) await page.waitForTimeout(1150);
    };
    const button = name => page.getByRole('button', { name, exact: true });
    const original = base + '/admin/visual-editor/layout?copy=' + crypto.randomUUID();
    await page.goto(original);
    const initial = await page.locator('.sv-stage').innerText();
    const targets = !!process.env.KIT_PAGES;
    let writes = 0;
    await page.route('**/layout/import*', async route => {
        if (route.request().headers()['x-confirm-import'] && ++writes === 2)
            return route.fulfill({ status: 503, json: { message: 'Try again' } });
        return route.continue();
    });
    await button('Import HTML').click();
    await button('Import several pages').click();
    const file = (name, text) => ({name, mimeType:'text/plain', buffer:Buffer.from(text)});
    await page.locator('.sv-import input[type=file]').setInputFiles([
        file('_header.html','<link rel="stylesheet" href="base.css"><header><p>TIDELINE GROWERS</p></header>'),
        file('home.html',(targets ? '<img src="images/shore.jpg" alt="Coast">' : '') + '<main><h1>Coastal seeds</h1><p>Grown for salt and wind.</p></main>'),
        file('about.html','<main><h1>Our farm</h1><p>Meet our growers.</p></main>'),
        file('_footer.html',targets ? '<footer><p>North Coast</p></footer>' : '<footer><img src="images/shore.jpg" alt="Coast"><p>North Coast</p></footer>'),
        file('base.css','header,footer{background-color:#123c30;color:#ffffff;padding:16px}main{padding:32px;background-color:#e5eedc}h1{color:#163e31;font-size:42px}'),
    ]);
    await selectChoice(page.locator(".sv-import [role=combobox]"), "garden");
    await button("Review pages").click();
    await page.locator('.sv-proof, .sv-import [role=alert]').first().waitFor();
    assert.equal(await page.locator('.sv-import [role=alert]').count(), 0, await page.locator('.sv-import').innerText());
    await button('about.html').click();
    if (targets) await page.getByText('→ /about · en').waitFor();
    await shot('kit');
    assert.equal(writes, 0);
    await button('Create private drafts').click();
    await page.getByText('about.html · Try again').waitFor();
    await button('Retry remaining drafts').click();
    await page.getByText('Pages · 2 of 2 created').waitFor();
    assert.equal(writes, 3);
    const links = await page.locator('.sv-import a[target=_blank]').evaluateAll(nodes => nodes.map(n => n.href));
    assert.equal(new Set(links).size, 2);
    await button('Close').click();
    assert.equal(await page.locator('.sv-stage').innerText(), initial);
    for (const [i, link] of links.entries()) {
        await page.goto(link);
        const stage = page.locator('.sv-stage');
        await stage.getByText(i ? 'Our farm' : 'Coastal seeds').waitFor();
        assert.match(await stage.innerText(), /North Coast/);
        if (targets) {
            assert.ok(new URL(link).searchParams.has('kit'));
            assert.ok((await page.locator('.sv-work h1').first().innerText()).startsWith(i ? '/about' : 'Home'));
            if (i) {
                await stage.locator('h1').first().press('Enter');
                await stage.locator('h1[role=textbox]').waitFor();
                assert.ok(await stage.locator('h1').first().evaluate(node => node.isContentEditable));
                await page.keyboard.type('Our coastal farm');
                const saved = page.waitForResponse(r => r.url().includes('/layout/save'));
                await page.keyboard.press('Enter');
                assert.equal((await saved).status(), 200);
                await page.getByText('Draft saved', { exact: true }).waitFor();
                await page.reload();
                await stage.getByText('Our coastal farm').waitFor();
                await shot('about');
                await button('Compare').click();
                await page.frameLocator('iframe[title=Proposed]').getByText('Our coastal farm').waitFor();
            }
        }
    }
    console.log('Site kit passed');
} finally {
    await browser.close();
}
