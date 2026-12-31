import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

// One device or all screens, line height, a small window, signing out and the network coming back.
// Needs a disposable loopback layout lab with import.
const site = process.env.BASE_URL;
if (!site || !['127.0.0.1', 'localhost'].includes(new URL(site).hostname)) throw new Error('Use a disposable loopback layout workbench.');
const layout = site + '/admin/visual-editor/layout';
const browser = await chromium.launch({ channel: 'chrome' });
try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const signIn = async tab => {
        await tab.goto(site + '/admin/login');
        await tab.locator('#email').fill('designer@example.com');
        await tab.locator('#password').fill('Sunrice-Demo-2026!');
        await Promise.all([tab.waitForURL(url => !url.pathname.endsWith('/login')), tab.locator('button[type=submit]').click()]);
    };
    await signIn(page);
    await page.goto(layout + '?copy=' + crypto.randomUUID());
    const button = name => page.getByRole('button', { name, exact: true });
    await button('Import HTML').click();
    await page.locator('.sv-paste').evaluate((element, html) => {
        const data = new DataTransfer();
        data.setData('text/plain', html);
        element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, '<main style="padding:24px"><h1 style="font-size:50px;line-height:55px;color:#223344">Coffee by the dunes</h1><p>Open every day.</p></main>');
    await button('Create private draft').waitFor();
    await Promise.all([page.waitForURL(/copy=f5ed/), button('Create private draft').click()]);

    const bar = page.getByRole('group', { name: 'Style on the canvas' });
    const css = key => page.locator('.sv-stage h1').evaluate((element, key) => getComputedStyle(element)[key], key);
    const color = async hex => {
        if (!await bar.getByLabel('Other').count()) await bar.getByRole('button', { name: 'Text color', exact: true }).click();
        await bar.getByLabel('Other').fill(hex);
    };
    await page.locator('.sv-stage h1').click();

    // Only the desktop, and then all screens, from the same toolbar.
    const reach = bar.getByLabel('Changes count for');
    assert.equal(await reach.locator('option:checked').innerText(), 'Desktop only');
    await color('#aa0000');
    await button('Mobile').click();
    assert.equal(await css('color'), 'rgb(34, 51, 68)');
    await button('Desktop').click();
    await reach.selectOption('all');
    assert.equal(await page.getByRole('complementary', { name: 'Settings of the selected layer' }).getByLabel('Change it on').inputValue(), 'all', 'The side panel follows.');
    await color('#0000aa');
    assert.equal(await css('color'), 'rgb(0, 0, 170)');
    await button('Mobile').click();
    assert.equal(await css('color'), 'rgb(0, 0, 170)');
    await button('Desktop').click();

    // Larger text keeps its proportion instead of running into itself.
    for (let i = 0; i < 20; i++) await bar.getByRole('button', { name: 'Larger text' }).click();
    assert.equal(await css('fontSize'), '70px');
    assert.equal(await css('lineHeight'), '77px');
    await bar.getByRole('button', { name: 'Reset text size' }).click();
    assert.deepEqual([await css('fontSize'), await css('lineHeight')], ['50px', '55px']);

    // A width for all screens that they have already still takes the place of the desktop's.
    const layer = page.getByRole('group', { name: 'Layer actions' });
    const wide = () => page.locator('.sv-stage h1').evaluate(element => Math.round(element.offsetWidth / element.parentElement.offsetWidth * 20));
    await reach.selectOption('all');
    await layer.getByRole('button', { name: 'Narrow layer' }).click();
    const everywhere = await wide();
    await reach.selectOption('device');
    await layer.getByRole('button', { name: 'Narrow layer' }).click();
    assert.ok(await wide() < everywhere);
    await reach.selectOption('all');
    await layer.getByRole('button', { name: 'Widen layer' }).click();
    assert.equal(await wide(), everywhere);

    // A page enlarged to 200% on a laptop, and a smaller window still.
    for (const [width, height, room] of [[720, 450, 300], [640, 360, 220]]) {
        await page.setViewportSize({ width, height });
        const stage = await page.locator('.sv-stage').boundingBox();
        assert.ok(stage.height >= room && stage.width === width, `${width} × ${height}: ${stage.height} px of canvas`);
        const inspector = page.getByRole('complementary', { name: 'Settings of the selected layer' });
        assert.equal(await inspector.count(), 0, 'The side panel waits to be asked for.');
        await button('Settings').click();
        await inspector.getByLabel('Change it on').waitFor();
        await button('Settings').click();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'No sideways scrolling.');
        const status = await page.locator('.sv-save').boundingBox();
        assert.ok(status.x + status.width <= width + 1, 'Whether the work is saved stays in sight.');
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByText('Draft saved').first().waitFor();

    // Without a network the work waits, and is saved when it is back.
    await context.setOffline(true);
    await color('#00aa00');
    await page.getByText('they are saved once the connection is back').waitFor();
    await context.setOffline(false);
    await page.getByText('Draft saved').first().waitFor();

    // Signed out: says so, says where to go, and the same work is saved after.
    const cookies = await context.cookies();
    await context.clearCookies();
    await color('#aa00aa');
    await page.getByText('You are signed out. Your work is still here').waitFor();
    await context.addCookies(cookies);
    await button('Try saving again').click();
    await page.getByText('Draft saved').first().waitFor();
    assert.equal(await css('color'), 'rgb(170, 0, 170)');

    // Back on the publishing screen, the preview is drawn again and what waits for it can be pressed again.
    const id = await page.evaluate(() => JSON.parse(document.querySelector('script[data-page]')?.textContent || document.querySelector('[data-page]').dataset.page).props.head.id);
    const given = async (route, change) => {
        const answer = await route.fetch();
        if (!answer.headers()['content-type']?.includes('json')) return route.fulfill({ response: answer });
        return route.fulfill({ response: answer, json: change(await answer.json()) });
    };
    await page.route(url => /\/layout\/preview\b/.test(url.pathname) && !url.pathname.includes('preview-link'), route => given(route, data => ({ ...data, publishable: true, releaseEligible: true })));
    await page.addInitScript(id => {
        // As for someone who may also publish.
        const parse = JSON.parse;
        JSON.parse = (text, ...rest) => {
            const data = parse(text, ...rest);
            if (data?.props?.release) Object.assign(data.props, { inbox: [id], release: { ...data.props.release, publisher: true } });
            return data;
        };
    }, id);
    await page.reload();
    for (const visit of ['first', 'second']) {
        const drawn = page.waitForResponse(answer => /\/layout\/preview\//.test(new URL(answer.url()).pathname + '/') && !answer.url().includes('preview-link'));
        await button('Publish').click();
        await (await drawn).finished();
        await page.waitForTimeout(300);
        await page.getByRole('button', { name: 'Publish now' }).and(page.locator(':enabled')).waitFor({ timeout: 5000 }).catch(() => assert.fail('Publish now stays off on the ' + visit + ' visit.'));
        await button('Back to canvas').click();
    }
    // Another version and back again, before that one has come.
    await button('Publish').click();
    const list = page.getByLabel('Version to review');
    const publish = page.getByRole('button', { name: 'Publish now' }).and(page.locator(':enabled'));
    await publish.waitFor();
    const drawn = page.waitForResponse(answer => /\/layout\/preview\//.test(new URL(answer.url()).pathname + '/') && !answer.url().includes('preview-link'));
    await list.evaluate(select => {
        const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
        const choose = value => { set.call(select, value); select.dispatchEvent(new Event('change', { bubbles: true })); };
        const [first, other] = [select.value, Array.from(select.options, option => option.value).find(value => value !== select.value)];
        choose(other);
        return new Promise(done => setTimeout(() => { choose(first); done(); }, 20));
    });
    await (await drawn).finished();
    await page.waitForTimeout(300);
    await publish.waitFor({ timeout: 5000 }).catch(() => assert.fail('Publish now stays off after going to another version and back.'));
    console.log('Canvas comfort: one device or all screens, line height, small windows, offline and signed out.');
} finally {
    await browser.close();
}
