import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changes, preset, presets, upgrade } from '../../resources/js/layout/model.ts';

test('each preset inserts its own pinned tree, including every card', () => {
    for (const type of Object.keys(presets)) {
        const first = preset(type, 1);
        const second = preset(type, 1);
        const both = [first, second, ...first.children, ...second.children];
        assert.equal(new Set(both.map(node => node.id)).size, both.length);
        assert.equal(first.version, 1);
        if (type === 'card-group') {
            first.children[0].title = 'Changed';
            assert.equal(second.children[0].title, 'Sea kale');
        }
    }
});

test('upgrade keeps content, tokens and IDs and respects spacing resolution', () => {
    for (const type of Object.keys(presets)) {
        const old = { ...preset(type, 1), field: 'title', styles: { phone: { scale: 'small' } } };
        const next = upgrade(old);
        assert.deepEqual(next, { ...old, spacing: 'roomy', version: 2 });
        assert.equal(changes([old], [next]).length, 2);
        old.spacing = 'compact';
        assert.equal(upgrade(old).spacing, 'compact');
        assert.equal(upgrade(old, false).spacing, 'roomy');
        assert.equal(old.version, 1);
    }
});
