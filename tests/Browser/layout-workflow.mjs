import { answer, selectChoice } from './panel.mjs';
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
const caption = page => page.locator('.sve-layout-fields textarea').first();
const proposed = page => page.frameLocator('iframe[title=Proposed]');
const shot = (page, name) => page.screenshot({ path: workbench + '/' + name + '.png', fullPage: true });
const open = async page => {
    await page.goto(site + adminPath);
    await page.getByRole('heading', { name: 'Layout drafts' }).waitFor();
};
const expand = async page => {
    const hero = page.locator('summary').filter({ hasText: /^Hero 1/ });
    await hero.waitFor();
    if (!await caption(page).isVisible()) await hero.click();
    await caption(page).waitFor();
};
const settled = page => page.getByRole('status').filter({ hasText: 'Draft saved' }).waitFor();
const saveResponse = page => page.waitForResponse(response => response.url().endsWith(adminPath + '/save'));

try {
    const { session, page: designer } = await login('designer');
    if (process.env.RESTORE_EXISTING) {
        const publisher = (await login('publisher')).page;
        const anonymous = await (await context()).newPage();
        await open(publisher);
        await anonymous.goto(site);
        await anonymous.locator('.sve-layout').waitFor();
        await shot(anonymous, 'anonymous-active-release');
        await shot(publisher, 'publisher-active-release');
        const rollbackStarted = performance.now();
        await selectChoice(publisher.getByLabel('Go back to'), 'original');
        await button(publisher, 'Restore this version').click();
        await answer(publisher, 'Restore this version');
        await publisher.getByText('Restored. Visitors see the original page now.').waitFor();
        await anonymous.reload();
        await anonymous.locator('figcaption').first().waitFor();
        assert.equal(await anonymous.locator('.sve-layout').count(), 0);
        await shot(anonymous, 'anonymous-restored');
        console.log(JSON.stringify({ rollbackVisibleMs: performance.now() - rollbackStarted }));
    } else if (process.env.RESTORED_CAPTION) {
        await open(designer);
        await settled(designer);
        await proposed(designer).getByText(process.env.RESTORED_CAPTION, { exact: true }).waitFor();
        await shot(designer, 'designer-after-restart');
        console.log('Saved draft opened in a new browser session after restart.');
    } else {
        const reviewer = (await login('reviewer')).page;
        const publisher = (await login('publisher')).page;
        const author = (await login('translator')).page;
        const anonymous = await (await context()).newPage();
        await anonymous.goto(site);
        const old = await anonymous.locator('figcaption').first().innerText();
        assert.ok(old.includes('greenhouse'));
        assert.ok((await author.goto(site + adminPath)).status() >= 400);
        await open(designer);
        await expand(designer);

        let lost;
        await designer.route('**' + adminPath + '/save', async route => {
            const real = await route.fetch();
            const body = await real.json();
            assert.equal(real.status(), 200);
            lost = body.revision.id;
            await route.abort();
        }, { times: 1 });
        const privateCaption = 'Private caption from the layout workspace.';
        await caption(designer).fill(privateCaption);
        await designer.getByRole('alert').waitFor();
        assert.ok(lost);
        const retry = saveResponse(designer);
        await designer.reload();
        assert.equal((await (await retry).json()).revision.id, lost);
        await settled(designer);
        await proposed(designer).getByText(privateCaption, { exact: true }).waitFor();
        await anonymous.reload();
        assert.equal(await anonymous.locator('figcaption').first().innerText(), old);
        assert.equal(await anonymous.getByText(privateCaption).count(), 0);
        const url = await designer.request.get(site + adminPath + '/preview-link?revision=' + lost, { headers: { Accept: 'application/json' } });
        assert.equal(url.status(), 200);
        const signed = (await url.json()).url;
        assert.ok((await anonymous.request.get(site + signed, { headers: { Accept: 'application/json' }, maxRedirects: 0 })).status() >= 300);
        assert.equal((await reviewer.request.get(site + signed, { headers: { Accept: 'application/json' } })).status(), 404);

        const second = await session.newPage();
        await open(second);
        await expand(second);
        await expand(designer);
        const updated = 'Reviewed layout caption.';
        const ackStart = performance.now();
        const saved = designer.waitForResponse(response => {
            if (!response.url().endsWith(adminPath + '/save')) return false;
            const section = response.request().postDataJSON()?.tree?.[0];
            return section?.caption === updated && section?.spacing === 'roomy';
        });
        await caption(designer).fill(updated);
        await selectChoice(designer.locator('.sve-layout-fields [role=combobox]').last(), 'roomy');
        const result = await saved;
        assert.equal(result.status(), 200);
        const revision = (await result.json()).revision.id;
        metrics.autoSaveAckIncludingDebounceMs = performance.now() - ackStart;
        const previewStart = performance.now();
        await proposed(designer).getByText(updated, { exact: true }).waitFor();
        metrics.previewAfterAckMs = performance.now() - previewStart;

        await caption(second).fill('Conflicting caption kept as a private copy.');
        await second.getByRole('alert').filter({ hasText: 'Another tab saved' }).waitFor();
        await shot(second, 'draft-conflict');
        await Promise.all([
            second.waitForURL(url => url.searchParams.has('copy')),
            button(second, 'Save as private copy').click(),
        ]);
        await proposed(second).getByText('Conflicting caption kept as a private copy.').waitFor();

        await open(designer);
        await settled(designer);
        await button(designer, 'Request review').click();
        await button(designer, 'Send for review').click();
        await designer.getByText(/^Sent for review\./).waitFor();
        await shot(designer, 'designer-private-draft');

        await open(reviewer);
        await proposed(reviewer).getByText(updated).waitFor();
        assert.equal(await button(reviewer, 'Save draft').count(), 0);
        assert.equal(await button(reviewer, 'Publish now').count(), 0);
        await button(reviewer, 'Mobile').click();
        assert.ok(await reviewer.locator('iframe[title=Proposed]').evaluate(frame => frame.clientWidth <= 390));
        await shot(reviewer, 'reviewer-phone-comparison');
        const approval = reviewer.waitForResponse(res => res.url().endsWith(adminPath + '/approve'));
        await button(reviewer, 'Approve this version').click();
        const approvalResponse = await approval;
        assert.equal(approvalResponse.status(), 200, await approvalResponse.text());
        await reviewer.getByText(/^Approved\./).waitFor();
        assert.ok(await button(reviewer, 'Approved').isDisabled());
        // What it shows may have changed since: a fresh preview can be approved again.
        await button(reviewer, 'Refresh previews').click();
        await reviewer.locator('button:enabled', { hasText: /^Approve this version$/ }).waitFor();

        await open(publisher);
        await proposed(publisher).getByText(updated).waitFor();
        assert.equal(await button(publisher, 'Save draft').count(), 0);
        assert.equal(await button(publisher, 'Approve this version').count(), 0);
        const samples = [];
        const samplePublic = async () => {
            const response = await anonymous.request.get(site);
            assert.equal(response.status(), 200);
            const html = await response.text();
            const seenNew = html.includes(updated);
            assert.equal(html.includes(old), !seenNew);
            assert.equal(/<style[^>]*>\.sve-layout/.test(html), seenNew);
            assert.equal(html.includes('class="space-roomy"'), seenNew);
            samples.push(seenNew ? 'active' : 'baseline');
        };
        await samplePublic();
        const traffic = Promise.all(Array.from({ length: 4 }, async () => {
            for (let request = 0; request < 6; request++) await samplePublic();
        }));
        await publisher.route('**' + adminPath + '/activate', async route => {
            const responses = await Promise.all([route.fetch(), route.fetch()]);
            metrics.concurrentPromotionStatuses = responses.map(response => response.status()).sort();
            await route.fulfill({ response: responses.find(response => response.status() === 200) ?? responses[0] });
        }, { times: 1 });
        await Promise.all([
            publisher.waitForResponse(res => res.url().endsWith(adminPath + '/activate') && res.status() === 200),
            button(publisher, 'Publish now').click().then(() => answer(publisher, 'Publish now')),
        ]);
        assert.deepEqual(metrics.concurrentPromotionStatuses, [200, 409]);
        await publisher.getByText('Published. Visitors see this version now.').waitFor();
        await traffic;
        await samplePublic();
        metrics.anonymousTraffic = { baseline: samples.filter(sample => sample === 'baseline').length, active: samples.filter(sample => sample === 'active').length };
        const publicResponse = await anonymous.reload();
        assert.match(publicResponse.headers()['cache-control'], /no-store/);
        await anonymous.getByText(updated).waitFor();
        assert.match(await anonymous.locator('body').innerHTML(), /<style[^>]*>\.sve-layout/);
        assert.equal(await anonymous.locator('.sve-layout .space-roomy').evaluate(section => getComputedStyle(section).paddingTop), '48px');
        assert.equal(await anonymous.locator('script[src*="visual-editor"]').count(), 0);
        await shot(anonymous, 'anonymous-active-release');
        await shot(publisher, 'publisher-active-release');

        if (!process.env.LEAVE_ACTIVE) {
            const rollbackStarted = performance.now();
            await selectChoice(publisher.getByLabel('Go back to'), 'original');
            await button(publisher, 'Restore this version').click();
            await answer(publisher, 'Restore this version');
            await publisher.getByText('Restored. Visitors see the original page now.').waitFor();
            await anonymous.reload();
            assert.equal(await anonymous.locator('figcaption').first().innerText(), old);
            metrics.rollbackVisibleMs = performance.now() - rollbackStarted;
            await shot(anonymous, 'anonymous-restored');
        }
        metrics.totalMs = performance.now() - started;
        await writeFile(workbench + '/layout-workflow.json', JSON.stringify({ revision, ...metrics }, null, 2) + '\n');
        console.log(JSON.stringify({ revision, ...metrics }));
    }
} finally {
    await browser.close();
}
