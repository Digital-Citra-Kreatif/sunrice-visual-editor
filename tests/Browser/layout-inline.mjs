import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const site = process.env.BASE_URL;
if (!site || !['127.0.0.1', 'localhost'].includes(new URL(site).hostname)) throw new Error('Use a disposable loopback layout workbench.');
const adminPath = '/admin/visual-editor/layout';
const workbench = process.env.EVIDENCE_DIR ?? '/tmp/sve-layout-evidence';
await mkdir(workbench, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const started = performance.now();
const metrics = {};

async function context() {
    const session = await browser.newContext({ viewport: { width: 1536, height: 1000 } });
    await session.route('**/*', route => {
        const url = route.request().url();
        return url.startsWith(site + '/') || /^(data:|blob:|about:)/.test(url) ? route.continue() : route.abort();
    });
    return session;
}

async function login(email) {
    const session = await context();
    const page = await session.newPage();
    page.setDefaultTimeout(45000);
    page.on('dialog', dialog => dialog.accept());
    await page.goto(site + '/admin/login');
    await page.locator('#email').fill(email + '@example.com');
    await page.locator('#password').fill('Sunrice-Demo-2026!');
    await Promise.all([
        page.waitForURL(url => !url.pathname.endsWith('/login')),
        page.locator('button[type=submit]').click(),
    ]);
    return { session, page };
}

const button = (page, name) => page.getByRole('button', { name, exact: true });
const edit = async (layer, name, value, keyboard = false) => {
    const trigger = button(layer, 'Edit ' + name);
    if (keyboard) await trigger.press('Enter');
    else await trigger.dblclick();
    await layer.getByRole('textbox', { name, exact: true }).fill(value);
    await button(layer, name.startsWith('CMS') ? 'Save CMS draft' : 'Apply').click();
};
const heading = 'Selamat datang di kebun pesisir, tempat para petani dan keluarga belajar bersama untuk menjaga keanekaragaman hayati di sepanjang garis pantai Indonesia.';
try {
    const visitor = await context();
    const publicPage = await visitor.newPage();
    const requests = [];
    publicPage.on('request', request => requests.push(request.url()));
    await publicPage.goto(site);
    const before = await publicPage.locator('body').innerText();
    for (const account of ['translator', 'reviewer']) {
        const { page, session } = await login(account);
        const response = await page.goto(site + adminPath);
        if (account === 'translator') assert.ok([403, 404].includes(response.status()));
        assert.equal(await button(page, 'Add hero').count(), 0);
        await session.close();
    }
    const { page } = await login('designer');
    page.setDefaultTimeout(15000);
    page.on('pageerror', e => console.error(e.message));
    await page.goto(site + adminPath + '?copy=' + crypto.randomUUID());
    const layer = name => page.locator('details').filter({ has: page.locator(':scope > summary').filter({ hasText: name }) }).first();
    const hero = layer(/^Hero 1/);
    await page.locator('summary').filter({ hasText: /^Hero 1/ }).press('Enter');
    await button(hero, 'Edit Heading').press('Enter');
    await hero.getByRole('textbox').fill('Cancel me');
    await hero.getByRole('textbox').press('Escape');
    await edit(hero, 'Heading', heading);
    await button(hero, 'phone').click();
    await hero.getByLabel('phone spacing').selectOption('compact');
    await button(hero, 'Reset spacing').click();
    assert.equal(await hero.getByLabel('phone spacing').inputValue(), '');
    await hero.getByLabel('phone spacing').selectOption('compact');
    await button(page, 'Add image').click();
    await page.locator('summary').filter({ hasText: /^Image 2/ }).click();
    const image = layer(/^Image 2/);
    await image.getByRole('button', { name: /garden/ }).press('Enter');
    await image.screenshot({ path: workbench + '/picker.png' });
    await edit(image, 'Alt text', 'Kebun pesisir', true);
    await image.getByLabel('Decorative image').check();
    await image.getByLabel('Decorative image').uncheck();
    await button(page, 'Add card group').click();
    await page.locator('summary').filter({ hasText: /^Card group/ }).click();
    await button(page, 'Add card').click();
    await page.locator('summary').filter({ hasText: /^Card 1/ }).click();
    const first = layer(/^Card 1/);
    await edit(first, 'Heading', 'Pertama', true);
    await button(first, 'Duplicate').press('Enter');
    await page.locator('summary').filter({ hasText: /^Card 2/ }).click();
    const second = layer(/^Card 2/);
    await edit(second, 'Heading', 'Kedua');
    await button(second, 'Move up').press('Enter');
    await button(first, 'Hide').press('Enter');
    await button(page, 'Undo').click();
    const proposed = page.frameLocator('iframe[title=Proposed]');
    await proposed.getByText('Kedua', { exact: true }).waitFor();
    assert.deepEqual(await proposed.locator('h3').allTextContents(), ['Kedua', 'Pertama']);
    assert.equal(await proposed.locator('script').count(), 0);
    assert.equal(await page.locator('iframe[title=Proposed]').getAttribute('sandbox'), '');
    await proposed.locator('img[alt="Kebun pesisir"][width="1280"][height="720"]').waitFor();
    await page.evaluate(() => scrollTo(0, 0));
    await page.screenshot({ path: workbench + '/editor.png' });
    for (const width of [320, 390, 768, 1024, 1440]) {
        const frame = page.locator('iframe[title=Proposed]');
        await page.getByLabel('Preview width').selectOption(String(width));
        const info = await proposed.locator('h1').evaluate(el => ({
            width: innerWidth, scroll: document.documentElement.scrollWidth, padding: getComputedStyle(el.parentElement).paddingTop,
            loaded: document.querySelector('img').naturalWidth, title: el.textContent,
        }));
        assert.equal(info.width, width);
        assert.equal(info.scroll, width);
        assert.equal(info.padding, width < 768 ? '12px' : '24px');
        assert.equal(info.title, heading);
        assert.equal(info.loaded, 1280);
        metrics[width] = info;
        await frame.locator('..').screenshot({ path: workbench + '/frame-' + width + '.png' });
    }
    await hero.getByLabel('Published heading').selectOption('title');
    await edit(hero, 'CMS draft title · en', 'Draft ' + crypto.randomUUID(), true);
    await page.getByText(/CMS draft saved/).waitFor();
    await proposed.getByRole('heading', { name: 'Home', exact: true }).waitFor();
    await publicPage.reload();
    assert.equal(await publicPage.locator('body').innerText(), before);
    assert.ok(!requests.some(url => url.includes('visual-editor')));
    metrics.elapsed = performance.now() - started;
    await writeFile(workbench + '/widths.json', JSON.stringify(metrics, null, 2));
} finally {
    await browser.close();
}
