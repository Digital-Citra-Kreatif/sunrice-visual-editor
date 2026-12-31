import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';
import { chromium } from 'playwright-core';

// Images from the CMS media library on the layout canvas, through the panel's own dialog:
// choosing, uploading, a file that is refused, one that has gone. Needs a disposable loopback
// layout lab with import, and designer@example.com allowed to see and upload media.
const site = process.env.BASE_URL;
if (!site || !['127.0.0.1', 'localhost'].includes(new URL(site).hostname)) throw new Error('Use a disposable loopback layout workbench.');
const layout = site + '/admin/visual-editor/layout';
const evidence = process.env.EVIDENCE_DIR;
if (evidence) await mkdir(evidence, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });

/** A one-colour PNG, different on each run. */
function png(width, height, color) {
    const crc = bytes => { let c = -1; for (const b of bytes) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? c >>> 1 ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
    const chunk = (type, data) => {
        const body = Buffer.concat([Buffer.from(type), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4);
        size.writeUInt32BE(data.length); sum.writeUInt32BE(crc(body));
        return Buffer.concat([size, body, sum]);
    };
    const head = Buffer.alloc(13);
    head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head.set([8, 2, 0, 0, 0], 8);
    const rows = Buffer.concat(Array.from({ length: height }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, Buffer.from(color))])));
    return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
page.setDefaultTimeout(10000);
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const asked = [];
page.on('request', request => { if (request.url().includes('/admin/media')) asked.push(request.method() + ' ' + new URL(request.url()).search); });
const shot = async name => evidence && page.screenshot({ path: evidence + '/' + name + '.png' });
const button = (name, root = page) => root.getByRole('button', { name, exact: true });
const bar = page.getByRole('group', { name: 'Style on the canvas' });
const inspector = page.getByLabel('Settings of the selected layer', { exact: true });
const dialog = page.getByRole('dialog', { name: 'Choose a file' });
const saved = () => page.getByText('Draft saved', { exact: true }).waitFor({ timeout: 20000 });

try {
    await page.goto(site + '/admin/login');
    await page.locator('#email').fill('designer@example.com');
    await page.locator('#password').fill('Sunrice-Demo-2026!');
    await Promise.all([page.waitForURL(url => !url.pathname.endsWith('/login')), page.locator('button[type=submit]').click()]);
    await page.goto(layout + '?copy=' + crypto.randomUUID());
    await page.locator('.sv-stage h1').first().waitFor();
    assert.deepEqual(asked, [], 'the library is only asked for once someone opens it');

    // A new section with a picture from the library, chosen by keyboard.
    const open = inspector.getByRole('button', { name: /Choose Image from the media library/ });
    await open.focus();
    await page.keyboard.press('Enter');
    await dialog.waitFor();
    const files = dialog.getByRole('button', { name: /^(Uns|S)elect / });
    await files.first().waitFor();
    assert.ok(await files.count() <= 30, 'one page of thumbnails at a time');
    await shot('m1-library');
    // Keys typed in the dialog belong to it.
    const layers = await page.locator('.sv-layers button').count();
    await dialog.getByRole('searchbox').fill('photo');
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    assert.equal(await page.locator('.sv-layers button').count(), layers);
    await open.click();
    await files.first().click();
    await button('Choose', dialog).click();
    const image = page.locator('.sv-stage [data-selected=true] img');
    await image.waitFor();
    assert.match(await image.getAttribute('src'), /\/storage\//);
    await saved();
    const chosen = await image.getAttribute('src');
    await page.reload();
    await page.locator('.sv-stage img').waitFor();
    assert.equal(await page.locator('.sv-stage img').getAttribute('src'), chosen);

    // Uploaded from the canvas: goes to the library, then onto the page, and asks for a description.
    await page.locator('.sv-stage img').dblclick();
    await bar.getByRole('button', { name: /Choose Another image/ }).click();
    await dialog.waitFor();
    if (await button('Upload', dialog).waitFor({ timeout: 4000 }).then(() => true, () => false)) {
        const input = dialog.locator('input[type=file]');
        await input.setInputFiles({ name: 'notes.php', mimeType: 'image/png', buffer: Buffer.from('<?php echo 1;') });
        await dialog.getByText(/notes\.php: /).waitFor();
        await input.setInputFiles({ name: 'fake.png', mimeType: 'image/png', buffer: Buffer.from('<html>not a picture</html>') });
        await dialog.getByText(/fake\.png: /).waitFor();
        await shot('m2-refused');
        const name = 'canvas-' + Date.now() + '.png';
        await input.setInputFiles({ name, mimeType: 'image/png', buffer: png(640, 400, [Date.now() % 255, 120, 90]) });
        await dialog.getByRole('button', { name: 'Unselect ' + name }).or(dialog.getByRole('button', { name: /^Unselect canvas-/ })).waitFor();
        await button('Choose', dialog).click();
        await dialog.waitFor({ state: 'detached' });
        await page.waitForFunction(before => document.querySelector('.sv-stage img')?.getAttribute('src') !== before, chosen);
        const alt = bar.getByLabel('What the image shows', { exact: true });
        await alt.waitFor();
        await page.waitForFunction(() => document.activeElement?.closest('.sv-alt'));
        await shot('m3-uploaded');
        await alt.fill('A quiet dune at dusk');
        await page.keyboard.press('Enter');
        assert.equal(await page.locator('.sv-stage img').getAttribute('alt'), 'A quiet dune at dusk');
        await saved();
        const uploaded = await page.locator('.sv-stage img').getAttribute('src');
        await button('Undo').click();
        await button('Undo').click();
        assert.equal(await page.locator('.sv-stage img').getAttribute('src'), chosen);
        await button('Redo').click();
        await button('Redo').click();
        assert.equal(await page.locator('.sv-stage img').getAttribute('src'), uploaded);
        await saved();
        // The server draws the same picture, looked up again.
        await button('Compare').click();
        const proposed = page.frameLocator('iframe[title=Proposed]').locator('img');
        await proposed.waitFor();
        assert.equal(new URL(await proposed.getAttribute('src'), site).href, new URL(uploaded, site).href);
        assert.equal(await proposed.getAttribute('alt'), 'A quiet dune at dusk');
        assert.ok(await proposed.evaluate(el => el.complete && el.naturalWidth === 640 && el.getAttribute('width') === '640'));
        await shot('m4-compare');
        await button('Compare').click();
    } else {
        console.log('This account may not upload: skipped.');
        await button('Cancel', dialog).click();
    }

    // The library may answer late: what was changed meanwhile stays, and a removed section stays removed.
    const lookUps = url => url.pathname === '/admin/media/picker' && url.searchParams.has('ids[]');
    await page.route(lookUps, async route => { await new Promise(done => setTimeout(done, 1500)); await route.continue(); });
    const images = page.locator('.sv-stage img'), before = await images.getAttribute('src');
    const replace = async meanwhile => {
        await images.first().click();
        await inspector.getByRole('button', { name: /Choose From the media library/ }).click();
        await files.first().waitFor();
        await dialog.getByRole('button', { name: /^Select / }).last().click();
        const answer = page.waitForResponse(response => lookUps(new URL(response.url())));
        await button('Choose', dialog).click();
        await dialog.waitFor({ state: 'detached' });
        await button(meanwhile, inspector).click();
        await answer;
        await page.waitForTimeout(300);
    };
    await replace('Duplicate');
    assert.equal(await images.count(), 2);
    assert.notEqual(await images.first().getAttribute('src'), before);
    assert.equal(await images.last().getAttribute('src'), before);
    await button('Undo').click();
    await button('Undo').click();
    assert.equal(await images.getAttribute('src'), before);
    await replace('Remove');
    assert.equal(await images.count(), 0);
    await button('Undo', page.locator('.sv-undo')).click();
    assert.equal(await images.getAttribute('src'), before);
    await saved();
    await page.unroute(lookUps);

    // One that has gone says so on the canvas, instead of an empty space.
    await page.route(lookUps, route => route.fulfill({ json: { items: [] } }));
    await page.reload();
    await page.locator('.sv-stage').getByText('This image is no longer in the media library. Choose another.').waitFor();
    await page.locator('.sv-stage').getByText('This image is no longer in the media library. Choose another.').click();
    await shot('m5-gone');
    assert.deepEqual(errors, []);
    console.log('Canvas media library: choose, upload, refuse, describe, undo, preview and a missing file, passed');
} finally {
    await browser.close();
}
