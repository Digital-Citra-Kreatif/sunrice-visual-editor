import test from 'node:test';
import assert from 'node:assert/strict';
import { readKit, kitPayload } from '../../resources/js/layout/kitFiles.ts';

const file = (name, text = 'x') => new File([text], name);
test('kit copies shared fragments and selects exact sheet names per page', async () => {
    const pages = await readKit([
        file('_header.html','<link rel="stylesheet" href="./css/shared.css"><header>H</header>'),
        file('home.html',"<link href='homepage.css' rel='stylesheet'><p>A</p>"),
        file('about.html','<link href="page.css" rel="stylesheet"><p>B</p>'),
        file('_footer.html','<footer>F</footer>'), file('page.css'), file('homepage.css'), file('shared.css'),
    ]);
    assert.deepEqual(pages.map(p => p.files.map(f => f.name)), [['homepage.css','shared.css'],['page.css','shared.css']]);
    for (const page of pages) {
        assert.match(page.html, /<header>H<\/header>/);
        assert.ok(page.html.endsWith('<footer>F</footer>'));
    }
    assert.deepEqual(JSON.parse(kitPayload(pages[0], ['a.png'], {'a.png':'garden','b.png':'cover'})).images, {'a.png':'garden'});
});
test('kit rejects collisions, invalid input and expanded size', async () => {
    for (const input of [[file('a.html'), file('A.html')], [file('a.html'),file('x.css')], [file('_header.html')],
        [file('a.html',' ')], [file('../a.html')], [file('index.js')], [file('a.html',new Uint8Array([255]))],
        Array.from({length:9},(_,i)=>file(i+'.html'))]) await assert.rejects(readKit(input));
    const [page] = await readKit([file('_header.html','a'.repeat(50000)), file('home.html','é'.repeat(25000))]);
    assert.throws(()=>kitPayload(page), /100 KB/);
});
