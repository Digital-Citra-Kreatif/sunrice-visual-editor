// Use only against the disposable workbench and a fixture with a literal figcaption.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const base = process.env.BASE_URL;
if (!base || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Set BASE_URL to a disposable loopback workbench.');
const mode = process.env.CAPTION_MODE ?? 'baseline';
const output = process.env.EVIDENCE_DIR ?? '/tmp/sve-caption';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
try {
    const editor = await browser.newContext({
        permissions: ['clipboard-read', 'clipboard-write'], viewport: { width: 1536, height: 1000 },
        ...(process.env.VIDEO_DIR ? { recordVideo: { dir: process.env.VIDEO_DIR } } : {}),
    });
    const visitor = await browser.newContext();
    const page = await editor.newPage();
    const publicPage = await visitor.newPage();
    const template = process.env.CAPTION_TEMPLATE ?? 'collections/show.blade.php';
    await page.goto(base + '/admin/login');
    await page.locator('#email').fill('admin@example.com');
    await page.locator('#password').fill('Sunrice-Demo-2026!');
    await Promise.all([page.waitForURL(url => !url.pathname.endsWith('/login')), page.locator('button[type=submit]').click()]);
    await page.goto(base + '/admin/visual-editor?template=' + encodeURIComponent(template));
    const frame = page.frameLocator('iframe.sve-frame');
    await publicPage.goto(base);
    const caption = await publicPage.locator('figcaption').first().innerText();
    assert.ok(caption);
    const next = caption + ' Caption probe.';
    const getSource = '/admin/visual-editor/api/templates/' + template;
    const response = await page.request.get(base + getSource);
    const { template: original } = await response.json();
    assert.ok(original.source.includes(caption));
    if (mode === 'protected') {
        const result = await page.evaluate(async ({ getSource, original, caption, next }) => {
            const token = decodeURIComponent(document.cookie.split('; ').find(cookie => cookie.startsWith('XSRF-TOKEN='))?.slice(11) ?? '');
            return (await fetch(getSource + '/source', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-XSRF-TOKEN': token },
                body: JSON.stringify({ version: original.version, source: original.source.replace(caption, next) }),
            })).status;
        }, { getSource, original, caption, next });
        assert.equal(result, 403);
        await publicPage.reload();
        assert.equal(await publicPage.locator('figcaption').first().innerText(), caption);
    } else {
        await frame.locator('figcaption').first().waitFor();
        const source = page.locator('[aria-label="Source of the open template"], textarea[aria-label^="Source of "]').first();
        await source.click();
        await page.evaluate(value => navigator.clipboard.writeText(value), original.source.replace(caption, next));
        await page.keyboard.press('Control+a');
        await page.keyboard.press('Control+v');
        const begin = performance.now();
        const saved = page.waitForResponse(r => r.url().endsWith(getSource + '/source') && r.request().method() === 'PUT');
        await page.getByRole('button', { name: 'Save', exact: true }).first().click();
        assert.equal((await saved).status(), 200);
        const acknowledgementMs = performance.now() - begin;
        await publicPage.reload();
        assert.equal(await publicPage.locator('figcaption').first().innerText(), next);
        const stale = await frame.locator('figcaption').first().filter({ hasText: next }).waitFor({ timeout: 8000 }).then(() => false, () => true);
        console.log(JSON.stringify({ captionChangedForVisitor: true, frameStaleAfter8s: stale, acknowledgementMs }));
    }
    await page.screenshot({ path: output + '/' + mode + '-editor.png' });
    await publicPage.screenshot({ path: output + '/' + mode + '-public.png' });
} finally {
    await browser.close();
}
