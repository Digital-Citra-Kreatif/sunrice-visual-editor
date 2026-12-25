import test from 'node:test';
import assert from 'node:assert/strict';
import { largePhotos, pageName } from '../../resources/js/layout/pages.ts';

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
