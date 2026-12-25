import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arrange, contrast, hex, over, readable } from '../../resources/js/layout/dress.ts';
import { ringed } from '../../resources/js/layout/measure.ts';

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

test('a row keeps its widest gap where the file has it', () => {
    // A logo and two links on the left, a button at the end.
    const bar = arrange([box(0, 0, 100, 40), box(120, 0, 80, 40), box(220, 0, 80, 40), box(880, 0, 120, 40)], page);
    assert.equal(bar.kind, 'row');
    assert.equal(bar.pushed.before[3], 'auto', JSON.stringify([...bar.rules]) + JSON.stringify(bar.pushed));
});

test('a line drawn as a shadow is a border, and other shadows stay', () => {
    const style = { 'box-shadow': 'rgb(11, 11, 11) 0px 0px 0px 1px inset', ...Object.fromEntries(['top', 'right', 'bottom', 'left'].flatMap(side => [['border-' + side + '-width', '0px'], ['padding-' + side, '9px']])) };
    const own = ringed(style);
    assert.equal(own['border-left-width'], '1px');
    assert.equal(own['border-left-color'], 'rgb(11, 11, 11)');
    assert.equal(own['padding-left'], '8px');
    assert.equal(own['box-shadow'], 'none');
    for (const shadow of ['none', 'rgb(0, 0, 0) 0px 4px 12px 0px', 'rgb(0, 0, 0) 0px 0px 0px 1px, rgb(1, 1, 1) 0px 0px 2px 0px']) {
        const same = { ...style, 'box-shadow': shadow };
        assert.equal(ringed(same), same);
    }
    const lined = { ...style, 'border-top-width': '2px' };
    assert.equal(ringed(lined), lined);
});
