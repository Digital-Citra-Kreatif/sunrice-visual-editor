import test from 'node:test';
import assert from 'node:assert/strict';
import { frameDocument, framePolicy } from '../../resources/js/layout/previewFrame.ts';

test('a preview may be styled, and load nothing but this site’s pictures and fonts', () => {
    const rules = Object.fromEntries(framePolicy('https://site.example', 'abc').split('; ').map(rule => [rule.split(' ')[0], rule.split(' ').slice(1).join(' ')]));
    assert.deepEqual(rules, {
        'default-src': "'none'", 'style-src': "'nonce-abc'", 'style-src-attr': "'unsafe-inline'", 'font-src': 'https://site.example/sve-fonts/ data:',
        'img-src': 'https://site.example', 'base-uri': "'none'", 'form-action': "'none'",
    });
});

test('a panel nonce that is none is never written into the frame', () => {
    const made = frameDocument({ html: '<p>Hello</p>', css: 'p{color:red}' }, 'https://site.example', '"><script>');
    assert.match(made, /style-src 'unsafe-inline';/);
    assert.match(made, /<style>body/);
    assert.doesNotMatch(made, /<script/);
    assert.match(frameDocument({ html: '', css: '' }, 'https://site.example', 'aB+/_=-1'), /<style nonce="aB\+\/_=-1">/);
});
