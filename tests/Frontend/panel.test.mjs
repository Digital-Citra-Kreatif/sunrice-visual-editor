import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';

const root = new URL('../../resources/js/', import.meta.url);
for (const [name, pattern] of [
    ['questions use panel confirmations', /\b(?:confirm|prompt|alert)\s*\(/],
    ['dialogs use the panel focus stack', /<dialog\b|\.showModal\(/],
    ['dropdowns use the panel select', /<select\b(?![^>]*size=)/],
]) {
    test(name, async () => {
        const violations = [];
        for (const file of await readdir(root, { recursive: true })) {
            if (file.endsWith('.tsx') && pattern.test(await readFile(new URL(file, root), 'utf8'))) violations.push(file);
        }
        assert.deepEqual(violations, []);
    });
}
