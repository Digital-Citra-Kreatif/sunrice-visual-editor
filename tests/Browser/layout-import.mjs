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
        if (process.env.RECORD_IMPORT) await page.waitForTimeout(1150);
    };
    const button = name => page.getByRole('button', { name, exact: true });
    await page.context().grantPermissions(['clipboard-write'], { origin: base });
    const original = base + '/admin/visual-editor/layout?copy=' + crypto.randomUUID();
    await page.goto(original);
    const initial = await page.locator('.sv-stage').innerText();
    const fragment = `<section class="coast"${process.env.CMS_BINDINGS ? ' style="color: navy"' : ''}><h1>Tideline Growers</h1><p>Seeds for coastal gardens.</p></section>
<img src="garden" alt="Trial greenhouse">
<article><h3>Coastal kale</h3><p>Broad leaves for a windy spring.</p></article>
<article><h3>Dune carrots</h3><p>Short roots for sandy beds.</p></article>
<article><h3>Sea fennel</h3><p>Crisp leaves with a citrus finish.</p></article>
<a href="/visit">Visit the greenhouse</a>`;
    const external = [];
    await page.route('**/*', route => {
        if (route.request().url().startsWith(base + '/')) return route.continue();
        external.push(route.request().url());
        return route.abort();
    });
    const paste = async (text, status = 200) => {
        await page.locator('.sv-paste').click();
        await page.evaluate(value => navigator.clipboard.writeText(value), text);
        const start = performance.now();
        const received = page.waitForResponse(response => response.url().endsWith('/layout/import'));
        await page.keyboard.press('Control+v');
        const response = await received;
        console.log('Review', response.status(), Math.round(performance.now() - start), 'ms');
        assert.equal(response.status(), status);
        assert.equal(await page.locator('section.coast').count(), 0);
    };
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const open = () => button('Import HTML').click();
    await open();
    await paste('<aside style="display:grid;grid-template-columns:2fr 1fr;background:linear-gradient(to right,#efff,rgba(0,50,20,.1))"><p>Local images</p><img src="images/greenhouse.webp" alt="Mapped greenhouse"></aside>');
    const matches = button('Review matches');
    await matches.waitFor();
    assert.ok(await matches.isDisabled());
    await selectChoice(page.locator('[role=dialog][data-state=open] [role=combobox]'), 'garden');
    await shot('match-images');
    await matches.click();
    await page.locator('.sv-proof img').evaluate(el => el.decode());
    const tracks = await page.locator('.sv-proof aside').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').map(parseFloat));
    assert.ok(Math.abs(tracks[0] - 2 * tracks[1]) < 1);
    await button('Create private draft').click();
    await page.waitForURL(url => url.searchParams.get('copy')?.startsWith('f5ed1700-'));
    await page.reload();
    await page.locator('.sv-stage aside img[alt="Mapped greenhouse"]').evaluate(el => el.decode());
    assert.ok(!page.url().includes('greenhouse.webp'));
    await shot('mapped-draft');
    if (process.env.PROJECT_STYLES) {
        const sample = page.locator('.sv-stage aside p');
        await button('Mobile').click();
        await sample.click();
        const originalColor = await sample.evaluate(el => getComputedStyle(el).color);
        await selectChoice(page.locator('label', { hasText: 'Project style' }).getByRole('combobox'), { label:'Forest · v1' });
        await button('Apply · Mobile').click();
        const color = () => sample.evaluate(el => getComputedStyle(el).color);
        assert.equal(await color(), 'rgb(20, 103, 68)');
        await shot('project-style');
        await button('Undo').click();
        assert.equal(await color(), originalColor);
        await button('Redo').click();
        await page.getByText('Draft saved', {exact:true}).waitFor();
        await page.reload();
        await button('Desktop').click();
        assert.equal(await color(), originalColor);
        await button('Mobile').click();
        assert.equal(await color(), 'rgb(20, 103, 68)');
    }
    await page.goto(original);
    await open();
    await shot('paste');
    await paste('<img src="https://example.org/evil" onerror="alert(1)">', 422);
    await page.getByRole('alert').first().waitFor();
    await paste(fragment);
    await page.locator('.sv-proof img').evaluate(el => el.decode());
    await page.setViewportSize({ width: 360, height: 780 });
    await shot('narrow');
    assert.ok(await page.locator('[role=dialog][data-state=open]').evaluate(el => el.scrollWidth <= el.clientWidth));
    await button('Cancel').click();
    await page.setViewportSize(viewport);
    assert.equal(page.url(), original);
    await open();
    await paste(fragment);
    await page.locator('.sv-proof img').evaluate(el => el.decode());
    await shot('conversion');
    await button('Create private draft').click();
    await page.waitForURL(url => url.searchParams.get('copy')?.startsWith('f5ed1700-'));
    const stage = page.locator('.sv-stage');
    await stage.getByText('Tideline Growers', { exact: true }).waitFor();
    await shot('draft');
    for (const [tag, value] of [['h1', 'The Tideline nursery'], ['h3', 'Salt-tolerant kale']]) {
        await stage.locator(tag).first().press('Enter');
        await page.keyboard.insertText(value);
        await page.keyboard.press('Enter');
    }
    const previousImage = await stage.locator('img').getAttribute('src');
    await stage.locator('img').click();
    await page.getByRole('button', { name: /cover/ }).first().click();
    await page.getByText('Draft saved', { exact: true }).waitFor();
    await page.reload();
    await stage.getByText('The Tideline nursery').waitFor();
    await stage.getByText('Salt-tolerant kale').waitFor();
    await stage.locator('img').evaluate(el => el.decode());
    assert.notEqual(await stage.locator('img').getAttribute('src'), previousImage);
    await button('Mobile').click();
    await shot('edited');
    if (process.env.CMS_BINDINGS) {
        const inspector = page.getByLabel('Settings of the selected layer', { exact: true });
        const slots = [
            ['h1', 'Published heading', 'The Tideline nursery'],
            ['p', 'Published caption', 'Seeds for coastal gardens.'],
            ['a', 'Published button label', 'Visit the greenhouse'],
        ];
        const live = 'A field guide to coastal gardens';
        for (const [tag, field] of slots) {
            await stage.locator(tag).first().click();
            await selectChoice(inspector.getByLabel(field), 'intro');
            assert.equal(await stage.locator(tag).first().textContent(), live);
        }
        await page.getByText('Draft saved', { exact: true }).waitFor();
        await page.reload();
        await stage.locator('h1').waitFor();
        await button('Compare').click();
        const proposed = page.frameLocator('iframe[title=Proposed]');
        for (const [tag] of slots) assert.equal(await proposed.locator(tag).first().textContent(), live);
        assert.equal(await proposed.locator('a').getAttribute('href'), '/visit');
        await shot('bound');
        await button('Compare').click();
        for (const [tag, field, originalText] of slots) {
            await stage.locator(tag).first().click();
            await selectChoice(inspector.getByLabel(field), '');
            assert.equal(await stage.locator(tag).first().textContent(), originalText);
        }
        await page.getByText('Draft saved', { exact: true }).waitFor();
        console.log('Nested imported heading, paragraph and button passed save, preview and unbind');
    }
    await page.goto(original);
    await button('Import HTML').waitFor();
    assert.equal(await stage.getByText('The Tideline nursery').count(), 0);
    assert.equal(await stage.innerText(), initial);
    await open();
    await paste('<section style="padding:24px"><h1 style="color:#146744;font-size:36px">Style source</h1>'
        + Array.from({ length:18 }, (_, i) => '<p style="padding:28px;color:#442211">Row '+i+'</p>').join('') + '</section>');
    await button('Create private draft').click();
    await page.waitForURL(url => url.searchParams.get('copy')?.startsWith('f5ed1700-'));
    await button('Mobile').click();
    await selectChoice(page.getByLabel('Zoom',{exact:true}), '1');
    await stage.locator('h1').click();
    await button('Copy style').click();
    const rows = stage.locator('section > p');
    const first = rows.first();
    await first.click();
    await button('Paste style').click();
    const color = () => first.evaluate(el => getComputedStyle(el).color);
    assert.equal(await color(), 'rgb(20, 103, 68)');
    assert.equal(await first.textContent(), 'Row 0');
    await shot('paste-style');
    await button('Undo').click();
    assert.equal(await color(), 'rgb(68, 34, 17)');
    await button('Redo').click();
    await page.getByText('Draft saved', { exact:true }).waitFor();
    await button('Desktop').click();
    assert.equal(await color(), 'rgb(68, 34, 17)');
    await button('Mobile').click();
    assert.equal(await color(), 'rgb(20, 103, 68)');
    await first.click();
    const bounds = await stage.boundingBox();
    await button('Drag to reorder').hover();
    await page.mouse.down();
    await page.mouse.move(bounds.x+bounds.width/2, bounds.y+bounds.height-8);
    await page.waitForFunction(() => document.querySelector('.sv-stage').scrollTop > 180);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    assert.equal(await first.textContent(), 'Row 0');
    assert.equal(await page.locator('.sv-guide').count(), 0);
    assert.deepEqual(external, []);
    assert.deepEqual(errors, []);
    await page.close();
    console.log('Import checks passed');
} finally {
    await browser.close();
}
