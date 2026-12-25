import assert from 'node:assert/strict';
import { test } from 'node:test';
import { asPicture, choices, libraryField, libraryFields, libraryId, pictureOf } from '../../resources/js/layout/pictures.ts';
import { setImage, setSource } from '../../resources/js/layout/styleEdit.ts';

const image = (data = {}) => ({ id: 'n', type: 'image', title: '', caption: '', field: 'cover', media: 1, spacing: 'normal', children: [], ...data });
const inline = (data = {}) => ({ published: {}, images: { cover: { id: 1 } }, pictures: { '@media/7': { id: 7, name: 'Dunes' }, '@media/8': null }, ...data });
const item = (data = {}) => ({ id: 7, filename: 'dunes.jpg', title: 'Dunes', alt: 'Sand', mimeType: 'image/jpeg', width: 4, height: 3, url: '/storage/dunes.jpg', ...data });

test('takes only a record for a library image, never an address', () => {
    assert.equal(libraryId(libraryField(7)), 7);
    for (const field of ['cover', '@media/', '@media/07', '@media/-7', '@media/7/x', '@media/7\n', 'https://example.com/7', '/storage/7.jpg', null, undefined]) assert.equal(libraryId(field), undefined, String(field));
});

test('tells an image that is being looked up from one that has gone', () => {
    assert.equal(pictureOf(inline(), 'cover').id, 1);
    assert.equal(pictureOf(inline(), '@media/7').id, 7);
    assert.equal(pictureOf(inline(), '@media/8'), null);
    assert.equal(pictureOf(inline(), '@media/9'), undefined);
    assert.deepEqual(choices(inline()).map(([field]) => field), ['cover', '@media/7']);
});

test('finds the library images of every device, once each', () => {
    const tree = [image({ field: '@media/7', sources: { phone: { field: '@media/9', id: 9 }, tablet: { field: 'cover', id: 1 } } }), image({ type: 'hero', field: 'title', children: [image({ field: '@media/7' })] })];
    assert.deepEqual(libraryFields(tree), ['@media/7', '@media/9']);
});

test('reads the page’s language, and refuses files a page can’t show', () => {
    assert.equal(asPicture(item({ translations: { id: { alt: 'Pasir' } } }), 'id').alt, 'Pasir');
    assert.equal(asPicture(item({ translations: {} }), 'id').alt, 'Sand');
    assert.equal(asPicture(item({ title: null }), 'en').name, 'dunes.jpg');
    for (const bad of [undefined, item({ url: null }), item({ mimeType: 'image/svg+xml' }), item({ mimeType: 'image/x-icon' }), item({ mimeType: 'application/pdf' }), item({ mimeType: 'video/mp4' })]) assert.equal(typeof asPicture(bad, 'en'), 'string');
});

test('a library image takes the place of the image and of what described it', () => {
    assert.deepEqual(setImage(image({ alt: 'Old', decorative: true }), inline(), '@media/7'), { field: '@media/7', media: 7, alt: undefined, decorative: undefined });
    assert.equal(setImage(image({ field: '@media/7', media: 7 }), inline(), '@media/7'), undefined);
    const mapped = image({ bindings: { caption: 'intro', image: { field: 'cover', id: 1, alt: 'x' } } });
    assert.deepEqual(setImage(mapped, inline({ bindings: {} }), '@media/7').bindings, { caption: 'intro' });
    assert.equal(setImage(image({ bindings: { image: { field: 'cover', id: 1 } } }), inline({ bindings: {} }), '@media/7').bindings, undefined);
    assert.deepEqual(setSource(image({ element: 'img' }), inline(), 'phone', '@media/7'), { sources: { phone: { field: '@media/7', id: 7 } } });
});
