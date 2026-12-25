import test from 'node:test';
import assert from 'node:assert/strict';
import { pageName } from '../../resources/js/layout/pages.ts';

const page = { url: '/x', path: '/about', locale: 'en', title: 'About us', current: false, task: null };

test('a page is named by its title, its language and what waits on it', () => {
    assert.equal(pageName(page), 'About us · EN');
    assert.equal(pageName({ ...page, locale: 'id', task: 'review' }), 'About us · ID · to review');
    assert.equal(pageName({ ...page, title: null, task: 'publish' }), '/about · EN · to publish');
    assert.equal(pageName({ ...page, title: null, path: '/' }), 'Home · EN');
});
