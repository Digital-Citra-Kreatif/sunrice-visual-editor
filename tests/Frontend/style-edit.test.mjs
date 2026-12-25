import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clearPaint, describeImage, hasToken, nearestSpacing, overruled, paintAt, palette, perDevice, projectStyle, setImage, setPaint, setSource, setToken, settable, tokenAt } from '../../resources/js/layout/styleEdit.ts';

const node = (data = {}) => ({ id: 'n', type: 'fragment', element: 'h1', title: 'Seeds', caption: '', field: null, media: null, spacing: 'normal', children: [], ...data });
const inline = (data = {}) => ({ published: {}, images: { cover: { id: 1 }, garden: { id: 2 } }, ...data });

test('a value set for one device leaves the others and the imported one alone', () => {
    const before = node({ paint: { color: ['hex', '111111'] }, edits: { phone: { color: ['hex', '222222'] } } });
    const after = { ...before, ...setPaint(before, 'desktop', 'color', ['hex', '333333']) };
    assert.deepEqual(paintAt(after, 1440, 'desktop').color, ['hex', '333333']);
    assert.deepEqual(paintAt(after, 390, 'phone').color, ['hex', '222222']);
    assert.deepEqual(paintAt(after, 800, 'tablet').color, ['hex', '111111']);
    assert.deepEqual({ ...after, ...setPaint(after, 'desktop', 'color') }.edits, before.edits);
});

test('clearing several values at once keeps the rest, and leaves no empty group', () => {
    const spaced = node({ edits: { phone: { 'padding-top': ['px', 4], 'padding-left': ['px', 8], color: ['hex', 'abc'] } } });
    assert.deepEqual(clearPaint(spaced, 'phone', ['padding-top', 'padding-left']), { edits: { phone: { color: ['hex', 'abc'] } } });
    assert.deepEqual(clearPaint(spaced, 'phone', ['padding-top', 'padding-left', 'color']), { edits: undefined });
    assert.deepEqual(clearPaint(spaced, 'phone', []), { edits: spaced.edits });
});

test('never offers more values than the server takes for a device', () => {
    const many = Object.fromEntries(Array.from({ length: 32 }, (_, i) => ['k' + i, ['px', 1]]));
    const full = node({ edits: { desktop: many } });
    assert.equal(settable(full, 'desktop', 'color'), false);
    assert.equal(settable(full, 'desktop', 'k3'), true);
    assert.equal(settable(full, 'phone', 'color'), true);
    assert.equal(projectStyle(full, 'desktop', { color: ['hex', 'abc'] }), undefined);
    assert.deepEqual(projectStyle(node(), 'phone', { color: ['hex', 'abc'] }), { edits: { phone: { color: ['hex', 'abc'] } } });
});

test('a section only has its fixed choices, and a smaller screen follows the larger one', () => {
    const hero = node({ type: 'hero', element: undefined, styles: { tablet: { scale: 'small' } } });
    assert.deepEqual(['scale', 'align', 'columns', 'gap', 'fit', 'spacing'].filter(key => hasToken(hero, key)), ['scale', 'align', 'spacing']);
    assert.deepEqual(tokenAt(hero, 'phone', 'scale'), { own: '', shown: 'small' });
    assert.deepEqual(tokenAt(hero, 'base', 'spacing'), { own: 'normal', shown: 'normal' });
    assert.deepEqual(setToken(hero, 'base', 'spacing', ''), { spacing: 'normal' });
    assert.deepEqual(setToken(hero, 'phone', 'spacing', 'roomy'), { styles: { tablet: { scale: 'small' }, phone: { spacing: 'roomy' } } });
    assert.deepEqual([0, 17, 19, 35, 37, 320].map(nearestSpacing), ['compact', 'compact', 'normal', 'normal', 'roomy', 'roomy']);
});

test('an image is replaced by published ones only, with its text kept or dropped as before', () => {
    const image = node({ type: 'image', element: 'img', field: 'cover', media: 1, alt: 'Cups' });
    assert.equal(setImage(image, inline(), 'cover'), undefined);
    assert.deepEqual(setImage(image, inline(), 'garden'), { field: 'garden', media: 2, alt: undefined, decorative: undefined });
    assert.deepEqual(setImage(image, inline({ pageRelease: true }), 'garden'), { field: 'garden', media: 2 });
    assert.deepEqual(setImage(image, inline({ bindings: {} }), 'garden'), { bindings: { image: { field: 'garden', id: 2 } } });
    assert.equal(perDevice(image, inline()), false);
    assert.equal(perDevice(image, inline({ pageRelease: true })), true);
    const phone = { ...image, ...setSource(image, inline(), 'phone', 'garden') };
    assert.deepEqual(phone.sources, { phone: { field: 'garden', id: 2 } });
    assert.equal(setSource(phone, inline(), 'phone').sources, undefined);
    const mapped = node({ bindings: { title: 'intro', image: { field: 'cover', id: 1 } } });
    assert.deepEqual(describeImage(mapped, { alt: 'Cups' }), { bindings: { title: 'intro', image: { field: 'cover', id: 1, alt: 'Cups' } } });
    assert.deepEqual(describeImage(image, { decorative: true }), { decorative: true });
});

test('offers the project\'s colors by name before those on the page, each once', () => {
    const tree = [node({ paint: { color: ['hex', 'abc'] }, children: [node({ edits: { phone: { 'background-color': ['hex', '146744'] } } })] }),
        node({ cascade: [[0, null, { color: ['hex', '11223300'], 'border-color': ['hex', '445566'] }]] })];
    const styles = [{ label: 'Forest', version: 1, paint: { color: ['hex', '146744'], 'font-weight': ['number', 700] } }];
    assert.deepEqual(palette(styles, tree), [{ hex: '146744', name: 'Forest' }, { hex: 'aabbcc', name: '#aabbcc' }, { hex: '445566', name: '#445566' }]);
    assert.equal(palette(undefined, tree, 1).length, 1);
});

test('notices a value a page layout sets over', () => {
    assert.equal(overruled({ 'padding-top': ['px', 70] }, { 'padding-top': 0 }), true);
    assert.equal(overruled({ 'padding-top': ['px', 70], color: ['hex', 'a30'] }, { 'padding-top': 70, color: 0xaa3300 }), false);
    assert.equal(overruled({ color: ['hex', 'aa3300'] }, { color: 0xffffff }), true);
    assert.equal(overruled({ 'text-align': ['choice', 'center'], padding: ['px', 1, 2] }, { 'padding-top': 9 }), false);
});
