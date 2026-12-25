// An imported page keeps the shape of its file: as long, with photos as large, and what lies over
// something else still there. Each part below is one way that used to go wrong.
//
//   npm run test:bridge
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const css = `
*{box-sizing:border-box;margin:0}body{font:16px/1.5 system-ui;color:#223}img{display:block}ul{list-style:none;padding:0}
header{position:relative;height:60px;background:#7a5}header nav{display:flex;gap:30px;padding:18px 40px}.logo{position:absolute;left:50%;top:0;height:60px;width:120px;margin-left:-60px;display:flex;align-items:center;gap:8px}
.hero{position:relative;height:500px;color:#fff;isolation:isolate;overflow:hidden;border-radius:0 0 30px 30px}.hero>div img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:-2;opacity:0}.hero>div img.on{opacity:1}
.hero::before{content:'';position:absolute;inset:0;z-index:-1;background:linear-gradient(rgba(0,0,0,.2),#000)}.hero h1{position:absolute;left:40px;bottom:40px}
.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:20px;padding:40px}.card{position:relative;height:260px;border-radius:20px;overflow:hidden;color:#fff}.card img{width:100%;height:100%;object-fit:cover}
.card::after{content:'';position:absolute;inset:0;background:linear-gradient(transparent,#102080)}.card h3{position:absolute;left:20px;bottom:20px;z-index:1}
.goods{position:relative;isolation:isolate;padding:80px 40px;background:#eee}.deco{position:absolute;left:0;right:0;bottom:0;height:120px;background:#1e1e1e;overflow:hidden;z-index:-1}.deco i{position:absolute;left:10%;width:80%;top:-300px;height:340px;border-radius:50%;background:#fff}
.goods div.box{background:#fff;padding:30px;width:260px}.goods .box p{color:#223}
.places{position:relative;isolation:isolate;height:400px;color:#fff;overflow:hidden}.places img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:-2}.pane::before{content:'';position:absolute;inset:0;z-index:-1;background:linear-gradient(rgba(0,0,0,.6),rgba(0,0,0,.9))}.pane p{position:absolute;left:40px;bottom:30px}
.tabs{padding:40px}.tab{padding:20px;background:#f3f3f3}[hidden]{display:none}
.stats{display:flex;justify-content:center;text-align:center;padding:40px 20px}.stats li{flex:1;padding:10px 4px}.stats b{display:block}
#drawer{position:fixed;inset:0;visibility:hidden}.burger{display:none}
.slides{position:relative;height:400px;color:#fff}.sl{position:absolute;inset:0;opacity:0}.sl.on{opacity:1}.sl img{width:100%;height:100%;object-fit:cover}.sl h2{position:absolute;left:60px;top:150px}
.turns{padding:40px;height:260px}
.track{display:flex;overflow-x:auto}.pg{flex:0 0 100%;display:grid;grid-template-columns:repeat(4,1fr);gap:16px}.pg div{padding:20px 10px;background:#dde}
.ear{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.point{position:relative;padding:20px 40px;min-height:180px}.point p{opacity:0;width:260px}.point:hover p{opacity:1}
.ended{padding:20px 40px;text-align:center}
.call{padding:40px}.call a{position:relative;display:flex;justify-content:space-between;width:300px;height:60px;padding:18px 20px;background:#eee;overflow:hidden;isolation:isolate}
.call a::before{content:'';position:absolute;inset:0;z-index:-1;background:#c00;transform:translateX(-101%)}
.sole{padding:30px;text-align:center}.sole button{display:inline-flex;padding:12px 24px;border:0;font:inherit;background:#0b5d37;color:#fff}
.photos{padding:40px}.photos figure{position:relative;width:300px;height:220px;overflow:hidden}.photos img{width:100%;height:100%;object-fit:cover}.photos h3{position:absolute;left:0;right:0;bottom:0;font-size:20px;line-height:78px;text-align:center;color:#fff;background:rgba(0,0,0,.5)}.photos p{position:absolute;left:20px;top:20px;opacity:0;color:#444}
footer{background:#223;color:#fff;text-align:center;padding:30px}
@media(max-width:767px){header nav{display:none}.burger{display:block;position:absolute;right:10px;top:10px;width:40px;height:40px}.pg{display:contents}.track{gap:12px}.pg div{flex:0 0 280px}.point p{opacity:1}.ended br{display:none}.cards{grid-template-columns:1fr}.goods{padding:40px 20px}}`;
const card = name => `<article class="card"><img src="a.png" alt="${name} photo"><h3>${name}</h3></article>`;
const body = `<header><nav><a href="/one">Rooms</a><a href="/two">Boats</a><a href="/three">News</a></nav><a class="logo" href="/"><svg width="24" height="24" viewBox="0 0 24 24"><path d="M2 2h20v20H2z"/></svg><b>Tideline</b></a><button class="burger" aria-label="Menu" aria-controls="drawer"><i></i></button></header><nav id="drawer"><a href="/one">Rooms</a><a href="/drawer">Only in the drawer</a></nav><main>
<section class="hero"><div><img class="on" src="a.png" alt=""><img src="b.png" alt=""><img src="c.png" alt=""></div><h1>Stay by the sea</h1></section>
<section class="cards">${['Dunes', 'Harbour', 'Lighthouse'].map(card).join('')}</section>
<section class="goods"><div class="deco"><i></i></div><div class="box"><h3>Rowing boat</h3><p>For two people</p></div></section>
<section class="places"><div class="pane" role="tabpanel" id="p0" hidden><img src="a.png" alt="Bakery"><p>Bread from six</p></div><div class="pane" role="tabpanel" id="p1"><img src="b.png" alt="Bank"><p>Open on weekdays</p></div></section>
<section class="tabs"><h2>Rooms</h2><div class="tab" role="tabpanel" id="t0"><h3>Small</h3><p>One bed</p></div><div class="tab" role="tabpanel" id="t1" hidden><h3>Large</h3><p>Three beds</p></div></section>
<section><ul class="stats"><li><b>180+</b>Permanently returning guests of ours</li><li><b>12</b>Years beside the harbour wall</li><li><b>4</b>Boats</li></ul></section>
<section class="slides"><article class="sl on"><img src="a.png" alt=""><h2>First slide speaks</h2></article><article class="sl" inert><img src="b.png" alt=""><h2>Second slide speaks</h2></article></section>
<section class="turns"><div aria-live="polite"><div><h3>Making</h3><p>By hand, in one place.</p></div><div hidden><h3>Sending</h3><p>In wooden crates.</p></div><div hidden><h3>Fitting</h3><p>By our own people.</p></div></div></section>
<section><div class="track">${[0, 1].map(k => '<div class="pg">' + [1, 2, 3, 4].map(n => '<div><h3>Thermometer ' + (k * 4 + n) + '</h3></div>').join('') + '</div>').join('')}</div></section>
<section class="call"><a href="/contact"><span>Call us</span><span>0800 22</span></a></section>
<section class="sole"><p><button>Every service</button></p></section>
<section class="photos"><figure><img src="a.png" alt="Oven"><h3>Oven room</h3><p>Only under the pointer</p></figure></section>
<section class="ended"><p>Made from the sap of the palm tree that grows<br>on the hills where every morning the farmers<br>climb up to fetch what ran out in the night.</p><span class="ear">Only for who hears it</span></section>
<section class="point"><h3>Repairs</h3><p>Under the pointer on a computer, always on a phone.</p></section></main>
<footer><p>Harbour road 45<br>Telephone 0800 1000 840</p><div>© 2026 <b>Tideline</b>. All rights kept.</div></footer>`;

const { outputFiles } = await build({
    stdin: { contents: `export { localPage } from './localDocument';`, resolveDir: new URL('../../resources/js/layout', import.meta.url).pathname, loader: 'ts' },
    bundle: true, write: false, format: 'iife', globalName: 'editor',
});
const channel = process.env.BROWSER_CHANNEL ?? 'chrome';
const browser = await chromium.launch(channel === 'bundled' ? {} : { channel });
try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.route('**/*', route => route.request().url() === 'https://editor.test/' ? route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }) : route.abort());
    await page.goto('https://editor.test/');
    await page.addScriptTag({ content: outputFiles[0].text.replace('var editor', 'window.editor') });
    const seen = await page.evaluate(async ([css, body]) => {
        const sheet = Object.assign(document.createElement('canvas'), { width: 1200, height: 800 });
        const pen = sheet.getContext('2d');
        pen.fillStyle = '#88aacc';
        pen.fillRect(0, 0, 1200, 800);
        const picture = await new Promise(done => sheet.toBlob(done, 'image/png'));
        const html = '<!doctype html><html><head><style>' + css + '</style></head><body>' + body + '</body></html>';
        const files = [new File([html], 'index.html', { type: 'text/html' }), ...['a', 'b', 'c'].map(name => new File([picture], name + '.png', { type: 'image/png' }))];
        for (const file of files) Object.defineProperty(file, 'webkitRelativePath', { value: 'site/' + file.name });
        const widths = { phone: 767, tablet: 1023 };
        const doc = await window.editor.localPage(files);
        await doc.measure(widths);
        const made = doc.page({ values: doc.parts.map(part => part.value), design: { text: {}, images: {} }, fields: Object.fromEntries(doc.images.map((_, i) => [i, 'photo' + i])), widths, adapt: true });
        const { html: out, files: sheets } = JSON.parse(made.body);
        // What the server and its stylesheet make of it (resources/css/edition-3.css).
        const base = '*{box-sizing:border-box;margin:0;min-width:0}main,body *{max-width:100%}img{display:block;height:auto}body{font-family:system-ui}a{color:inherit;text-decoration:none}[data-flow=rail]{overflow-x:auto}[data-flow=rail]>*{flex:none;max-width:none}[data-fold=shut]>*:not(:first-child){display:none!important}body *{isolation:isolate}';
        const draw = async (text, width) => {
            const frame = document.createElement('iframe');
            frame.style.cssText = 'width:' + width + 'px;height:900px;border:0';
            document.body.append(frame);
            const view = frame.contentDocument;
            view.write(text);
            for (const img of view.images) { img.src = sheet.toDataURL(); await img.decode(); }
            return frame;
        };
        const result = {};
        for (const width of [1440, 390]) {
            const one = await draw(html, width), two = await draw('<!doctype html><style>' + base + sheets[0].css.replace(/(grid-(?:row|column):\d+) (\d+)/g, '$1 / $2') + '</style>' + out.replace(/<link[^>]*>/, ''), width);
            const view = two.contentDocument, style = el => two.contentWindow.getComputedStyle(el);
            const part = text => Array.from(view.body.querySelectorAll('*')).find(el => !el.childElementCount && el.textContent.trim() === text);
            const box = text => { const el = part(text); if (!el) return; const { x, y, width, height } = el.getBoundingClientRect(); return { x, y, width, height, align: style(el).textAlign }; };
            // What is seen where these words are.
            const top = text => {
                const el = part(text);
                if (!el) return;
                el.scrollIntoView({ block: 'center' });
                const { x, y, width, height } = el.getBoundingClientRect();
                const all = view.elementsFromPoint(x + Math.min(10, width / 2), y + height / 2);
                return all.indexOf(el) === 0 ? all.slice(1).filter(at => at.dataset.shape || at.localName === 'img').map(at => at.localName === 'img' ? 'photo' : style(at).backgroundImage === 'none' ? style(at).backgroundColor : 'gradient') : all.map(at => at.localName);
            };
            const shape = text => Array.from(part(text).closest('main > *').querySelectorAll('[data-shape]'), el => ({ height: Math.round(el.getBoundingClientRect().height), radius: style(el).borderBottomLeftRadius, up: style(el).borderTopLeftRadius }));
            two.contentWindow.scrollTo(0, 0);
            // Words on top of other words, where the file has none.
            const pieces = [];
            for (const walk = view.createTreeWalker(view.body, 4); walk.nextNode();) {
                const node = walk.currentNode, el = node.parentElement;
                if (!node.data.trim() || el.closest('style,svg') || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
                const range = view.createRange();
                range.selectNodeContents(node);
                for (const at of range.getClientRects()) if (at.width > 4) pieces.push({ node, text: node.data.trim(), x: at.x, right: at.right, y: at.y + at.height * 0.2, bottom: at.bottom - at.height * 0.2 });
            }
            const piled = pieces.flatMap((a, n) => pieces.slice(n + 1).filter(b => a.node !== b.node && Math.min(a.right, b.right) - Math.max(a.x, b.x) > 4 && Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y) > 4).map(b => a.text + ' × ' + b.text));
            const look = text => { const el = part(text); return el && { height: el.getBoundingClientRect().height, back: style(el).backgroundColor, color: style(el).color }; };
            const call = Array.from(view.querySelectorAll('a')).find(link => link.textContent.includes('0800 22'))?.closest('div');
            const ground = call && view.elementsFromPoint(call.getBoundingClientRect().x + 5, (call.scrollIntoView({ block: 'center' }), call.getBoundingClientRect().y + 5)).map(el => style(el).backgroundColor).find(colour => colour !== 'rgba(0, 0, 0, 0)');
            two.contentWindow.scrollTo(0, 0);
            result[width] = { sole: look('Every service'), caption: look('Oven room'), pointed: look('Only under the pointer'), report: made.report.map(line => line.what + ' | ' + line.todo), call: { text: call?.innerText, ground }, piled, words: pieces.map(piece => piece.text), slides: [box('First slide speaks'), box('Second slide speaks')], strip: [1, 2, 5].map(n => box('Thermometer ' + n)),
                menu: Array.from(view.querySelectorAll('[data-menu]'), el => !!el.closest('header')), drawer: !!Array.from(view.querySelectorAll('header a'), el => el.textContent).includes('Only in the drawer'),
                 long: [one, two].map(frame => frame.contentDocument.documentElement.scrollHeight), wide: view.documentElement.scrollWidth,
                photos: Array.from(view.images, img => { const at = img.getBoundingClientRect(); return Math.round(at.width * at.height); }).filter(Boolean),
                logo: box('Tideline'), address: [box('Harbour road 45'), box('Telephone 0800 1000 840')], rights: ['© 2026', '. All rights kept.'].map(box), names: Array.from(view.body.querySelectorAll('*')).filter(el => !el.childElementCount && el.textContent.trim() === 'Tideline').map(el => { const at = el.getBoundingClientRect(); return { x: at.x, right: at.right }; }),
                hero: top('Stay by the sea'), card: shape('Dunes'), cardTop: top('Dunes'), goods: shape('Rowing boat'), goodsTop: top('Rowing boat'), bread: top('Bread from six'), rooms: [box('Small'), box('Large')], label: box('Permanently returning guests of ours') };
            one.remove(); two.remove();
        }
        return result;
    }, [css, body]);
    if (process.env.SHOW) console.log(JSON.stringify(seen, null, 1));

    for (const width of [1440, 390]) {
        const now = seen[width], at = ' at ' + width;
        const [before, after] = now.long;
        assert.ok(Math.abs(after / before - 1) < 0.1, 'As long as the file' + at + ': ' + now.long);
        assert.ok(now.wide <= width, 'Nothing beside the page' + at);
        assert.ok(Math.max(...now.photos) <= width * 500 * 1.02, 'No photo is larger than it was' + at + ': ' + now.photos);
        // Photos that take turns behind a text, with a dark layer over them.
        assert.deepEqual(now.hero, ['gradient', 'photo'], 'Words on the dark layer of a photo' + at);
        // The colour in a card with round corners is as round, and under its words.
        assert.deepEqual(now.cardTop, ['gradient', 'photo'], 'Words of a card' + at);
        assert.ok(now.card.every(shape => shape.radius === '20px'), 'Round like its card' + at + JSON.stringify(now.card));
        // A drawing cut off by its frame stays behind the card in front of it, and as high as was seen of it.
        assert.ok(now.goods.every(shape => shape.height <= 121), 'Cut off by its frame' + at + JSON.stringify(now.goods));
        assert.ok(!JSON.stringify(now.goodsTop).includes('main'), 'The card lies on top' + at + now.goodsTop);
        // Panels whose parts are placed by something further out, with a colour of a panel without a size.
        assert.deepEqual(now.bread, ['gradient', 'photo'], 'A panel that was closed' + at);
        // Tabs beside each other, not under each other.
        assert.ok(Math.abs(now.rooms[0].y - now.rooms[1].y) < 2 && now.rooms[1].x > now.rooms[0].x, 'Tabs' + at + JSON.stringify(now.rooms));
        // Lines the file ends by hand, and a space between two pieces of a line.
        assert.ok(now.address[1].y >= now.address[0].y + 20, 'Two lines' + at + JSON.stringify(now.address));
        // Slides and panels that take turns stand beside each other in a strip. Nothing is printed over something else.
        assert.deepEqual(now.piled, [], 'Words over words' + at);
        assert.ok(now.slides[1].x >= now.slides[0].x + width * 0.9, 'Slides beside each other' + at + JSON.stringify(now.slides));
        // Cards keep their width where the file takes their page of four apart.
        assert.ok(now.strip[1].x - now.strip[0].x > 250 && now.strip[2].x > now.strip[1].x, 'Cards of a strip' + at + JSON.stringify(now.strip));
        assert.ok(!now.words.includes('Only for who hears it'), 'What nobody sees stays unseen' + at);
        assert.equal(now.words.some(text => text.startsWith('Under the pointer')), width === 390, 'Under the pointer on a computer, plain on a phone' + at);
        // One menu, in the header, with the links of the drawer beside it.
        assert.deepEqual([now.menu, now.drawer], [[true], true], 'The menu' + at);
        // Two words at both ends of a button don't run into each other, and a layer waiting beside it doesn't colour it.
        assert.match(now.call.text ?? '', /Call us\s+0800 22/, 'Two words in a button' + at);
        assert.equal(now.call.ground, 'rgb(238, 238, 238)', 'A layer that is out of sight' + at);
        assert.equal(now.sole.back, 'rgb(11, 93, 55)', 'A button that is all its line has' + at);
        assert.ok(Math.abs(now.caption.height - 78) < 3, 'Words in the middle of a high band' + at + now.caption.height);
        assert.equal(now.pointed.color, 'rgb(255, 255, 255)', 'Words that waited for the pointer, on a photo' + at);
        assert.ok(!now.report.some(line => line.startsWith('Rooms') && line.includes('pressing them does nothing')), 'A link that is in the menu twice works' + at);
        assert.equal(now.label.align, 'center', 'Words on two lines stay in the middle' + at);
    }
    const mark = seen[1440].logo;
    assert.ok(Math.abs(mark.y + mark.height / 2 - 30) <= 2, 'A logo in the middle of its bar: ' + JSON.stringify(mark));
    assert.ok(seen[390].logo.x > 120, 'A logo in the middle of a phone: ' + seen[390].logo.x);
    const [year, rest] = seen[1440].rights, name = seen[1440].names.at(-1);
    assert.ok(name.x - (year.x + year.width) > 2 && rest.x - name.right < 3, 'A space where the file has one: ' + JSON.stringify([year, name, rest]));
    console.log('Same shape: as long, photos as large, and layers where they were.');
} finally {
    await browser.close();
}
