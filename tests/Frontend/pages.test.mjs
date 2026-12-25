import test from 'node:test';
import assert from 'node:assert/strict';
import { largePhotos, missingPictures, pageName, pageTitle } from '../../resources/js/layout/pages.ts';

const page = { url: '/x', path: '/about', locale: 'en', title: 'About us', current: false, task: null };

test('a page is named by its title, its language and what waits on it', () => {
    assert.equal(pageName(page), 'About us · EN');
    assert.equal(pageName({ ...page, locale: 'id', task: 'review' }), 'About us · ID · to review');
    assert.equal(pageName({ ...page, title: null, task: 'publish' }), '/about · EN · to publish');
    assert.equal(pageName({ ...page, title: null, path: '/' }), 'Home · EN');
});

test('photos that would stay full size are counted, and never stop anybody', () => {
    assert.match(largePhotos(1), /^A smaller copy of 1 photo is not ready yet\. .* sending it to phones/);
    assert.match(largePhotos(3), /^Smaller copies of 3 photos are not ready yet\. .* sending them to phones/);
    assert.match(largePhotos(3), /an approval given earlier has to be given again .*you can still publish/);
});

test('a question about a page calls it by its title too, the front page like any other', () => {
    assert.equal(pageTitle({ title: 'Artamuara', page: '/artamuara' }), 'Artamuara');
    assert.equal(pageTitle({ title: 'Welcome', page: '/' }), 'Welcome');
    assert.equal(pageTitle({ title: ' ', page: '/artamuara' }), '/artamuara');
    assert.equal(pageTitle({ title: null, page: '/' }), 'Home');
});

test('going back never leaves out that a picture is gone, nor that nobody could look', () => {
    assert.equal(missingPictures({ data: { notes: [] } }), '');
    assert.equal(missingPictures({ data: { notes: ['“a.jpg” is gone.', '“b.jpg” is gone.'] } }), '\n\n“a.jpg” is gone.\n“b.jpg” is gone.');
    assert.match(missingPictures({ error: 'Offline' }), /could not be drawn here/);
});

test('a title can’t turn a question around with signs nobody sees', () => {
    const bait = { title: '\u202eedoc ruoY\u202c\u2066\n\nPublish \u0007nothing\u2069', page: '/x' };
    assert.equal(pageTitle(bait), 'edoc ruoY Publish nothing');
    assert.equal(pageName({ ...page, title: bait.title }), 'edoc ruoY Publish nothing · EN');
    assert.equal(pageTitle({ title: '\u200b\u202e', page: '/x' }), '/x');
    assert.equal(pageName({ ...page, title: '\u202e' }), '/about · EN');
    assert.equal(pageTitle({ title: 'Donau\u00addampf\u200bschiff', page: '/x' }), 'Donaudampfschiff');
    // Persian and emoji are written with some.
    assert.equal(pageTitle({ title: 'می\u200cخواهم 👩\u200d🌾', page: '/x' }), 'می\u200cخواهم 👩\u200d🌾');
});
