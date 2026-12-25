import assert from 'node:assert/strict';
import { test } from 'node:test';
import { activePaint } from '../../resources/js/layout/paint.ts';
import { asLink, asText, places } from '../../resources/js/layout/linkEdit.ts';

const css = (node, width = 1440) => ({ ...activePaint(node, width) });
const text = { id: 'f5ed1700-a', type: 'fragment', element: 'p', title: '', caption: 'Hubungi kami', field: null, media: null, spacing: 'normal', children: [], paint: { color: ['hex', 'ffffff'] } };

test('turns a line into a link and back without losing its look', () => {
    const link = { ...text, ...asLink(text, 'tel:+628001000420') };
    assert.equal(link.element, 'a');
    assert.equal(link.label, 'Hubungi kami');
    assert.deepEqual(link.paint.color, ['hex', 'ffffff']);
    assert.deepEqual(css(link), { 'margin-top': ['em', 1], 'margin-bottom': ['em', 1], display: ['choice', 'block'], 'text-decoration': ['choice', 'underline'], color: ['hex', 'ffffff'] });
    assert.deepEqual(css({ ...text, type: 'cta', element: 'a', label: 'x', ...asText({ ...text, type: 'cta', element: 'a', label: 'x' }) })['margin-top'], ['px', 0]);
    const back = JSON.parse(JSON.stringify({ ...link, ...asText(link) }));
    assert.equal(back.caption, text.caption);
    assert.ok(!('href' in back) && !('label' in back) && !('version' in back));
    // Only a link skips to the content: a line that still said so could not be saved.
    assert.ok(!('skip' in JSON.parse(JSON.stringify({ ...link, skip: true, ...asText({ ...link, skip: true }) }))));
});

test('leaves alone what cannot be a link', () => {
    for (const change of [{ element: 'h2' }, { caption: '' }, { caption: 'a'.repeat(181) }, { bindings: { caption: 'intro' } }, { anchor: 'sv-target-1' }]) {
        assert.equal(asLink({ ...text, ...change }, '/visit'), undefined);
    }
});

test('names the places a link can jump to by what is written there', () => {
    const tree = [{ ...text, element: 'section', caption: '', anchor: 'sv-target-2', children: [{ ...text, element: 'h2', title: 'Layanan', caption: '' }] }];
    assert.deepEqual(places(tree), [['#sv-target-2', 'This page · Layanan']]);
    assert.deepEqual(places([{ ...text, element: 'div', caption: '', hidden: true, children: tree }]), []);
});

test('leaves the spacing the page gives a line as it is, on every width and in its order', () => {
    const spacing = (node, width) => Object.entries(css(node, width)).filter(([name]) => name.startsWith('margin'));
    const own = { margin: ['px', 4], 'margin-top': ['px', 20] };
    const turned = { 'margin-top': ['px', 20], margin: ['px', 4] };
    const full = Array.from({ length: 31 }, () => [0, 600, own]);
    for (const [paint, cascade] of [
        [own], [turned], [{}, [[0, null, { margin: ['px', 0] }]]], [{}, [[0, null, own]]], [{}, [[0, null, turned], [0, 600, { margin: ['px', 2] }]]],
        [{ 'margin-top': ['px', 9] }, [[0, null, { margin: ['px', 0] }], [0, 600, { 'margin-bottom': ['px', 3] }]]], [{ margin: ['px', 1] }, full],
    ]) {
        const node = { ...text, paint, ...(cascade && { cascade }) };
        const link = { ...node, ...asLink(node, '/visit') };
        const back = { ...link, ...asText(link) };
        // What says all four sides is what counts: a fallback before it changes nothing.
        const sides = (item, width) => spacing(item, width).reduce((out, [name, [, value]]) => name === 'margin' ? { top: value, bottom: value } : { ...out, [name.slice(7)]: value }, {});
        for (const width of [390, 1440]) for (const item of [link, back]) assert.deepEqual(sides(item, width), sides(node, width));
        assert.ok(link.cascade.length <= 32);
        assert.deepEqual([link.paint, back.paint], [node.paint, node.paint]);
    }
});

test('changes nothing where the draft has no room left for what the look needs', () => {
    const many = Object.fromEntries(Array.from({ length: 32 }, (_, i) => ['property-' + i, ['px', i]]));
    const roomy = asLink({ ...text, cascade: [[0, null, many]] }, '/visit');
    assert.deepEqual(roomy.cascade.map(([, , paint]) => Object.keys(paint).length), [4, 32]);
    const full = Array.from({ length: 32 }, () => [0, 600, { color: ['hex', '000'] }]);
    assert.equal(asLink({ ...text, cascade: full }, '/visit'), undefined);
    assert.equal(asText({ ...text, type: 'cta', element: 'a', label: 'x', cascade: [[0, null, many], ...full.slice(1)] }), undefined);
});
