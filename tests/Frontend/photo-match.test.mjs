import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distance, photoPlaces, photoRows, same, searchName } from '../../resources/js/layout/photoMatch.ts';

const look = (shade, shape = 1.5) => ({ shape, colors: Array(432).fill(shade) });

test('matches a recompressed copy and nothing that only comes close', () => {
    assert.equal(distance(look(100), look(103)), 3);
    assert.equal(distance(look(100), look(100, 1)), Infinity);
    assert.equal(same(look(100), [['other', look(120)], ['near', look(104)], ['copy', look(101)]]), 'copy');
    assert.equal(same(look(100), [['other', look(107)]]), undefined);
    assert.equal(same(look(100), []), undefined);
});

test('asks once for a photo used in several places, and searches by its plain name', () => {
    assert.deepEqual(photoRows([{ path: 'a/hero.webp', alt: '' }, { path: 'b/hero.webp', alt: 'B' }, { path: 'a/hero.webp', alt: 'A' }]),
        [{ path: 'a/hero.webp', alt: 'A', at: [0, 2] }, { path: 'b/hero.webp', alt: 'B', at: [1] }]);
    for (const path of ['img/hero.webp', 'hero-scaled.jpg', 'x/hero-1200x800.png']) assert.equal(searchName(path), 'hero');
});

test('a place keeps a photo while one of its screens has one, and says which was left out', () => {
    const image = { path: 'wide.jpg', alt: 'Harbour', devices: { Phone: { path: 'tall.jpg', alt: '' } } };
    const phoneOnly = photoPlaces([image], { 'tall.jpg': 'media:2' });
    assert.deepEqual(phoneOnly.places, { 0: 'media:2', '0-phone': 'media:2' });
    // The tablet uses the photo for computers, so it is one line and not two.
    assert.deepEqual(phoneOnly.notes.map(note => [note.what, note.todo]), [
        ['Harbour', 'Its photo for computers was left out, so they show the one for phones. Replace it on the canvas if it should differ.']]);
    const wideOnly = photoPlaces([image], { 'wide.jpg': 'media:1' });
    assert.deepEqual(wideOnly.places, { 0: 'media:1', '0-tablet': 'media:1' });
    assert.deepEqual(wideOnly.notes.map(note => note.what), ['tall.jpg']);
    assert.deepEqual(photoPlaces([image], { 'wide.jpg': 'media:1', 'tall.jpg': 'media:2' }).notes, []);
    assert.deepEqual(photoPlaces([image], {}), { places: {}, notes: [] });
});
