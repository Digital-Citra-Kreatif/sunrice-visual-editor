import { selectChoice } from './panel.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

// Styling and images from the toolbar beside the selected layer. Needs a
// disposable loopback layout lab with import and at least two published images.
const site = process.env.BASE_URL;
if (!site || !['127.0.0.1', 'localhost'].includes(new URL(site).hostname)) throw new Error('Use a disposable loopback layout workbench.');
const layout = site + '/admin/visual-editor/layout';
const evidence = process.env.EVIDENCE_DIR;
if (evidence) await mkdir(evidence, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });

async function designer(width = 1440, height = 900) {
    const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
    page.setDefaultTimeout(10000);
    page.errors = [];
    page.on('pageerror', error => page.errors.push(error.message));
    await page.goto(site + '/admin/login');
    await page.locator('#email').fill('designer@example.com');
    await page.locator('#password').fill('Sunrice-Demo-2026!');
    await Promise.all([page.waitForURL(url => !url.pathname.endsWith('/login')), page.locator('button[type=submit]').click()]);
    await page.goto(layout + '?copy=' + crypto.randomUUID());
    await page.locator('.sv-stage').waitFor();
    return page;
}
function tools(page) {
    const bar = page.getByRole('group', { name: 'Style on the canvas' });
    const button = (name, root = page) => root.getByRole('button', { name, exact: true });
    return {
        bar, button, on: name => button(name, bar), inspector: page.getByLabel('Settings of the selected layer', { exact: true }),
        saved: () => page.getByText('Draft saved', { exact: true }).waitFor(),
        shot: async name => evidence && page.screenshot({ path: evidence + '/' + name + '.png' }),
        css: (selector, key) => page.locator(selector).first().evaluate((element, key) => getComputedStyle(element)[key], key),
        // The toolbar and the layer it styles never share a pixel.
        async clear(where) {
            const [a, b] = await page.evaluate(() => ['.sv-style', '.sv-stage [data-selected=true]'].map(s => document.querySelector(s).getBoundingClientRect().toJSON()));
            const stage = await page.locator('.sv-stage').evaluate(el => el.getBoundingClientRect().toJSON());
            const bottom = Math.min(b.bottom, stage.bottom);
            const top = Math.max(b.top, stage.top);
            assert.ok(a.bottom <= top + 1 || a.top >= bottom - 1 || a.right <= b.left || a.left >= b.right, where + ': the toolbar covers the layer ' + JSON.stringify([a, b]));
            assert.ok(a.left >= stage.left - 1 && a.right <= stage.right + 1, where + ': the toolbar leaves the canvas');
        },
    };
}

async function paste(page, html, css) {
    const { button } = tools(page);
    await button('Import HTML').click();
    if (css) await page.locator('.sv-import input[accept=".css"]').setInputFiles({ name: 'page.css', mimeType: 'text/css', buffer: Buffer.from(css) });
    await page.locator('.sv-paste').evaluate((element, html) => {
        const data = new DataTransfer();
        data.setData('text/plain', html);
        element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, html);
    await button('Create private draft').or(button('Review matches')).first().waitFor().catch(async () => { throw new Error('Import refused: ' + await page.locator('.sv-import').innerText()); });
    if (await button('Review matches').count()) {
        for (const select of await page.locator('.sv-import [role=combobox]').all()) await selectChoice(select, 'cover');
        await button('Review matches').click();
    }
    await Promise.all([page.waitForURL(/copy=f5ed/), button('Create private draft').click()]);
}

async function imported() {
    const page = await designer();
    const { bar, on, button, inspector, saved, shot, css, clear } = tools(page);
    const html = '<main style="padding:24px"><h1 style="font-size:48px">Coffee by the dunes</h1><p>Open every day from eight until the light goes.</p>'
        + '<img src="cover" alt="The cafe at noon"><h2>What we bake</h2><p>Rye bread, almond cake and salted buns.</p></main>';
    await paste(page, html);
    const title = page.locator('.sv-stage h1');
    await title.click();

    // One value at a time, for the device on the canvas, and the same in the side panel.
    assert.equal(await bar.getByLabel('Text size', { exact: true }).inputValue(), '48');
    await on('Larger text').click();
    await on('Larger text').click();
    assert.equal(await css('.sv-stage h1', 'fontSize'), '50px');
    assert.equal(await inspector.getByLabel('Font size · px', { exact: true }).inputValue(), '50');
    await inspector.getByLabel('Font size · px', { exact: true }).fill('52');
    assert.equal(await bar.getByLabel('Text size', { exact: true }).inputValue(), '52');
    await selectChoice(bar.getByLabel('Font weight', { exact: true }), '300');
    assert.equal(await css('.sv-stage h1', 'fontWeight'), '300');
    await on('Align center').click();
    assert.equal(await css('.sv-stage h1', 'textAlign'), 'center');
    assert.equal(await inspector.getByLabel('Align', { exact: true }).getAttribute('data-value'), 'center');
    await on('Text color').click();
    await clear('colors open');
    await bar.getByLabel('Other', { exact: true }).fill('#aa3300');
    assert.equal(await css('.sv-stage h1', 'color'), 'rgb(170, 51, 0)');
    await shot('1-text');
    await on('Text color').click();

    // Quick changes to one value are one step back. A reset gives the imported value.
    await page.waitForTimeout(900);
    for (let i = 0; i < 5; i++) await on('Larger text').click();
    assert.equal(await css('.sv-stage h1', 'fontSize'), '57px');
    await button('Undo').click();
    assert.equal(await css('.sv-stage h1', 'fontSize'), '52px');
    await on('Reset text size').click();
    assert.equal(await css('.sv-stage h1', 'fontSize'), '48px');
    assert.equal(await on('Reset text size').count(), 0);

    // Space: a handle dragged, moved with the keys, and typed.
    await on('Spacing').click();
    const handle = page.getByRole('button', { name: 'Handle for the space inside, top' });
    const at = await handle.boundingBox();
    const scale = await page.locator('.sv-stage > div').evaluate(el => Number(el.style.zoom));
    await page.mouse.move(at.x + 12, at.y + 12);
    await page.mouse.down();
    await page.mouse.move(at.x + 12, at.y + 12 + 30 * scale, { steps: 5 });
    await shot('2-space-drag');
    await page.mouse.up();
    const dragged = parseFloat(await css('.sv-stage h1', 'paddingTop'));
    assert.ok(Math.abs(dragged - 30) <= 2, 'dragged 30, got ' + dragged);
    await handle.focus();
    await page.keyboard.press('Shift+ArrowUp');
    await page.keyboard.press('ArrowDown');
    assert.equal(await css('.sv-stage h1', 'paddingTop'), dragged + 9 + 'px');
    assert.equal(await bar.getByLabel('Space inside, top', { exact: true }).inputValue(), String(dragged + 9));
    await bar.getByLabel('Space inside, left', { exact: true }).fill('16');
    assert.equal(await css('.sv-stage h1', 'paddingLeft'), '16px');
    await clear('spacing open');
    await on('Reset spacing').click();
    assert.equal(await css('.sv-stage h1', 'paddingTop'), '0px');
    await on('Corners').click();
    await bar.getByLabel('Corner rounding', { exact: true }).fill('12');
    assert.equal(await css('.sv-stage h1', 'borderRadius'), '12px');

    // A phone value stays on the phone.
    await button('Mobile').click();
    assert.equal(await css('.sv-stage h1', 'textAlign'), 'start');
    assert.equal(await on('Reset alignment').count(), 0);
    await on('Align right').click();
    await bar.locator('option:checked', { hasText: 'Mobile only' }).waitFor({ state: 'attached' });
    await clear('phone');
    await shot('3-phone');
    await button('Tablet').click();
    await clear('tablet');
    assert.equal(await css('.sv-stage h1', 'textAlign'), 'start');
    await button('Desktop').click();
    assert.equal(await css('.sv-stage h1', 'textAlign'), 'center');

    // Keyboard only: into the toolbar from the layer, and back.
    await title.focus();
    await page.keyboard.press('Alt+F10');
    assert.ok(await bar.evaluate(el => el.contains(document.activeElement)));
    await on('Fill color').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.activeElement?.closest('.sv-style-row'));
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.row), 'background-color');
    await page.keyboard.press('Escape');
    assert.ok(await title.evaluate(el => el === document.activeElement));

    // Images: opened from the picture itself, for every screen or for one.
    const image = page.locator('.sv-stage img');
    await image.click();
    await clear('image');
    await image.dblclick();
    const choices = bar.locator('.sv-pictures button');
    await choices.first().waitFor();
    assert.ok(await choices.count() > 1, 'The lab needs two published images.');
    await clear('pictures');
    await shot('4-image');
    const source = await image.getAttribute('src');
    await bar.locator('.sv-pictures button[aria-pressed=false]').first().click();
    const replaced = await image.getAttribute('src');
    assert.notEqual(replaced, source);
    await button('Undo').click();
    assert.equal(await image.getAttribute('src'), source);
    await image.focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.activeElement?.closest('.sv-pictures'));
    await on('Alt text').click();
    await bar.getByLabel('What the image shows', { exact: true }).fill('Two cups on a table');
    await page.keyboard.press('Enter');
    assert.equal(await image.getAttribute('alt'), 'Two cups on a table');
    await on('Crop').click();
    await selectChoice(bar.getByLabel('Image fit', { exact: true }), 'cover');
    await bar.getByLabel('Image height', { exact: true }).fill('200');
    await on('Focus: top left').click();
    assert.equal(await css('.sv-stage img', 'objectFit'), 'cover');
    assert.equal(await css('.sv-stage img', 'height'), '200px');
    assert.equal(await css('.sv-stage img', 'objectPosition'), '0% 0%');
    assert.equal(await inspector.getByRole('button', { name: 'Focus: top left' }).getAttribute('aria-pressed'), 'true');
    await clear('crop');
    await shot('4b-crop');
    await button('Mobile').click();
    assert.equal(await css('.sv-stage img', 'objectPosition'), '50% 50%');
    await on('Focus: bottom right').click();
    await button('Desktop').click();
    assert.equal(await css('.sv-stage img', 'objectPosition'), '0% 0%');
    if (await inspector.getByLabel('Image on a phone').count()) {
        await button('Mobile').click();
        await on('Replace').click();
        await bar.locator('.sv-pictures button[aria-pressed=false]').first().click();
        assert.notEqual(await image.getAttribute('src'), source);
        await shot('5-image-phone');
        // The description is for every screen. Without one, each image keeps its own, also with the row left open.
        await on('Alt text').click();
        await bar.getByText('On all screens', { exact: true }).waitFor();
        const words = bar.getByLabel('What the image shows', { exact: true });
        await words.fill('');
        await page.keyboard.press('Enter');
        const onPhone = await words.inputValue();
        assert.equal(onPhone, await image.getAttribute('alt'));
        await button('Desktop').click();
        assert.notEqual(await words.inputValue(), onPhone);
        assert.equal(await words.inputValue(), await image.getAttribute('alt'));
        await words.fill('Two cups on a table');
        await page.keyboard.press('Enter');
        await on('Alt text').click();
        await button('Mobile').click();
        await button('Desktop').click();
        assert.equal(await image.getAttribute('src'), source);
        await button('Mobile').click();
        await on('Reset image').click();
        assert.equal(await image.getAttribute('src'), source);
        await button('Desktop').click();
    } else console.log('Responsive images are off in this lab: skipped.');

    // A layer taller than the canvas gets the toolbar in a row of its own.
    await page.locator('.sv-layers button').first().click();
    await clear('tall layer');
    await shot('6-tall');
    await saved();
    await page.reload();
    await page.locator('.sv-stage h1').waitFor();
    assert.equal(await css('.sv-stage h1', 'fontWeight'), '300');
    assert.equal(await page.locator('.sv-stage img').getAttribute('alt'), 'Two cups on a table');
    assert.equal(await css('.sv-stage img', 'objectPosition'), '0% 0%');
    assert.deepEqual(page.errors, []);
}

// Grids, crops, shadows and gradients that an import brings: a change to one value keeps
// the rest, and a reset gives back exactly what was imported.
async function adapted() {
    const page = await designer();
    const { bar, on, button, inspector, saved, shot, css, clear } = tools(page);
    await paste(page, '<link rel="stylesheet" href="page.css"><main><section class="g"><img src="cover" alt="The cafe"><div><h2>Bread</h2><p>Rye and almond.</p></div></section>'
        + '<section data-flow="flush" style="padding:8px"><div data-flow="metrics"><div><p>12</p></div><div><p>40</p></div></div></section>'
        + `<section><ul><li><img src="cover" alt="A shelf" style="height:180px;object-fit:cover"><a href="/visit" data-emblem='["0 0 24 24",24,24,["M3 4L21 12L3 20Z","currentColor","none",10]]'>Plan a visit</a></li></ul></section></main>`,
    '.g{display:grid;grid-template-columns:1fr 0.5fr;column-gap:24px;row-gap:12px;padding:32px;border-radius:12px;box-shadow:0px 8px 24px rgba(0,0,0,0.2);background-image:linear-gradient(90deg,#dfe8e4,#ffffff)}'
        + '.g > img{object-fit:cover;object-position:20% 80%;height:240px;width:100%;border-radius:8px}@media (max-width:600px){.g{grid-template-columns:1fr}}');
    const grid = '.sv-stage section', image = '.sv-stage section > img';
    const keys = { [grid]: ['display', 'gridTemplateColumns', 'columnGap', 'rowGap', 'paddingTop', 'paddingLeft', 'borderRadius', 'boxShadow', 'backgroundImage', 'backgroundColor', 'textAlign'],
        [image]: ['objectFit', 'objectPosition', 'height', 'width', 'borderRadius', 'paddingTop'] };
    const read = async selector => Object.fromEntries(await Promise.all(keys[selector].map(async key => [key, await css(selector, key)])));
    const only = async (selector, before, changed) => {
        const after = await read(selector);
        for (const key of keys[selector]) if (!changed.includes(key)) assert.equal(after[key], before[key], selector + ' ' + key + ' was overwritten');
        for (const key of changed) assert.notEqual(after[key], before[key], selector + ' ' + key + ' did not change');
    };
    const layer = async name => { await page.locator('.sv-layers button').filter({ hasText: name }).first().click(); await bar.waitFor(); };

    await layer('section');
    const section = await read(grid);
    assert.equal(section.display, 'grid');
    assert.equal(section.gridTemplateColumns.split(' ').length, 2);
    assert.match(section.boxShadow, /24px/);
    assert.match(section.backgroundImage, /linear-gradient/);
    assert.equal(await bar.locator('.sv-reset').count(), 0, 'an imported value is not an own value');
    await on('Spacing').click();
    assert.equal(await bar.getByLabel('Space inside, top', { exact: true }).inputValue(), '32');
    await bar.getByLabel('Space inside, top', { exact: true }).fill('60');
    await only(grid, section, ['paddingTop']);
    await on('Corners').click();
    assert.equal(await bar.getByLabel('Corner rounding', { exact: true }).inputValue(), '12');
    await bar.getByLabel('Corner rounding', { exact: true }).fill('30');
    await on('Align center').click();
    await on('Fill color').click();
    await bar.getByLabel('Other', { exact: true }).fill('#aa3300');
    await only(grid, section, ['paddingTop', 'borderRadius', 'textAlign', 'backgroundColor']);
    await bar.getByText('A gradient covers the fill.').waitFor();
    await clear('grid');
    await shot('9-grid');
    for (const name of ['Reset spacing', 'Reset corners', 'Reset alignment', 'Reset fill color']) await on(name).click();
    await only(grid, section, []);

    await page.locator(image).click();
    const picture = await read(image);
    assert.equal(picture.objectPosition, '20% 80%');
    await on('Crop').click();
    assert.equal(await bar.getByLabel('Image fit', { exact: true }).getAttribute('data-value'), 'cover');
    assert.equal(await bar.getByLabel('Image height', { exact: true }).inputValue(), '240');
    await on('Focus: top right').click();
    await only(image, picture, ['objectPosition']);
    await button('Mobile').click();
    assert.equal(await css(image, 'objectPosition'), '20% 80%', 'the desktop focus stays on the desktop');
    assert.equal((await css(grid, 'gridTemplateColumns')).split(' ').length, 1);
    await button('Desktop').click();
    await on('Reset crop').click();
    await only(image, picture, []);
    assert.equal(await inspector.locator('.sv-focus [aria-pressed=true]').count(), 0);

    // A link keeps the small icon it was imported with, and the photo in a list its crop.
    const link = '.sv-stage li a';
    await page.locator(link).click();
    const looks = async () => [await css(link, 'fontSize'), await css(link, 'color'), await css(link, 'paddingTop')];
    const plain = await looks();
    const icon = () => page.locator(link + ' svg').evaluate(svg => svg.outerHTML);
    const drawn = await icon();
    assert.equal(await css(link + ' svg', 'display'), 'inline', 'the icon stands before the text, as on the page');
    await bar.getByLabel('Text size', { exact: true }).fill('28');
    await on('Text color').click();
    await bar.getByLabel('Other', { exact: true }).fill('#aa3300');
    await on('Spacing').click();
    await bar.getByLabel('Space inside, top', { exact: true }).fill('9');
    assert.deepEqual(await looks(), ['28px', 'rgb(170, 51, 0)', '9px']);
    assert.equal(await icon(), drawn);
    await clear('link with an icon');
    await shot('11-link-icon');
    for (const name of ['Reset text size', 'Reset text color', 'Reset spacing']) await on(name).click();
    assert.deepEqual(await looks(), plain);
    const photo = '.sv-stage li img';
    await page.locator(photo).click();
    await on('Crop').click();
    assert.equal(await bar.getByLabel('Image height', { exact: true }).inputValue(), '180');
    await bar.getByLabel('Image height', { exact: true }).fill('220');
    assert.deepEqual([await css(photo, 'height'), await css(photo, 'objectFit')], ['220px', 'cover']);
    await on('Reset crop').click();
    assert.deepEqual([await css(photo, 'height'), await css(photo, 'objectFit')], ['180px', 'cover']);

    // A recognised layout with space of its own says so, rather than seeming to ignore the value.
    const flush = page.locator('.sv-layers button').filter({ hasText: 'section' }).nth(1);
    await flush.click();
    assert.equal(await bar.locator('.sv-overruled').count(), 0);
    await on('Spacing').click();
    await bar.getByLabel('Space inside, top', { exact: true }).fill('70');
    assert.equal(await css('.sv-stage .sv-flow-flush', 'paddingTop'), '0px');
    await bar.locator('.sv-overruled').waitFor();
    await shot('10-overruled');
    await on('Reset spacing').click();
    assert.equal(await bar.locator('.sv-overruled').count(), 0);
    await saved();
    assert.deepEqual(page.errors, []);
}

async function sections() {
    const page = await designer(1280, 800);
    const { bar, on, button, inspector, saved, shot, css, clear } = tools(page);
    const heading = page.locator('.sv-stage h1').first();
    await heading.click();
    const section = '.sv-stage [data-selected=true]';
    await clear('section');
    await selectChoice(bar.getByLabel('Heading size', { exact: true }), 'small');
    assert.equal(await css('.sv-stage h1', 'fontSize'), '20px');
    await button('Mobile').click();
    await selectChoice(bar.getByLabel('Heading size', { exact: true }), 'large');
    assert.equal(await css('.sv-stage h1', 'fontSize'), '40px');
    assert.equal(await inspector.getByLabel('Heading size · Mobile').getAttribute('data-value'), 'large');
    await on('Reset heading size').click();
    assert.equal(await css('.sv-stage h1', 'fontSize'), '20px');
    await button('Desktop').click();
    await on('Spacing').click();
    const handle = page.getByRole('button', { name: 'Handle for the space inside, top' });
    const at = await handle.boundingBox();
    await page.mouse.move(at.x + 12, at.y + 12);
    await page.mouse.down();
    await page.mouse.move(at.x + 12, at.y + 36, { steps: 4 });
    await page.mouse.up();
    assert.equal(await css(section, 'paddingTop'), '48px');
    await handle.focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await css(section, 'paddingTop'), '24px');
    await on('Why fewer options?').click();
    await bar.getByText(/ready-made choices/).waitFor();
    await clear('why');
    await shot('7-section');
    assert.equal(await on('Text color').count(), 0);
    await saved();
    assert.deepEqual(page.errors, []);
}

async function narrow() {
    const page = await designer(390, 844);
    const { bar, clear, shot, button } = tools(page);
    if (await page.locator('.sv-layers').count()) await button('Layers').click();
    await page.locator('.sv-stage h1').first().click();
    await clear('narrow window');
    assert.equal(await bar.getAttribute('data-docked'), 'true');
    await shot('8-narrow');
}

try {
    const results = await Promise.allSettled([imported(), adapted(), sections(), narrow()]);
    for (const result of results) if (result.status === 'rejected') console.error(result.reason);
    assert.ok(results.every(result => result.status === 'fulfilled'));
    console.log('Canvas styling and images: by pointer and keyboard, on three devices, passed');
} finally {
    await browser.close();
}
