// The import of a website folder, in a real browser: whatever is in the file is on the new page
// or in the list the designer gets. Nothing may vanish without being listed.
//
//   npm run test:bridge
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const longLink = 'Everything about booking a stay with us, from the first message to the day you arrive, '.repeat(3).trim();
const html = `<!doctype html><html lang="en"><head><title>Tideline</title><link rel="stylesheet" href="site.css"><link rel="stylesheet" href="scene.css"></head><body>
<header><a href="#top">Tideline</a><nav><a href="#rooms">Rooms</a><a href="https://wa.me/6281234567890">WhatsApp us</a></nav><button aria-label="Open menu"></button><div hidden><img src="img/back.png" alt="Logo for phones"></div></header>
<main id="top">
<section><h1>Stay by the dunes</h1><p>Call <a href="tel:+6281234567890">0812 3456 7890</a> before noon.</p><button>Book a room</button><img src="img/hero.png" alt="Dunes at dawn"></section>
<section id="rooms"><h2>Rooms</h2>
<ul><li><button><img src="img/one.png" alt="Room one"><h3>Room one</h3><span>Sea view</span></button></li>
<li><a href="mailto:stay@example.com"><img src="img/two.png" alt="Room two"><h3>Room two</h3><span>Garden view</span></a></li></ul>
<div role="tablist"><button role="tab" aria-controls="p1">Breakfast</button><button role="tab" aria-controls="p2">Dinner</button></div>
<div id="p1" role="tabpanel"><p>Served from seven</p></div><div id="p2" role="tabpanel" hidden><p>Served until ten</p></div>
<figure><img src="img/gone.png" alt="A photo that is not in the folder"></figure>
<p>Follow @tideline, groups &lt; 10</p></section>
<section><h2>Write to us</h2><form><label>Your name <input name="n"></label><button>Send</button></form><iframe title="Map" src="https://example.com"></iframe><video src="tour.mp4"></video></section>
<section class="scene"><img src="img/two.png" alt="Evening"><div><p class="red">On the photo</p><h2>Come for the evening</h2></div></section><section><h2>Prices</h2><p class="red">Beside the photo</p></section>
<dialog><h2>House rules</h2><p>No shoes inside</p></dialog>
<section style="background:url('img/dusk (2).jpg')"><h2>Tonight</h2><input placeholder="Search a date"><svg viewBox="0 0 9 9"><path d="M0 0h9v9z"/></svg></section></main><footer><p>Open all year</p><a href="#price">Our price</a><a href="/buy"><h3>Weekend plan</h3><img src="img/100%.png" alt="Suite photo"><p id="price">From two nights</p></a><a href="#small-print">Small print</a><p id="small-print">Read the <a href="/rules">house rules page</a></p><p>Questions? <button onclick="talk()">Talk to the owner</button></p><h3><button aria-expanded="false">Is there parking</button></h3><a href="/booking">${longLink}</a><a href="/map"><svg viewBox="0 0 9 9"><path d="M0 0h9v9z"/></svg></a><a href="/dunes"><img src="img/one.png" alt="Path to the dunes"></a><p><a href="https://example.com/terms">Terms</a> &amp; <a href="https://example.com/privacy">Privacy</a></p><a href="javascript:alert(1)">Old link</a></footer><script>document.title='ran'</script></body></html>`;
const files = {
    'index.html': Buffer.from(html).toString('base64'),
    'scene.css': Buffer.from(':root{--red:#aa1122}.red{color:var(--red)}.scene{position:relative;isolation:isolate;text-align:center}').toString('base64'),
    'site.css': Buffer.from('h1{font-size:48px}.back{background:url(img/back.png)}.new:before{content:"Just opened"}.odd{background:url(img/50%off.png)}').toString('base64'),
    'img/hero.png': pixel, 'img/one.png': pixel, 'img/two.png': pixel, 'img/back.png': pixel,
};

const { outputFiles } = await build({
    stdin: {
        contents: `export { localPage } from './localDocument'; export { look, same, distance } from './photoMatch';`,
        resolveDir: new URL('../../resources/js/layout', import.meta.url).pathname, loader: 'ts',
    },
    bundle: true, write: false, format: 'iife', globalName: 'editor',
});
const channel = process.env.BROWSER_CHANNEL ?? 'chrome';
const browser = await chromium.launch(channel === 'bundled' ? {} : { channel });
try {
    const open = async texts => {
        const page = await browser.newPage();
        // The panel's language, as the panel gives it.
        if (texts) await page.addInitScript(texts => { window.Sunrice = { t: (text, values = {}) => (texts[text] ?? text).replace(/:([a-z]+)/gi, (all, name) => String(values[name] ?? all)) }; }, texts);
        // Answered here, not by a server: the editor reads files on a secure page only.
        await page.route('**/*', route => route.request().url() === 'https://editor.test/' ? route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }) : route.abort());
        await page.goto('https://editor.test/');
        await page.addScriptTag({ content: outputFiles[0].text.replace('var editor', 'window.editor') });
        return page;
    };
    const page = await open();
    const convert = (skip, measured = false, on = page) => on.evaluate(async ([files, skip, measured]) => {
        const list = Object.entries(files).map(([path, data]) => {
            const file = new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))], path.split('/').pop(), { type: path.endsWith('.png') ? 'image/png' : path.endsWith('.css') ? 'text/css' : 'text/html' });
            Object.defineProperty(file, 'webkitRelativePath', { value: 'site/' + path });
            return file;
        });
        const doc = await window.editor.localPage(list);
        const fields = Object.fromEntries(doc.images.map((image, i) => [i, '@media/' + (i + 1)]).filter(([i]) => doc.images[i].path !== skip));
        if (measured) await doc.measure({ phone: 767, tablet: 1023 });
        const { body, report, counts } = doc.page({ values: doc.parts.map(part => part.value), design: { text: {}, images: {} }, fields, widths: { phone: 767, tablet: 1023 }, adapt: true });
        const out = new DOMParser().parseFromString(JSON.parse(body).html, 'text/html');
        return {
            skips: Array.from(out.querySelectorAll('[data-skip]'), el => el.textContent), edition: out.body.firstElementChild.dataset.edition, toned: Array.from(out.querySelectorAll('p[class*=tone]'), p => p.textContent),
            body, frames: document.querySelectorAll('iframe').length, classes: Object.fromEntries(Array.from(out.querySelectorAll('h2,h3,a'), el => [el.textContent.trim(), [el.className, el.parentElement.className, el.parentElement.parentElement.className]])),
            text: out.body.textContent.replace(/\s+/g, ' '), photos: out.querySelectorAll('img').length, report, counts,
            links: Array.from(out.querySelectorAll('a'), a => [a.textContent.replace(/\s+/g, ' ').trim(), a.getAttribute('href')]),
        };
    }, [files, skip, measured]);

    const all = await convert();
    const indonesian = await convert(undefined, false, await open(JSON.parse(readFileSync(new URL('../../lang/id.json', import.meta.url), 'utf8'))));
    assert.equal(indonesian.body, all.body, 'What is saved is the same in both languages.');
    assert.ok(indonesian.report.every((line, i) => line.todo !== all.report[i].todo), 'Only the list of the designer is in Indonesian.');
    const listed = all.report.map(line => line.what).join('\n');
    for (const text of ['Tideline', 'Rooms', 'WhatsApp us', 'Stay by the dunes', '0812 3456 7890', 'before noon.', 'Book a room', 'Room one', 'Sea view', 'Room two', 'Garden view', 'Breakfast', 'Dinner', 'Served from seven', 'Served until ten', 'Follow @tideline, groups < 10', 'Open all year', 'Old link', 'Write to us'])
        assert.ok(all.text.includes(text), 'On the page: ' + text);
    for (const text of ['A photo that is not in the folder', 'Your name', 'House rules', 'Map', 'tour.mp4', 'back.png', 'Open menu', 'Book a room', 'Old link'])
        assert.ok(listed.includes(text), 'In the list: ' + text + '\n' + listed);
    const to = name => all.links.find(([label]) => label.includes(name))?.[1];
    assert.match(to('Our price') ?? '', /^#sv-target-/, 'The last line of a card that became its link.');
    assert.ok(listed.includes('Suite photo'), 'A missing photo in a card that is a link: ' + listed);
    assert.match(to('Small print') ?? '', /^#sv-target-/, 'A paragraph with a link in it can still be jumped to.');
    assert.match(listed, /Path to the dunes → \/dunes/, 'A photo that was a link.');
    assert.match(listed, /Everything about booking.*→ \/booking/, 'A link too long to stay one.');
    for (const text of ['Search a date', 'dusk (2).jpg', 'One icon or small drawing without a name', 'Just opened']) assert.ok(listed.includes(text), 'In the list: ' + text);
    const hidden = all.report.find(line => line.what === 'Logo for phones');
    assert.equal(hidden?.status, 'missing', 'A photo that only a hidden part has is not a second copy.');
    assert.ok(all.report.some(line => line.kind === 'button' && line.what === 'Talk to the owner'), 'A button in a sentence.');
    assert.ok(all.text.includes('Is there parking') && !listed.includes('Is there parking'), 'A button that only folds a text open.');
    assert.match(listed, /Icon → \/map/, 'An icon nobody named.');
    assert.match(all.text, /Terms ?& ?Privacy/, 'What stands between two links stays.');
    assert.equal(all.edition, '2');
    assert.deepEqual(all.skips, [], 'An ordinary first link is not hidden.');
    const plainPage = files['index.html'];
    for (const [link, marked] of [['<a href="#rooms">See the rooms</a>', []], ['<a class="skip-link" href="#rooms">To the rooms</a>', ['To the rooms']], ['<a href="#top">Langsung ke isi</a>', ['Langsung ke isi']]]) {
        files['index.html'] = Buffer.from(html.replace('<body>', '<body>' + link)).toString('base64');
        assert.deepEqual((await convert()).skips, marked, link);
    }
    files['index.html'] = plainPage;
    assert.deepEqual(all.toned, ['Beside the photo'], 'Dark colours of the design are kept, but not on a photo.');
    assert.equal(all.photos, 5);
    assert.equal(to('WhatsApp us'), 'https://wa.me/6281234567890');
    assert.equal(to('0812 3456 7890'), 'tel:+6281234567890');
    assert.ok(all.links.some(([, href]) => href === 'mailto:stay@example.com'));
    assert.ok(!all.links.some(([, href]) => /script/i.test(href ?? '')));
    assert.ok(all.report.every(line => line.what && line.where && line.todo));
    assert.ok(!('ran' === await page.title()));

    // A photo nobody chose one for is left out and listed, not swapped for another.
    const without = await convert('img/two.png');
    assert.equal(without.photos, 3);
    assert.ok(without.report.some(line => line.kind === 'photo' && line.status === 'missing' && line.what.includes('Room two')));

    // Measured, it has the look of the file on top, and nothing more or less on it.
    files['index.html'] = Buffer.from(html.replace('</main>', `<section class="pair"><div class="side"><h2>Boat trips</h2><a class="cta" href="/boats">See the boats</a></div><div class="side"><h3>Every Friday</h3><p>From the pier</p></div></section>
        <section class="slides"><img src="img/one.png" alt=""><h2>On top of a photo</h2></section></main>`)).toString('base64');
    files['look.css'] = Buffer.from(`body{margin:0;background:#fff;color:#222}.pair{display:grid;grid-template-columns:1fr 1fr;gap:40px;padding:60px 80px;background:#0a5c36}.pair h2{color:#fff;margin:0}.pair h3{color:#0b5d37}
        .cta{display:inline-flex;align-items:center;height:48px;line-height:20px;padding:0 24px;background:#ffcc00;color:#111;border-radius:24px}@media(max-width:767px){.pair{display:block;padding:24px}}
        .slides{position:relative;height:300px}.slides img{position:absolute;inset:0;width:100%;height:100%}`).toString('base64');
    files['index.html'] = Buffer.from(Buffer.from(files['index.html'], 'base64').toString().replace('</head>', '<link rel="stylesheet" href="look.css"></head>')).toString('base64');
    const plain = await convert(undefined), dressed = await convert(undefined, true);
    // Measured, the menu button works and the drawing is drawn, so neither is in the list.
    const extra = plain.report.filter(line => !dressed.report.some(other => other.what === line.what && other.kind === line.kind));
    assert.deepEqual(extra.map(line => line.what), ['Open menu', 'One icon or small drawing without a name']);
    plain.report = plain.report.filter(line => !extra.includes(line));
    assert.equal(dressed.edition, '3');
    for (const part of ['text', 'photos', 'counts', 'report', 'links']) assert.deepEqual(dressed[part], plain[part], 'The look changes nothing of what is on the page: ' + part);
    assert.equal(dressed.frames, 0, 'The frame it was measured in is gone.');
    const sheet = JSON.stringify(JSON.parse(dressed.body));
    const rules = (name, at) => dressed.classes[name][at].split(' ').filter(Boolean).flatMap(one => Array.from(sheet.matchAll(new RegExp('(@media [^{]*\\{)?\\.' + one + '\\{([^}]*)\\}', 'g')), found => (found[1] ?? '') + found[2])).join('\n');
    assert.match(rules('Boat trips', 2), /background-color:#0a5c36/);
    assert.match(rules('Boat trips', 2), /grid-template-columns:repeat\(2,1fr\);column-gap:clamp\(16px,2.78vw,40px\)/);
    assert.match(rules('Boat trips', 2), /@media \(max-width:767px\)\{display:block/, 'One under the other on a phone.');
    assert.match(rules('See the boats', 0), /background-color:#ffcc00/);
    assert.match(rules('See the boats', 0), /padding-top:14px;padding-right:clamp\(16px,1.67vw,24px\)/, 'As high as it was, though it had no padding for it.');
    assert.match(rules('Boat trips', 0), /color:#ffffff/);
    assert.match(rules('Every Friday', 0), /color:#ffffff/, 'Dark green on dark green can not be read.');
    assert.match(rules('On top of a photo', 1), /grid-template-columns:1fr;/, 'Parts on top of each other are not beside each other.');
    assert.match(rules('On top of a photo', 0), /grid-column:1 2;grid-row:1 2/, 'The words stand on the photo.');
    assert.ok(!/url\(|position:|javascript|expression/i.test(sheet));

    // Photos are matched by what they show: a smaller, recompressed copy yes, another photo no.
    const seen = await page.evaluate(async () => {
        const draw = (width, height, hue, type) => {
            const canvas = Object.assign(document.createElement('canvas'), { width, height });
            const c = canvas.getContext('2d');
            const fill = c.createLinearGradient(0, 0, width, height);
            fill.addColorStop(0, `hsl(${hue} 80% 30%)`);
            fill.addColorStop(1, `hsl(${hue + 60} 80% 70%)`);
            c.fillStyle = fill;
            c.fillRect(0, 0, width, height);
            return window.editor.look(canvas.toDataURL(type, 0.7));
        };
        const [own, copy, other, tall] = await Promise.all([draw(1200, 800, 20, 'image/png'), draw(600, 400, 20, 'image/webp'), draw(1200, 800, 200, 'image/png'), draw(800, 1200, 20, 'image/png')]);
        return [window.editor.same(own, [['other', other], ['tall', tall], ['copy', copy]]), window.editor.same(own, [['other', other], ['tall', tall]]) ?? null, await window.editor.look('data:image/png;base64,xx') ?? null];
    });
    assert.deepEqual(seen, ['copy', null, null]);
    console.log('Import: everything in the file is on the page or in the list.');
} finally {
    await browser.close();
}
