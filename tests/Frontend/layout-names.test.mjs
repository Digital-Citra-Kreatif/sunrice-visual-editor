import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changes, insertSection, removeSection } from '../../resources/js/layout/model.ts';
import { published, kind, layerName, moment, ownDevices, undoes, versionName } from '../../resources/js/layout/names.ts';

const node = (id, data = {}, children = []) => ({ id, type: 'hero', title: '', caption: '', field: null, media: null, spacing: 'normal', children, ...data });
const ids = tree => tree.map(item => item.children.length ? [item.id, ids(item.children)] : item.id);
const tree = [node('hero'), node('group', { type: 'card-group' }, [node('a', { type: 'card' }), node('b', { type: 'card' })]), node('end')];

test('a new section goes under the top-level section that holds the selection', () => {
    const added = node('new');
    assert.deepEqual(ids(insertSection(tree, 'hero', added)), ['hero', 'new', ['group', ['a', 'b']], 'end']);
    assert.deepEqual(ids(insertSection(tree, 'b', added)), ['hero', ['group', ['a', 'b']], 'new', 'end']);
    assert.deepEqual(ids(insertSection(tree, '', added)), ['hero', ['group', ['a', 'b']], 'end', 'new']);
    assert.deepEqual(ids(insertSection([], 'gone', added)), ['new']);
});

test('removing a layer selects the next one, the one before, or its group, and leaves the old tree alone', () => {
    const before = JSON.stringify(tree);
    assert.equal(removeSection(tree, 'hero').next, 'group');
    assert.equal(removeSection(tree, 'end').next, 'group');
    const one = removeSection(tree, 'a');
    assert.equal(one.next, 'b');
    const both = removeSection(one.tree, 'b');
    assert.equal(both.next, 'group');
    assert.deepEqual(ids(both.tree), ['hero', 'group', 'end']);
    assert.deepEqual(removeSection([node('only')], 'only'), { tree: [], next: '' });
    assert.equal(removeSection(tree, 'missing'), undefined);
    assert.equal(JSON.stringify(tree), before);
});

test('layers are named by what the page says, else by what they are', () => {
    const inline = { published: { title: 'Published title', intro: 'Published intro' }, images: { cover: { alt: 'A greenhouse' } } };
    assert.equal(kind({ type: 'fragment', element: 'h2' }), 'Heading 2');
    assert.equal(kind({ type: 'fragment', element: 'nav' }), 'Menu');
    assert.equal(kind({ type: 'fragment', element: 'blockquote' }), 'Imported block');
    assert.equal(layerName(node('x', { field: 'title', title: 'Typed' }), inline), 'Published title');
    assert.equal(layerName(node('x', { title: 'Typed' }), inline), 'Typed');
    assert.equal(layerName(node('x', { type: 'fragment', element: 'p', caption: 'Typed', bindings: { caption: 'intro' } }), inline), 'Published intro');
    assert.equal(layerName(node('x', { type: 'image', field: 'cover' }), inline), 'A greenhouse');
    assert.equal(layerName(node('x', { type: 'image' }), inline), 'Image');
    // A library image by its description, never by its stored reference.
    const library = { ...inline, pictures: { '@media/12': { alt: 'Two cups' }, '@media/13': null } };
    assert.equal(layerName(node('x', { type: 'image', field: '@media/12' }), library), 'Two cups');
    assert.equal(layerName(node('x', { type: 'image', field: '@media/13' }), library), 'Image');
    assert.equal(layerName(node('x', { type: 'image', field: '@media/12' }), inline), 'Image');
    assert.equal(layerName(node('x', { type: 'cta' }), inline), 'Call to action');
});

test('a device is marked only where the layer has values of its own', () => {
    assert.deepEqual(ownDevices(undefined), []);
    assert.deepEqual(ownDevices(node('x', { spacing: 'roomy' })), []);
    assert.deepEqual(ownDevices(node('x', { styles: { phone: { spacing: 'compact' }, tablet: {} } })), ['phone']);
    assert.deepEqual(ownDevices(node('x', { edits: { all: { color: 'red' }, desktop: { color: 'red' } }, sources: { tablet: {} } })), ['desktop', 'tablet']);
});

test('a version has one name: what it was called, when it was saved and by whom', () => {
    const saved = new Date(2026, 11, 25, 9, 5).toISOString();
    assert.equal(moment(saved), '25 Dec 2026, 09:05');
    assert.equal(versionName('abcdef12-3456', { savedAt: saved, by: 'Rina', name: null }), '25 Dec 2026, 09:05 · Rina · abcdef');
    assert.equal(versionName('abcdef12-3456', { savedAt: saved, by: 'Rina', name: 'January prices' }), '“January prices” · 25 Dec 2026, 09:05 · Rina');
    assert.equal(versionName('abcdef12-3456', { savedAt: saved, by: 'Rina', name: 'January prices', origin: { host: 'staging.example', at: saved } }), '“January prices” · 25 Dec 2026, 09:05 · Rina · from staging.example');
    assert.equal(versionName('abcdef12-3456'), 'Version abcdef');
    assert.equal(versionName(null), 'Original page');
    assert.equal(moment('not a time'), '');
});

test('publishing over a newer page says whether this one is an older file or was only started earlier', () => {
    const at = day => new Date(2026, 11, day, 9, 5).toISOString();
    const from = (day, host = 'staging.example') => ({ savedAt: at(20), by: 'Rina', name: null, published: true, returned: null, origin: { host, at: at(day) } });
    assert.match(undoes(at(9), from(1), from(5)).text, /^It was published on staging\.example on 1 Dec 2026, 09:05, and the live one on 5 Dec 2026, 09:05\. Publishing it takes/);
    assert.match(undoes(at(9), from(1), from(5, 'other.example')).text, /the live one on other\.example on 5 Dec/);
    const second = value => ({ origin: { host: 'staging.example', at: at(5).replace(/:00(?=[+Z.-]|$)/, ':' + value) } });
    assert.match(undoes(at(9), second('10'), second('41')).text, /on 5 Dec 2026, 09:05:10, and the live one on 5 Dec 2026, 09:05:41\. Publishing/);
    for (const [version, live] of [[from(5), from(1)], [from(1), { ...from(1), origin: null }], [undefined, undefined]])
        assert.equal(undoes(at(9), version, live).title, 'The live page is newer than the start of this version.');
});

test('the change summary names layers in words and never prints stored data', () => {
    assert.deepEqual(changes([], [node('x', { type: 'cta' })]), ['Added: Call to action']);
    const [line] = changes([node('x', { title: 'Seeds' })], [node('x', { title: 'Seeds', styles: { phone: { spacing: 'compact' } } })]);
    assert.match(line, /^Seeds · .* changed$/);
    assert.match(changes([node('x', { title: 'Seeds' })], [node('x', { title: 'Seeds', spacing: 'roomy' })])[0], /changed from “normal” to “roomy”/);
});

test('publishing says so when visitors may not see it yet', () => {
    assert.equal(published(true, { release: 'a', visible: true }), 'Published. Visitors see this version now.');
    assert.equal(published(false, { release: null, visible: true }), 'Restored. Visitors see the original page now.');
    assert.match(published(true, { release: 'a', visible: false }), /^Published\. Visitors may still see the page from before/);
});
