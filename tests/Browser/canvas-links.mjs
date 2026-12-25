import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

// Adding and changing links on the canvas. Needs a disposable loopback layout lab with import.
const site = process.env.BASE_URL;
if (!site || !['127.0.0.1', 'localhost'].includes(new URL(site).hostname)) throw new Error('Use a disposable loopback layout workbench.');
const layout = site + '/admin/visual-editor/layout';
const evidence = process.env.EVIDENCE_DIR;
if (evidence) await mkdir(evidence, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.setDefaultTimeout(15000);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const refused = [];
page.on('response', response => { if (response.url().endsWith('/layout/save') && !response.ok()) refused.push(response.status()); });
await page.goto(site + '/admin/login');
await page.locator('#email').fill('designer@example.com');
await page.locator('#password').fill('Sunrice-Demo-2026!');
await Promise.all([page.waitForURL(url => !url.pathname.endsWith('/login')), page.locator('button[type=submit]').click()]);
await page.goto(layout + '?copy=' + crypto.randomUUID());

const button = (name, root = page) => root.getByRole('button', { name, exact: true });
await button('Import HTML').click();
await page.locator('.sv-paste').evaluate((element, html) => {
    const data = new DataTransfer();
    data.setData('text/plain', html);
    element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
}, '<main style="padding:24px"><h1>Sigana</h1><p>Telepon kami</p><a href="mailto:halo@sigana.example">Email kami</a><a href="">Lokasi</a></main>');
await button('Create private draft').waitFor();
await Promise.all([page.waitForURL(/copy=f5ed/), button('Create private draft').click()]);
await page.locator('.sv-stage h1').waitFor();

const bar = page.getByRole('group', { name: 'Style on the canvas' });
const field = bar.getByLabel('Link', { exact: true });
const saved = () => page.getByText('Draft saved', { exact: true }).waitFor();
const stage = page.locator('.sv-stage');
const shot = async name => evidence && page.screenshot({ path: evidence + '/' + name + '.png' });

// An imported contact link shows as people write it, and says what it does.
await stage.getByText('Email kami').click();
await button('Link', bar).click();
assert.equal(await field.inputValue(), 'halo@sigana.example');
await bar.getByText('Starts an email to halo@sigana.example.').waitFor();

// WhatsApp, typed without https.
await field.fill('wa.me/628001000420');
await field.press('Enter');
await bar.getByText('Opens a WhatsApp chat with 628001000420 in a new tab.').waitFor();
await saved();
await shot('link-whatsapp');

// What can't be a link stays out of the draft, and the page keeps the link it had.
for (const bad of ['javascript:alert(1)', 'java\tscript:alert(1)', 'http://example.com', 'data:text/html,x', '//example.com']) {
    await field.fill(bad);
    await field.press('Enter');
    await bar.getByRole('alert').waitFor();
    assert.match(await bar.getByRole('alert').innerText(), /The page keeps the link it had\./);
}
await shot('link-refused');
assert.equal(await page.getByText('Unsaved changes', { exact: true }).count(), 0);

// A link without an address asks for one.
await stage.getByText('Lokasi').click();
await button('Link', bar).click().catch(() => {});
await bar.getByText(/No link yet/).waitFor();
await field.fill('https://maps.example.com/sigana');
await field.press('Enter');
await bar.getByText('Opens maps.example.com in a new tab.').waitFor();

// Plain text becomes a link, stays where it was, and turns back.
const line = stage.getByText('Telepon kami');
const place = () => line.evaluate(element => [element, element.nextElementSibling].flatMap(item => { const { left, top, height } = item.getBoundingClientRect(); return [left, top, height].map(Math.round); }));
await line.click();
const before = await place();
if (!await field.count()) await button('Link', bar).click();
await field.fill('+62 800-1000-420');
await field.press('Enter');
await bar.getByText('Calls +628001000420.').waitFor();
assert.equal(await line.evaluate(element => element.localName), 'a');
assert.deepEqual(await place(), before);
await saved();
await shot('link-phone');
await button('Turn into plain text', bar).click();
assert.equal(await line.evaluate(element => element.localName), 'p');
assert.deepEqual(await place(), before);
await button('Undo').click();
assert.equal(await line.evaluate(element => element.localName), 'a');
await saved();

await page.reload();
await line.click();
await button('Link', bar).click();
assert.equal(await field.inputValue(), '+628001000420');
assert.deepEqual(refused, []);
assert.deepEqual(errors, []);
console.log('Canvas links: contact, WhatsApp, web and refused addresses, text to link and back.');
await browser.close();
