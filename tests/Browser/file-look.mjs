// What the converter reads of a file, and what it says when it can't: a class on the page itself, a
// stylesheet of another site, parts that wait for scrolling, and words that stay behind in a form.
//
//   npm run test:bridge
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const css = '*{box-sizing:border-box;margin:0}body{font:16px/1.5 system-ui;color:#223}img{display:block}section{padding:60px 40px}h1{font-size:48px}';
const page = (own, body, head = '', html = '', at = '') => `<!doctype html><html${html}><head><style>${css}${own}</style>${head}</head><body${at}>${body}</body></html>`;
const more = '<section><h2>About our boats</h2><p>We build them by hand in the harbour every day.</p></section><section><h2>Visit us</h2><p>Open from nine until five on weekdays.</p></section>';
const many = (n, extra) => Array.from({ length: n }, (_, i) => `<section><h2>Question ${i}</h2><p>Some words for ${i} here</p>${i === 3 ? extra : ''}</section>`).join('');
const cases = {
    stance: page('body.landing{background:#101820;color:#fff}.dark .landing h1{font-size:120px}', '<section><h1>Night boats</h1></section>' + more, '', ' class="dark" onclick="x()"', ' class="landing" style="padding-top:30px" onload="document.title=1"'),
    remote: page('', '<section class="box"><h1>Hello</h1></section>' + more, '<link rel="stylesheet" href="https://cdn.example/bootstrap.min.css">'),
    fonts: page('', '<section><h1>Hello</h1></section>' + more, '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">'),
    script: page('', '<section class="p-4 text-lg bg-red"><h1 class="font-bold mt-2 mb-4">Hello</h1>' + '<p class="flex gap-4 px-2">Words here</p>'.repeat(8) + '</section>' + more, '<script src="https://cdn.example/wind.js"></script>'),
    screen: page('.hero{height:100vh;background:#123;color:#fff}', '<section class="hero" data-note="10vh"><h1>Hello 5vh sea</h1></section>' + more),
    reveal: page('body{visibility:hidden}.up{opacity:0;transform:translateY(40px)}.card{position:relative}.tip{position:absolute;left:0;top:0;opacity:0}', '<section class="up"><h1>Hello sea</h1><div class="card"><p>Always there</p><p class="tip">Only under the pointer</p></div></section>' + more),
    twice: page('', '<section><h2>Rooms</h2><div role="tabpanel"><h3>Small</h3><a href="/small">Book now</a></div><div role="tabpanel" hidden><a href="/large">Book now</a></div><div hidden><a href="./small/">Book now</a></div></section>' + more),
    form: page('', '<section><h2>Sign up</h2><form><strong>Free for members until March</strong><p>We never share your address.</p><img src="a.png" alt="Badge"><label>Name <input type="text"></label><a href="/privacy">Privacy terms</a><a role="button" href="/apply">Apply here</a><label>I agree to <a href="/terms">the terms</a></label><button>Send</button></form></section>' + more),
    long: page('.c{display:none}', many(30, '<b></b><div class="c"><h4>Thing in hiding</h4></div>')),
    fading: page('.bg{position:absolute;inset:0;height:400px;opacity:0}.bg.on{opacity:1}.bg img{width:100%;height:400px}.c{display:none}main{position:relative}', '<main><div class="bg on"><img src="a.png" alt="One"></div><div class="bg"><img src="b.png" alt="Two"><div class="c"><img src="c.png" alt="Deep"><img src="c.png" alt="Deep"></div></div><section style="height:400px;position:relative"><h1>Words over photo</h1></section>' + more + '</main>'),
    escape: page(`.x{background:url("data:image/svg+xml,%3Csvg width='100%'/%3E")}`, '<section class="x"><h1>Hello</h1></section>' + more),
    absent: page('.p{width:400px;height:300px}.dot{width:20px;height:20px}', '<section><h1>Hello sea</h1><img class="p" src="gone.png" alt="Not in the folder"><img class="p" src="a.png" alt="Here"><img class="dot" src="dot.gif" alt=""></section>' + more),
    asleep: page('.loading main,.no-js .late{display:none}.still h1{color:#c00}', '<main><section><h1>Under a curtain</h1><p>Some words that a script brings into sight.</p></section><section class="late"><h2>Late</h2><p>Only without a script it is away.</p></section></main><footer>Harbour road</footer>', '', ' class="no-js"', ' class="loading still"'),
    curtain: page('#pre{position:fixed;inset:0;z-index:999;background:#0a0}.top{position:fixed;top:0;left:0;right:0;height:60px;z-index:5;background:#eee}', '<div id="pre"><p>Loading</p></div><header class="top"><a href="/">Home</a></header><section><h1>By the sea</h1></section>' + more),
    high: page('.hero{height:100vh;background:#123;color:#fff}.low{height:900px;display:flex;align-items:flex-end}', '<section class="hero"><h1>By the sea</h1><p>Rooms and boats.</p></section><section class="low"><h2>At the bottom</h2></section>' + more),
    both: page('.loading main{display:none}', '<main><section><h1>Under two curtains</h1></section></main><footer>' + '<p>A long foot of the page.</p>'.repeat(20) + '</footer>', '', ' class="loading"', ' class="is-loading loading"'),
    tongues: page('.lang-id .en{display:none}', '<section><h1>Selamat datang</h1></section><section class="en"><h2>Welcome to our long page</h2><p>Many more words than the rest of the page has altogether.</p></section>', '', '', ' class="lang-id"'),
    covers: page('.grain{position:fixed;inset:0;width:100%;height:100%;z-index:3}.first{position:fixed;inset:0;z-index:1;background:#123;color:#fff}main{position:relative;z-index:2;margin-top:100vh;background:#fff}', '<svg class="grain" viewBox="0 0 9 9"><path d="M0 0h1v1z"/></svg><div class="first"><h1>First screen</h1></div><main>' + more + '</main>'),
    computers: page('.up{opacity:0;transform:translateY(30px)}section.seen .up{opacity:1}.no-js .up{opacity:1}.tip{opacity:0}.card:hover .tip{opacity:1}@media(max-width:767px){.up,.tip{opacity:1;transform:none}}', '<section><h1>Hello</h1><p class="up">Comes up on a computer</p><div class="card"><h3>Card</h3><p class="tip">Under the pointer</p></div></section>' + more),
    chosen: page('.row p{opacity:0}.row .on p{opacity:1}.row .on b{opacity:0}@media(max-width:767px){.row p,.row .on b{opacity:1}}', '<section><h1>Hello</h1><ul class="row"><li><h3>One</h3><p>Words of one</p><b>Sign of one</b></li><li class="on"><h3>Two</h3><p>Words of two</p><b>Sign of two</b></li></ul></section>' + more),
    fades: page('@media(min-width:768px){.up{opacity:0}}.up.in,.row.in .up{opacity:1}.btn:hover{opacity:.85}p:hover{opacity:.9}.pair:hover .one{opacity:.6}.pair .one:hover{opacity:1}.o{opacity:0}.card:is(:hover,:focus-within) .o,section:hover a.o{opacity:1}@media(max-width:767px){.o{opacity:1}}', '<section><h1>Hello</h1><p class="up btn">Fades a little</p><div class="card"><h3>Card</h3><p class="o">Over the card</p></div><div class="pair"><div class="one up"><p>Dims its neighbour</p></div></div><a class="o" href="/v">View it</a><a class="o" href="tel:1">021 555</a><div class="row in"><p class="up">Row one</p></div><div class="row"><p class="up">Row two</p></div></section>' + more),
    round: page('.a{background:radial-gradient(130% 120% at 0 100%,#416345,#294637);color:#fff}.b{background:radial-gradient(#102030,#304050);color:#fff}.c{background:linear-gradient(#0000,#0003),linear-gradient(#602010,#802010);color:#fff}', '<section class="a"><h1>From a corner</h1></section><section class="b"><h2>From the middle</h2></section><section class="c"><h2>Two on top</h2></section>' + more),
    grounds: page('div{padding:20px}.ring{background:linear-gradient(#fefefe,#fefefe) padding-box,linear-gradient(90deg,#c026d3,#1d4ed8) border-box;border:2px solid #0000}.tiles{background:linear-gradient(45deg,#112233 25%,#1a2b3c 25%) 0 0/40px 40px;color:#fff}.halves{background:linear-gradient(#334455,#334455) left/50% 100% no-repeat,linear-gradient(#445566,#445566) right/50% 100% no-repeat;color:#fff}.letters{background:radial-gradient(#c00000,#0000c0);-webkit-background-clip:text;background-clip:text;color:transparent}.filled{background:#0b1021 linear-gradient(#fde047,#fde047) 0 0/0% 100%;color:#fff}.lower{background:linear-gradient(#fde047,#fde047) 0 100%/100% 45% no-repeat,linear-gradient(#0b1022,#1b2030);color:#fff}.glowing{background:radial-gradient(circle at 80% 50%,#6fdf87,#6fdf8700 90px),linear-gradient(200deg,#36a452,#1d7034);color:#fff}.base{background:#fff radial-gradient(#102030,#304050);color:#fff}', '<section><h1 class="letters">Coloured letters</h1><div class="ring"><p>Gradient border</p></div><div class="tiles"><p>Stripes</p></div><div class="halves"><p>Two halves</p></div><div class="base"><p>On white</p></div><div class="filled"><p>Fills up</p></div><div class="lower"><p>A band below</p></div><div class="glowing"><p>Under a glow</p></div></section>' + more),
    lined: page('.t{background:linear-gradient(#009634,#009634) 0 100%/0 2px no-repeat}.u{background:linear-gradient(#aa1234,#aa1234) 0 100%/100% 2px no-repeat,linear-gradient(#123456,#345678)}', '<section><h1><span class="t">Underlined under the pointer</span></h1><div class="u"><p>On a ground with a line</p></div></section>' + more),
    wait: page('.preloader{position:fixed;inset:0;z-index:9;background:#fff}', '<div class="preloader"><h2>Please wait</h2></div><section><h1>Hello</h1></section>' + more),
    shell: page('.app{position:fixed;inset:0;z-index:1;overflow:auto;background:#fff}', '<div class="app uploader is-loading"><section class="splash"><h1>Inside a shell</h1></section>' + more + '</div>'),
    done: page('main{display:none}.preloader-finished main{display:block}.isLoading footer{display:none}', '<main><section><h1>All there</h1></section></main><footer><p>Harbour road</p></footer>', '', '', ' class="preloader-finished isLoading"'),
    logo: page('header img{width:120px;height:40px}', '<header><a href="/"><img src="logo.svg" alt="Harbour"></a><a href="/a">Rooms</a></header><section><h1>Hello</h1></section>' + more),
    apart: page('.tall{height:900px;display:flex;flex-direction:column;justify-content:space-between}', '<section class="tall"><h1>At the top</h1><p>At the bottom</p></section>' + more),
    units: page(':root,body{height:100%}.hero{height:100%}@media (height >= 1000px){.hero{height:3000px}}h1{margin-left:-1vmin}', '<section class="hero"><h1>Hello</h1></section>' + more),
    full: page('html,body{height:100%}.hero{height:100%;background:#123;color:#fff}.small{height:50vmin}@media (min-height:1000px){.small{height:2000px}}@media (orientation:portrait){.wide{height:900px}}', '<section class="hero"><h1>Hello</h1></section><section class="small wide"><p>Half a screen</p></section>' + more),
    icons: page('.a{color:#111}.b{color:#222}', '<section class="a"><h1 class="b">Hello</h1>' + '<p class="b"><i class="fa fa-star"></i><i class="fa-solid fa-user"></i> Words</p>'.repeat(5) + '</section>' + more, '<link rel="stylesheet" href="https://cdn.example/icons.css">'),
    menu: page('.phone{display:none}', '<header><a href="/">Home</a><nav><a href="/book">Book</a></nav></header><section><h1>Hello</h1></section>' + more + '<div class="phone" aria-hidden="true"><a href="/book/">Book</a></div>'),
    phone: page('.h{opacity:0}.card:hover .h{opacity:1}@media(max-width:767px){.h{opacity:1}}', '<section><div class="card"><p class="h">Under the pointer</p></div></section>' + more),
    digits: page(':root{--n:' + '9'.repeat(150000) + '}', '<section><h1>Hello</h1></section>' + more),
    sold: page('.card{position:relative;height:200px;width:300px;background:#eee}.card p{position:absolute;inset:0}.card svg{position:absolute;right:20px;top:20px;width:60px;height:60px;opacity:0}', '<section><div class="card"><p>Rowing boat words</p><svg viewBox="0 0 24 24" aria-label="Sold out"><path d="M0 0L24 24L0 24Z" fill="#f00"/></svg></div></section>' + more),
};

const { outputFiles } = await build({
    stdin: { contents: `export { localPage } from './localDocument';`, resolveDir: new URL('../../resources/js/layout', import.meta.url).pathname, loader: 'ts' },
    bundle: true, write: false, format: 'iife', globalName: 'editor',
});
const channel = process.env.BROWSER_CHANNEL ?? 'chrome';
const browser = await chromium.launch(channel === 'bundled' ? {} : { channel });
try {
    const tab = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await tab.route('**/*', route => route.request().url() === 'https://editor.test/' ? route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }) : route.abort());
    await tab.goto('https://editor.test/');
    await tab.addScriptTag({ content: outputFiles[0].text });
    const seen = await tab.evaluate(async cases => {
        const canvas = Object.assign(document.createElement('canvas'), { width: 60, height: 40 });
        const all = {};
        for (const [name, source] of Object.entries(cases)) {
            const files = [new File([source], 'index.html')];
            files.push(new File(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 40"><path d="M0 0h60v40H0z" fill="#a33"/></svg>'], 'logo.svg'));
            for (const [i, photo] of ['a', 'b', 'c'].entries()) {
                canvas.getContext('2d').fillStyle = ['#a33', '#3a3', '#33a'][i];
                canvas.getContext('2d').fillRect(0, 0, 60, 40);
                files.push(new File([await new Promise(done => canvas.toBlob(done))], photo + '.png'));
            }
            const start = performance.now();
            const doc = await editor.localPage(files), design = { text: {}, images: {} }, values = doc.parts.map(part => part.value);
            await doc.measure({ tablet: 1023, phone: 767 });
            const { plan, report, counts, body } = doc.page({ adapt: true, values, design, fields: Object.fromEntries(doc.images.map((_, i) => [i, 'photo' + i])), widths: { tablet: 1023, phone: 767 } });
            // As the review draws it: a frame as high as the page, where nothing runs.
            const frame = Object.assign(document.createElement('iframe'), { srcdoc: doc.picture(values, design, plan) });
            const took = performance.now() - start;
            frame.setAttribute('sandbox', 'allow-same-origin');
            frame.style.cssText = 'width:1440px;border:0;height:' + plan.lengths[0] + 'px';
            await new Promise(done => { frame.onload = done; document.body.append(frame); });
            const inner = frame.contentDocument, view = frame.contentWindow;
            const page = JSON.parse(body);
            const made = new DOMParser().parseFromString(page.html, 'text/html');
            all[name] = {
                html: page.html, hidden: Array.from(made.querySelectorAll('p,h3,b')).filter(el => Array.from(el.classList).some(name => new RegExp('\\.' + name + '\\{[^}]*display:none').test(page.files[0].css))).map(el => el.textContent),
                took, made: made.body.textContent, unread: plan.unread, without: plan.without, counts, report: report.map(line => line.status + ' ' + line.kind + ' ' + line.what), css: page.files[0].css,
                links: Array.from(made.querySelectorAll('a'), a => a.getAttribute('href')), sections: made.body.firstElementChild.className,
                lengths: [plan.lengths[0], inner.documentElement.scrollHeight], title: document.title, on: [inner.documentElement, inner.body].flatMap(el => el.getAttributeNames()).filter(name => name.startsWith('on')),
                h1: inner.querySelector('h1') && view.getComputedStyle(inner.querySelector('h1')).fontSize, ground: view.getComputedStyle(inner.body).backgroundColor,
                left: inner.querySelector('h1') && view.getComputedStyle(inner.querySelector('h1')).marginLeft, over: inner.elementFromPoint(700, 100)?.closest('#pre')?.id ?? '', note: inner.querySelector('[data-note]')?.dataset.note, words: inner.body.textContent,
                sight: Array.from(inner.querySelectorAll('h1,.card p'), el => { let on = view.getComputedStyle(el).visibility === 'visible'; for (let at = el; at; at = at.parentElement) if (view.getComputedStyle(at).opacity === '0') on = false; return on; }),
            };
            frame.remove();
        }
        return all;
    }, cases);
    if (process.env.SHOW) console.log(JSON.stringify(seen, null, 1));

    for (const [name, now] of Object.entries(seen)) assert.ok(Math.abs(now.lengths[1] / now.lengths[0] - 1) < 0.02, 'The picture of the file is as long as the file: ' + name + ' ' + now.lengths);
    assert.deepEqual([seen.stance.h1, seen.stance.ground, seen.stance.on], ['120px', 'rgb(16, 24, 32)', []], 'A look that hangs on a class of the page.');
    assert.match(seen.stance.css, /font-size:[^;]*120px/, 'The new page has it too.');
    assert.deepEqual(['remote', 'fonts', 'script', 'screen'].map(name => seen[name].unread?.map(own => own.far)), [[true], undefined, [true], undefined], JSON.stringify(['remote', 'fonts', 'script', 'screen'].map(name => seen[name].unread)));
    assert.ok(seen.screen.note === '10vh' && seen.screen.words.includes('5vh sea'), 'Only the look is changed for the picture.');
    assert.deepEqual(seen.reveal.sight, [true, true, false], 'Parts that wait for scrolling are in the picture, those for the pointer are not.');
    assert.ok(seen.twice.links.includes('/large') || seen.twice.report.some(line => line.includes('Book now → /large')), 'The same words that lead elsewhere: ' + JSON.stringify(seen.twice));
    assert.equal(seen.twice.links.filter(to => /small/.test(to)).length, 1, 'A second copy of the same link stays out.');
    for (const line of ['missing text Free for members until March · We never share your address.', 'missing link Privacy terms → /privacy · Apply here → /apply · the terms → /terms', 'missing photo Badge']) assert.ok(seen.form.report.includes(line), line + JSON.stringify(seen.form.report));
    assert.ok(seen.form.counts.texts[1] - seen.form.counts.texts[0] === 5 && seen.form.counts.photos[1] === 1 && seen.form.counts.links[1] - seen.form.counts.links[0] === 3, 'They count: ' + JSON.stringify(seen.form.counts));
    // Sections under each other stay a column, however many there are.
    const own = seen.long.sections.split(' ').map(name => new RegExp('\\.' + name + '\\{[^}]*grid-template-rows').test(seen.long.css));
    assert.ok(!own.includes(true), 'Thirty sections and a line to press.');
    assert.deepEqual(seen.absent.without, [[1, 0], [0, 0], [0, 0]], 'A photo that is not in the folder is missed in its section.');
    assert.ok(seen.asleep.made.includes('a script brings into sight') && seen.asleep.made.includes('Only without a script'), 'What the page hides until its script runs: ' + seen.asleep.made);
    assert.ok(seen.curtain.over === '' && !seen.curtain.made.includes('Loading') && seen.curtain.report.some(line => line.includes('Loading')), 'A curtain is taken away, and listed: ' + JSON.stringify([seen.curtain.over, seen.curtain.report]));
    // 900 px each: a padding of 60 px, the words, and what is left.
    assert.ok(/grid-template-rows:60px [^;]*74\dpx/.test(seen.high.css) && /grid-template-rows:80\dpx [^;]*60px/.test(seen.high.css), 'A section as high as the screen stays that high: ' + seen.high.css.match(/grid-template-rows:[^;]*/g));
    assert.ok(seen.both.made.includes('Under two curtains'), 'A class on both, and a long footer: ' + seen.both.made);
    assert.ok(!seen.tongues.html.includes('Welcome to our') && seen.tongues.report.some(line => line.includes('Welcome to our')), 'A class for a language stays, and what it hides is in the list: ' + seen.tongues.report);
    assert.ok(seen.covers.made.includes('First screen'), 'A first screen that stands still is no curtain: ' + seen.covers.made);
    assert.ok(!seen.computers.hidden.includes('Comes up on a computer') && seen.computers.hidden.includes('Under the pointer'), 'Waits for scrolling, or for the pointer: ' + seen.computers.hidden);
    assert.ok(seen.chosen.hidden.includes('Words of one') && !seen.chosen.hidden.includes('Words of two') && seen.chosen.hidden.includes('Sign of two') && !seen.chosen.hidden.includes('Sign of one'), 'Only the chosen card shows its words: ' + seen.chosen.hidden);
    assert.deepEqual(seen.fades.hidden, ['Over the card'], 'A small fade under the pointer, or a page saved half scrolled, hides nothing.');
    assert.ok(seen.fades.report.some(line => line.includes('Over the card') && line.includes('View it') && line.includes('021 555') && !line.includes('Dims')), 'What waits for the pointer is in the list: ' + seen.fades.report);
    assert.ok(!/009634|0, 150, 52|aa1234/i.test(seen.lined.css) && /123456/.test(seen.lined.css), 'A line is no ground: ' + seen.lined.css.match(/background[^;}]*/g));
    assert.ok(/linear-gradient\(\d+deg,#416345,#294637\)/.test(seen.round.css) && /background-color:#203040/.test(seen.round.css) && /background-color:#702010/.test(seen.round.css), 'Round and double grounds: ' + seen.round.css.match(/background[^;}]*/g));
    assert.ok(['fefefe', '16273[78]', '334455', '0b1021', '0b1022', 'c00000', '203040'].every(color => new RegExp('#' + color).test(seen.grounds.css)) && !/c026d3|fde047/.test(seen.grounds.css) && /200deg,#36a452,#1d7034/.test(seen.grounds.css), 'The topmost ground: ' + seen.grounds.css.match(/(background|color)[^;}]*/g));
    assert.ok(!seen.wait.made.includes('Please wait'), 'A loading screen with a heading.');
    assert.ok(seen.shell.made.includes('Inside a shell'), 'A shell around the page is no curtain.');
    assert.ok(seen.done.made.includes('All there') && seen.done.made.includes('Harbour road'), 'Done waiting, and waiting: ' + seen.done.made);
    assert.ok(seen.logo.without.every(([a, b]) => a + b === 0), 'A logo that became the drawing of its link is there: ' + seen.logo.without);
    assert.match(seen.apart.css, /grid-template-rows:60px [^;]*6\d\dpx/, 'One at the top, one at the bottom: ' + seen.apart.css.match(/grid-template-rows:[^;]*/g));
    assert.equal(seen.units.left, '-9px');
    assert.deepEqual(seen.icons.unread.map(own => own.far), [false], 'Icons of another site are not most of the look.');
    assert.deepEqual(seen.menu.report.filter(line => line.includes('Book')).filter(line => !line.startsWith('repeat')), [], 'The same address written in another way.');
    assert.deepEqual(seen.phone.sight, [false], 'What only a phone shows is not in the picture of the computer.');
    assert.ok(seen.digits.took < 4000, 'A long number: ' + seen.digits.took);
    assert.ok(seen.sold.report.some(line => line.includes('Sold out')), 'A mark under the pointer is in the list: ' + seen.sold.report);
    assert.ok(seen.fading.report.length >= 0 && seen.escape.css, 'Neither stops the import.');
    console.log('File look: read from the page itself, drawn as visitors see it, and said when it can’t be.');
} finally {
    await browser.close();
}
