import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arrange, contrast, hex, over, readable } from '../../resources/js/layout/dress.ts';

const box = (x, y, width, height = 100) => ({ x, y, width, height });
const page = box(0, 0, 1000, 800);

test('sees a stack, columns and a row', () => {
    assert.equal(arrange([box(0, 0, 600), box(0, 120, 800)], page).kind, 'stack');
    const columns = arrange([box(0, 0, 320), box(340, 0, 320), box(680, 0, 320), box(0, 130, 320)], page);
    assert.equal(columns.kind, 'grid');
    assert.equal(columns.rules.get('grid-template-columns'), 'repeat(3,1fr)');
    assert.equal(columns.rules.get('column-gap'), '20px');
    assert.equal(columns.rules.get('row-gap'), '30px');
    assert.equal(arrange([box(0, 0, 600), box(640, 0, 360)], page).rules.get('grid-template-columns'), '1fr 0.6fr');
    const bar = arrange([box(0, 0, 80), box(900, 0, 100)], page);
    assert.equal(bar.kind, 'row');
    assert.equal(bar.rules.get('justify-content'), 'space-between');
});

test('leaves alone what is not in rows or columns', () => {
    // On top of each other.
    assert.equal(arrange([box(0, 0, 500), box(100, 40, 500)], page), undefined);
    // Slides that run out of their frame.
    assert.equal(arrange([box(0, 0, 900), box(900, 0, 900)], page), undefined);
    // Set by hand: the second line would have fitted on the first.
    assert.equal(arrange([box(0, 0, 200), box(300, 150, 300), box(640, 150, 300)], page), undefined);
    // Bands over the whole width that reach over each other a little are a stack.
    assert.equal(arrange([box(0, 0, 1000), box(0, 90, 1000)], page).kind, 'stack');
});

test('keeps words readable on their ground', () => {
    assert.equal(hex('rgb(10, 92, 54)'), '#0a5c36');
    assert.equal(hex('rgba(0, 0, 0, 0)'), undefined);
    assert.equal(hex('color(srgb 1 0 0)'), undefined);
    assert.equal(over('#00000080', '#ffffff'), '#7f7f7f');
    assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
    assert.equal(readable('#0b5d37', '#0a5c36', 3), '#ffffff');
    assert.equal(readable('#eeeeee', '#ffffff', 3), '#202933');
    assert.equal(readable('#c52827', '#ffffff', 3), '#c52827');
});
