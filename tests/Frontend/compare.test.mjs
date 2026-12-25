import test from 'node:test';
import assert from 'node:assert/strict';
import { compare } from '../../resources/js/layout/compare.ts';

const box = (x, y, width, height) => ({ x, y, width, height });
const every = own => [own, own, own];
/** A page of three sections, 600 high each: words and a photo in every one. */
const file = () => ({
    lengths: [1800, 1800, 1800],
    bands: ['“Boats”', '“Rooms”', '“Dinner”'].map((name, n) => ({ name, boxes: every(box(0, n * 600, 390, 600)) })),
    spots: [0, 1, 2].flatMap(band => [
        { path: [band, 0], kind: 'text', name: 'Words ' + band, band, boxes: every(box(20, band * 600 + 40, 200, 30)) },
        { path: [band, 1], kind: 'photo', name: 'photo-' + band + '.jpg', band, boxes: every(box(20, band * 600 + 100, 200, 200)) },
    ]),
});
const same = plan => [0, 1, 2].map(at => ({ length: plan.lengths[at], boxes: plan.spots.map(spot => spot.boxes[at]) }));

test('a page that looks like its file is close to it', () => {
    const plan = file();
    assert.deepEqual(compare(plan, same(plan)), { level: 'close', lines: [], sections: [] });
});

test('a much longer page is never called a success, and it says on which screens', () => {
    const plan = file(), drawn = same(plan);
    drawn[0].length = 3600;
    drawn[2].length = 3600;
    const verdict = compare(plan, drawn);
    assert.equal(verdict.level, 'far');
    assert.deepEqual(verdict.lines, ['The new page is 2 times as long on a computer and a phone.']);
    drawn[2].length = 1800; drawn[0].length = 2160;
    assert.deepEqual(compare(plan, drawn), { level: 'check', lines: ['The new page is 20% longer on a computer.'], sections: [] });
});

test('a giant photo is named, with its section', () => {
    const plan = file(), drawn = same(plan);
    drawn[0].boxes[3] = box(0, 700, 1000, 1000);
    const verdict = compare(plan, drawn);
    assert.equal(verdict.level, 'far');
    assert.equal(verdict.lines[0], 'The photo “photo-1.jpg” is drawn 25 times as large as in the file on a computer.');
    assert.equal(verdict.sections[0].name, '“Rooms”');
    assert.match(verdict.sections[0].why, /a photo is too large/);
});

test('sections in another order, out of sight or left out are named', () => {
    const plan = file(), drawn = same(plan);
    for (const page of drawn) for (const n of [2, 3]) page.boxes[n] = { ...page.boxes[n], y: page.boxes[n].y + 700 };
    const turned = compare(plan, drawn);
    assert.ok(turned.sections.some(({ name, why }) => name === '“Dinner”' || /another order/.test(why)), JSON.stringify(turned));
    const hidden = same(plan);
    hidden[2].boxes[4] = hidden[2].boxes[5] = undefined;
    const verdict = compare(plan, hidden);
    assert.equal(verdict.level, 'far');
    assert.deepEqual(verdict.sections, [{ name: '“Dinner”', why: 'none of it can be seen on a phone' }]);
    const left = { ...plan, spots: plan.spots.filter(spot => spot.band !== 1) };
    const gone = compare(left, same(left));
    assert.equal(gone.level, 'far');
    assert.deepEqual(gone.sections, [{ name: '“Rooms”', why: 'nothing of it came along' }]);
});

test('what the file itself hides is not missed', () => {
    const plan = file(), drawn = same(plan);
    plan.spots[1].shy = true;
    for (const page of drawn) page.boxes[1] = undefined;
    assert.equal(compare(plan, drawn).level, 'close');
});

test('a photo that did not load, or shrank to a dot, is named', () => {
    const plan = file(), drawn = same(plan);
    drawn[0].boxes[3] = undefined;
    drawn[2].boxes[5] = box(20, 1300, 20, 20);
    const verdict = compare(plan, drawn);
    assert.equal(compare(plan, [same(plan)[0], same(plan)[1], drawn[2]]).level, 'check');
    assert.deepEqual(verdict.lines, ['The photo “photo-1.jpg” can’t be seen on a computer.', 'The photo “photo-2.jpg” is much smaller than in the file on a phone.']);
    assert.deepEqual(verdict.sections.map(({ name, why }) => [name, why.split(' and ')[0]]), [['“Dinner”', 'a photo is too small'], ['“Rooms”', 'a photo is missing']]);
});

test('a file whose look comes from elsewhere is never called close', () => {
    const plan = file();
    const some = compare({ ...plan, unread: 'some' }, same(plan)), most = compare({ ...plan, unread: 'most' }, same(plan));
    assert.deepEqual([some.level, most.level], ['check', 'far']);
    assert.match(some.lines[0], /^Some of the look of your file comes from another site/);
    assert.match(most.lines[0], /^Most of the look/);
});

test('photos that did not come along are never called close', () => {
    const plan = file();
    assert.deepEqual(compare({ ...plan, without: [[0, 0], [3, 0], [1, 2]] }, same(plan)), { level: 'far', lines: [], sections: [{ name: '“Rooms”', why: '3 photos of it did not come along' }, { name: '“Dinner”', why: 'a photo and 2 drawings of it did not come along' }] });
    assert.equal(compare({ ...plan, without: [[0, 0], [1, 0], [0, 0]] }, same(plan)).level, 'check');
    assert.equal(compare({ ...plan, without: [[0, 1], [0, 1], [0, 1]] }, same(plan)).level, 'check', 'Only drawings.');
});

test('a photo that is gone on one screen and small on another is said apart', () => {
    const plan = file(), drawn = same(plan);
    drawn[0].boxes[3] = undefined;
    drawn[2].boxes[3] = box(20, 700, 20, 20);
    assert.deepEqual(compare(plan, drawn).lines, ['The photo “photo-1.jpg” can’t be seen on a computer.', 'The photo “photo-1.jpg” is much smaller than in the file on a phone.']);
});
