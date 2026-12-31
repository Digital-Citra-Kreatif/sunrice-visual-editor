import { selectChoice } from './panel.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const base = process.env.BASE_URL;
if (!base || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Use a disposable loopback library fixture.');
const dir = process.env.EVIDENCE_DIR ?? '/tmp/sve-library';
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
        ...(process.env.RECORD_LIBRARY && { recordVideo: { dir, size: viewport } }) });
    page.setDefaultTimeout(15000);
    const shot = async name => {
        await page.screenshot({ path: dir + '/' + name + '.png' });
        if (process.env.RECORD_LIBRARY) await page.waitForTimeout(1150);
    };
    const button = name => page.getByRole('button', { name, exact: true });
    const open = () => button('＋ Sections').click();
    const saved = () => page.getByText('Draft saved', { exact: true }).waitFor();
    await page.goto(base + '/admin/visual-editor/layout?copy=' + crypto.randomUUID());
    await open();
    await page.getByRole('dialog', { name: 'Section library' }).waitFor();
    assert.ok(await page.locator('.sv-work button:visible, .sv-library button:visible').evaluateAll(buttons =>
        buttons.every(button => Math.min(button.offsetHeight, button.offsetWidth) >= 32)));
    await shot('library');
    await selectChoice(page.getByLabel('Look of this block'), '1');
    await button('Insert Hero').click();
    const hero = page.locator('.sv-stage .preset-hero');
    await hero.locator('h1').press('Enter');
    await page.keyboard.insertText('Coastal gardens');
    await page.keyboard.press('Enter');
    await selectChoice(page.getByLabel('Spacing · Desktop'), 'compact');
    await saved();
    await button('Preview upgrade').click();
    assert.ok(await button('Apply version 2').isDisabled());
    await shot('conflict-upgrade');
    await button('Cancel').click();
    await hero.and(page.locator('.edition-1')).waitFor();
    await button('Preview upgrade').click();
    await selectChoice(page.getByLabel('Other settings decide the spacing'), 'keep');
    await button('Apply version 2').click();
    await shot('upgraded');
    await button('Undo').click();
    await hero.and(page.locator('.edition-1')).waitFor();
    await button('Redo').click();
    await saved();
    await page.reload();
    await hero.and(page.locator('.edition-2')).getByText('Coastal gardens').waitFor();
    await hero.locator('h1').click();
    // The frame of what is selected lies over it, above the page.
    const [frame, section] = await Promise.all([page.locator('.sv-selected').boundingBox(), hero.boundingBox()]);
    for (const side of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(frame[side] - section[side]) < 1, side);
    assert.equal(await page.getByLabel('Spacing · Desktop').getAttribute('data-value'), 'compact');
    for (const name of ['Card grid', 'Call to action', 'Article header']) {
        await open();
        await button('Insert ' + name).click();
    }
    await button('Mobile').click();
    await saved();
    await shot('library-phone');
    await button('Compare').click();
    const proof = page.frameLocator('iframe[title=Proposed]');
    await proof.getByText('Plan your visit').waitFor();
    assert.equal(await proof.locator('script').count(), 0);
    assert.equal(await proof.locator('a.preset-action').getAttribute('href'), '/visit');
    assert.equal(await proof.locator('article').count(), 3);
    await button('Compare').click();
    await page.setViewportSize({ width: 360, height: 780 });
    await open();
    await shot('library-narrow');
    assert.ok(await page.locator('[role=dialog][data-state=open]').evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.keyboard.press('Escape');
    await page.waitForSelector('.sv-library-open:focus');
    await page.close();
    console.log('Library browser checks passed');
} finally {
    await browser.close();
}
