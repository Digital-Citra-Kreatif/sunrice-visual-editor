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

test('a file whose look or content comes from elsewhere is never called close', () => {
    const plan = file();
    const some = compare({ ...plan, unread: [{ far: false, why: 'Icons come from another site.' }] }, same(plan)), most = compare({ ...plan, unread: [{ far: true, why: 'A script writes one part.' }] }, same(plan));
    assert.deepEqual([some.level, some.lines], ['check', ['Icons come from another site.']]);
    assert.deepEqual([most.level, most.lines], ['far', ['A script writes one part.']]);
});

/** The same page, with the letters of its words. */
const lettered = () => {
    const plan = file();
    for (const spot of plan.spots) if (spot.kind === 'text') Object.assign(spot, { looks: every({ color: 'rgb(20, 30, 40)', size: 40, weight: 700 }), inks: spot.boxes, heading: true });
    return [plan, same(plan).map((page, at) => ({ ...page, looks: plan.spots.map(spot => spot.looks?.[at]), inks: plan.spots.map(spot => spot.inks?.[at]) }))];
};

test('a title in another colour, size or weight is named', () => {
    const [plan, drawn] = lettered();
    assert.equal(compare(plan, drawn).level, 'close');
    for (const page of drawn) page.looks[2] = { color: 'rgb(250, 250, 250)', size: 24, weight: 400 };
    assert.deepEqual(compare(plan, drawn), { level: 'check', lines: [], sections: [{ name: '“Rooms”', why: '“Words 1” has another colour, size and weight' }] });
    // The shade a colour gets so that it can be read, a font that is a little bolder, a rounded size.
    for (const page of drawn) page.looks[2] = { color: 'rgb(70, 60, 30)', size: 36, weight: 600 };
    assert.equal(compare(plan, drawn).level, 'close');
    // A title that is mostly red, and black of itself: the new page gives it one of its two looks, and the list says so.
    for (const page of drawn) page.looks[2] = { color: 'rgb(220, 20, 30)', size: 40, weight: 700 };
    assert.equal(compare(plan, drawn).level, 'check');
    plan.spots[2].base = every({ color: 'rgb(220, 20, 30)', size: 40, weight: 700 });
    assert.equal(compare(plan, drawn).level, 'close');
    // A measurement of before knows nothing about letters.
    for (const page of drawn) delete page.looks;
    assert.equal(compare(plan, drawn).level, 'close');
});

test('a covered title is named, and one that stands on a photo in the file is not', () => {
    const [plan, drawn] = lettered();
    drawn[2].boxes[3] = box(20, 650, 200, 200);
    drawn[2].inks[2] = drawn[2].boxes[2] = box(20, 660, 200, 30);
    const covered = compare(plan, drawn);
    assert.deepEqual([covered.level, covered.sections], ['check', [{ name: '“Rooms”', why: '“Words 1” and a photo lie over each other on a phone' }]]);
    plan.spots[2].inks = plan.spots[2].boxes = every(box(20, 720, 200, 30));
    assert.equal(compare(plan, drawn).sections.some(({ why }) => /lie over/.test(why)), false);
    // The box of the title reaches under the photo in the file, and its letters don't.
    plan.spots[2].inks = every(box(20, 640, 90, 30));
    plan.spots[2].boxes = every(box(20, 640, 390, 30));
    plan.spots[3].boxes = every(box(200, 630, 190, 200));
    drawn[2].boxes[3] = box(200, 630, 190, 200);
    drawn[2].inks[2] = box(210, 640, 90, 30);
    assert.ok(compare(plan, drawn).sections.some(({ why }) => /“Words 1” and a photo lie over each other on a phone/.test(why)));
});

test('a menu that moved to the other side is not a row that wraps', () => {
    const plan = file();
    const links = [0, 1, 2, 3, 4].map(n => ({ path: [0, n + 2], kind: 'text', name: 'Link ' + n, band: 0, boxes: every(box(700 + n * 100, 10, 60, 20)) }));
    const menu = { ...plan, spots: [...plan.spots, ...links] };
    const drawn = same(menu).map(page => ({ ...page, boxes: page.boxes.map((own, n) => n > 5 ? { ...own, x: own.x - 640 } : own) }));
    assert.ok(compare(menu, drawn).sections.some(({ why }) => /stand in other places/.test(why)));
    // Below the logo, which is at the other end of the header and stays: moved too.
    const logo = { path: [0, 1], kind: 'text', name: 'Logo', band: 0, boxes: every(box(40, 10, 80, 20)) };
    const under = { ...plan, spots: [...plan.spots, ...links, logo] };
    const moved = same(under).map(page => ({ ...page, boxes: page.boxes.map((own, n) => n > 5 && n < 11 ? { ...own, x: own.x - 660, y: own.y + 90 } : own) }));
    assert.ok(compare(under, moved).sections.some(({ why }) => /stand in other places/.test(why)));
});

test('names that wrap otherwise, and slides that take turns, stand where they should', () => {
    const plan = file();
    // Six names in the middle of a phone: two rows of three, and three rows of two on the new page.
    const names = n => [box(20 + (n % 3) * 120, 640 + Math.floor(n / 3) * 40, 90, 20), box(60 + (n % 2) * 160, 640 + Math.floor(n / 2) * 40, 90, 20)];
    const plenty = { ...plan, spots: [...plan.spots, ...[0, 1, 2, 3, 4, 5].map(n => ({ path: [1, n + 2], kind: 'text', name: 'Name ' + n, band: 1, boxes: every(names(n)[0]) }))] };
    const drawn = same(plenty).map(page => ({ ...page, boxes: page.boxes.map((own, n) => n > 5 ? names(n - 6)[1] : own) }));
    assert.deepEqual(compare(plenty, drawn).sections, []);
    // Four slides on one place, side by side in a row that slides on the new page.
    const slides = { ...plan, spots: [...plan.spots, ...[0, 1, 2, 3].map(n => ({ path: [1, n + 2], kind: 'photo', name: 'slide', band: 1, shy: true, boxes: every(box(20, 700, 300, 200)) }))] };
    const row = same(slides).map(page => ({ ...page, boxes: page.boxes.map((own, n) => n > 5 ? box(20 + (n - 6) * 390, 700, 300, 200) : own) }));
    assert.deepEqual(compare(slides, row).sections, []);
    // The cards of the second tab lie under those of the first. On the new page they are beside them, with their names.
    const cards = [0, 1, 2].flatMap(n => [
        { path: [1, n * 2 + 2], kind: 'photo', name: 'card', band: 1, boxes: every(box(20 + n * 130, 700, 120, 160)) },
        ...['photo', 'text', 'text', 'text'].map((kind, k) => ({ path: [1, 9 + n * 5 + k], kind, name: 'hidden', band: 1, shy: true, boxes: every(kind === 'photo' ? box(20 + n * 130, 700, 120, 160) : box(40 + n * 130 + k * 5, 740 + k * 30, 60, 20)) })),
    ]);
    const tabs = { ...plan, spots: [...plan.spots, ...cards] };
    const beside = same(tabs).map(page => ({ ...page, boxes: page.boxes.map((own, n) => tabs.spots[n].shy ? { ...own, x: own.x + 700 } : own) }));
    assert.deepEqual(compare(tabs, beside).sections, []);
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

test('a header whose links a phone shows nowhere is named, and the page is not called close', () => {
    const verdict = compare({ lengths: [], bands: [], spots: [], menuless: ['About us', 'Services', 'Work', 'Contact'] }, []);
    assert.equal(verdict.level, 'check');
    assert.match(verdict.lines[0], /^On a phone the new page has no menu, so visitors can’t reach “About us”, “Services”, “Work” and 1 more at the top\./);
});
