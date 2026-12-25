import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clearPaint, describeImage, fillsPlace, hasToken, nearestSpacing, keeps, overruled, paintAt, palette, perDevice, projectStyle, setFontSize, setImage, setPaint, setSource, setToken, settable, tokenAt } from '../../resources/js/layout/styleEdit.ts';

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

test('a value for all screens shows on the device at hand, and says where another one stays', () => {
    const node = { id: 'a', type: 'fragment', element: 'h1', children: [], edits: { desktop: { color: ['hex', '111111'], width: ['%', 50] }, phone: { color: ['hex', '222222'] } } };
    const after = { ...node, ...setPaint(node, 'all', 'color', ['hex', 'aa0000'], 'desktop') };
    assert.deepEqual(after.edits, { desktop: { width: ['%', 50] }, phone: { color: ['hex', '222222'] }, all: { color: ['hex', 'aa0000'] } });
    assert.deepEqual(keeps(after, 'desktop'), ['phone']);
    assert.deepEqual(keeps(node, 'desktop'), []);
});

test('a fixed line height grows with the text and goes back with it', () => {
    const node = { id: 'a', type: 'fragment', element: 'h1', children: [], cascade: [[0, null, { 'font-size': ['px', 52], 'line-height': ['px', 63] }]] };
    const larger = { ...node, ...setFontSize(node, 'desktop', 1440, 'desktop', 52, 70) };
    assert.deepEqual(larger.edits, { desktop: { 'font-size': ['px', 70], 'line-height': ['number', 1.21] } });
    // Once it is a proportion, only the size changes.
    assert.deepEqual({ ...larger, ...setFontSize(larger, 'desktop', 1440, 'desktop', 70, 71) }.edits.desktop, { 'line-height': ['number', 1.21], 'font-size': ['px', 71] });
    assert.equal(setFontSize(larger, 'desktop', 1440, 'desktop', 70).edits, undefined);
    const own = { ...node, cascade: [[0, null, { 'line-height': ['number', 1.4] }]] };
    assert.deepEqual(setFontSize(own, 'all', 1440, 'desktop', 16, 20).edits, { all: { 'font-size': ['px', 20] } });
});

test('a line height only one device has grows there, and nowhere else', () => {
    const node = { id: 'a', type: 'fragment', element: 'h1', children: [], paint: { 'font-size': ['px', 20] }, edits: { desktop: { 'font-size': ['px', 40], 'line-height': ['px', 48] } } };
    assert.deepEqual(setFontSize(node, 'all', 1440, 'desktop', undefined, 50).edits, { all: { 'font-size': ['px', 50] }, desktop: { 'line-height': ['number', 1.2] } });
    // The page's own line height goes with the size and comes back with a reset, whatever one device has.
    const both = { ...node, paint: { 'font-size': ['px', 50], 'line-height': ['px', 55] }, edits: { desktop: { 'line-height': ['px', 100] } } };
    const larger = { ...both, ...setFontSize(both, 'all', 1440, 'desktop', undefined, 60) };
    assert.deepEqual(larger.edits, { all: { 'font-size': ['px', 60], 'line-height': ['number', 1.1] }, desktop: { 'line-height': ['number', 2] } });
    assert.deepEqual(setFontSize(larger, 'all', 1440, 'desktop', undefined).edits, { desktop: { 'line-height': ['number', 2] } });
});

test('resetting the text size leaves a line height of its own alone', () => {
    const line = { 'font-size': ['px', 70], 'line-height': ['number', 1.4] };
    const styled = { id: 'a', type: 'fragment', element: 'h1', children: [], cascade: [[0, null, { 'font-size': ['px', 52], 'line-height': ['px', 63] }]], edits: { desktop: line } };
    assert.deepEqual(setFontSize(styled, 'desktop', 1440, 'desktop', 70).edits, { desktop: { 'line-height': ['number', 1.4] } });
    assert.deepEqual(setFontSize({ ...styled, cascade: undefined }, 'desktop', 1440, 'desktop', 70).edits, { desktop: { 'line-height': ['number', 1.4] } });
});

test('a value for all screens also takes the place of one side of a shorthand', () => {
    const node = { id: 'a', type: 'fragment', element: 'h1', children: [], edits: { desktop: { padding: ['px', 24], 'padding-top': ['px', 5] }, phone: { gap: ['px', 8, 9] } } };
    const after = { ...node, ...setPaint(node, 'all', 'padding-left', ['px', 48], 'desktop') };
    const seen = paintAt(after, 1440, 'desktop');
    assert.deepEqual(['top', 'right', 'bottom', 'left'].map(side => seen['padding-' + side][1]), [5, 24, 24, 48]);
    assert.deepEqual(keeps({ ...node, ...setPaint(node, 'all', 'column-gap', ['px', 30], 'desktop') }, 'desktop'), ['phone']);
    // No more values than the server takes: then the device keeps its own.
    const many = Object.fromEntries(Array.from({ length: 31 }, (_, i) => ['k' + i, ['px', 1]]));
    const full = { ...node, edits: { desktop: { ...many, padding: ['px', 24] } } };
    assert.deepEqual({ ...full, ...setPaint(full, 'all', 'padding-left', ['px', 48], 'desktop') }.edits.desktop, full.edits.desktop);
});

test('a project style for all screens shows on the device at hand', () => {
    const node = { id: 'a', type: 'fragment', element: 'h1', children: [], edits: { desktop: { color: ['hex', '111111'], 'padding-left': ['px', 9], width: ['%', 50] } } };
    const after = projectStyle(node, 'all', { color: ['hex', 'aa0000'], padding: ['px', 24] }, 'desktop');
    assert.deepEqual(after.edits, { desktop: { width: ['%', 50] }, all: { color: ['hex', 'aa0000'], padding: ['px', 24] } });
    assert.deepEqual(projectStyle(node, 'desktop', { width: ['%', 60] }, 'desktop').edits.desktop.color, ['hex', '111111']);
});

test('a line height for all screens is never low because one device has large text', () => {
    const node = { id: 'a', type: 'fragment', element: 'h1', children: [], paint: { 'line-height': ['px', 30] }, edits: { desktop: { 'font-size': ['px', 40] } } };
    assert.deepEqual(setFontSize(node, 'all', 1440, 'desktop', 40, 50).edits, { all: { 'font-size': ['px', 50], 'line-height': ['number', 1.2] } });
});

test('knows an image that fills its place, where a height of its own does nothing', () => {
    assert.equal(fillsPlace({ height: ['px', 0], 'min-height': ['%', 100] }), true);
    assert.equal(fillsPlace({ height: ['px', 400] }), false);
    assert.equal(fillsPlace({ 'min-height': ['px', 100] }), false);
});
