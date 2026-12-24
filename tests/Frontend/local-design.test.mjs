import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blankDesign, typography, validateDesign } from '../../resources/js/layout/localDesign.ts';

const images = [
    { path: 'a', alt: '' },
    { path: 'a', alt: '' },
];
const assets = new Map([
    ['a', 'aa'],
    ['b', 'bbbb'],
]);
const validate = (design) => validateDesign(design, 1, images, assets, 3);

test('rebuilds only allowed typography values', () => {
    assert.equal(typography({ size: 24, color: '#12abEF' }), 'color:#12abEF!important;font-size:24px!important;');
    for (const style of [
        { size: '24' },
        { color: '#FFFFFF;display:none' },
        { weight: 0 },
        { line: 200 },
        { background: 'red' },
        [],
    ])
        assert.throws(() => typography(style));
});
test('charges each replacement and refuses out-of-scope indices or files', () => {
    const b = { path: 'b', alt: 'Description' };
    validate(blankDesign());
    validate({ text: { 0: { line: 1.5 } }, images: { 1: b } });
    for (const invalid of [
        { images: { 0: b, 1: b } },
        { images: { 2: b } },
        { images: { 0: { path: '../a', alt: '' } } },
        { images: { 0: { path: 'a', alt: 'x'.repeat(501) } } },
        { text: { 1: {} } },
        { text: { '00': {} } },
        { text: null },
    ])
        assert.throws(() => validate({ ...blankDesign(), ...invalid }));
});

import { changeStyle, effective } from '../../resources/js/layout/localDesign.ts';
import { allowed, mediaIds } from '../../resources/js/layout/localMedia.ts';

test('device overrides inherit each property independently and reset without changing the others', () => {
    const base = { size: 48, color: '#ffffff' };
    const phone = changeStyle(base, 'Phone', { size: 24 });
    const tablet = changeStyle(phone, 'Tablet', { weight: 700 });
    validate({ text: { 0: tablet }, images: {} });
    assert.deepEqual(effective(tablet, 1440), base);
    assert.deepEqual(effective(tablet, 390), { ...base, size: 24 });
    assert.deepEqual(effective(tablet, 768), { ...base, weight: 700 });
    assert.deepEqual(changeStyle(tablet, 'Tablet', null), phone);
    assert.deepEqual(changeStyle(phone, 'Phone', null), base);
    for (const devices of [
        { Phone: { size: 999 } },
        { Phone: { color: 'url(invalid)' } },
        { Desktop: [] },
        { Unknown: {} },
        null,
    ])
        assert.throws(() => validate({ text: { 0: { devices } }, images: {} }));
});
test('CMS photos require a bounded same-origin public storage resource and pinned draft identity', () => {
    const origin = 'https://cms.test';
    const item = { id: 42, filename: 'a.jpg', size: 5000, url: '/storage/images/a.jpg?v=1', mimeType: 'image/jpeg' };
    assert.ok(allowed(item, origin));
    for (const url of [
        'https://elsewhere.test/storage/a.jpg',
        '//external.test/storage/a.jpg',
        '/admin/users',
        '/storage/a.svg',
        '/storage/a.jpg?redirect=x',
        'data:image/png;...',
    ])
        assert.equal(allowed({ ...item, url }, origin), false);
    assert.equal(allowed({ ...item, size: 2000001 }, origin), false);
    const path = '@cms/42/' + 'a'.repeat(64);
    assert.deepEqual(mediaIds([{ path }, { path }]), [{ id: 42, path }]);
    assert.throws(() => mediaIds([{ path: '@cms/42' }]));
    assert.throws(() =>
        mediaIds(Array.from({ length: 9 }, (_, i) => ({ path: '@cms/' + (i + 1) + '/' + 'b'.repeat(64) }))),
    );
});

import { changePicture, pictureAt } from '../../resources/js/layout/localDesign.ts';
test('photo and alt follow one device independently of the shared fallback', () => {
    const original = images[0],
        phone = { path: 'b', alt: 'Portrait' },
        wide = { path: 'a', alt: 'Landscape' };
    const one = changePicture(original, undefined, 'Phone', phone);
    const both = changePicture(original, one, 'All', wide);
    assert.deepEqual(pictureAt(both, 390), phone);
    assert.deepEqual(pictureAt(both, 768), wide);
    assert.deepEqual(pictureAt(both, 1440), wide);
    assert.deepEqual(changePicture(original, both, 'All', null), one);
    assert.deepEqual(changePicture(original, both, 'Phone', null), wide);
    assert.equal(changePicture(original, one, 'Phone', null), null);
});
test('every device has its own expanded asset budget and checked library refs', () => {
    const big = { path: 'b', alt: '' };
    const variant = (name) => ({ ...images[0], devices: { [name]: big } });
    validate({ text: {}, images: { 0: variant('Phone'), 1: variant('Tablet') } });
    assert.throws(() => validate({ text: {}, images: { 0: variant('Phone'), 1: variant('Phone') } }));
    for (const invalid of [variant('Watch'), { ...images[0], devices: { Desktop: { path: 'unknown', alt: '' } } }])
        assert.throws(() => validate({ text: {}, images: { 0: invalid } }));
    const path = '@cms/2/' + 'c'.repeat(64);
    assert.deepEqual(mediaIds({ 0: { ...images[0], devices: { Tablet: { path, alt: 'Tablet' } } } }), [
        { id: 2, path },
    ]);
});
