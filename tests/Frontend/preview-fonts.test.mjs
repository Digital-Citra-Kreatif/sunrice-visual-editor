import test from 'node:test';
import assert from 'node:assert/strict';
import { withFonts } from '../../resources/js/layout/previewFonts.ts';

const file = letter => '/sve-fonts/' + letter.repeat(64) + '.woff2';
const face = url => "@font-face{font-family:svf-brand;src:url('" + url + "') format('woff2')}";

test('a preview gets the fonts of the site inside its styles, each read once', async () => {
    const asked = [];
    let broken = true;
    globalThis.fetch = async url => {
        asked.push(url);
        if (url === file('b') && broken) throw new TypeError('offline');
        return { ok: url !== file('c'), arrayBuffer: async () => new Uint8Array(20000).fill(65).buffer };
    };
    const css = face(file('a')) + face(file('a')) + face(file('b')) + face(file('c')) + 'p{background:url(/sve-fonts/other.woff2)}';
    const drawn = await withFonts(css);
    assert.deepEqual(asked, [file('a'), file('b'), file('c')]);
    assert.equal(drawn.split('data:font/woff2;base64,').length, 3);
    assert.equal(atob(drawn.match(/base64,([^']+)/)[1]), 'A'.repeat(20000));
    // What can't be read keeps its address, and is asked for again.
    assert.ok(drawn.endsWith(face(file('b')) + face(file('c')) + 'p{background:url(/sve-fonts/other.woff2)}'));
    broken = false;
    assert.ok(!(await withFonts(css)).includes(file('b')));
    assert.deepEqual(asked.slice(3), [file('b'), file('c')]);
    assert.equal(await withFonts('p{color:red}'), 'p{color:red}');
});

test('a font that never comes does not hold up the preview, and is asked for again', async () => {
    let asked = 0;
    globalThis.fetch = (url, { signal }) => new Promise((_, refuse) => { asked++; signal.addEventListener('abort', () => refuse(signal.reason)); });
    // An abort timer alone doesn't keep Node running.
    const awake = setInterval(() => {}, 5);
    assert.equal(await withFonts(face(file('d')), 20), face(file('d')));
    assert.equal(await withFonts(face(file('d')), 20), face(file('d')));
    clearInterval(awake);
    assert.equal(asked, 2);
});
