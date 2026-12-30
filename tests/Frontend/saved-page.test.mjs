import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

const made = language => {
    const run = spawnSync(process.execPath, ['--experimental-strip-types', '--no-warnings', 'tests/Frontend/support/saved-page.mjs', language], { encoding: 'utf8', timeout: 30000 });
    assert.equal(run.status, 0, run.stderr);
    return JSON.parse(run.stdout);
};

test('a page made in Indonesian is sent byte for byte as one made in English', () => {
    const [english, indonesian] = [made('en'), made('id')];
    assert.ok(indonesian.said > 50, 'The panel spoke Indonesian.');
    assert.notDeepEqual(indonesian.summary, english.summary);
    assert.equal(indonesian.sent, english.sent);
    assert.equal(indonesian.imported, english.imported);
    assert.match(english.sent, /Grow by the sea.*mailto:stay@example\.com/);
});
