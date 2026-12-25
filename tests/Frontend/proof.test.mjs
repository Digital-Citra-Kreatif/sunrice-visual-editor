import test from 'node:test';
import assert from 'node:assert/strict';
import { proof } from '../../resources/js/layout/proof.ts';

const live = { release: 'live', tree: [{ id: 'a', title: 'Live' }] };
const edited = [{ id: 'a', title: 'Edited' }];

test('the live page is saved first when a draft goes on from it, however fast it is changed', () => {
    // Started again, or brought back with Redo, and changed before the first save.
    assert.equal(proof('live', { id: 'mine', release: 'older' }, edited, live), live.tree);
    // Without a draft of one's own.
    assert.equal(proof('live', { id: null, release: 'live' }, edited, live), live.tree);
});

test('and not when the server knows, or the draft was started elsewhere', () => {
    assert.equal(proof('live', { id: 'mine', release: 'live' }, edited, live), null);
    assert.equal(proof('live', { id: 'mine', release: 'older' }, structuredClone(live.tree), live), null);
    assert.equal(proof('older', { id: 'mine', release: 'live' }, edited, live), null);
    for (const from of [null, undefined]) assert.equal(proof(from, { id: null }, edited, { release: null, tree: [] }), null);
});
