import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asLink, asText, places } from '../../resources/js/layout/linkEdit.ts';

const text = { id: 'f5ed1700-a', type: 'fragment', element: 'p', title: '', caption: 'Hubungi kami', field: null, media: null, spacing: 'normal', children: [], paint: { color: ['hex', 'ffffff'] } };

test('turns a line into a link and back without losing its look', () => {
    const link = { ...text, ...asLink(text, 'tel:+628001000420') };
    assert.equal(link.element, 'a');
    assert.equal(link.label, 'Hubungi kami');
    assert.deepEqual(link.paint.color, ['hex', 'ffffff']);
    assert.deepEqual(link.paint.display, ['choice', 'block']);
    const back = JSON.parse(JSON.stringify({ ...link, ...asText(link) }));
    assert.equal(back.caption, text.caption);
    assert.ok(!('href' in back) && !('label' in back) && !('version' in back));
});

test('leaves alone what cannot be a link', () => {
    for (const change of [{ element: 'h2' }, { caption: '' }, { caption: 'a'.repeat(181) }, { bindings: { caption: 'intro' } }, { anchor: 'sv-target-1' }]) {
        assert.equal(asLink({ ...text, ...change }, '/visit'), undefined);
    }
});

test('names the places a link can jump to by what is written there', () => {
    const tree = [{ ...text, element: 'section', caption: '', anchor: 'sv-target-2', children: [{ ...text, element: 'h2', title: 'Layanan', caption: '' }] }];
    assert.deepEqual(places(tree), [['#sv-target-2', 'This page · Layanan']]);
});
