import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';

const base = process.env.BASE_URL;
if (!base || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Use a disposable loopback layout workbench.');
const accounts = (process.env.PILOT_DESIGNERS ?? 'designer').split(',');
const perAccount = Math.floor(Number(process.env.SAMPLES ?? '100') / accounts.length);
const path = '/admin/visual-editor/layout';
const browser = await chromium.launch({ channel: 'chrome' });
const p95 = values => values.toSorted((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1];

async function sample(email, size) {
    const context = await browser.newContext({ viewport: { width: 1536, height: 1000 } });
    const page = await context.newPage();
    const workspace = randomUUID();
    await page.goto(base + '/admin/login');
    await page.locator('#email').fill(email + '@example.com');
    await page.locator('#password').fill('Sunrice-Demo-2026!');
    await Promise.all([page.waitForURL(url => !url.pathname.endsWith('/login')), page.locator('button[type=submit]').click()]);
    const headers = {
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'X-XSRF-TOKEN': decodeURIComponent((await context.cookies()).find(cookie => cookie.name === 'XSRF-TOKEN')?.value ?? ''),
    };
    const nodes = Array.from({ length: size }, (_, index) => ({
        id: randomUUID(), type: 'hero', title: 'Fixture ' + index, caption: 'Coastal greenhouse',
        spacing: 'normal', field: null, media: null, children: [],
    }));
    let revision = null;
    const results = [];
    for (let run = 0; run < perAccount; run++) {
        const label = 'Measured revision ' + run;
        nodes[0].caption = label;
        const t0 = performance.now();
        const saved = await context.request.post(base + path + '/save', {
            headers, data: { workspace, base: revision, operation: randomUUID(), tree: nodes },
        });
        assert.equal(saved.status(), 200, await saved.text());
        revision = (await saved.json()).revision.id;
        const t1 = performance.now();
        const link = await context.request.get(base + path + '/preview-link?revision=' + revision, { headers });
        assert.equal(link.status(), 200, await link.text());
        const response = await context.request.get(base + (await link.json()).url, { headers });
        assert.equal(response.status(), 200, await response.text());
        const rendered = await response.json();
        assert.equal(rendered.revision, revision);
        assert.ok(rendered.html.includes(label));
        results.push({
            ackMs: t1 - t0, renderAfterAckMs: performance.now() - t1, size,
            queries: Number(saved.headers()['x-lab-queries']),
            previewQueries: Number(response.headers()['x-lab-queries']),
            memory: Number(saved.headers()['x-lab-memory']),
        });
    }
    const readyStart = performance.now();
    await page.goto(base + path + '?copy=' + workspace, { waitUntil: 'domcontentloaded' });
    await page.locator('.sv-stage, .sve-layout-sections').first().waitFor();
    if (await page.locator('.sv-stage').count()) {
        await page.locator('.sv-stage').getByText(nodes[0].caption, { exact: true }).waitFor();
        await page.getByRole('button', { name: 'Compare', exact: true }).click();
    }
    await page.frameLocator('iframe[title=Proposed]').getByText(nodes[0].caption, { exact: true }).waitFor();
    const ready = performance.now() - readyStart;
    if (await page.locator('.sv-proof').count()) await page.getByRole('button', { name: 'Compare', exact: true }).click();
    const interaction = size === 500 ? await page.evaluate(async () => {
        const timings = { select: [], reorder: [] };
        const frames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        for (let index = 0; index < 100; index++) {
            const canvas = document.querySelector('.sv-stage h1');
            const summary = canvas || document.querySelector('.sve-layout-sections details summary');
            if (summary.parentElement.open) {
                summary.click();
                await frames();
            }
            const select = performance.now();
            summary.click();
            await frames();
            timings.select.push(performance.now() - select);
            const move = [...(canvas ? document.querySelector('aside[aria-label="Settings of the selected layer"]') : summary.parentElement).querySelectorAll('button')].find(button => button.textContent === 'Move down');
            if (!move || move.disabled) throw new Error('The selected section could not be reordered.');
            const start = performance.now();
            move.click();
            await frames();
            timings.reorder.push(performance.now() - start);
        }
        return timings;
    }) : null;
    await context.close();
    return { results, ready, interaction };
}
try {
    const passes = await Promise.all(accounts.map((account, index) => sample(account, index === 0 ? 500 : 50)));
    for (const { results, ready, interaction } of passes) {
        console.log(JSON.stringify({
            samples: results.length, nodes: results[0].size,
            p95SaveMs: p95(results.map(x => x.ackMs)), p95RenderAfterAckMs: p95(results.map(x => x.renderAfterAckMs)),
            p95Sql: p95(results.map(x => x.queries)), p95PreviewSql: p95(results.map(x => x.previewQueries)),
            peakSaveBytes: Math.max(...results.map(x => x.memory)), readyMs: ready,
            ...(interaction && { interactionSamples: interaction.select.length, p95SelectMs: p95(interaction.select), p95ReorderMs: p95(interaction.reorder) }),
        }));
    }
} finally {
    await browser.close();
}
