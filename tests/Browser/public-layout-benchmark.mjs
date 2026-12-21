import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

const base = process.env.BASE_URL;
if (!base || !['localhost', '127.0.0.1'].includes(new URL(base).hostname)) throw new Error('Set BASE_URL to the loopback fixture site.');
const paths = ['/', '/articles/first-post', '/?fixture=landing&lang=en', '/?fixture=landing&lang=id', '/?fixture=stress'];
const p = (values, position) => values.toSorted((a, b) => a - b)[Math.ceil(values.length * position) - 1];
async function measure(path) {
    const start = performance.now();
    const response = await fetch(base + path, { headers: { 'accept-encoding': 'gzip' } });
    const ttfb = performance.now() - start;
    assert.equal(response.status, 200, path);
    const body = await response.text();
    assert.ok(!body.includes('sunrice-visual-editor/visual-editor.js'));
    return {
        ttfb,
        bytes: Buffer.byteLength(body),
        sql: Number(response.headers.get('x-lab-queries')),
        serverMs: Number(response.headers.get('x-lab-ms')),
        peakBytes: Number(response.headers.get('x-lab-memory')),
    };
}
for (const path of paths) {
    const first = await measure(path);
    const all = (await Promise.all(Array.from({ length: 4 }, async () => {
        const run = [];
        for (let number = 0; number < 50; number++) run.push(await measure(path));
        return run;
    }))).flat();
    console.log(JSON.stringify({
        path, first, requests: all.length, concurrency: 4,
        p50TtfbMs: p(all.map(result => result.ttfb), 0.50),
        p95TtfbMs: p(all.map(result => result.ttfb), 0.95),
        p95ServerMs: p(all.map(result => result.serverMs), 0.95),
        p95Sql: p(all.map(result => result.sql), 0.95),
        peakBytes: Math.max(...all.map(result => result.peakBytes)),
        htmlBytes: first.bytes,
    }));
}
