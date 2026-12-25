// The look an import takes from the file, on files that are hard to look at: whatever happens, the
// words can be read, the limits of the server hold and the look of each screen is that screen's own.
//
//   npm run test:bridge
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const { outputFiles } = await build({
    stdin: { contents: `export { localPage } from './localDocument'; export { convertPage } from './convertPage';`, resolveDir: new URL('../../resources/js/layout', import.meta.url).pathname, loader: 'ts' },
    bundle: true, write: false, format: 'iife', globalName: 'editor',
});
const channel = process.env.BROWSER_CHANNEL ?? 'chrome';
const browser = await chromium.launch(channel === 'bundled' ? {} : { channel });
try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.route('**/*', route => route.request().url() === 'https://editor.test/' ? route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }) : route.abort());
    await page.goto('https://editor.test/');
    await page.addScriptTag({ content: outputFiles[0].text.replace('var editor', 'window.editor') });
    /** The page the import makes: its rules, how many selectors, and the contrast of all words on what is behind them. */
    const convert = (css, body, edits = 0, wide = 1440) => page.evaluate(async ([html, edits, wide]) => {
        const widths = { phone: 767, tablet: 1023 };
        const sheet = Object.assign(document.createElement('canvas'), { width: 600, height: 400 });
        sheet.getContext('2d').fillRect(0, 0, 600, 400);
        const picture = await new Promise(done => sheet.toBlob(done, 'image/png'));
        const files = [new File([html], 'index.html', { type: 'text/html' }), ...(html.includes('sea.png') ? [new File([picture], 'sea.png', { type: 'image/png' })] : [])];
        for (const file of files) Object.defineProperty(file, 'webkitRelativePath', { value: 'site/' + file.name });
        const doc = await window.editor.localPage(files);
        const design = { text: Object.fromEntries(doc.parts.map((part, i) => [i, { size: 28 }]).filter(([i]) => doc.parts[i].standalone).slice(0, edits)), images: {} };
        await doc.measure(widths);
        const made = doc.page({ values: doc.parts.map(part => part.value), design, fields: doc.images.length ? { 0: 'photo' } : {}, widths, adapt: true });
        const { html: out, files: sheets } = JSON.parse(made.body);
        const frame = document.createElement('iframe');
        frame.style.cssText = 'width:' + wide + 'px;height:900px';
        document.body.append(frame);
        frame.contentDocument.write('<!doctype html><style>' + sheets[0].css + '</style>' + out.replace(/<link[^>]*>/, ''));
        const view = frame.contentWindow;
        for (const img of view.document.images) { img.src = sheet.toDataURL(); await img.decode(); }
        const parse = color => color.match(/[\d.]+/g).map(Number);
        const light = color => parse(color).slice(0, 3).map(c => (c /= 255, c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
        const words = Array.from(view.document.body.querySelectorAll('*')).filter(el => Array.from(el.childNodes).some(node => node.nodeType === 3 && node.data.trim())).map(el => {
            let at = el;
            while (at && (parse(view.getComputedStyle(at).backgroundColor)[3] ?? 1) < 0.5 && view.getComputedStyle(at).backgroundImage === 'none') at = at.parentElement;
            const image = at && /rgb[^)]*\)/.exec(view.getComputedStyle(at).backgroundImage)?.[0];
            const [a, b] = [light(view.getComputedStyle(el).color), at ? light(image ?? view.getComputedStyle(at).backgroundColor) : 1].sort((x, y) => y - x);
            return [el.textContent.trim(), Math.round((a + 0.05) / (b + 0.05) * 10) / 10];
        });
        const shapes = Array.from(view.document.images, img => img.getBoundingClientRect()).map(box => box.height / box.width);
        const room = Object.fromEntries(Array.from(view.document.body.querySelectorAll('*')).filter(el => !el.childElementCount && el.textContent.trim()).map(el => {
            const range = view.document.createRange();
            range.selectNodeContents(el);
            const style = view.getComputedStyle(el);
            const inner = el.clientWidth ? el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) : el.getBoundingClientRect().width;
            return [el.textContent.trim(), { width: Math.round(inner), height: Math.round(el.getBoundingClientRect().height), top: Math.round(el.getBoundingClientRect().y), lines: new Set(Array.from(range.getClientRects(), box => Math.round(box.y))).size, page: view.document.documentElement.scrollWidth }];
        }));
        const look = name => { const el = Array.from(view.document.body.querySelectorAll('*')).find(item => item.textContent.trim() === name && !item.childElementCount); return Object.fromEntries([1440, 800, 390].map(width => { frame.style.width = width + 'px'; const style = view.getComputedStyle(el); return [width, [style.fontSize, style.paddingLeft, style.backgroundColor, style.color].join(' ')]; })); };
        const looks = Object.fromEntries(['Book', 'Bright'].filter(name => words.some(([word]) => word === name)).map(name => [name, look(name)]));
        frame.remove();
        return { room, photos: shapes, css: sheets[0].css, words, looks, selectors: sheets[0].css.replace(/@media[^{]*\{/g, '').match(/[^{}]+(?=\{)/g).reduce((sum, list) => sum + list.split(',').length, 0), report: made.report, left: made.left, frames: document.querySelectorAll('iframe').length };
    }, ['<!doctype html><html><head><style>' + css + '</style></head><body>' + body + '</body></html>', edits, wide]);
    const readable = (made, what) => assert.deepEqual(made.words.filter(([, contrast]) => contrast < 2.9), [], what);

    // A body without a height of its own: everything in it floats or is placed.
    for (const wrap of ['float:left;width:100%', 'position:absolute;inset:0;overflow:auto']) {
        const made = await convert('body{margin:0}.wrap{' + wrap + '}.in{max-width:900px;margin:0 auto}h2{color:#aa1122}', '<div class="wrap"><section><div class="in"><h2>Rooms</h2><p>By the sea</p></div></section></div>');
        assert.match(made.css, /color:#aa1122/, wrap);
        assert.equal(made.frames, 0);
    }

    // Links no screen shows until a menu opens, on a light bar and on a dark one.
    for (const ground of ['#ffffff', 'transparent', '#101820']) readable(await convert('body{margin:0}header{background:' + ground + ';padding:20px}header a{color:#888}.drawer{display:none}',
        '<header><a href="/">Tideline</a><nav><a href="/rooms">Rooms</a></nav><div class="drawer"><a href="/menu-one">Boats</a><a href="/menu-two">Prices</a></div></header><main><section><h1>Stay</h1><p>By the dunes</p></section></main>'), 'A closed menu on ' + ground);

    // Parts no screen shows keep the general ground: their words are for that one.
    for (const [css, what] of [['body{visibility:hidden}', 'a page that waits for its script'], ['body{display:none}', 'a page without a box'], ['footer{visibility:hidden}', 'a hidden footer'],
        [':root{--deep:#102030}.promo{background-color:var(--deep);color:#fff;visibility:hidden}', 'a hidden band'], ['footer{background:#101820;color:#fff}@media(max-width:767px){footer{display:none}}.shut{display:none}', 'a footer not for phones']])
        for (const width of [1440, 390]) readable(await convert(css, '<header><a href="/">Tideline</a><nav><a href="/rooms">Rooms</a></nav></header><main><section><h1>Stay</h1><p>By the dunes</p></section><section class="promo"><h2>Boats</h2><p>Every day</p></section></main><footer><p>Harbour road</p><div class="shut"><p>Closed</p></div></footer>', 0, width), what + ' at ' + width);

    // A menu for one screen only, where the bar has another colour on the others.
    const bar = '<header><a class="logo" href="/">Tideline</a><nav><a href="/rooms">Rooms</a><a href="/prices">Prices</a></nav><a class="call" href="/call">Call us</a></header><main><section><h1>Stay</h1><p>By the dunes</p></section></main>';
    for (const width of [1440, 820, 390]) {
        readable(await convert('header{background:#101820;padding:20px}header a{color:#fff}.call{display:none}@media(max-width:767px){header{background:#fff}.logo{color:#111}nav{display:none}}', bar, 0, width), 'A menu not for phones at ' + width);
        readable(await convert('header{background:#101820;padding:20px}header a{color:#fff}.call{display:none}@media(max-width:767px){header{background:#fff}header a{color:#111}.call{display:block}}', bar, 0, width), 'A link only for phones at ' + width);
    }

    // A part with a ground on the wide screen only: the white words were for that ground.
    const numbered = '<main><section class="s"><h2>Numbers</h2><dl><div><dt>Rooms</dt><dd>3</dd></div><div><dt>Boats</dt><dd>4</dd></div></dl></section></main>';
    for (const css of ['.s{background:#101820;color:#fff}@media(max-width:767px){.s{background:none;color:#222}}', 'main{background:#101820;color:#fff}.s{background:rgba(255,255,255,.1)}@media(max-width:767px){main{background:#fff;color:#222}.s{display:none}}'])
        for (const width of [1440, 390]) readable(await convert(css, numbered, 0, width), css + ' at ' + width);

    // Parts a phone hides in the file have the room of a phone here, not the sides and sizes of a desktop.
    const squeezed = async (css, body, word) => (await convert('body{margin:0}@media(max-width:767px){.wide{display:none}}' + css, '<main><section><h1>Stay</h1><p>By the dunes</p></section>' + body + '</main>', 0, 390)).room[word];
    for (const side of [200, 280]) {
        const room = await squeezed('.wide{padding:60px ' + side + 'px}', '<section class="wide"><h2>Boats</h2><p>Every day from the harbour until the evening</p></section>', 'Every day from the harbour until the evening');
        assert.ok(room.width > 250 && room.page <= 390, side + ': ' + JSON.stringify(room));
    }
    const nested = await squeezed('section{padding:40px}.wide{padding:20px 160px}', '<section><h2>Boats</h2><div class="wide"><p>Every day from the harbour</p><p>And back</p></div></section>', 'Every day from the harbour');
    assert.ok(nested.width > 200 && nested.page <= 390, JSON.stringify(nested));
    const beside = await squeezed('.row{display:flex;gap:40px}.row div{width:230px}', '<section class="row"><div><h3>Boats</h3><p>Daily</p></div><div class="wide"><h3>Reservations</h3><p>By phone</p></div></section>', 'Reservations');
    assert.ok(beside.lines === 1 && beside.page <= 390, JSON.stringify(beside));
    const large = await squeezed('.wide h2{font-size:120px}', '<section class="wide"><h2>Reservations</h2><p>By phone</p></section>', 'Reservations');
    assert.ok(large.lines === 1 && large.page <= 390, JSON.stringify(large));

    // A button beside a heading keeps its own height, at the end where it stood.
    const button = await convert('.top{display:flex;justify-content:space-between}.top a{align-self:end;padding:10px 20px;background:#00703c;color:#fff}h2{width:300px;font-size:40px}', '<main><section><div class="top"><h2>News and the latest articles</h2><a href="/news">All news</a></div><p>Below</p></section></main>');
    assert.ok(button.room['All news'].height < 60, JSON.stringify(button.room['All news']));

    // A heading that stood on one line beside a link still does.
    for (const title of ['Latest news', 'Rooms by the sea', 'Reservations']) for (const size of [36, 40, 48]) {
        const made = await convert('body{margin:0}section{padding:40px}.top{display:flex;justify-content:space-between}h2{margin:0;font-size:' + size + 'px}', '<main><section><div class="top"><h2>' + title + '</h2><a href="/news">All news</a></div><p>Below</p></section></main>');
        assert.equal(made.room[title].lines, 1, title + ' at ' + size);
    }
    // A long line beside a label goes on below itself on a narrower window, not below the label.
    // Some 880 px in the font of this machine: one line at 1440 px, too much beside the label at 1100 px.
    const words = await page.evaluate(() => {
        const pen = document.createElement('canvas').getContext('2d');
        pen.font = '16px system-ui';
        let text = 'Every day';
        while (pen.measureText(text).width < 880) text += ' until ten';
        return text;
    });
    for (const width of [1440, 1280, 1100]) {
        const made = await convert('body{margin:0;font-family:system-ui}section{padding:40px}.row{display:flex;gap:40px;align-items:start}.row p{margin:0}', '<main><section><h2>Visit</h2><div class="row"><p>Opening hours for guests</p><p>' + words + '</p></div></section></main>', 0, width);
        assert.equal(made.room[words].top, made.room['Opening hours for guests'].top, 'At ' + width);
    }
    // Two texts that fill a row together still stand beside each other.
    const pair = await convert('body{margin:0}section{padding:40px}.two{display:flex;gap:10px}.two p{width:50%;margin:0}', '<main><section><h2>Two</h2><div class="two"><p>' + 'One text of many words. '.repeat(20).trim() + '</p><p>' + 'Another text of words. '.repeat(20).trim() + '</p></div></section></main>');
    const [one, other] = ['One', 'Another'].map(word => Object.entries(pair.room).find(([text]) => text.startsWith(word))[1]);
    assert.equal(one.top, other.top);

    // A picture beside a longer text keeps its shape, also where the text gets longer still.
    for (const words of [40, 120]) for (const width of [1440, 820, 390]) {
        const made = await convert('body{margin:0}.g{display:grid;grid-template-columns:1fr 1fr;gap:20px;padding:20px}img{width:100%;height:auto}h3,p{margin:0}', '<main><section class="g"><img alt="Sea" src="sea.png"><div><h3>Boats</h3><p>' + 'Every day '.repeat(words) + '</p></div></section></main>', 0, width);
        assert.ok(made.photos.length === 1 && Math.abs(made.photos[0] - 2 / 3) < 0.03, width + ': ' + made.photos);
    }

    // Parts over each other keep the general layout, on a phone with the sides of a phone.
    const crossed = '.w{padding:60px 170px}.w .a{width:60%;height:200px}.w .b{width:60%;margin:-120px 0 0 40%}';
    for (const small of ['.w{display:none}', '.w{margin:0 20px;padding:10px}']) {
        const over = await squeezed(crossed + '@media(max-width:767px){' + small + '}', '<section class="w"><div class="a"><h2>Boats</h2><p>Daily</p></div><div class="b"><h3>Reservations</h3><p>By phone or at the harbour</p></div></section>', 'Reservations');
        assert.ok(over.lines === 1 && over.width > 200, small + JSON.stringify(over));
    }

    // A black page is not a page without a colour.
    for (const ground of ['#000000', '#ffff00', '#cc0000', 'rgb(0 0 0)']) {
        const made = await convert('body{margin:0;background:' + ground + ';color:#fff}', '<main><section><h1>Night</h1><p>Open late</p></section></main>');
        assert.ok(made.css.includes('{background-color:' + (ground.startsWith('rgb') ? '#000000' : ground) + ';'), ground);
        readable(made, ground);
    }
    assert.match((await convert('html{background:#101820}body{margin:0;background:transparent;color:#fff}', '<main><section><h1>Night</h1><p>Open</p></section></main>')).css, /background-color:#101820/);

    // Dark numbers of a white card, on a dark page: the card stays behind.
    const numbers = '<main><section><h2>Numbers</h2><dl class="stats">' + ['Rooms', 'Boats'].map((name, i) => `<div><dt class="n">${name}</dt><dd class="n">${i + 3}</dd></div>`).join('') + '</dl></section></main>';
    readable(await convert(':root{--ink:#102030}body{margin:0;background:#101820;color:#fff}.stats{background:#fff}.n{color:var(--ink)}', numbers), 'A light card on a dark page');
    assert.match((await convert(':root{--ink:#102030}body{margin:0;background:#fff}.n{color:var(--ink)}', numbers)).css, /color:#102030/, 'On a light page the colour stays');

    // White words that stood on a gradient of the page, or on a picture of it.
    for (const ground of ['linear-gradient(#101820,#203040)', 'linear-gradient(450deg,#101820,#203040)', 'radial-gradient(#101820,#203040)']) readable(await convert('body{margin:0;background:' + ground + ';color:#fff}[hidden]{display:none}',
        '<main><section><h2>Numbers</h2><dl><div><dt>Rooms</dt><dd>12</dd></div><div><dt>Boats</dt><dd>4</dd></div></dl></section><section><h2>Tabs</h2><div role="tabpanel" hidden><p>Served until ten</p></div><p>Loose <strong>words</strong></p></section></main>'), ground);

    // More different looks than there is room for. What is left out may not leave white words on white.
    const varied = (count, tag = 'section') => [
        Array.from({ length: count }, (_, i) => `.s${i}{background:rgb(${i},${20 + i},40);color:rgb(${255 - i},255,255);padding:${20 + i}px}.s${i} h2{font-size:${20 + i}px}.s${i} p{letter-spacing:${i / 100}px}`).join('') + '@media(max-width:1023px){' + Array.from({ length: count }, (_, i) => `.s${i}{padding:${10 + i}px}.s${i} h2{font-size:${16 + i % 20}px}`).join('') + '}',
        '<main>' + Array.from({ length: count }, (_, i) => `<${tag} class="s${i}"><h2>Place ${i}</h2><p>About place ${i}</p><a href="/p${i}">See ${i}</a></${tag}>`).join('') + '</main>',
    ];
    for (const count of [40, 90]) {
        const made = await convert(...varied(count));
        assert.ok(made.selectors <= 512, count + ' sections: ' + made.selectors);
        readable(made, count + ' different sections');
        if (count === 90) assert.ok(made.left, 'Says that some looks were left out');
    }
    // Text sizes somebody chose themselves need rules of their own.
    const edited = await convert(...varied(60), 60);
    assert.ok(edited.selectors <= 512 && edited.css.includes('svcopy'), 'With edited texts: ' + edited.selectors);

    // A transition may not carry the look of one screen over to the next.
    for (const [move, late] of [['transition:all .3s;', ''], ['transition:all .3s !important;', ''], ['', 'transition:all .3s !important;']]) {
        const moving = await convert('.b{display:inline-block;' + move + 'padding:40px;font-size:40px;background:#cc0000;color:#fff}@media(max-width:1023px){.b{' + late + 'padding:10px;font-size:16px;background:#0000cc}}', '<main><section><h2>Boats</h2><a class="b" href="/book">Book</a></section></main>');
        assert.match(moving.looks.Book[390], /^16px 10px rgb\(0, 0, 204\)/);
        assert.match(moving.looks.Book[1440], /^40px 40px rgb\(204, 0, 0\)/);
        assert.equal(moving.left, false);
    }

    // Newer ways to write a colour.
    const bright = await convert('section{background:oklch(0.3 0.1 250)}p{color:oklch(0.9 0.1 90)}', '<main><section><h2>Sea</h2><p>Bright</p></section></main>');
    assert.ok(!/ rgb\(255, 255, 255\)$/.test(bright.looks.Bright[1440]) && bright.words.find(([word]) => word === 'Bright')[1] > 5, JSON.stringify(bright.looks));
    // A drawing can't pass itself off as another part of the page.
    const posing = await convert('h2{color:#aa1122}svg{color:#00ff00;font-size:99px}', '<main><section><h2>Real</h2><p>Text</p><svg data-sv-n="2" viewBox="0 0 9 9"><path d="M0 0h9v9z"/></svg></section></main>');
    assert.ok(!/#00ff00|99px/.test(posing.css));

    // Too much for the server with its own look: then without it, and it says so. Other refusals stay refusals.
    const tries = await page.evaluate(async () => {
        const run = async (answers, left = false) => {
            const asked = [];
            const doc = { measure: async () => {}, page: (_, look) => ({ body: look ? 'dressed' : 'plain', left: look && left }) };
            const send = async ({ body }) => { asked.push(body); const answer = answers.shift(); if (answer instanceof Error) throw answer; return answer; };
            return window.editor.convertPage(doc, { adapt: true, widths: {} }, send).then(({ notes }) => ({ asked, notes: notes.length }), error => ({ asked, error: error.message }));
        };
        const refused = (status, message = 'No') => Object.assign(Error(message), { status });
        return { fine: await run([{ tree: [1] }]), some: await run([{ tree: [1] }], true), slow: await run([refused(503), { tree: [1] }]), large: await run([refused(413), { tree: [1] }]), selectors: await run([refused(422), { tree: [1] }]), nearly: await run([{ tree: ['x'.repeat(250000)] }, { tree: [1] }]),
            both: await run([refused(422, 'First'), refused(422, 'Second')]), out: await run([refused(401, 'Signed out')]), offline: await run([Error('Failed to fetch')]) };
    });
    assert.deepEqual(tries, {
        fine: { asked: ['dressed'], notes: 0 }, some: { asked: ['dressed'], notes: 1 }, slow: { asked: ['dressed', 'plain'], notes: 1 }, large: { asked: ['dressed', 'plain'], notes: 1 }, selectors: { asked: ['dressed', 'plain'], notes: 1 }, nearly: { asked: ['dressed', 'plain'], notes: 1 },
        both: { asked: ['dressed', 'plain'], error: 'Second' }, out: { asked: ['dressed'], error: 'Signed out' }, offline: { asked: ['dressed'], error: 'Failed to fetch' },
    });
    console.log('Measured import: readable words, the limits of the server, and each screen its own look.');
} finally {
    await browser.close();
}
