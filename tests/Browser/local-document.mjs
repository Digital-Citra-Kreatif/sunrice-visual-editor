import { answer, selectChoice } from './panel.mjs';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import { chromium, firefox, webkit } from 'playwright-core';

const base = process.env.BASE_URL;
if (!base || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname))
    throw new Error('Use a disposable loopback import fixture.');
const dir = process.env.EVIDENCE_DIR ?? '/tmp/sve-import';
await mkdir(dir, { recursive: true });
const engine = process.env.KIT_BROWSER ?? 'chrome';
assert.ok(['chrome', 'firefox', 'webkit'].includes(engine));
const browser =
    engine === 'chrome'
        ? await chromium.launch({ channel: 'chrome' })
        : await (engine === 'firefox' ? firefox : webkit).launch();
const viewport = { width: 1440, height: 940 };
const auth = await browser.newPage();
try {
    await auth.goto(base + '/admin/login');
    await auth.locator('#email').fill('designer@example.com');
    await auth.locator('#password').fill('Sunrice-Demo-2026!');
    await Promise.all([
        auth.waitForURL((url) => !url.pathname.endsWith('/login')),
        auth.locator('button[type=submit]').click(),
    ]);
    const page = await browser.newPage({ viewport, storageState: await auth.context().storageState() });
    page.setDefaultTimeout(45000);

    await page.goto(base + '/admin/visual-editor/layout?copy=' + crypto.randomUUID());
    const button = (name) => page.getByRole('button', { name, exact: true });
    await button('Import HTML').click();
    await button('Open local website').click();
    const panel = page.locator('.sv-document');
    const closeWebsite = async () => {
        await button('Close website').click();
        const question = page.getByRole('alertdialog');
        await page.waitForFunction(() => document.querySelector('[role=alertdialog]') || !document.querySelector('.sv-document'));
        if (await question.isVisible()) await answer(page, 'Discard');
        await panel.waitFor({ state: 'hidden' });
    };
    const choose = async (folder) => {
        const input = panel.locator('input[webkitdirectory]');
        if (engine !== 'webkit') return input.setInputFiles(folder);
        // Playwright GTK does not complete native directory selection.
        // Exercise the editor with the same FileList, including its relative paths.
        const files = [];
        for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
            if (!entry.isFile()) continue;
            const path = entry.parentPath + '/' + entry.name;
            files.push({
                name: entry.name,
                path: path.slice(folder.lastIndexOf('/') + 1),
                data: (await readFile(path)).toString('base64'),
            });
        }
        await input.evaluate((el, files) => {
            // Keep the JS wrappers alive until the change handler copies the paths.
            const chosen = [];
            for (const { name, path, data } of files) {
                const file = new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name);
                Object.defineProperty(file, 'webkitRelativePath', { value: path });
                chosen.push(file);
            }
            Object.defineProperty(el, 'files', { value: chosen, configurable: true });
            el.dispatchEvent(new Event('change', { bubbles: true }));
        }, files);
    };
    const frame = panel.frameLocator('iframe[title="Local document"]');
    const events = [];
    await page.route('**/*', (route) => {
        events.push(route.request().url().slice(0, 100));
        return route.abort();
    });
    const folder = process.env.LOCAL_SITE;
    assert.ok(folder);
    await choose(folder);
    await frame.locator('h1').first().waitFor();
    await frame.locator('body').evaluate(async () => document.fonts.ready);
    assert.equal(await panel.locator('input[webkitdirectory]').count(), 0);
    assert.equal(await panel.locator('iframe').getAttribute('sandbox'), '');
    assert.equal(await frame.locator('script,iframe,embed,object,[onclick],a[href],form[action]').count(), 0);
    if (process.env.EXPECT_FONT) {
        const font = await frame
            .locator('h1')
            .first()
            .evaluate((e) => getComputedStyle(e).fontFamily);
        assert.ok(font.includes(process.env.EXPECT_FONT), font);
    }
    const original = await frame.locator('h1').first().innerText();
    const index = await panel
        .locator('option')
        .evaluateAll((nodes) => nodes.find((n) => n.textContent.startsWith('h1 · '))?.value);
    assert.ok(index);
    await panel.locator('select[size]').selectOption(index);
    await page.screenshot({ path: dir + '/' + engine + '-doc.png' });
    await button('Edit on page').click();
    const direct = panel.frameLocator('iframe[title="Edit website"]');
    const apply = button('Apply to local preview');
    await panel.getByText(/Click a text to change it/).waitFor();
    assert.equal(await panel.locator('iframe').getAttribute('sandbox'), 'allow-scripts');
    const headingInPage = direct.locator('h1').first();
    async function clickText(node = headingInPage) {
        await node.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
        const frameBox = await panel.locator('iframe').boundingBox();
        const point = await node.evaluate((el) => {
            const rect = el.getBoundingClientRect();
            return [(rect.left + rect.width / 2) / innerWidth, (rect.top + rect.height / 2) / innerHeight];
        });
        await page.mouse.click(frameBox.x + point[0] * frameBox.width, frameBox.y + point[1] * frameBox.height);
    }
    await clickText();
    const editor = direct.getByRole('textbox', { name: 'Edit website text' });
    await editor.fill('Deteksi dini kebakaran di area produksi');
    await page.screenshot({ path: dir + '/' + engine + '-editing.png' });
    await editor.press('Enter');
    const design = process.env.TEST_LOCAL_DESIGN === '1';
    const alt = 'Teknisi memeriksa sistem pemadam kebakaran';
    if (design) {
        await selectChoice(page.getByLabel('Size (px)', { exact: true }), '48');
        await page.getByLabel('Color', { exact: true }).fill('#fff1cd');
        await selectChoice(page.getByLabel('Font weight', { exact: true }), '700');
        await selectChoice(page.getByLabel('Line height', { exact: true }), '1.2');
        await direct.locator('h1 span').first().waitFor();
        await page.screenshot({ path: dir + '/' + engine + '-type.png' });
        const width = page.getByLabel('Edit width');
        await selectChoice(width, '390');
        await selectChoice(page.getByLabel('Apply style to'), 'device');
        const size = page.getByLabel('Size (px)', { exact: true });
        await selectChoice(size, '32');
        const checkSize = async (value) =>
            direct
                .locator('h1 span[style*="font-size: ' + value + 'px"]')
                .first()
                .waitFor();
        await checkSize(32);
        await button('Reset style').click();
        await checkSize(48);
        await selectChoice(size, '28');
        await checkSize(28);
        await headingInPage.scrollIntoViewIfNeeded();
        await page.screenshot({ path: dir + '/' + engine + '-phone.png' });
        await selectChoice(width, '768');
        await checkSize(48);
        await selectChoice(width, '1440');
        await checkSize(48);
        await selectChoice(page.getByLabel('Image on page'), '0');
        await selectChoice(page.getByLabel('Replace with'), 'assets/images/p2.webp');
        await page.getByLabel('Alt text', { exact: true }).fill(alt);
        await direct.getByAltText(alt, { exact: true }).evaluate((img) => img.decode());
        await headingInPage.scrollIntoViewIfNeeded();
        await page.screenshot({ path: dir + '/' + engine + '-image.png' });
    }
    await selectChoice(page.getByLabel('Edit width'), '390');
    await headingInPage.scrollIntoViewIfNeeded();
    assert.equal(await headingInPage.innerText(), 'Deteksi dini kebakaran di area produksi');
    await clickText();
    await editor.fill('Cancelled');
    await editor.press('Escape');
    await apply.click();
    await frame.getByText('Deteksi dini kebakaran di area produksi', { exact: true }).first().waitFor();
    if (design) {
        await frame.getByAltText(alt, { exact: true }).waitFor();
        assert.equal(
            await frame
                .locator('h1 span')
                .first()
                .evaluate((n) => getComputedStyle(n).fontSize),
            '28px',
        );
    }
    await button('Reset block').click();
    await frame.getByText(original, { exact: true }).first().waitFor();
    await button('Edit on page').click();
    await panel.getByText(/Click a text to change it/).waitFor();
    await clickText();
    await editor.fill('Discarded');
    if (design) await button('Reset style').click();
    await button('Discard changes').click();
    await frame.getByText(original, { exact: true }).first().waitFor();
    await selectChoice(page.getByLabel('Document width'), '1440');
    await panel.getByRole('searchbox').fill(original.slice(0, 6));
    assert.ok(await panel.locator('select[size] option').count());
    await panel.locator('select[size]').selectOption(index);
    await panel.locator('textarea').fill('Edited <b>text</b>');
    await button('Close website').click();
    await answer(page, 'Keep editing');
    assert.equal(await panel.locator('textarea').inputValue(), 'Edited <b>text</b>');
    await button('Apply text').click();
    await frame.getByText('Edited <b>text</b>', { exact: true }).first().waitFor();
    if (process.env.TEST_DOCUMENT_TRANSFER === '1') {
        // Only on a disposable fixture. This changes a private CMS draft.
        const text = 'Sistem proteksi kebakaran untuk industri ' + engine;
        const suffix = crypto.randomUUID().slice(0, 6);
        const nextTitle = text + ' ' + suffix;
        await panel.locator('textarea').fill(text);
        await button('Apply text').click();
        await frame.getByText(text).waitFor();
        assert.deepEqual(events, []);
        await page.unroute('**/*');
        const writes = [];
        page.on('request', (req) => {
            if (req.method() === 'POST') writes.push(req);
        });
        await button('Use in Sunrice').click();
        await button('Check the selected texts (1)').click();
        await button('Create private copy').waitFor();
        await page.screenshot({ path: dir + '/' + engine + '-review.png' });
        await button('Create private copy').click();
        const link = panel.getByRole('link', { name: 'Open editable canvas' });
        await link.waitFor();
        assert.deepEqual(
            writes.map((r) => r.postData()),
            ['<h1>' + text + '</h1>', '<h1>' + text + '</h1>'],
        );
        const canvas = await browser.newPage({ viewport, storageState: await page.context().storageState() });
        canvas.setDefaultTimeout(60000);
        await canvas.goto(await link.getAttribute('href'));
        const heading = canvas.locator('.sv-stage').getByText(text, { exact: true });
        await heading.waitFor();
        await heading.dblclick();
        const edited = 'Deteksi dini kebakaran di area produksi';
        const box = canvas.locator('.sv-stage [contenteditable="plaintext-only"]');
        await box.fill(edited);
        const saved = canvas.waitForResponse(
            (r) => r.url().includes('/layout/save') && r.request().method() === 'POST',
        );
        await box.press('Enter');
        assert.equal((await saved).status(), 200);
        await canvas.reload();
        await canvas.locator('.sv-stage').getByText(edited, { exact: true }).waitFor();
        await canvas.screenshot({ path: dir + '/' + engine + '-canvas.png' });
        await canvas.getByRole('button', { name: 'Import HTML', exact: true }).click();
        await canvas.getByRole('button', { name: 'Open local website' }).click();
        const stale = canvas.locator('.sv-document');
        if (engine === 'chrome') {
            await stale.locator('input[webkitdirectory]').setInputFiles(folder);
            await stale.locator('select[size]').selectOption(index);
            await stale.locator('summary').click();
            await selectChoice(stale.getByLabel('Draft text', { exact: true }), '1');
            await stale.getByRole('button', { name: 'Use in local preview' }).click();
            await stale.frameLocator('iframe').getByText(edited).waitFor();
            await stale.getByRole('button', { name: 'Use in Sunrice' }).click();
            await stale.getByRole('button', { name: 'CMS page title' }).click();
        }
        await button('Back to website').click();
        await frame.getByText(text).waitFor();
        await panel.locator('textarea').fill(nextTitle);
        await button('Apply text').click();
        await button('Use in Sunrice').click();
        await button('CMS page title').click();
        await button('Save CMS title draft').click();
        await panel.getByRole('link', { name: 'Review in CMS' }).waitFor();
        assert.equal(writes.length, 3);
        assert.equal(writes[2].postDataJSON().title, nextTitle);
        if (engine === 'chrome') {
            const rejection = canvas.waitForResponse((r) => r.url().includes('/layout/title'));
            await stale.getByRole('button', { name: 'Save CMS title draft' }).click();
            assert.equal((await rejection).status(), 409);
            await stale.getByRole('alert').waitFor();
        }
        await canvas.close();
        await page.reload();
        await button('Import HTML').click();
        await button('Open local website').click();
        await choose(folder);
        await frame.locator('h1').first().waitFor();
        await panel.locator('select[size]').selectOption(index);
        await panel.locator('summary').click();
        await selectChoice(page.getByLabel('Draft text', { exact: true }), '0');
        await button('Use in local preview').click();
        await frame.getByText(nextTitle).waitFor();
        await page.screenshot({ path: dir + '/' + engine + '-restored.png' });
        console.log('Canvas and CMS drafts passed', engine);
    } else {
        const [download] = await Promise.all([page.waitForEvent('download'), button('Download local draft').click()]);
        await download.path();
        await closeWebsite();
        await button('Open local website').click();
        await choose(folder);
        await frame.getByText(original, { exact: true }).first().waitFor();
        const restore = panel.locator('input[accept=".json"]');
        await restore.setInputFiles({
            name: 'other.json',
            mimeType: 'application/json',
            buffer: Buffer.from(JSON.stringify({ version: 1, source: 'different', values: [] })),
        });
        await panel.getByRole('alert').waitFor();
        assert.equal(await frame.locator('h1').first().innerText(), original);
        if (design) {
            const draft = JSON.parse(await (await import('node:fs/promises')).readFile(await download.path(), 'utf8'));
            assert.equal(draft.design.images[0].path, 'assets/images/p2.webp');
            assert.equal(draft.design.text[index].weight, 700);
            assert.equal(draft.design.text[index].devices.Phone.size, 28);
            for (const bad of [
                { ...draft.design, images: { 0: { path: 'https://example.invalid/image.png', alt: '' } } },
                { ...draft.design, text: { 0: { color: 'red;background:none' } } },
            ]) {
                await restore.setInputFiles({
                    name: 'invalid.json',
                    mimeType: 'application/json',
                    buffer: Buffer.from(JSON.stringify({ ...draft, design: bad })),
                });
                await panel.getByRole('alert').waitFor();
            }
        }
        await restore.setInputFiles({
            name: 'restored.json',
            mimeType: 'application/json',
            buffer: await readFile(await download.path()),
        });
        await frame.getByText('Edited <b>text</b>', { exact: true }).first().waitFor();
        if (design) {
            await frame.getByAltText(alt, { exact: true }).waitFor();
            assert.equal(
                await frame
                    .locator('h1 span')
                    .first()
                    .evaluate((n) => getComputedStyle(n).fontWeight),
                '700',
            );
        }
        await selectChoice(page.getByLabel('Document width'), '390');
        assert.equal(await frame.locator('body').evaluate(() => innerWidth), 390);
        await closeWebsite();
        await button('Open local website').click();
        const { mkdtemp, writeFile } = await import('node:fs/promises');
        const fixture = await mkdtemp(dir + '/inert-');
        await mkdir(fixture + '/css/images', { recursive: true });
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><rect width="2" height="2"/></svg>';
        await writeFile(fixture + '/css/images/local.svg', svg);
        await writeFile(fixture + '/other.svg', svg);
        await writeFile(
            fixture + '/css/site.css',
            'h1{background-image:url(images/local.svg)}a{background-image:url(../other.svg)}form{background-image:url(../../other.svg)}',
        );
        await writeFile(fixture + '/print.css', 'h1{display:none}');
        await writeFile(
            fixture + '/index.html',
            `<link rel="stylesheet" href="css/site.css"><link rel="stylesheet" href="print.css" media="print">
        <style media="(min-width: 1000px)">a{display:none}</style>
        <meta http-equiv="refresh" content="0;url=https://example.invalid">
        <h1 onclick="alert(1)">Static only</h1><a href="https://example.invalid">Link</a>
        <p style="width:145px;font-size:24px;line-height:2">First second third fourth fifth</p>
        <script>location='https://example.invalid'</script><img src="https://example.invalid/a.png">
        <style>input{background:url(https://example.invalid/x)}</style><iframe src="https://example.invalid"></iframe>
        <form action="https://example.invalid"><input></form>`,
        );
        await choose(fixture);
        await frame.getByText('Static only').waitFor();
        assert.equal(await frame.locator('a').isVisible(), false);
        await selectChoice(page.getByLabel('Document width'), '390');
        await frame.locator('a').waitFor();
        assert.equal(
            await frame.locator('script,iframe,embed,object,[onclick],a[href],form[action],img[src]').count(),
            0,
        );
        assert.equal(await frame.locator('form[inert]').count(), 1);
        for (const tag of ['h1', 'a', 'form']) {
            const bg = await frame.locator(tag).evaluate((el) => getComputedStyle(el).backgroundImage);
            assert.equal(bg.includes('data:image/svg+xml;base64,'), tag !== 'form', tag);
        }
        assert.deepEqual(events, []);
        await button('Edit on page').click();
        await panel.getByText(/Click a text to change it/).waitFor();
        assert.equal(await direct.locator('script').count(), 1);
        assert.equal(
            await direct.locator('script[src],iframe,embed,object,[onclick],a[href],form[action],img[src]').count(),
            0,
        );
        const paragraph = direct.locator('p').first();
        const height = (node) => node.evaluate((el) => el.getBoundingClientRect().height);
        const before = await height(paragraph);
        if (design) {
            await clickText(paragraph);
            await editor.press('Enter');
            await selectChoice(page.getByLabel('Line height', { exact: true }), '1');
            await direct.locator('p span[style]').waitFor();
            assert.ok((await height(paragraph)) < before * 0.75);
        }
        await clickText();
        await editor.fill('Plain <b>text</b>');
        await apply.click();
        await frame.getByText('Plain <b>text</b>', { exact: true }).waitFor();
        if (design) assert.ok((await height(frame.locator('p').first())) < before * 0.75);
        assert.equal(await frame.locator('script,b').count(), 0);
        assert.deepEqual(events, []);
        if (design) {
            await closeWebsite();
            await button('Open local website').click();
            const photos = await mkdtemp(dir + '/images-');
            await writeFile(photos + '/index.html', '<main><img src="one.webp" width="240" alt="Original"></main>');
            await writeFile(photos + '/one.webp', await readFile(folder + '/assets/images/p1.webp'));
            await writeFile(photos + '/two.webp', await readFile(folder + '/assets/images/p2.webp'));
            await choose(photos);
            await button('Edit on page').click();
            await panel.getByText(/Click a text to change it/).waitFor();
            const picture = direct.locator('img').first();
            await picture.evaluate((img) => img.decode());
            await clickText(picture);
            await selectChoice(page.getByLabel('Replace with'), 'two.webp');
            await page.getByLabel('Alt text', { exact: true }).fill('Second');
            await direct.getByAltText('Second').waitFor();
            await button('Reset image').click();
            await direct.getByAltText('Original').waitFor();
            await apply.click();
            await frame.getByAltText('Original').waitFor();
            assert.deepEqual(events, []);
        }
        if (design && process.env.TEST_LOCAL_MEDIA === '1') {
            await page.unroute('**/*');
            const cms = process.env.TEST_CANVAS_DRAFT === '1';
            const requests = [];
            let deny = false;
            await page.route('**/*', (route) => {
                const req = route.request(),
                    url = new URL(req.url());
                if (url.origin === base && req.method() === 'GET' && url.pathname === '/admin/media/picker')
                    return deny ? route.fulfill({ status: 403, body: 'Denied' }) : route.continue();
                if (
                    url.origin === base &&
                    req.method() === 'GET' &&
                    ['/storage/garden.png', '/storage/cover.png'].includes(url.pathname)
                )
                    return route.continue();
                if (
                    cms &&
                    url.origin === base &&
                    req.method() === 'POST' &&
                    url.pathname === '/admin/visual-editor/layout/canvas-draft'
                ) {
                    requests.push(req.postData());
                    return route.continue();
                }
                events.push(url.pathname);
                return route.abort();
            });
            await button('Edit on page').click();
            await selectChoice(page.getByLabel('Image on page'), '0');
            await button('Media Library').click();
            await page
                .getByRole('button', { name: /cover.png/ })
                .locator('img')
                .waitFor();
            await page.screenshot({ path: dir + '/' + engine + '-gallery.png' });
            await page.getByLabel('Search images').fill('garden');
            await button('Search').click();
            const garden = page.getByRole('button', { name: /garden.png/ });
            await garden.locator('img').waitFor();
            await page.screenshot({ path: dir + '/' + engine + '-library.png' });
            await garden.click();
            const alt = 'The trial greenhouse by the sea';
            await direct.getByAltText(alt).waitFor();
            await apply.click();
            await frame.getByAltText(alt).waitFor();
            const [download] = await Promise.all([
                page.waitForEvent('download'),
                button('Download local draft').click(),
            ]);
            const buffer = await readFile(await download.path());
            assert.ok(!buffer.includes('data:image') && !buffer.includes('/storage/'));
            const restore = panel.locator('input[accept=".json"]');
            await closeWebsite();
            await button('Open local website').click();
            const site = await mkdtemp(dir + '/restore-');
            await writeFile(site + '/index.html', '<main><img src="one.webp" width="240" alt="Original"></main>');
            await writeFile(site + '/one.webp', await readFile(folder + '/assets/images/p1.webp'));
            await choose(site);
            await frame.getByAltText('Original').waitFor();
            const file = { name: 'media.json', mimeType: 'application/json', buffer };
            deny = true;
            await restore.setInputFiles(file);
            await answer(page, 'Reload images');
            await panel.getByRole('alert').waitFor();
            await frame.getByAltText('Original').waitFor();
            deny = false;
            const changed = JSON.parse(buffer.toString());
            changed.design.images[0].path = '@cms/2/' + '0'.repeat(64);
            await restore.setInputFiles({ ...file, buffer: Buffer.from(JSON.stringify(changed)) });
            await answer(page, 'Reload images');
            await panel.getByRole('alert').waitFor();
            await frame.getByAltText('Original').waitFor();
            await restore.setInputFiles(file);
            await answer(page, 'Reload images');
            await frame.getByAltText(alt).waitFor();
            if (cms) {
                await closeWebsite();
                await button('Open local website').click();
                await choose(folder);
                await frame.locator('h1').first().waitFor();
                await button('Edit on page').click();
                await panel.getByText(/Click a text to change it/).waitFor();
                await clickText();
                const title = 'Private device draft';
                await editor.fill(title);
                await editor.press('Enter');
                await selectChoice(page.getByLabel('Size (px)', { exact: true }), '32');
                const width = page.getByLabel('Edit width');
                const originalImage = await direct.locator('img[data-sv-picture="0"]').getAttribute('src');
                await selectChoice(page.getByLabel('Image on page'), '0');
                await selectChoice(width, '390');
                await selectChoice(page.getByLabel('Apply image to'), 'device');
                await selectChoice(page.getByLabel('Replace with'), 'assets/images/p2.webp');
                await button('Reset image').click();
                await button('Media Library').click();
                await garden.click();
                const photo = direct.getByAltText(alt, { exact: true });
                await photo.evaluate((img) => img.decode());
                const changedImage = await photo.getAttribute('src');
                assert.notEqual(originalImage, changedImage);
                await headingInPage.scrollIntoViewIfNeeded();
                await page.screenshot({ path: dir + '/' + engine + '-cms-phone.png' });
                for (const w of ['768', '1440']) {
                    await selectChoice(width, w);
                    await photo.waitFor({ state: 'detached' });
                    assert.equal(await direct.locator('img[data-sv-picture="0"]').getAttribute('src'), originalImage);
                }
                await headingInPage.scrollIntoViewIfNeeded();
                await page.screenshot({ path: dir + '/' + engine + '-cms-desktop.png' });
                await selectChoice(width, '390');
                await photo.waitFor();
                assert.equal(requests.length, 0);
                const start = Date.now();
                await button('Save to CMS').click();
                await panel.getByText('Private draft saved in Sunrice.').waitFor();
                console.log('CMS save ms', Date.now() - start, 'bytes', Buffer.byteLength(requests[0]));
                await photo.waitFor();
                await page.screenshot({ path: dir + '/' + engine + '-saved.png' });
                await apply.click();
                await frame.getByAltText(alt, { exact: true }).waitFor();
                assert.equal(requests.length, 1);
                const payload = JSON.parse(requests[0]);
                assert.deepEqual(Object.values(payload.draft.changes), [title]);
                assert.ok(!requests[0].includes('data:image') && !requests[0].includes('<html'));
                await closeWebsite();
                await button('Open local website').click();
                await choose(folder);
                await frame.locator('h1').first().waitFor();
                await button('Load CMS draft').click();
                await answer(page, 'Replace preview');
                await panel.getByText('Private draft loaded.').waitFor();
                await frame.locator('h1 span').first().waitFor({ state: 'attached' });
                await frame.getByText(title, { exact: true }).first().waitFor();
                assert.equal(await frame.locator('img').first().getAttribute('src'), originalImage);
                await selectChoice(page.getByLabel('Document width'), '390');
                assert.equal(await frame.getByAltText(alt, { exact: true }).getAttribute('src'), changedImage);
                assert.equal(
                    await frame
                        .locator('h1 span')
                        .first()
                        .evaluate((el) => getComputedStyle(el).fontSize),
                    '32px',
                );
                assert.equal(requests.length, 2);
                await page.screenshot({ path: dir + '/' + engine + '-restored.png' });
                if (process.env.TEST_PROJECT === '1') {
                    await button('Store project files').click();
                    await page.screenshot({ path: dir + '/' + engine + '-review.png' });
                    const t = Date.now();
                    await button('Store private copy').click();
                    await panel.getByText('Project files saved. Open them again with Open a saved website.').waitFor();
                    console.log('store', Date.now() - t, requests[2].length);
                    const project = JSON.parse(requests[2]);
                    assert.ok(project.files.some(([name]) => name === 'index.html'));
                    assert.ok(!project.files.some(([name]) => name.endsWith('.js') || name.endsWith('.md')));
                    const fresh = await browser.newPage({
                        viewport,
                        storageState: { cookies: await page.context().cookies(), origins: [] },
                    });
                    fresh.setDefaultTimeout(45000);
                    await fresh.goto(page.url());
                    const hit = (name) => fresh.getByRole('button', { name, exact: true }).click();
                    await hit('Import HTML');
                    const calls = [];
                    fresh.on('request', (r) => {
                        if (r.url().includes('/canvas-draft?')) calls.push(r.postData());
                    });
                    await hit('Open a saved website');
                    await hit('Rename');
                    await fresh.getByLabel('Project name', { exact: true }).fill('Sigana');
                    await hit('Save name');
                    const original = fresh.getByRole('article', { name: 'Sigana', exact: true });
                    await original.getByRole('button', { name: 'Duplicate' }).click();
                    await hit('Create copy');
                    const copy = fresh.getByRole('article', { name: 'Sigana copy' });
                    await copy.waitFor();
                    await copy.locator('img').evaluate((img) => img.decode());
                    assert.deepEqual(
                        calls.map((c) => JSON.parse(c).action),
                        ['list', 'rename', 'list', 'duplicate', 'list'],
                    );
                    await fresh.screenshot({ path: dir + '/' + engine + '-manager.png' });
                    calls.length = 0;
                    const now = Date.now();
                    await copy.getByRole('button', { name: 'Open', exact: true }).click();
                    await fresh.getByText('Private draft loaded.').waitFor();
                    const preview = fresh.frameLocator('iframe[title="Local document"]');
                    await preview.getByText(title, { exact: true }).first().waitFor();
                    console.log('reopen', Date.now() - now);
                    assert.equal(await preview.locator('img').first().getAttribute('src'), originalImage);
                    await selectChoice(fresh.getByLabel('Document width'), '390');
                    await preview.getByAltText(alt, { exact: true }).waitFor();
                    assert.equal(await preview.getByAltText(alt, { exact: true }).getAttribute('src'), changedImage);
                    await fresh.screenshot({ path: dir + '/' + engine + '-project.png' });
                    await hit('Edit on page');
                    await selectChoice(fresh.getByLabel('Image on page'), '0');
                    await selectChoice(fresh.getByLabel('Apply image to'), 'device');
                    await hit('Reset image');
                    await hit('Save to CMS');
                    await fresh.getByText('Private draft saved in Sunrice.').waitFor();
                    assert.equal(calls.length, 3);
                    assert.ok(calls[2].length < 1024 && !calls[2].includes('files'));
                    await hit('Apply to local preview');
                    assert.equal(await preview.locator('img').first().getAttribute('src'), originalImage);
                    await hit('History');
                    await selectChoice(fresh.getByLabel('Saved version'), { index: 1 });
                    await answer(fresh, 'Replace preview');
                    await fresh.getByText(/Previous version loaded in preview/).waitFor();
                    await preview.getByAltText(alt, { exact: true }).waitFor();
                    await fresh.screenshot({ path: dir + '/' + engine + '-version.png' });
                    await hit('Save to CMS');
                    await fresh.getByText('Private draft saved in Sunrice.').waitFor();
                    await hit('History');
                    await fresh.getByLabel('Saved version').click();
                    await fresh.getByRole('option').nth(2).waitFor();
                    await fresh.keyboard.press('Escape');
                    await hit('Hide history');
                    await hit('Remove stored files');
                    await answer(fresh, 'Remove stored files');
                    await fresh.getByText('Stored files removed. The private draft is unchanged.').waitFor();
                    await fresh.close();
                }
            }
            assert.deepEqual(events, []);
        }
        console.log('Local document passed', engine);
    }
} finally {
    await browser.close();
}
