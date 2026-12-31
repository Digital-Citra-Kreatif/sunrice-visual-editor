import { selectChoice } from './panel.mjs';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright-core';

// A website folder in three steps: file, photos, review. Needs a disposable loopback layout lab
// with import, one published image field, and a designer who may see the media library.
const site = process.env.BASE_URL;
if (!site || !['127.0.0.1', 'localhost'].includes(new URL(site).hostname)) throw new Error('Use a disposable loopback layout workbench.');
const layout = site + '/admin/visual-editor/layout';
const evidence = process.env.EVIDENCE_DIR;
if (evidence) await mkdir(evidence, { recursive: true });
const folder = await mkdtemp(tmpdir() + '/sve-site-');
const browser = await chromium.launch({ channel: 'chrome' });
try {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    page.setDefaultTimeout(20000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(site + '/admin/login');
    await page.locator('#email').fill('designer@example.com');
    await page.locator('#password').fill('Sunrice-Demo-2026!');
    await Promise.all([page.waitForURL(url => !url.pathname.endsWith('/login')), page.locator('button[type=submit]').click()]);
    await page.goto(layout + '?copy=' + crypto.randomUUID());
    const button = name => page.getByRole('button', { name, exact: true });
    const shot = async name => evidence && page.screenshot({ path: evidence + '/' + name + '.png' });

    // One photo is on the site already, under another name and smaller; the other one never was.
    const published = await page.evaluate(() => {
        const { props } = JSON.parse(document.querySelector('script[data-page]')?.textContent || document.querySelector('[data-page]').dataset.page);
        return Object.entries(props.inline.images)[0];
    });
    assert.ok(published, 'The lab needs a published image field.');
    const [own, other] = await page.evaluate(async url => {
        const image = new Image();
        image.src = url;
        await image.decode();
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d');
        const scale = Math.min(1, 480 / image.naturalWidth);
        canvas.width = Math.round(image.naturalWidth * scale);
        canvas.height = Math.round(image.naturalHeight * scale);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const small = canvas.toDataURL('image/jpeg', 0.8);
        context.fillStyle = '#c21';
        context.fillRect(0, 0, canvas.width, canvas.height / 2);
        return [small, canvas.toDataURL('image/jpeg', 0.8)].map(data => data.split(',')[1]);
    }, published[1].url);
    await mkdir(folder + '/img');
    await writeFile(folder + '/img/renamed.jpg', Buffer.from(own, 'base64'));
    await writeFile(folder + '/img/new.jpg', Buffer.from(other, 'base64'));
    await writeFile(folder + '/index.html', `<!doctype html><html><head><title>x</title></head><body><main><section><h1>Harbour rooms</h1>
        <img src="img/new.jpg" alt="Never on the site"><img src="img/renamed.jpg" alt="On the site already"><button>Book now</button></section>
        <section><h2>Write to us</h2><p><a href="https://example.com/rooms" style="text-decoration:none">See all rooms</a></p><form><label>Your name <input></label></form></section></main></body></html>`);

    await button('Import HTML').click();
    await button('Import a website folder').click();
    await page.locator('.sv-drop input').setInputFiles(folder);
    await page.getByText('Photos found on this site: 1 of 2. Still open: 1.').waitFor();
    // Another folder with another photo under the same name: it is not taken for the first one.
    await writeFile(folder + '/img/renamed.jpg', Buffer.from(other, 'base64'));
    await button('Back').click();
    await page.locator('.sv-drop input').setInputFiles(folder);
    await page.getByText('Photos found on this site: 0 of 2. Still open: 2.').waitFor();
    await writeFile(folder + '/img/renamed.jpg', Buffer.from(own, 'base64'));
    await button('Back').click();
    await page.locator('.sv-drop input').setInputFiles(folder);
    await page.getByText('Photos found on this site: 1 of 2. Still open: 1.').waitFor();
    const rows = page.locator('.sv-photos li');
    // Matched by what it shows, though the other photo comes first.
    assert.equal(await page.getByLabel('Photo for On the site already').getAttribute('data-value'), published[0]);
    assert.equal(await page.getByLabel('Photo for Never on the site').getAttribute('data-value'), '');
    assert.ok(await button('Check what comes along').isDisabled(), 'An open photo has to be decided on first.');
    await shot('guided-photos');
    // Left out by hand stays left out, also when photos chosen for the others show the same.
    await selectChoice(page.getByLabel('Photo for On the site already'), '-');
    await page.getByRole('button', { name: /Upload or choose several photos/ }).click();
    const dialog = page.getByRole('dialog', { name: /^Choose/ });
    // The library stores a file under a random word and its own name.
    const name = decodeURIComponent(published[1].url.split('/').pop()).replace(/^\w{10}-|\.\w+(\?.*)?$/g, '');
    await dialog.getByRole('searchbox').fill(name);
    await dialog.getByRole('button', { name: 'Search', exact: true }).click();
    await dialog.getByRole('button', { name: 'Select ' + name, exact: true }).first().click();
    await dialog.getByRole('button', { name: /^(Choose|Add)/ }).last().click();
    await page.getByText('None of the chosen photos shows the same').waitFor();
    assert.ok(await page.locator('.sv-import').first().evaluate(window => window.matches(':modal')), 'The import window is modal again after the media library closes.');
    assert.equal(await page.getByLabel('Photo for On the site already').getAttribute('data-value'), '-');
    await selectChoice(page.getByLabel('Photo for On the site already'), published[0]);
    await selectChoice(page.getByLabel('Photo for Never on the site'), '-');
    assert.equal(await rows.locator('nth=0').getAttribute('data-state'), 'skipped');
    await button('Check what comes along').click();
    await button('Create private draft').waitFor();
    const report = page.locator('.sv-review').first();
    for (const text of ['Not on the new page · 2', 'Never on the site', 'Your name', 'Book now', '1 of 2 photos']) assert.ok((await report.innerText()).includes(text), text);
    assert.ok(await button('Create private draft').isDisabled(), 'Read the list first.');
    // Both pictures are as wide as each other on every screen, in the window and in the comparison: a page
    // drawn smaller would be told apart from the file by its length alone.
    await page.locator('.sv-look-verdict').waitFor();
    for (const [screen, width] of [['Computer', 1440], ['Tablet', 820], ['Mobile', 390]]) {
        await page.locator('.sv-look-screens').getByRole('button', { name: screen, exact: true }).click();
        const look = await page.locator('.sv-look-pair').evaluate(pair => {
            const sheet = pair.querySelector('.sve-sheet');
            return { file: pair.querySelector('iframe').getBoundingClientRect().width, made: sheet.getBoundingClientRect().width, own: sheet.offsetWidth,
                line: getComputedStyle(Array.from(sheet.querySelectorAll('a')).find(link => link.textContent === 'See all rooms')).textDecorationLine };
        });
        assert.ok(Math.abs(look.file - look.made) < 2, screen + ': the new page is drawn ' + look.made + ' px wide, the file ' + look.file);
        assert.ok(Math.abs(look.own - width) < 2, screen + ': ' + look.own);
        assert.equal(look.line, 'none', 'A link of the file without a line under it keeps that look.');
    }
    await shot('guided-review');
    const [download] = await Promise.all([page.waitForEvent('download'), button('Save this list as a file').click()]);
    assert.match(await readFile(await download.path(), 'utf8'), /Never on the site[\s\S]*Your name[\s\S]*Book now/);
    await page.getByLabel(/I have compared both pages on a computer and a phone/).check();
    await Promise.all([page.waitForURL(/copy=f5ed/), button('Create private draft').click()]);
    await page.locator('.sv-stage h1').getByText('Harbour rooms').waitFor();
    assert.equal(await page.locator('.sv-stage img').count(), 1);

    // From a website that is open already: its window makes room as well, and keeps what is open.
    await page.goto(layout + '?copy=' + crypto.randomUUID());
    await button('Import HTML').click();
    await button('Open local website').click();
    const local = page.locator('.sv-document');
    await local.locator('input[webkitdirectory]').setInputFiles(folder);
    await button('Use in Sunrice').click();
    await button('Import the whole page').click();
    await local.getByText(/Photos found on this site: \d of 2/).waitFor();
    await page.getByRole('button', { name: /Upload or choose several photos/ }).click();
    await dialog.getByRole('button', { name: /^Select / }).first().click();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await dialog.waitFor({ state: 'detached' });
    await local.getByText(/Photos found on this site: \d of 2/).waitFor();
    assert.ok(await local.evaluate(window => window.matches(':modal')), 'The window of the open website is modal again.');

    // The picture of the file: a part as high as the screen, and one that waits for scrolling. And a photo
    // that doesn't load on the new page is named, whatever its room says.
    await writeFile(folder + '/index.html', `<!doctype html><html><head><title>x</title><style>.hero{min-height:100vh}.later{opacity:0;transform:translateY(40px)}img{width:400px;height:300px}</style></head><body><main>
        <section class="hero"><h1>High as the screen</h1><img src="img/renamed.jpg" alt="On the site already"></section><section class="later"><h2>Comes in later</h2><p>Some words of it.</p></section></main></body></html>`);
    await page.goto(layout + '?copy=' + crypto.randomUUID());
    await button('Import HTML').click();
    await button('Import a website folder').click();
    await page.locator('.sv-drop input').setInputFiles(folder);
    await page.getByText('Photos found on this site: 1 of 1').waitFor();
    const lost = url => url.pathname === new URL(published[1].url, site).pathname;
    await page.route(lost, route => route.abort());
    await button('Check what comes along').click();
    const verdict = page.locator('.sv-look-verdict');
    await verdict.getByText('The photo “On the site already” can’t be seen on every screen.').waitFor();
    const picture = await (await page.locator('.sv-look-pair iframe').elementHandle()).contentFrame();
    assert.deepEqual(await picture.evaluate(() => [document.querySelector('.hero').offsetHeight, getComputedStyle(document.querySelector('.later')).opacity]), [900, '1']);
    await page.unroute(lost);
    await button('Back').click();
    await page.getByText('More options').click();
    await page.getByLabel(/Keep the file’s own CSS/).check();
    await button('Check what comes along').click();
    await verdict.getByText('keeps the file’s own CSS, so it was not compared for you').waitFor();
    assert.equal(await page.getByRole('region', { name: 'Your file and the new page beside each other' }).count(), 1);

    // Pasted HTML may name a picture of the media library too.
    await page.goto(layout + '?copy=' + crypto.randomUUID());
    const phone = await page.evaluate(async id => {
        const { props } = JSON.parse(document.querySelector('script[data-page]')?.textContent || document.querySelector('[data-page]').dataset.page);
        const answer = await fetch(props.inline.mediaLibrary, { headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' } });
        return String((await answer.json()).items.find(item => item.id !== id && /^image\/(jpeg|png|webp)$/.test(item.mimeType)).id);
    }, published[1].id);
    const asked = [];
    page.on('request', request => asked.push(...new URL(request.url()).searchParams.getAll('ids[]')));
    await button('Import HTML').click();
    await page.locator('.sv-paste').evaluate((element, html) => {
        const data = new DataTransfer();
        data.setData('text/plain', html);
        element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, '<section><h1>From the library</h1><img src="@media/' + published[1].id + '" data-phone="@media/' + phone + '" alt="Dunes"/></section>');
    await button('Create private draft').waitFor();
    assert.ok(asked.includes(phone), 'The picture for phones is fetched for the preview as well.');
    assert.equal(await page.locator('.sv-proof img').getAttribute('alt'), 'Dunes');
    await Promise.all([page.waitForURL(/copy=f5ed/), button('Create private draft').click()]);
    await page.locator('.sv-stage img').waitFor();
    assert.deepEqual(errors, []);
    console.log('Guided import: photo matched by content, open photo decided, losses listed, draft made.');
} finally {
    await browser.close();
    await rm(folder, { recursive: true });
}
