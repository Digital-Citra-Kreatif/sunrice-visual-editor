import { answer, selectChoice } from './panel.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

// A named version goes to the reviewer, comes back with a note, goes again, is published and taken back:
// one name for it on every screen. Needs a disposable loopback layout lab with import and release.
const site = process.env.BASE_URL;
if (!site || !['127.0.0.1', 'localhost'].includes(new URL(site).hostname)) throw new Error('Use a disposable loopback layout workbench.');
const evidence = process.env.EVIDENCE_DIR;
if (evidence) await mkdir(evidence, { recursive: true });
const layout = site + '/admin/visual-editor/layout';
const browser = await chromium.launch({ channel: 'chrome' });
try {
    const errors = [];
    const signIn = async who => {
        const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
        page.setDefaultTimeout(15000);
        page.on('pageerror', error => errors.push(error.message));
        await page.goto(site + '/admin/login');
        await page.locator('#email').fill(who + '@example.com');
        await page.locator('#password').fill('Sunrice-Demo-2026!');
        await Promise.all([page.waitForURL(url => !url.pathname.endsWith('/login')), page.locator('button[type=submit]').click()]);
        return page;
    };
    const [designer, reviewer, publisher] = await Promise.all(['designer', 'reviewer', 'publisher'].map(signIn));
    const button = (page, name) => page.getByRole('button', { name, exact: true });
    const shot = async (page, name) => evidence && page.screenshot({ path: evidence + '/' + name + '.png' });
    const props = page => page.evaluate(() => JSON.parse(document.querySelector('script[data-page]')?.textContent || document.querySelector('[data-page]').dataset.page).props);
    const mark = Date.now().toString(36);
    const send = async name => {
        await button(designer, 'Request review').click();
        await designer.getByLabel('Name of this version').fill(name);
        await shot(designer, 'send-for-review');
        await button(designer, 'Send for review').click();
        await designer.getByText(/^Sent for review\./).waitFor();
    };
    const choose = async (page, name) => {
        await page.goto(layout);
        const list = page.getByLabel('Version to review');
        await list.click();
        const option = page.getByRole('option').filter({ hasText: name });
        const text = await option.innerText();
        await option.click();
        await page.locator('iframe[title=Proposed]').waitFor();
        return text;
    };

    await designer.goto(layout + '?copy=' + crypto.randomUUID());
    await button(designer, 'Import HTML').click();
    await designer.locator('.sv-paste').evaluate((element, html) => {
        const data = new DataTransfer();
        data.setData('text/plain', html);
        element.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, '<main style="padding:24px"><h1 style="font-size:40px;color:#163d34">Harbour rooms ' + mark + '</h1><p>Open all year</p></main>');
    await Promise.all([designer.waitForURL(/copy=f5ed/), button(designer, 'Create private draft').click()]);
    const named = 'January prices ' + mark;
    await send(named);

    const name = await choose(reviewer, named);
    assert.match(name, /^“January prices \w+” · \d+ \w+ \d{4}, \d\d:\d\d · \S/);
    await button(reviewer, 'Ask for changes').click();
    assert.ok(await button(reviewer, 'Send back to the designer').isDisabled(), 'A note is needed.');
    await reviewer.getByLabel('What should change?').fill('The heading is too long.\n<b>Shorten</b> it.');
    await shot(reviewer, 'ask-for-changes');
    await button(reviewer, 'Send back to the designer').click();
    await reviewer.getByText('Sent back. The designer sees your note on the canvas.').waitFor();
    assert.equal(await button(reviewer, 'Ask for changes').count(), 0);
    await reviewer.getByText('Sent back to the designer: The heading is too long.').waitFor();

    await designer.reload();
    const notice = designer.locator('.sve-live-notice').filter({ hasText: 'The reviewer asked for changes.' });
    await notice.waitFor();
    assert.ok((await notice.innerText()).includes('<b>Shorten</b> it.'), 'The note is shown as it was written.');
    assert.ok((await notice.innerText()).includes(named));
    await designer.getByText('Changes asked for').first().waitFor();
    await shot(designer, 'changes-asked-for');
    const again = named + ' b';
    await send(again);
    await notice.waitFor({ state: 'detached' });

    await choose(reviewer, again);
    await button(reviewer, 'Approve this version').click();
    await reviewer.getByText(/^Approved\. /).waitFor();
    const chosen = await choose(publisher, again);
    await publisher.getByText(/^Approved for /).waitFor();
    const asked = [];
    await button(publisher, 'Publish now').click();
    asked.push(await answer(publisher, 'Publish now'));
    await publisher.getByText('Published. Visitors see this version now.').waitFor();
    assert.ok(asked[0].includes(chosen), 'The question before publishing names the version as the list does: ' + asked[0]);
    await publisher.getByText('Live now · ' + chosen).first().waitFor();

    // Nothing is chosen to go back to until someone does.
    const back = publisher.getByLabel('Go back to');
    assert.equal(await back.getAttribute('data-value'), '');
    assert.ok(await button(publisher, 'Restore this version').isDisabled());
    await publisher.getByText('Publishing history').click();
    assert.ok((await publisher.locator('details li').first().innerText()).includes(chosen));
    assert.ok(!/account \d/.test(await publisher.locator('main').innerText()), 'People go by their names.');
    await shot(publisher, 'published');
    await selectChoice(back, 'original');
    await publisher.frameLocator('iframe[title=Proposed]').locator('body').waitFor();
    await button(publisher, 'Restore this version').click();
    asked.push(await answer(publisher, 'Restore this version'));
    await publisher.getByText('Restored. Visitors see the original page now.').waitFor();
    assert.ok(asked[1].includes('Put the original page back'));
    const { history } = (await props(publisher)).release;
    await back.click();
    assert.ok((await publisher.getByRole('option').nth(1).innerText()).includes(' · published ') && history[0].by);
    assert.deepEqual(errors, []);
    console.log('Layout review: sent by name, sent back with a note, approved, published and taken back.');
} finally {
    await browser.close();
}
