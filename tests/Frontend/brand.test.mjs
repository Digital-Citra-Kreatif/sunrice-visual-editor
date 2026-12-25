import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { transform, linkIcon } from '../../resources/js/layout/brand.ts';
import { importFonts } from '../../resources/js/layout/fontImport.ts';

test('only canonical, bounded SVG transformations are emitted', () => {
    assert.equal(transform('translate(2, 4) rotate(-45 1 2)'), 'translate(2 4)rotate(-45 1 2)');
    for (const invalid of ['matrix(1)', 'rotate(2 3)', 'url(#paint)', 'scale(1)'.repeat(30)]) {
        assert.throws(() => transform(invalid));
    }
});

test('only selected and approved font bytes are transferred, once per digest and never cross-origin', async t => {
    const content = 'A'.repeat(64);
    const sha256 = createHash('sha256').update(content).digest('hex');
    const files = new Map([
        ['other.woff2', new File(['B'.repeat(64)], 'other.woff2')],
        ['first.woff2', new File([content], 'first.woff2')],
        ['duplicate.woff2', new File([content], 'duplicate.woff2')],
    ]);
    const catalog = {url:'/import-font', faces:[{family:'studio', sha256}]};
    globalThis.location = new URL('http://localhost/editor');
    globalThis.document = {cookie:''};
    const request = t.mock.method(globalThis, 'fetch', async (url, options) => {
        assert.equal(url, catalog.url);
        assert.equal(options.headers['Content-Type'], 'application/octet-stream');
        assert.equal(options.body, files.get('first.woff2'));
        return Response.json({sha256});
    });
    await importFonts(files, ['unrelated'], catalog);
    await assert.rejects(importFonts(files, ['studio'], {...catalog, url:'https://example.com'}));
    assert.equal(request.mock.callCount(), 0);
    await importFonts(files, ['studio'], catalog);
    assert.equal(request.mock.callCount(), 1);
});

test('decorative link icons use only small static paths and keep no attributes from the source', () => {
    function node(localName, attributes, children = []) {
        return {
            localName, children, childElementCount: children.length,
            getAttribute: key => attributes[key] ?? null,
            hasAttribute: key => key in attributes,
            matches: selectors => selectors.split(',').some(s => s.slice(1, -1) in attributes),
        };
    }
    const path = node('path', { d: 'M1 1L16 16', onclick: 'discard' });
    const svg = (attrs = {}, children = [path]) => node('svg', {
        'aria-hidden': 'true', viewBox: '0 0 24 24', width: '24', height: '24', ...attrs,
    }, children);
    assert.deepEqual(JSON.parse(linkIcon(svg())), ['0 0 24 24', 24, 24, ['M1 1L16 16', '#000', 'none', 10]]);
    for (const bad of [svg({ width: '33' }), svg({ filter: 'url(#local)' }), svg({ 'aria-hidden': 'false' }),
        svg({}, [node('use', {})]), svg({}, Array(5).fill(path))])
        assert.equal(linkIcon(bad), undefined);
});
