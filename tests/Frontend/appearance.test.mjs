import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appearance, edgeSpeed, withAppearance } from '../../resources/js/layout/appearance.ts';

const widths = { phone:767, tablet:1023 };
test('copy effective appearance without content, sizes or other devices', () => {
    const node = {title:'Example', paint:{color:['hex','abc'],width:['px',125]}, edits:{phone:{color:['hex','123']}}};
    const values = appearance(node, 390, widths);
    assert.deepEqual(values, {color:['hex','123']});
    const dest = {edits:{all:{color:['hex','fff']},desktop:{height:['px',100]}}};
    const edits = withAppearance(dest, 1280, widths, values);
    assert.deepEqual(edits, {all:{color:['hex','fff']},desktop:{height:['px',100],color:['hex','123']}});
    assert.equal(dest.edits.desktop.color, undefined);
    assert.deepEqual(appearance(node, 1440, widths), {color:['hex','abc']});
    assert.equal(withAppearance({edits:{phone:Object.fromEntries(Array.from({length:32}, (_,i)=>[i,['px',1]]))}},390,widths,values), undefined);
});
test('drag scroll stops outside the canvas and ramps near both edges', () => {
    assert.equal(edgeSpeed(20,700), -edgeSpeed(680,700));
    assert.ok(edgeSpeed(695,700) > edgeSpeed(680,700));
    for (const y of [-1,52,300,648,701]) assert.equal(edgeSpeed(y,700),0);
});
