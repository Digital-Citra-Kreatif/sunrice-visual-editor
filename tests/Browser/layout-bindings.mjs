import { selectChoice } from './panel.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const base = process.env.BASE_URL;
if (!base || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Use a disposable loopback import fixture.');
const dir = process.env.EVIDENCE_DIR ?? '/tmp/sve-import';
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const viewport = { width: 1440, height: 940 };
const auth = await browser.newPage();
try {
    await auth.goto(base + '/admin/login');
    await auth.locator('#email').fill('designer@example.com');
    await auth.locator('#password').fill('Sunrice-Demo-2026!');
    await Promise.all([auth.waitForURL(url => !url.pathname.endsWith('/login')), auth.locator('button[type=submit]').click()]);
    const page = await browser.newPage({ viewport, storageState: await auth.context().storageState(),
        ...(process.env.RECORD_IMPORT && { recordVideo: { dir, size: viewport } }) });
    page.setDefaultTimeout(15000);
    const shot = async name => {
        await page.screenshot({ path: dir + '/' + name + '.png' });
        if (process.env.RECORD_IMPORT) await page.waitForTimeout(1100);
    };
    const route = base + '/admin/visual-editor/layout';
    const workspace = 'f5ed1700-' + crypto.randomUUID().slice(9);
    const node = (type, title, caption = '', extra = {}) => ({
        type, title, caption, id: crypto.randomUUID(), field: null, media: null, spacing: 'normal', children: [], ...extra,
    });
    const tree = [
        node('fragment', 'Seeds for coastal gardens', '', { element: 'h1', paint: { color: ['hex','125743'] } }),
        node('fragment', '', 'From our nursery on the dunes.', { element: 'p', paint: { color: ['hex','333'] } }),
        node('card-group', 'From the greenhouse', '', { children: [node('card', 'Original card', 'Saved locally')] }),
        node('image', '', 'On the coast', {field:'garden',media:2}),
    ];
    const headers = { Accept: 'application/json', 'X-XSRF-TOKEN': decodeURIComponent((await page.context().cookies()).find(c => c.name === 'XSRF-TOKEN').value) };
    const seed = await page.request.post(route + '/save', { headers, data: { workspace, base:null, operation:crypto.randomUUID(), tree } });
    assert.equal(seed.status(),200,await seed.text());
    await page.goto(route + '?copy=' + workspace);
    let scope;
    page.on('request', request => {
        if (request.url() === route + '/save') scope = request.postDataJSON().scope;
    });
    const stage = page.locator('.sv-stage');
    const inspect = page.getByLabel('Settings of the selected layer', { exact:true });
    const button = name => page.getByRole('button',{name,exact:true});
    const saved = () => page.getByText('Draft saved',{exact:true}).waitFor();
    const title = stage.locator('h1');
    await title.click();
    await selectChoice(inspect.getByLabel('Published heading'), 'intro');
    assert.equal(await title.textContent(),'A field guide to coastal gardens');
    assert.equal(await title.getAttribute('contenteditable'),'false');
    await shot('heading');
    await button('Undo').click();
    assert.equal(await title.textContent(),tree[0].title);
    await button('Redo').click();
    await stage.locator('h2').click();
    const cards = inspect.getByLabel('Published cards');
    await selectChoice(cards, 'harvest');
    const crops = ['Dune carrots','Coastal kale','Sea fennel'];
    assert.deepEqual(await stage.locator('h3').allTextContents(),crops);
    await saved();
    await shot('cards');
    await page.reload();
    await stage.getByText('Sea fennel').waitFor();
    await button('Mobile').click();
    await shot('phone');
    await button('Compare').click();
    const proposed = page.frameLocator('iframe[title=Proposed]');
    await proposed.getByText('Sea fennel').waitFor();
    assert.deepEqual(await proposed.locator('h3').allTextContents(),crops);
    assert.equal(await proposed.locator('h1').textContent(),'A field guide to coastal gardens');
    await shot('preview');
    await button('Compare').click();
    await stage.locator('h2').click();
    await selectChoice(cards, '');
    await stage.getByText('Original card').waitFor();
    await button('Desktop').click();
    const image = stage.locator('img');
    const original = await image.getAttribute('src');
    await image.click();
    await inspect.getByRole('button', { name: /cover/ }).click();
    assert.notEqual(await image.getAttribute('src'), original);
    await saved();
    await shot('media');
    await button('Restore the original image · garden').click();
    assert.equal(await image.getAttribute('src'), original);
    await title.click();
    await selectChoice(inspect.getByLabel('Published heading'), '');
    assert.equal(await title.textContent(),tree[0].title);
    await saved();
    await shot('local');
    if (process.env.MEASURE_IMPORT) {
        assert.equal(scope.length, 64);
        for (const groups of [1, 10, 100, 125, 126]) {
            const body = Array.from({ length: groups }, () => node('card-group', 'Collection', '', { bindings: { cards: 'harvest' } }));
            const start = performance.now();
            const response = await page.request.post(route + '/save', { headers, data: {
                scope, workspace: crypto.randomUUID(), base: null, operation: crypto.randomUUID(), tree: body,
            } });
            const ms = Math.round(performance.now() - start);
            assert.equal(response.status(), groups > 125 ? 422 : 200);
            console.log({ groups, ms, queries: response.headers()['x-lab-queries'], status: response.status() });
        }
    }
    await page.close();
    console.log('Published heading, undo, redo, cards, reload, phone preview, media and restore passed');
} finally {
    await browser.close();
}
