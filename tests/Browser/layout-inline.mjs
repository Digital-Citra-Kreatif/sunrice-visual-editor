import { selectChoice } from './panel.mjs';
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
        assert.equal(await button(page, 'Add a hero').count(), 0);
        await session.close();
    }
    const { page } = await login('designer');
    page.setDefaultTimeout(15000);
    page.on('pageerror', e => console.error(e.message));
    const workspace = crypto.randomUUID();
    const url = site + adminPath + '?copy=' + workspace;
    const node = (type, title, caption = '', extra = {}) => ({
        type, title, caption, id: crypto.randomUUID(), field: null, media: null, spacing: 'normal', children: [], ...extra,
    });
    const heading = 'Seeds for coastal gardens.';
    const tree = [
        node('hero', heading, 'At Tideline Growers, we trial seed varieties for gardens where salt air and heavy winds are part of the season.'),
        node('image', '', 'Our trial greenhouse at the edge of the dunes.', { field: 'garden', media: 2 }),
        node('card-group', 'From the greenhouse', '', { children: [
            node('card', 'Coastal kale', 'Broad, blue-green leaves that stay tender through a windy spring.'),
            node('card', 'Dune carrots', 'Short roots for sandy beds, ready to lift in early summer.'),
            node('card', 'Sea fennel', 'A hardy perennial with crisp leaves and a bright citrus finish.'),
        ] }),
    ];
    const headers = { Accept: 'application/json', 'X-XSRF-TOKEN': decodeURIComponent((await page.context().cookies()).find(c => c.name === 'XSRF-TOKEN').value) };
    const save = (base, tree) => page.request.post(site + adminPath + '/save', { headers, data: { workspace, base, operation: crypto.randomUUID(), tree } });
    const seed = await save(null, tree);
    assert.equal(seed.status(), 200, await seed.text());
    await page.goto(url);
    const stage = page.locator('.sv-stage');
    const title = stage.locator('h1');
    const inspect = page.getByLabel('Settings of the selected layer', { exact: true });
    const shot = async name => page.screenshot({ path: workbench + '/' + name + '.png' });
    const saved = () => page.getByText('Draft saved', { exact: true }).waitFor();
    const type = async (target, value, keyboard = false) => {
        if (keyboard) await target.press('Enter');
        else await target.dblclick();
        await page.keyboard.press('Control+a');
        await page.keyboard.insertText(value);
    };
    await title.waitFor();
    // The canvas must match the responsive hero rule at the sheet's actual
    // container width, including the 1152px cap and fractional zoom.
    for (const zoom of ['0.5', '1', '1.25']) {
        await selectChoice(page.getByLabel('Zoom'), zoom);
        for (const width of [390, 768, 1024, 1440]) {
            await selectChoice(page.getByLabel('Preview width'), String(width));
            const [actual, expected] = await title.evaluate(el => {
                const probe = document.createElement('h1');
                probe.style.fontSize = 'clamp(40px, 6cqw, 76px)';
                probe.textContent = el.textContent;
                el.after(probe);
                const size = node => [getComputedStyle(node).fontSize, node.offsetHeight];
                const result = [size(el), size(probe)];
                probe.remove();
                return result;
            });
            assert.deepEqual(actual, expected);
        }
    }
    await selectChoice(page.getByLabel('Preview width'), '1024');
    await selectChoice(page.getByLabel('Zoom'), '0');
    // Editing an unchanged section after reordering must use the latest tree.
    await title.click();
    await button(inspect, 'Move down').click();
    await type(title, 'Moved hero', true);
    await page.keyboard.press('Enter');
    const firstKind = () => stage.locator('[data-node]').first().getAttribute('data-kind');
    assert.equal(await firstKind(), 'image');
    await button(page, 'Undo').click();
    assert.equal(await title.innerText(), heading);
    assert.equal(await firstKind(), 'image');
    await button(page, 'Undo').click();
    assert.equal(await firstKind(), 'hero');
    await stage.locator('img').evaluate(el => el.decode());
    await shot('editor');
    await page.getByText('For developers', { exact: true }).click();
    const source = page.getByRole('link', { name: /Template code \(for developers\)/ });
    assert.equal(await source.getAttribute('href'), '/admin/visual-editor');
    await stage.locator('h3').first().click();
    assert.equal(await stage.locator('[data-selected=true]').getAttribute('data-kind'), 'card');
    await page.keyboard.press('Alt+Enter');
    assert.ok(await inspect.evaluate(el => el === document.activeElement));
    await button(inspect, 'Select group').click();
    await button(inspect, 'Focus on canvas').click();
    assert.ok(await stage.locator('h2').evaluate(el => el === document.activeElement));
    await page.setViewportSize({ width: 360, height: 740 });
    await source.press('Escape');
    assert.ok(await button(page, 'Layers').evaluate(el => el === document.activeElement));
    await title.click();
    await button(page, 'Mobile').click();
    await shot('narrow');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
        [...document.querySelectorAll('.sv-work header, .sv-work aside')].every(el => el.scrollWidth <= el.clientWidth)));
    await page.setViewportSize({ width: 1536, height: 1000 });
    await button(page, 'Desktop').click();
    await button(page, 'Layers').click();
    await selectChoice(page.getByLabel('Zoom'), '0.5');
    assert.equal(await stage.locator('.sve-inline-page').evaluate(el => el.getBoundingClientRect().width), 512);
    await selectChoice(page.getByLabel('Zoom'), '0');
    // A new section goes under the selected one.
    await stage.locator('h3').last().click();
    await button(page, 'Add a card group').click();
    await button(page, 'Add a card').click();
    await type(stage.locator('h3').last(), 'New seed');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Control+z');
    assert.equal(await stage.locator('h3').last().innerText(), '');
    await page.keyboard.press('Control+Shift+z');
    assert.equal(await stage.locator('h3').last().innerText(), 'New seed');
    await button(page, 'Remove').click();
    await stage.locator('h2').last().click();
    await button(page, 'Remove').click();
    await page.getByLabel('Page layers').getByText(heading).click();
    assert.equal(await stage.locator('[data-selected=true] h1').innerText(), heading);
    console.log(url);
    await button(page, 'Layers').click();
    await title.click();
    await type(title, 'Cancel this', true);
    await page.keyboard.press('Escape');
    assert.equal(await title.innerText(), heading);
    await title.dblclick();
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.evaluate(() => navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob(['<strong>formatted</strong>'], { type: 'text/html' }),
        'text/plain': new Blob(['plain'], { type: 'text/plain' }),
    })]));
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+v');
    assert.equal(await title.innerHTML(), 'plain');
    const ime = await page.context().newCDPSession(page);
    await ime.send('Input.imeSetComposition', { text: '海', selectionStart: 1, selectionEnd: 1 });
    await title.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
    await ime.send('Input.insertText', { text: '海' });
    assert.equal(await title.innerText(), 'plain海');
    await page.keyboard.press('Escape');
    await type(title, 'Seeds for salt-air gardens.');
    await page.keyboard.down('Shift');
    await page.keyboard.press('Home');
    await page.keyboard.up('Shift');
    await shot('editing');
    await page.keyboard.press('Enter');
    await button(page, 'Undo').click();
    assert.equal(await title.innerText(), heading);
    await button(page, 'Redo').click();
    const revised = 'Seeds for salt-air gardens.';
    assert.equal(await title.innerText(), revised);
    await button(page, 'Mobile').click();
    await selectChoice(inspect.getByLabel('Spacing · Mobile'), 'compact');
    await button(page, 'Reset spacing').click();
    assert.equal(await inspect.getByLabel('Spacing · Mobile').getAttribute('data-value'), '');
    await selectChoice(inspect.getByLabel('Spacing · Mobile'), 'compact');
    await shot('mobile');
    await button(page, 'Desktop').click();
    await stage.locator('img').click();
    await shot('picker');
    const cover = inspect.getByRole('button', { name: /cover/ });
    const replacement = await cover.locator('img').evaluate(async el => {
        await el.decode();
        return { url: el.src, width: el.naturalWidth };
    });
    await cover.click();
    assert.equal(await stage.locator('img').evaluate(el => el.src), replacement.url);
    await button(inspect, 'Edit Alt text').press('Enter');
    await inspect.getByRole('textbox').fill('Kebun pesisir');
    await button(inspect, 'Apply').click();
    await inspect.getByLabel('Decorative image').check();
    await inspect.getByLabel('Decorative image').uncheck();
    await type(stage.locator('figcaption'), 'Kebun pesisir');
    await stage.locator('h3').first().click();
    await type(stage.locator('h3').first(), 'Pertama', true);
    await page.keyboard.press('Enter');
    await type(stage.locator('article p').first(), 'A hardy selection');
    await page.keyboard.press('Enter');
    await button(page, 'Duplicate').click();
    await type(stage.locator('h3').nth(1), 'Kedua');
    await page.keyboard.press('Enter');
    await button(page, 'Move up').click();
    await button(page, 'Hide').click();
    await button(page, 'Undo').click();
    await saved();
    await page.reload();
    await title.waitFor();
    assert.equal(await title.innerText(), revised);
    assert.equal(await stage.locator('article p').first().innerText(), 'A hardy selection');
    const sizes = [320, 390, 768, 1024, 1440];
    const geometry = element => [element.offsetWidth, element.offsetHeight, getComputedStyle(element).fontSize];
    const layout = {};
    await selectChoice(page.getByLabel('Zoom'), '1');
    for (const width of sizes) {
        await selectChoice(page.getByLabel('Preview width'), String(width));
        layout[width] = await title.evaluate(geometry);
    }
    await button(page, 'Compare').click();
    const proposed = page.frameLocator('iframe[title=Proposed]');
    await proposed.getByText('Kedua', { exact: true }).waitFor();
    assert.deepEqual(await proposed.locator('h3').allTextContents(), ['Kedua', 'Pertama', 'Dune carrots', 'Sea fennel']);
    assert.equal(await proposed.locator('script').count(), 0);
    assert.equal(await page.locator('iframe[title=Proposed]').getAttribute('sandbox'), '');
    await proposed.locator('img[alt="Kebun pesisir"]').waitFor();
    for (const width of sizes) {
        const frame = page.locator('iframe[title=Proposed]');
        await selectChoice(page.getByLabel('Preview width'), String(width));
        const info = await proposed.locator('h1').evaluate(el => ({
            width: innerWidth, scroll: document.documentElement.scrollWidth, padding: getComputedStyle(el.parentElement).paddingTop,
            loaded: document.querySelector('img').naturalWidth, title: el.textContent,
        }));
        assert.equal(info.width, width);
        assert.equal(info.scroll, width);
        assert.equal(info.padding, width < 768 ? '12px' : '24px');
        assert.equal(info.title, revised);
        assert.equal(info.loaded, replacement.width);
        const preview = await proposed.locator('h1').evaluate(geometry);
        assert.deepEqual(preview, layout[width]);
        metrics[width] = { ...info, preview, canvas: layout[width] };
        await frame.locator('..').screenshot({ path: workbench + '/frame-' + width + '.png' });
    }
    await button(page, 'Compare').click();
    await title.click();
    await selectChoice(inspect.getByLabel('Heading comes from'), 'title');
    await button(inspect, 'Edit CMS draft title · en').press('Enter');
    await inspect.getByRole('textbox').fill('Draft ' + crypto.randomUUID());
    await button(inspect, 'Save CMS draft').click();
    await page.getByText(/CMS draft saved/).waitFor();
    await saved();
    await title.dblclick();
    assert.equal(await title.getAttribute('contenteditable'), 'false');
    await button(page, 'Compare').click();
    await proposed.getByRole('heading', { name: 'Home', exact: true }).waitFor();
    await button(page, 'Compare').click();
    const other = await page.context().newPage();
    await other.goto(url);
    await other.locator('.sv-stage h1').waitFor();
    await page.route('**/layout/save', route => route.fulfill({ status: 503, json: { message: 'Temporarily unavailable' } }), { times: 1 });
    await type(stage.locator('section > p').first(), 'First tab');
    await page.keyboard.press('Enter');
    await page.getByText('Unsaved changes', { exact: true }).waitFor();
    await button(page, 'Try saving again').waitFor();
    await shot('retry');
    await button(page, 'Try saving again').click();
    await saved();
    await other.locator('.sv-stage figcaption').dblclick();
    await other.keyboard.press('Control+a');
    await other.keyboard.insertText('Keep this edit');
    await other.keyboard.press('Enter');
    await other.getByText(/Another tab saved/).waitFor();
    await other.getByText('Newer draft found', { exact: true }).waitFor();
    await other.screenshot({ path: workbench + '/conflict.png' });
    assert.equal(await other.locator('.sv-stage figcaption').innerText(), 'Keep this edit');
    await button(other, 'Load latest draft').click();
    await other.locator('.sv-stage').getByText('First tab').waitFor();
    await other.close();
    await publicPage.reload();
    assert.equal(await publicPage.locator('body').innerText(), before);
    assert.ok(!requests.some(url => url.includes('visual-editor')));
    metrics.elapsed = performance.now() - started;
    await writeFile(workbench + '/widths.json', JSON.stringify(metrics, null, 2));
} finally {
    await browser.close();
}
