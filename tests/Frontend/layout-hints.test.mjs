import test from 'node:test';
import assert from 'node:assert/strict';
import { tracks, focusPoint, LayoutHints } from '../../resources/js/layout/layoutHints.ts';

const style = (values) => ({ padding: '', ...values });
const element = (localName, classList, parentElement) => ({ localName, classList, parentElement });
const target = (localName) => ({ localName, childElementCount: 3, dataset: {}, classList: { add() {}, remove() {} } });

test('fixed tracks become fluid proportions and unsupported sizes never reach the sheet', () => {
    assert.equal(tracks('540px 270px'), '1fr 0.5fr');
    assert.equal(tracks('repeat(5, minmax(0px, 1fr))'), 'repeat(5,1fr)');
    assert.equal(tracks('minmax(0px, 1.25fr) minmax(0px, 1fr)'), '1.25fr 1fr');
    for (const raw of [
        'repeat(7,1fr)',
        '100px 3000px',
        '10px auto',
        '1fr 0fr',
        'var(--n)',
        '0.05fr 1fr',
        '1fr '.repeat(100),
    ])
        assert.equal(tracks(raw), undefined);
    assert.equal(focusPoint('20% 0px'), '20% 0%');
    for (const raw of ['-1% 50%', '101% 50%', '50% 20px', 'url(test)', '50% 50% 0px'])
        assert.equal(focusPoint(raw), undefined);
});

test('generated grid rules reuse a private class and preserve responsive overrides', () => {
    const hints = new LayoutHints();
    hints.inspect(
        '.outer',
        style({ display: 'grid', gridTemplateColumns: '600px 300px', columnGap: '24px', position: 'fixed' }),
        '',
    );
    hints.inspect('.outer', style({ gridTemplateColumns: '1fr' }), '(max-width: 720px)');
    for (let i = 0; i < 20; i++) hints.apply(element('section', ['outer']), target('section'));
    assert.deepEqual(hints.rules, [
        '.detail0{display:grid;grid-template-columns:1fr 0.5fr;column-gap:24px;}',
        '@media (max-width: 720px){.detail0{grid-template-columns:1fr;}}',
    ]);
});

test('image positions respect local list boundaries and only safe effects are emitted', () => {
    const hints = new LayoutHints();
    hints.inspect(
        '.tile li:nth-child(2) > img',
        style({ objectPosition: '50% 20%', borderRadius: '8px', boxShadow: 'rgba(10, 20, 30, 0.5) 0px 5px 12px 0px' }),
        '',
    );
    hints.inspect(
        '.tile img',
        style({ boxShadow: 'rgb(1, 2, 3) 0px 0px 80px 0px', position: 'absolute', filter: 'url(test)' }),
        '',
    );
    const list = element('ul', ['tile']);
    list.children = [element('li', [], list), element('li', [], list)];
    for (const child of list.children) hints.apply(element('img', [], child), target('img'));
    assert.deepEqual(hints.rules, [
        '.detail0{border-radius:8px;box-shadow:0px 5px 12px rgba(10, 20, 30, 0.5);object-position:50% 20%;}',
    ]);
});

test('id and nth-child overrides beat later generic rules without leaking output between conversions', () => {
    const hints = new LayoutHints();
    hints.inspect('#special', style({ objectPosition: '10% 10%' }), '');
    hints.inspect('.tile li:nth-child(2) > img', style({ objectPosition: '50% 20%' }), '');
    hints.inspect('.tile img', style({ objectPosition: '50% 50%' }), '');
    const list = element('ul', ['tile']);
    list.children = [element('li', [], list), element('li', [], list)];
    const img = element('img', [], list.children[1]);
    const first = hints.forPage();
    first.apply({ ...img, id: 'special' }, target('img'));
    assert.deepEqual(first.rules, [
        '.detail0{object-position:50% 50%;}',
        '.detail0{object-position:50% 20%;}',
        '.detail0{object-position:10% 10%;}',
    ]);
    const second = hints.forPage();
    second.apply(img, target('img'));
    assert.deepEqual(second.rules, first.rules.slice(0, 2));
});

test('a shadow may omit zero spread but cannot add spread or a second layer', () => {
    const base = 'rgba(10, 20, 30, 0.5) 0px 5px 12px';
    for (const suffix of ['', ' 0px', ' 1px', ' -1px', ', ' + base]) {
        const hints = new LayoutHints();
        hints.inspect('.tile', style({ boxShadow: base + suffix }), '');
        hints.apply(element('div', ['tile']), target('div'));
        const expected = ['', ' 0px'].includes(suffix) ? ['.detail0{box-shadow:0px 5px 12px rgba(10, 20, 30, 0.5);}'] : [];
        assert.deepEqual(hints.rules, expected);
    }
});

test('separate grid gaps do not create grids or override a four-digit breakpoint', () => {
    const hints = new LayoutHints();
    hints.inspect('.cards', style({ display: 'grid' }), '');
    hints.inspect('.cards', style({ gridTemplateColumns: 'repeat(3, 1fr)' }), '');
    hints.inspect('.cards', style({ gridTemplateColumns: '1fr 1fr' }), '(max-width: 1024px)');
    hints.inspect('.compact', style({ columnGap: '8px', rowGap: '8px' }), '(max-width: 720px)');
    hints.apply(element('div', ['compact']), target('div'));
    assert.deepEqual(hints.rules, []);
    hints.apply(element('div', ['cards', 'compact']), target('div'));
    assert.deepEqual(hints.rules, [
        '.detail0{display:grid;}',
        '.detail0{grid-template-columns:repeat(3,1fr);}',
        '@media (max-width: 1024px){.detail0{grid-template-columns:1fr 1fr;}}',
        '@media (max-width: 720px){.detail0{column-gap:8px;row-gap:8px;}}',
    ]);
});

test('priority applies only to the marked declaration and stays inside the generated cascade', () => {
    const hints = new LayoutHints();
    hints.inspect('.tile img', style({
        objectPosition: '50% 20%',
        objectFit: 'contain',
        getPropertyPriority: (name) => name === 'object-position' ? 'important' : '',
    }), '');
    hints.inspect('#photo', style({ objectPosition: '50% 50%', objectFit: 'cover' }), '');
    hints.apply({ ...element('img', [], element('div', ['tile'])), id: 'photo' }, target('img'));
    assert.deepEqual(hints.rules, [
        '.detail0{object-fit:contain;}',
        '.detail0{object-position:50% 50%;object-fit:cover;}',
        '.detail0{object-position:50% 20%;}',
    ]);
});

test('list photo heights are bounded and a nested selector cannot reach another list', () => {
    const hints = new LayoutHints();
    hints.inspect('.records > ul > li:nth-child(2) > img', style({ height: '250px', objectFit: 'cover' }), '');
    hints.inspect('.records li > img', style({ height: 'auto' }), '(max-width: 600px)');
    const outer = element('section', ['records']);
    const list = element('ul', [], outer);
    const row = element('li', [], list);
    list.children = [null, row];
    const photo = element('img', [], row);
    hints.apply(photo, target('img'));
    assert.deepEqual(hints.rules, [
        '@media (max-width: 600px){.detail0{height:auto;}}',
        '.detail0{object-fit:cover;height:250px;}',
    ]);
    list.localName = 'ol';
    hints.apply(photo, target('img'));
    assert.equal(hints.rules.length, 3);
    assert.equal(hints.rules[2], '@media (max-width: 600px){.detail1{height:auto;}}');
    for (const height of ['99px', '700px', '100vh', 'var(--size)']) {
        const other = new LayoutHints();
        other.inspect('.records li > img', style({ height, objectFit: 'contain' }), '');
        other.apply(photo, target('img'));
        assert.deepEqual(other.rules, ['.detail0{object-fit:contain;}']);
    }
});
