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
