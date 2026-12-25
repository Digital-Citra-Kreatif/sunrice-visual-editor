import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { describeLink, readLink, storedLink } from '../../resources/js/layout/links.ts';

const { accepted, refused } = JSON.parse(await readFile(new URL('../fixtures/links.json', import.meta.url)));

test('tidies what people type into the one stored form', () => {
    for (const [typed, stored] of accepted) {
        const link = readLink(typed);
        if (stored === null) assert.ok('error' in link, typed);
        else {
            assert.deepEqual(link, { href: stored }, typed);
            if (stored) assert.ok(storedLink(stored), stored);
            assert.deepEqual(readLink(stored), link, 'reads its own form back: ' + stored);
        }
    }
});

test('refuses every other scheme and disguise, with a reason', () => {
    for (const typed of refused) {
        const link = readLink(typed);
        assert.ok('error' in link && link.error.length > 20, typed + ' → ' + JSON.stringify(link));
        assert.equal(storedLink(typed), false, typed);
    }
    assert.ok('error' in readLink('https://example.com/' + 'a'.repeat(500)));
});

test('says what a link does', () => {
    assert.match(describeLink('mailto:a@b.example?subject=x'), /email to a@b\.example\./);
    assert.match(describeLink('tel:+628001000420'), /Calls \+628001000420/);
    assert.match(describeLink('https://wa.me/628001000420?text=x'), /WhatsApp chat with 628001000420/);
    assert.match(describeLink('https://example.com/a'), /example\.com in a new tab/);
    assert.match(describeLink(''), /No link yet/);
    assert.match(describeLink('https://xn--a.example:65536/'), /xn--a\.example/);
});
