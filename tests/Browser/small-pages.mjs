// Small invented pages, each with one thing that used to go wrong when it was imported. For every
// text it compares where it stands and how it looks in the file and on the new page.
//
//   npm run test:bridge
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const base = '*{box-sizing:border-box;margin:0}body{font:16px/1.5 Arial,sans-serif;color:#223344}img,svg{display:block}ul{list-style:none;padding:0}';
const pages = {
    // A drawing beside one that is hidden, like a menu sign and a cross: only the one that shows comes along.
    drawings: {
        css: '.off{display:none}section{padding:60px;background:#ffeedd;color:#660022}h1{font-size:60px}.row{display:grid;grid-template-columns:1fr 1fr 1fr;gap:20px}.row div{background:#660022;color:#ffffff;padding:40px}',
        body: '<section><h1>Prices</h1><div class="row"><div><p>First</p></div><div><p>Second</p></div><div><p>Third</p></div></div><div><svg class="turn on" viewBox="0 0 40 40" width="40"><path d="M4 10h32v4H4zM4 26h32v4H4z"/></svg><svg class="turn off" viewBox="0 0 40 40" width="40"><path d="M4 4h6l26 32h-6z"/></svg></div></section>',
        check({ same, now, drawings }) {
            assert.equal(drawings, 1, 'The hidden drawing stays hidden');
            same(['Prices', 'First', 'Second', 'Third']);
            assert.ok(now.Second.x > now.First.x, 'Cards beside each other');
        },
        widths: [1440],
    },
    // A wave along the foot of a section, pulled as wide as the window is.
    wave: {
        css: 'section{position:relative;height:400px;padding:60px;background:#ffeedd}.wave{position:absolute;left:0;bottom:0;width:100%;height:60px}',
        body: '<section><h1>Along the water</h1><svg class="wave" viewBox="0 0 1200 120" preserveAspectRatio="none"><path fill="#003366" d="M0 60C300 0 900 120 1200 60V120H0Z"/></svg></section><section><p>After it</p></section>',
        check({ same, emblems }) {
            same(['Along the water', 'After it']);
            assert.equal(emblems[0][0], '0 0 1200 120 none', 'Pulled as wide and as low as its place, on every screen');
        },
        widths: [1440],
    },
    // Words straight in a box of the file, without a paragraph around them.
    words: {
        css: 'section{padding:60px;background:#ffffff}.label{color:#aa3300;font-size:13px;font-weight:700;text-align:center;letter-spacing:2px}.big{font-size:44px;font-weight:700;color:#003366;margin-top:12px}.plate{height:200px;margin-top:20px;background:#003366;color:#ffffff;display:flex;align-items:center;justify-content:center;font-size:22px}.lines{margin-top:20px;font-size:18px;color:#445566}.after{margin-top:20px}aside{color:#662200;font-size:15px;margin-top:20px}.eyebrow{display:flex;justify-content:center;margin-top:20px;font-size:14px}',
        body: '<section><div class="label">ABOUT US</div><div class="big">Built to last</div><div class="plate">In the middle</div><div class="lines">First street 1<br>Second town</div><aside>Beside it</aside><p class="eyebrow">In a row</p><p class="after">After all of it</p></section>',
        check({ same }) {
            same(['ABOUT US', 'Built to last', 'In the middle', 'First street 1', 'Second town', 'Beside it', 'In a row', 'After all of it']);
        },
    },
    // A bold opening, or a link, in a sentence that goes on to another line.
    opening: {
        css: 'section{padding:60px;background:#ffffff}ul{width:300px}li{margin-top:16px}.note{width:300px;margin-top:30px}.note a{color:#aa3300}.price{margin-top:30px}.price b{font-size:40px}.row{display:flex;gap:12px;width:300px;margin-top:20px}',
        body: '<section><h1>Why us</h1><div class="row"><svg viewBox="0 0 20 20" width="20" height="20"><path d="M2 2h16v16H2z"/></svg><span><strong>Clear words</strong> about what it costs and when it is ready, from the start</span></div><ul><li><strong>Known people</strong> who have done this for many years, all over the country</li><li><svg viewBox="0 0 20 20" width="20" height="20"><path d="M2 2h16v16H2z"/></svg><b>Short ways</b> from the first question to the last answer, without waiting</li></ul><div class="note">Read more about it in <a href="https://example.com/terms">our terms</a> before you order anything from us</div><div class="price"><b>200</b> metres</div></section>',
        check({ now, at }) {
            const texts = Object.entries(now);
            for (const [name, a] of texts) for (const [other, b] of texts) if (name !== other) assert.ok(Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) < 3 || Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) < 5, at + '“' + name + '” lies on “' + other + '”');
            assert.ok(now['Known people who have done this for many years, all over the country'], at + 'one sentence');
            assert.ok(now['Short ways from the first question to the last answer, without waiting'], at + 'one sentence beside its drawing');
            assert.ok(now['Clear words about what it costs and when it is ready, from the start'], at + 'one sentence in a span of a row');
            assert.equal(now['200'].size, 40, at + 'a large number on one line keeps its look');
        },
    },
    // A number with two lines of words beside it.
    figures: {
        css: 'ul{display:flex;gap:60px;padding:60px}li{display:flex;align-items:center;gap:10px}b{font-size:40px;color:#006633}',
        body: '<section><ul><li><b>20+</b>Kinds of<br>product</li><li><b>640</b>Shops of<br>partners</li></ul></section>',
        check({ now, at }) {
            const words = Object.keys(now).find(text => text.startsWith('Kinds of'));
            assert.ok(now[words].x >= now['20+'].x + now['20+'].width && Math.abs(now[words].y - now['20+'].y) < 30, at + 'the words stand beside their number');
            assert.ok(!now.product || Math.abs(now.product.x - now['Kinds of'].x) < 3, at + 'and under each other');
        },
    },
    // A form in a frame of its own, with a heading for a legend.
    frame: {
        css: 'form{padding:40px}h2{font-size:30px}fieldset{border:0;padding:0}',
        body: '<section><h1>Us</h1></section><form><fieldset><legend><h2>Contact our office</h2></legend><p>We answer within one day</p><a href="/hours">Opening hours</a><label>Name <input></label><label><input type="checkbox"> I agree to the <a href="/privacy">privacy policy</a></label></fieldset></form>',
        check({ now, report, at }) {
            for (const text of ['Contact our office', 'We answer within one day', 'Opening hours']) assert.ok(now[text], at + '“' + text + '” is there');
            assert.ok(report.some(line => line.kind === 'link' && line.what === 'privacy policy → /privacy'), at + 'the link beside a field is listed');
        },
    },
    // Cards visitors can push sideways to are no cards out of sight.
    pushed: {
        css: '.wrap{overflow-x:auto;padding:20px}.cards{display:grid;grid-template-columns:repeat(4,220px);gap:20px}.cards div{padding:20px;background:#ffeedd}@media(min-width:1100px){.wrap{overflow:visible}}',
        body: '<section><h1>Cards</h1><div class="wrap"><div class="cards">' + [1, 2, 3, 4, 5, 6, 7, 8].map(n => '<div><h3>Card ' + n + '</h3><p>Words of ' + n + '</p></div>').join('') + '</div></div></section>',
        check({ now, at }) { for (let n = 1; n < 9; n++) assert.ok(now['Card ' + n], at + 'card ' + n + ' is there'); },
    },
    // The name of the site is never taken away for the button of the menu.
    name: {
        css: 'header{display:flex;justify-content:space-between;align-items:center;padding:16px}nav{display:flex;gap:20px}.logo{font-size:20px;font-weight:700}@media(max-width:767px){nav{display:none}.logo{width:220px}.book{width:130px}}',
        body: '<header><a class="book" href="/book">Book now here</a><nav><a href="/a">One</a><a href="/b">Two</a><a href="/c">Three</a></nav><a class="logo" href="/home">The Long Company of Us All</a></header><section><h1>Hello</h1></section>',
        check({ now, at, width, menu }) {
            assert.ok(now['The Long Company of Us All'], at + 'the name is there');
            if (width === 390) assert.equal(menu.length, 1);
        },
    },
    'name-alone': {
        css: 'header{display:block;padding:16px}nav{display:flex;gap:20px}.logo{display:block;font-size:24px;font-weight:700}@media(max-width:767px){nav{display:none}}',
        body: '<header><a class="logo" href="/home">The Long Company Name of Us</a><nav><a href="/a">One</a><a href="/b">Two</a><a href="/c">Three</a></nav></header><section><h1>Hello</h1></section>',
        check({ now, at, width, menu }) {
            assert.ok(now['The Long Company Name of Us'], at + 'the name is there');
            // There is no free place: the button stands at the end of the name, where it can be pressed.
            if (width === 390) assert.ok(menu[0].y >= 0 && menu[0].y + menu[0].height <= now.Hello.y, at + 'in the header');
        },
    },
    // A page whose middle a script writes: the file has nothing there, and the review says so.
    script: {
        css: 'section{padding:40px}.note{position:fixed;right:0;bottom:0}',
        body: '<header><h1>Jobs</h1></header><div id="app"></div><div id="note" class="note"></div><div id="year"></div><footer><p>The end</p></footer><script>const at = id => document.getElementById(id); at("app").innerHTML = "<section><h2>All jobs</h2></section>"; at("note").textContent = "Saved";</script>',
        check({ unread, now, at }) {
            assert.equal(unread?.length, 1, at + JSON.stringify(unread));
            assert.ok(unread[0].far && /writes one part that is empty in the file: “app”/.test(unread[0].why), unread[0].why);
            assert.ok(!now['All jobs'], 'The script never runs');
        },
        widths: [1440],
    },
    // Scripts that only watch or move an empty part, and a header in the window a script opens: nothing is missing.
    watched: {
        css: 'section{padding:40px}#back{height:60px;background:#334455}',
        body: '<div class="top">Company</div><div id="back"></div><section><h1>Hello</h1><p>All of it is here</p></section><div id="end"></div><div class="footer">The end</div><script>const end = document.getElementById("end"); new IntersectionObserver(() => {}).observe(end); const back = document.getElementById("back"); addEventListener("scroll", () => { back.style.top = "1px"; }); const news = document.createElement("div"); news.innerHTML = "<header>News</header><footer>Close</footer>";</script>',
        check({ unread }) { assert.equal(unread, undefined, JSON.stringify(unread)); },
        widths: [1440],
    },
    // The ways a script fills a part, and one of which it can’t be told: then it is a question, not a verdict.
    loaded: {
        css: 'section{padding:40px}',
        body: '<div id="top"></div><section><h1>Hello</h1><p>All of it is here</p></section><script>$("#top").load("top.html")</script>',
        check({ unread }) { assert.ok(unread?.some(one => one.far && /A script writes .*“top”/.test(one.why)), JSON.stringify(unread)); },
        widths: [1440],
    },
    vue: {
        css: 'section{padding:40px}',
        body: '<div id="app"></div><section><h1>Hello</h1><p>All of it is here</p></section><script>new Vue({ el: "#app", data: {} })</script>',
        check({ unread }) { assert.ok(unread?.some(one => one.far && /“app”/.test(one.why)), JSON.stringify(unread)); },
        widths: [1440],
    },
    parts: {
        css: 'section{padding:40px}',
        body: '<section><h1>Hello</h1><p>All of it is here</p></section><div id="list"></div><script>const els = { list: document.getElementById("list") }; els.list.innerHTML = "<p>One</p>";</script>',
        check({ unread }) { assert.ok(unread?.some(one => one.far && /“list”/.test(one.why)), JSON.stringify(unread)); },
        widths: [1440],
    },
    unsure: {
        css: 'section{padding:40px}',
        body: '<section><h1>Hello</h1><p>All of it is here</p></section><div id="shop"></div><script>start(document.getElementById("shop"));</script>',
        check({ unread }) { assert.ok(unread?.length === 1 && !unread[0].far && /A script may write one part/.test(unread[0].why), JSON.stringify(unread)); },
        widths: [1440],
    },
    reused: {
        css: 'section{padding:40px}',
        body: '<section><h1>Hello</h1><p>All of it is here</p></section><div id="end"></div><script>function buildObserver() { const e = document.getElementById("end"); new IntersectionObserver(() => {}).observe(e); } function tell(id) { const e = document.querySelector(id); e.textContent = "x"; } document.body.insertAdjacentHTML("beforeend", "<div class=modal><header>News</header></div>");</script>',
        check({ unread }) { assert.equal(unread, undefined, JSON.stringify(unread)); },
        widths: [1440],
    },
    headed: {
        css: 'section{padding:40px}',
        body: '<section><h1 class="section-header">Hello</h1><p>All of it is here</p></section><script>document.body.insertAdjacentHTML("afterbegin", "<header>Company</header>");</script>',
        check({ unread }) { assert.ok(unread?.some(one => one.far && /writes the header of this page/.test(one.why)), JSON.stringify(unread)); },
        widths: [1440],
    },
    shared: {
        css: 'section{padding:40px}',
        body: '<div id="top"></div><section><h1>Hello</h1><p>All of it is here</p></section><div id="foot"></div><script>function part(id, file) { fetch(file).then(async got => { document.getElementById(id).innerHTML = await got.text(); }); } part("top", "top.html"); part("foot", "foot.html");</script>',
        check({ unread }) { assert.ok(unread?.length === 1 && /“top”.*“foot”/.test(unread[0].why), JSON.stringify(unread)); },
        widths: [1440],
    },
    named: {
        css: 'section{padding:40px}',
        body: '<div id="top"></div><section><h1>Hello</h1><p>All of it is here</p></section><div id="foot"></div><script>["top", "foot"].forEach(async id => { document.getElementById(id).innerHTML = await (await fetch(id + ".html")).text(); });</script>',
        check({ unread }) { assert.ok(unread?.length === 1 && /“top”.*“foot”/.test(unread[0].why), JSON.stringify(unread)); },
        widths: [1440],
    },
    jobs: {
        css: 'section{padding:40px}',
        body: '<main><section><h1>Hello</h1><p>All of it is here</p></section><job-board></job-board></main><script>for (const name of ["job-board", "sun-icon", "cookie-note"]) customElements.define(name, class extends HTMLElement {}); customElements.define("job-board", Board); customElements.define("sun-icon", Icon); customElements.define("cookie-note", Note);</script>',
        check({ unread }) { assert.ok(unread?.length === 1 && unread[0].far && /“job-board”/.test(unread[0].why), JSON.stringify(unread)); },
        widths: [1440],
    },
    extra: {
        css: 'section{padding:40px}',
        body: '<main><section><h1>Hello</h1><p>All of it is here</p></section><p>Sun <sun-icon></sun-icon></p><p>There is enough to read on this page to be a page There is enough to read on this page to be a page There is enough to read on this page to be a page There is enough to read on this page to be a page There is enough to read on this page to be a page</p><ul><li><cookie-note></cookie-note></li></ul></main><cookie-note></cookie-note><script>for (const name of ["job-board", "sun-icon", "cookie-note"]) customElements.define(name, class extends HTMLElement {}); customElements.define("job-board", Board); customElements.define("sun-icon", Icon); customElements.define("cookie-note", Note);</script>',
        check({ unread }) { assert.ok(unread?.length === 1 && !unread[0].far && /2 parts/.test(unread[0].why), JSON.stringify(unread)); },
        widths: [1440],
    },
    asked: {
        css: 'section{padding:40px}',
        body: '<section><h1>Hello</h1><p>All of it is here</p></section><div id="end"></div><script>const end = document.getElementById("end"); if (end) end.classList.add("ready"); if (end.innerHTML === "" && !end.textContent.length) console.log(document.getElementById("end").innerHTML);</script>',
        check({ unread }) { assert.equal(unread, undefined, JSON.stringify(unread)); },
        widths: [1440],
    },
    // One that is looked at, and then handed to a function: a question.
    handed: {
        css: 'section{padding:40px}',
        body: '<section><h1>Hello</h1><p>All of it is here</p></section><div id="list"></div><script>const list = document.getElementById("list"); if (list.children.length === 0) showItems(list);</script>',
        check({ unread }) { assert.ok(unread?.length === 1 && !unread[0].far && /“list”/.test(unread[0].why), JSON.stringify(unread)); },
        widths: [1440],
    },
    chosen: {
        css: 'section{padding:40px}',
        body: '<div id="top"></div><section><h1>Hello</h1><p>All of it is here</p></section><div id="foot"></div><script>const part = async (place, file) => { document.querySelector(place).innerHTML = await (await fetch(file)).text(); }; part("#top", "top.html"); part("#foot", "foot.html");</script>',
        check({ unread }) { assert.ok(unread?.length === 1 && /“top”.*“foot”/.test(unread[0].why), JSON.stringify(unread)); },
        widths: [1440],
    },
    listed: {
        css: 'section{padding:40px}',
        body: '<div id="top"></div><section><h1>Hello</h1><p>All of it is here</p></section><div id="foot"></div><script>[{ id: "top", file: "top.html" }, { id: "foot", file: "foot.html" }].forEach(async one => { document.getElementById(one.id).innerHTML = await (await fetch(one.file)).text(); });</script>',
        check({ unread }) { assert.ok(unread?.length === 1 && /“top”.*“foot”/.test(unread[0].why), JSON.stringify(unread)); },
        widths: [1440],
    },
    bare: {
        css: 'section{padding:40px}',
        body: '<section><h1>Hello</h1><p>All of it is here</p></section><div id="end"></div><script>buildMenu()\nconst end = document.getElementById("end")\nnew IntersectionObserver(more).observe(end)\nrenderYear()\ndocument.getElementById("end").classList.add("ready")\ndocument.body.scrollIntoView({ block: "end" })\nstyle.append("#end{color:red}", "a[href=\'#end\']")</script>',
        check({ unread }) { assert.equal(unread, undefined, JSON.stringify(unread)); },
        widths: [1440],
    },
    short: {
        css: 'section{padding:40px}',
        body: '<section><h1>Hello</h1><p>All of it is here</p></section><div id="end"></div><script>var e;buildMenu(),e=document.getElementById("end"),io.observe(e);</script>',
        check({ unread }) { assert.equal(unread, undefined, JSON.stringify(unread)); },
        widths: [1440],
    },
    // Words in tags of before, or in no tag at all, are named. An odd name stops nothing.
    odd: {
        css: 'section{padding:40px}',
        body: '<section><h1>Prices</h1><center>Centered words</center><p>Only today</p><x-(>Odd</x-(></section>',
        check({ notes }) { for (const tag of ['center', 'x-(']) assert.ok(notes.some(note => note.includes('<' + tag + '>')), tag + JSON.stringify(notes)); },
        widths: [1440],
    },
    // One word of a title in red: a text has one look here, so the list names it.
    accent: {
        css: 'section{padding:40px}h1{font-size:48px}b{color:#cc0000}',
        body: '<section><h1>Fresh bread <b>daily</b></h1><p>From six</p></section>',
        check({ report }) { assert.deepEqual(report.filter(line => /colour, size or weight of their own/.test(line.todo)).map(line => line.what), ['Fresh bread daily']); },
        widths: [1440],
    },
    // The pins of a map, and what waits behind a button: named, but the page is there.
    pins: {
        css: 'section{padding:40px}.map{position:relative;height:300px;background:#dddddd}canvas{width:600px;height:300px}',
        body: '<section><h1>Where we are</h1><div class="map"><canvas id="map"></canvas><div id="pins"></div></div></section><section><h2>Shops</h2><p>All of them</p><div id="more" hidden></div></section><script>document.getElementById("pins").innerHTML = "<b>Here</b>"; document.getElementById("more").innerHTML = "<p>One more</p>";</script>',
        check({ unread }) { assert.deepEqual(unread?.map(one => one.far), [false]); assert.match(unread[0].why, /“Where we are”/); },
        widths: [1440],
    },
    // Parts that a script finds by their class, an attribute or their place, numbers it counts up, and what it puts beside something.
    'script-class': {
        css: 'section{padding:40px}',
        body: `<section><h1>Hello</h1><p>All of it is here</p></section><section><h2>Goods</h2><div class="grid goods"></div></section><script>const goods = ["Tea"]; document.querySelector(".goods").innerHTML = goods.map(one => "<h3>" + one + "</h3>").join("");</script>`,
        check({ unread }) { assert.ok(unread?.length === 1 && !unread[0].far && /writes one part that is empty in the file: in “Goods”/.test(unread[0].why), JSON.stringify(unread)); },
        widths: [1440],
    },
    'script-each-arrow': {
        css: 'section{padding:40px}',
        body: `<section><h1>Hello</h1><p>All of it is here</p></section><section><h2>Goods</h2><div class="goods"></div></section><script>document.querySelectorAll(".goods").forEach((el) => { el.innerHTML = "<b>Tea</b>"; });</script>`,
        check({ unread }) { assert.match(unread?.[0]?.why ?? '', /in “Goods”/); },
        widths: [1440],
    },
    'script-each-function': {
        css: 'section{padding:40px}',
        body: `<section><h1>Hello</h1><p>All of it is here</p></section><section><h2>Goods</h2><div class="goods"></div></section><script>document.querySelectorAll(".goods").forEach(function (el, n) { el.innerHTML = "<b>Tea</b>"; });</script>`,
        check({ unread }) { assert.match(unread?.[0]?.why ?? '', /in “Goods”/); },
        widths: [1440],
    },
    'script-text': {
        css: 'section{padding:40px}',
        body: `<section><h1>Hello</h1><p>All of it is here</p></section><section><h2>Goods</h2><div class="goods"></div><p>© <span class="year"></span> Company</p><p class="sent"></p></section><script>$(".goods").text("Tea"); $(".year").text(new Date().getFullYear()); $("h1").text(); $("form").on("submit", function () { $(".sent").text("Thanks!"); });</script>`,
        check({ unread }) { assert.ok(unread?.length === 1 && /writes one part that is empty in the file: in “Goods”/.test(unread[0].why), JSON.stringify(unread)); },
        widths: [1440],
    },
    // The answer of a form is no reason to say that the page can't be judged.
    'script-answer': {
        css: 'section{padding:40px}',
        body: `<section><h1>Hello</h1><p>All of it is here</p></section><section><h2>Write to us</h2><div id="msg"></div></section><script>$("form").on("submit", function () { $("#msg").text("Thanks"); }); $("h1").text( );</script>`,
        check({ unread }) { assert.ok(!unread?.some(one => one.far), JSON.stringify(unread)); },
        widths: [1440],
    },
    'script-held': {
        css: 'section{padding:40px}',
        body: `<section><h1>Hello</h1><p>All of it is here</p></section><section><h2>Goods</h2><ul class="goods"></ul></section><script>const list = document.querySelector(".goods"); list.innerHTML = ""; for (const one of goods) { const li = document.createElement("li"); li.textContent = one; list.appendChild(li); }</script>`,
        check({ unread }) { assert.ok(unread?.length === 1 && !unread[0].far && /in “Goods”/.test(unread[0].why), JSON.stringify(unread)); },
        widths: [1440],
    },
    'script-include': {
        css: 'section{padding:40px}',
        body: `<div data-include="top.html"></div><section><h1>Hello</h1><p>All of it is here</p></section><div data-include="foot.html"></div><script>document.querySelectorAll("[data-include]").forEach(async one => { one.innerHTML = await (await fetch(one.dataset.include)).text(); });</script>`,
        check({ unread }) { assert.ok(unread?.length === 1 && unread[0].far && /2 parts that are empty in the file: “top\.html” and “foot\.html”/.test(unread[0].why), JSON.stringify(unread)); },
        widths: [1440],
    },
    'script-pieced': {
        css: 'section{padding:40px}',
        body: `<section><h1>Hello</h1><p>All of it is here</p></section><section><h2>Goods</h2><div class="goods"></div></section><script>for (const [group, items] of Object.entries({ goods })) for (const item of items) document.querySelector("." + group).append(card(item));</script>`,
        check({ unread }) { assert.ok(unread?.length === 1 && !unread[0].far && /may write one part .*in “Goods”/.test(unread[0].why), JSON.stringify(unread)); },
        widths: [1440],
    },
    'script-beside': {
        css: 'section{padding:40px}',
        body: `<section><h1>Hello</h1><p>All of it is here</p></section><script>document.querySelector("section").insertAdjacentHTML("afterend", "<section><h2>Goods</h2></section>");</script>`,
        check({ unread }) { assert.ok(unread?.length === 1 && !unread[0].far && /may write something more in “Hello”/.test(unread[0].why), JSON.stringify(unread)); },
        widths: [1440],
    },
    'script-count': {
        css: 'section{padding:40px}',
        body: `<section><h1>Hello</h1><p>All of it is here</p></section><section><h2>Numbers</h2><p><b data-count="1200"></b> customers</p><p><b data-count="35">0</b> towns</p></section><script>document.querySelectorAll("[data-count]").forEach(one => { one.textContent = one.dataset.count; });</script>`,
        check({ unread }) { assert.ok(unread?.length === 1 && !unread[0].far && /writes 2 numbers or words in “Numbers”/.test(unread[0].why), JSON.stringify(unread)); },
        widths: [1440],
    },
    // The same ways, with nothing to miss: the year, a press, a mark that moves, a copy for a strip, a number that is in the file.
    'script-harmless': {
        css: 'section{padding:40px}',
        body: `<section><h1>Hello</h1><p>All of it is here</p></section><div class="bar"></div><div class="goods-dots"></div><div data-places="strip"></div><div class="steps"></div><div class="answer"></div><div class="goods"></div><section class="strip"><p>One</p></section><section><p><b data-count="1200">1,200</b> customers</p></section><p class="sent"></p><p class="none"></p><section><div class="fill" data-size="90"></div><i class="dot" data-place="1"></i></section><p>© <span class="year"></span> Company</p><script>document.querySelector(".year").textContent = new Date().getFullYear(); const year = new Date().getFullYear(); document.querySelectorAll(".year").forEach(one => { one.textContent = year; }); document.querySelectorAll("[data-places]").forEach(one => { const make = () => one.replaceChildren(...Array.from({ length: 3 }, (_, i) => { const x = document.createElement("button"); x.setAttribute("aria-label", "Place " + i); return x; })); make(); }); for (const at of [1, 2]) { const step = document.createElement("span"); step.className = "step"; document.querySelector(".steps").appendChild(step); } for (const at of [1, 2]) document.querySelector(".goods-dots").append(dot(at)); gsap.to(".bar", { width: "100%" }); document.querySelector(".bar").style.width = "0"; document.querySelector("a.send")?.addEventListener("click", () => { document.querySelector(".answer").innerHTML = "<p>Thank you</p>"; }); const goods = document.querySelector(".goods"); goods.innerHTML = ""; io.observe(goods); const strip = document.querySelector(".strip"); strip.append(strip.firstChild.cloneNode(true)); document.querySelectorAll("[data-count]").forEach(one => { one.textContent = one.dataset.count; }); function send(e) { e.preventDefault(); document.querySelector(".sent").textContent = "Thanks!"; } document.querySelector("form")?.addEventListener("submit", send); const sift = word => { document.querySelector(".none").textContent = "Nothing found"; }; document.querySelector(".find")?.addEventListener("input", e => { sift(e.target.value); }); document.querySelectorAll("[data-size]").forEach(one => { one.style.width = one.dataset.size + "%"; }); document.querySelector(".year").textContent = new Date().getFullYear(); document.body.insertAdjacentHTML("beforeend", "<div class=toast></div>");</script>`,
        check({ unread }) { assert.equal(unread, undefined); },
        widths: [1440],
    },
    // Class names as Tailwind writes them: with a sign, with a digit in front, and on the outer tag.
    'tailwind-names': {
        css: '@property --tw-x{syntax:"<length>";inherits:false;initial-value:0px}section{padding:40px}h1{font-size:2rem}@media (min-width:768px){.md\\:text-xl{font-size:20px}.md\\:w-1\\/2{width:50%}.\\32xl\\:text-\\[\\#aa0000\\]{color:#aa0000}}[class~="md:w-1/2"]{font-weight:700}',
        body: '<html class="md:text-xl"><section><h1 class="2xl:text-[#aa0000]">Hello</h1><p class="md:w-1/2">All of it is here, and it goes on for a while, so that this text has more than one line in half of the window, and only then.</p></section>',
        check({ same, now, width }) {
            same(['Hello']);
            if (width === 1440) { assert.equal(now.Hello.size, 40); assert.equal(now.Hello.color, 'rgb(170, 0, 0)'); assert.ok(Object.values(now)[1].width <= 720); assert.equal(Object.values(now)[1].weight, 700); }
        },
    },
    // A name with a sign in it counts once: most of the names here have a rule.
    'tailwind-few': {
        css: 'section{padding:40px}' + Array.from({ length: 10 }, (_, n) => '.md\\:p-' + n + '{padding-top:' + n + 'px}').join(''),
        body: '<section><h1>Hello</h1>' + Array.from({ length: 10 }, (_, n) => '<p class="md:p-' + n + (n < 6 ? ' own-' + n : '') + '">All of it is here, part ' + n + '</p>').join('') + '</section>',
        check({ unread }) { assert.ok(!unread?.length, JSON.stringify(unread)); },
        widths: [1440],
    },
    // Links to other files have no address on this site yet. The menu for a phone has them all the same, and the list names each.
    'menu-files': {
        css: '.top{display:flex;gap:30px;padding:20px 40px}.top nav,.top .links{display:flex;gap:30px}.open{display:none}section{padding:40px}@media (max-width:767px){.top nav,.top .links{display:none}}',
        body: '<header class="top"><a href="index.html">Company</a><nav><a href="about.html">About us</a><a href="services.html">Services</a><a href="contact.html">Contact</a></nav></header><section><h1>Hello</h1><p>All of it is here</p></section>',
        check({ menu, now, report, menuless, width, at }) {
            assert.equal(menu.length, width === 390 ? 1 : 0, at + 'a button for the menu');
            assert.equal(menuless, undefined);
            if (width === 1440) for (const text of ['About us', 'Services', 'Contact']) assert.ok(now[text], at + text);
            for (const text of ['About us', 'Services', 'Contact']) assert.ok(report.some(line => line.kind === 'link' && line.what.includes(text)), 'The list names “' + text + '”');
        },
    },
    // A row of links that is no header: the page has no menu for it, and the review says so.
    'menu-none': {
        css: '.top{display:flex;gap:30px;padding:20px 40px}.top nav,.top .links{display:flex;gap:30px}.open{display:none}section{padding:40px}@media (max-width:767px){.top nav,.top .links{display:none}}',
        body: '<div class="top"><b>Company</b><div class="links"><a href="about.html">About us</a><a href="/services">Services</a></div></div><section><h1>Hello</h1><p>All of it is here</p></section>',
        check({ menu, menuless, at }) {
            assert.equal(menu.length, 0, at);
            assert.deepEqual(menuless, ['About us', 'Services']);
        },
    },
    // A row above the header for a computer only. The page has its menu, so nothing is said.
    'menu-above': {
        css: '.above{display:flex;gap:20px}.top{display:flex;gap:30px;padding:20px 40px}.top nav{display:flex;gap:30px}@media (max-width:767px){.top nav{display:none}}@media (max-width:767px){.above{display:none}}',
        body: '<div class="above"><a href="/help">Support</a><a href="/jobs">Careers</a></div><header class="top"><a href="/">Company</a><nav><a href="/a">About us</a><a href="/s">Services</a><a href="/c">Contact</a></nav></header><section><h1>Hello</h1></section>',
        check({ menuless, menu, width }) { assert.equal(menuless, undefined); if (width === 390) assert.equal(menu.length, 1); },
    },
    // Words that stand in the frame as usual are not covered by its ground, and a cut photo stays cut.
    'between-words': {
        css: 'h1{font-size:40px;line-height:50px}.frame{position:relative;height:300px;margin-top:200px}.back{position:absolute;inset:0;background:#223344}.who{position:absolute;right:40px;bottom:0;width:400px;height:440px;z-index:1}.txt{position:relative;color:#ffffff;width:45%;padding:20px}.bar{position:absolute;inset:auto 20px 20px 50%;height:80px;z-index:2;background:#ffffff;padding:20px}.clip{position:absolute;inset:0;overflow:hidden}.clip img{position:absolute;top:-100px;width:100%;height:600px}section{padding:40px}',
        body: '<section><h1>Hello</h1><div class="frame"><div class="back"></div><img class="who" src="a.png" alt="Someone"><div class="txt"><h2>Left words</h2></div><div class="bar"><b>On it</b></div></div></section><section><p>After</p></section>',
        check({ same, colors, at }) {
            same(['Left words', 'After'], { move: 8 });
            assert.deepEqual(colors([[0.4, 500]]).now.map(near), colors([[0.4, 500]]).was.map(near), at + 'the ground is there');
            const lit = shot => Array.from({ length: 30 }, (_, n) => shot([[0.03 + n * 0.005, 320], [0.03 + n * 0.005, 330], [0.03 + n * 0.005, 340]])).flat().some(([r]) => r > 150);
            assert.ok(lit(spots => colors(spots).now), at + 'the words are seen on it');
        },
        widths: [1440],
    },
    // The shade that a frame draws over its photo stays on it.
    'between-shade': {
        css: 'h1{font-size:40px;line-height:50px}section{padding:40px}.frame{position:relative;height:300px;margin-top:200px}.frame:after{content:"";position:absolute;inset:0;background:rgba(0,0,0,.7)}.back{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover}.who{position:absolute;right:5%;bottom:0;width:35%;height:440px;z-index:1}.txt{position:absolute;left:5%;right:5%;bottom:20px;height:90px;z-index:2;color:#ffffff}',
        body: '<section><h1>Hello</h1><div class="frame"><img class="back" src="a.png" alt="Ground"><img class="who" src="a.png" alt="Someone"><div class="txt"><h2>Words on it</h2></div></div></section><section><p>After</p></section>',
        check({ colors, at }) { assert.deepEqual(colors([[0.4, 400]]).now.map(near), colors([[0.4, 400]]).was.map(near), at + 'the ground is dark'); },
        widths: [1440],
    },
    // A label that only a phone has keeps its place beside the photo.
    'between-phone': {
        css: 'h1{font-size:40px;line-height:50px}section{padding:40px}.frame{position:relative;height:300px;margin-top:200px}.back{position:absolute;left:0;top:0;width:50%;height:100%;background:#223344}.who{position:absolute;right:52%;bottom:0;width:30%;height:440px;z-index:1}.txt{position:absolute;left:10%;right:5%;bottom:20px;height:90px;z-index:2;background:#ffffff}.lab{position:absolute;display:none;top:20px;width:30%;height:50px;background:#aa0000;color:#ffffff}@media(max-width:767px){.lab{display:block;left:62%}}',
        body: '<section><h1>Hello</h1><div class="frame"><div class="back"></div><img class="who" src="a.png" alt="Someone"><div class="txt"><h2>Words on it</h2></div><div class="lab"><b>Label</b></div></div></section><section><p>After</p></section>',
        check({ was, now, at }) { assert.ok(Math.abs(was.Label.x - now.Label.x) <= 8, at + 'the label stands at ' + now.Label.x + ', and in the file at ' + was.Label.x); },
        widths: [390],
    },
    // A label on the card is seen on it, on a computer and a phone.
    'between-label': {
        css: 'h1{font-size:40px;line-height:50px}section{padding:40px}.frame{position:relative;height:300px;margin-top:200px}.back{position:absolute;left:0;bottom:0;width:46%;height:300px;background:#223344}.who{position:absolute;left:8%;bottom:0;width:34%;height:420px;object-fit:cover}.bar{position:absolute;left:10%;bottom:20px;width:80%;height:120px;background:#ffffff;padding:20px}.label{position:absolute;right:12%;bottom:40px;width:22%;height:60px;background:#aa0000;color:#ffffff}',
        body: '<section><h1>Hello</h1><div class="frame"><div class="back"></div><img class="who" src="a.png" alt="Someone"><div class="bar"><b>On it</b></div><div class="label"><b>New</b></div></div></section><section><p>After</p></section>',
        check({ colors, at }) { assert.deepEqual(colors([[0.8, 560]]).now.map(near), colors([[0.8, 560]]).was.map(near), at + 'the label is seen'); },
        widths: [1440, 390],
    },
    'between-cut': {
        css: 'h1{font-size:40px;line-height:50px}.frame{position:relative;height:300px;margin-top:200px}.back{position:absolute;inset:0;background:#223344}.who{position:absolute;right:40px;bottom:0;width:400px;height:440px;z-index:1}.txt{position:relative;color:#ffffff;width:45%;padding:20px}.bar{position:absolute;inset:auto 20px 20px 50%;height:80px;z-index:2;background:#ffffff;padding:20px}.clip{position:absolute;inset:0;overflow:hidden}.clip img{position:absolute;top:-100px;width:100%;height:600px}section{padding:40px}',
        body: '<section><h1>Hello</h1><div class="frame"><div class="clip"><img src="a.png" alt="Ground"></div><img class="who" src="a.png" alt="Someone"><div class="bar"><b>On it</b></div></div></section><section><p>After</p></section>',
        check({ colors, at }) { assert.deepEqual(colors([[0.3, 230], [0.3, 640]]).now.map(near), colors([[0.3, 230], [0.3, 640]]).was.map(near), at + 'nothing of it stands out of the frame'); },
        widths: [1440],
    },
    // Someone who stands out of a frame, before its photo and behind the words on it. The empty edge of the photo lies over the heading, as in the file.
    between: {
        css: 'section{position:relative;padding:40px 40px 60px}h1{font-size:40px;line-height:50px}.frame{position:relative;height:300px;margin-top:200px}.back{position:absolute;inset:0;background:#223344}.who{position:absolute;right:40px;bottom:0;width:400px;height:520px;z-index:1}.bar{position:absolute;inset:auto 20px 20px;height:80px;z-index:2;background:#ffffff;padding:20px}',
        body: '<section><div><h1>Hello</h1><div class="frame"><div class="back"></div><img class="who" src="a.png" alt="Someone"><div class="bar"><h2>With words on it</h2></div></div></div></section><section><p>After</p></section>',
        check({ same, colors, at }) {
            same(['Hello', 'With words on it', 'After']);
            const spots = [[1200 / 1440, 250], [1200 / 1440, 400], [600 / 1440, 400], [1200 / 1440, 545]];
            assert.deepEqual(colors(spots).now.map(near), colors(spots).was.map(near), at + 'the photo lies on the frame, and the words on the photo');
        },
        widths: [1440],
    },
    // Header and footer written by a script of the folder.
    written: {
        css: 'section{padding:40px}',
        head: '<script src="site.js"></script>',
        files: { 'site.js': 'document.body.insertAdjacentHTML("afterbegin", `<header class="top">Company</header>`);document.body.insertAdjacentHTML("beforeend", "<footer>The end</footer>")' },
        body: '<main><section><h1>About us</h1><p>Since 1959</p></section></main>',
        check({ unread }) { assert.match(unread?.[0]?.why ?? '', /^A script \(“site\.js”\) writes the header and footer of this page\./); },
        widths: [1440],
    },
    // The stylesheet of a kit on another site is missing, fonts and icons are not the look.
    kit: {
        css: 'section{padding:40px}',
        head: '<link rel="stylesheet" href="https://cdn.example.com/kit@5/dist/kit.min.css"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap">',
        body: '<section class="row"><h1 class="display">Rooms</h1><p class="lead">With a view</p></section>',
        check({ unread, notes }) {
            assert.deepEqual(unread.map(one => one.far), [true]);
            assert.match(unread[0].why, /“kit\.min\.css” of cdn\.example\.com/);
            assert.deepEqual(notes, ['Fonts of fonts.googleapis.com are not fetched. The page uses fonts of this site.']);
        },
        widths: [1440],
    },
    // Fonts asked for in the stylesheet, and a drawing written into it, are no reason to refuse a page.
    imports: {
        css: '@import url("https://fonts.googleapis.com/css2?family=Inter:wght@400;700&display=swap");section{padding:40px;background:#ffeedd url("data:image/svg+xml,<svg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 9 9\'><script>alert(1)</script><path d=\'M0 0h9v9z\'/></svg>") no-repeat}h1{color:#aa3300}',
        base: '',
        body: '<section><h1>Rooms</h1></section>',
        check({ same, notes, unread }) {
            same(['Rooms']);
            assert.deepEqual(notes, ['Fonts of fonts.googleapis.com are not fetched. The page uses fonts of this site.']);
            assert.equal(unread, undefined);
        },
        widths: [1440],
    },
    // A header that keeps a button on a phone, and one that has the first screen in it.
    menu: {
        css: 'header{display:flex;justify-content:space-between;align-items:center;padding:16px 24px;background:#ffffff}nav{display:flex;gap:24px}.logo{font-weight:700;font-size:20px;color:#223344}.order{background:#aa3300;color:#ffffff;padding:12px 20px}section{padding:60px 24px}@media(max-width:767px){nav{display:none}}',
        body: '<header><a class="logo" href="/home">Company</a><nav><a href="/one">One</a><a href="/two">Two</a><a href="/three">Three</a></nav><a class="order" href="/order">Order now</a></header><section><h1>Welcome</h1></section>',
        check({ same, menu, now, width, at }) {
            same(['Company', 'Order now', 'Welcome']);
            if (width !== 390) return;
            assert.equal(menu.length, 1, at + 'one button for the menu');
            clear(menu[0], now, at);
            assert.ok(menu[0].x > now.Company.x, at + 'right of the name');
        },
    },
    // The mark beside the name stays behind, and the links still end where they did.
    ends: {
        css: 'header{display:grid;grid-template-columns:1fr auto;padding:20px 50px}.name{display:flex;gap:12px;align-items:center}.name i{width:36px;height:20px;background:linear-gradient(90deg,#aa3300 30%,transparent 30%)}nav{display:flex;gap:24px}a{color:#223344}',
        body: '<header><div class="name"><i></i><b>Company</b></div><nav><a href="/one">One</a><a href="/two">Two</a><a href="/three">Three</a></nav></header><section><h1>Welcome</h1></section>',
        check({ same }) { same(['Company', 'One', 'Two', 'Three', 'Welcome'], { move: 20 }); },
        widths: [1440],
    },
    'menu-in-hero': {
        css: 'header{background:#112233;color:#ffffff;padding:20px 20px 200px}.bar{display:flex;justify-content:space-between}.bar a{color:#ffffff}nav{display:flex;gap:24px}h1{font-size:40px;margin-top:120px}@media(max-width:767px){nav{display:none}}',
        body: '<header><div class="bar"><a href="/home">Company</a><nav><a href="/one">One</a><a href="/two">Two</a><a href="/three">Three</a></nav></div><h1>A heading that fills all of the width of a small telephone</h1></header><section><p>After</p></section>',
        check({ menu, now, width, at }) {
            if (width !== 390) return;
            assert.equal(menu.length, 1, at + 'one button for the menu');
            clear(menu[0], now, at);
            assert.ok(menu[0].y < 60, at + 'in the line of the name');
        },
    },
    // A photo behind the words of the first screen, and figures that run out of it on a phone.
    layers: {
        css: '.hero{position:relative;display:flex;align-items:center;min-height:700px;overflow:hidden;background:#112233}.hero img{position:absolute;right:0;top:0;width:60%;height:700px;object-fit:cover}.words{position:relative;z-index:1;color:#ffffff;padding:0 0 0 60px;flex:0 0 640px}.words h1{font-size:60px}.figures{position:relative;z-index:1;color:#ffffff;padding-left:60px;flex:0 0 300px}@media(max-width:767px){.words{padding-left:20px;flex-basis:340px}.words h1{font-size:40px}}',
        body: '<div class="hero"><img src="a.png" alt="Work"><div class="words"><h1>Large works</h1><p>From start to end</p></div><div class="figures"><p>90 people</p></div></div><section><p>After</p></section>',
        check({ same, width }) {
            same(width === 390 ? ['Large works', 'From start to end', 'After'] : ['Large works', 'From start to end', '90 people', 'After']);
        },
    },
    // A photo that fades into the ground it stands on, cut off by its section, and a colour under its frame.
    faded: {
        css: '.hero{position:relative;overflow:hidden;height:500px;background:#ee4433;color:#ffffff}.hero h1{position:relative;z-index:2;font-size:60px;padding:160px 0 0 60px;width:760px}.photo{position:absolute;right:0;bottom:0;width:70%;mask-image:linear-gradient(to right,transparent 0,#000 30%)}.photo img{width:100%}.card{position:relative;width:400px;height:300px;margin:80px auto 80px 200px}.card:before{content:"";position:absolute;inset:40px -60px -40px 60px;background:#003366}.card img{position:relative;width:100%;height:100%;object-fit:cover}.wrap{display:flow-root}',
        body: '<section class="hero"><h1>Bright corn sticks</h1><div class="photo"><img src="a.png" alt="A child"></div></section><section class="wrap"><div class="card"><img src="a.png" alt="A card"></div><p>After</p></section>',
        check({ same, colors, at }) {
            same(['Bright corn sticks']);
            assert.deepEqual(colors([[0.31, 250], [0.99, 480]]).was.map(near), colors([[0.31, 250], [0.99, 480]]).now.map(near), at + 'the photo fades in from the left, to its corner');
            const spots = [[300 / 1440, 700], [630 / 1440, 850]];
            assert.deepEqual(colors(spots).now.map(near), colors(spots).was.map(near), at + 'the colour lies under the photo');
        },
        widths: [1440],
    },
    // Words that only come when the pointer is on their card, and light around a corner of a photo.
    pointer: {
        css: '.row{display:grid;grid-template-columns:1fr 1fr;gap:20px;padding:40px}.card{position:relative;height:300px;display:block;color:#ffffff;isolation:isolate}.card img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:-1}.card div{position:absolute;left:24px;bottom:24px}.card b{display:block;font-size:28px;line-height:34px}.card i{display:flex;align-items:center;height:0;opacity:0;font-style:normal}.card:hover i{height:20px;opacity:1}.hero{position:relative;height:500px;isolation:isolate;padding:180px 60px}.hero img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:-2}.hero:before{content:"";position:absolute;inset:0;z-index:-1;background:radial-gradient(50% 80% at 100% 30%,rgb(240 70 30/.5),transparent),radial-gradient(60% 90% at 0 50%,rgb(255 255 255/.95) 50%,transparent)}',
        body: '<section class="hero"><img src="a.png" alt="Field"><h1>Strong machines</h1></section><section class="row"><div class="card"><img src="a.png" alt="One"><div><b>Cloves</b><i>See more of it</i></div></div><div class="card"><img src="a.png" alt="Two"><div><b>Pepper</b><i>See more of this</i></div></div></section>',
        check({ same, now, colors, at }) {
            same(['Strong machines', 'Cloves', 'Pepper']);
            assert.ok(!now['See more of it'] && !now['See more of this'], at + 'words under the pointer stay away');
            const [left, right] = colors([[0.1, 100], [0.97, 150]]).now;
            assert.ok(left[0] > 230 && left[2] > 230, at + 'white behind the words: ' + left);
            assert.ok(right[0] > right[2], at + 'red in the corner: ' + right);
        },
        widths: [1440],
    },
    // What stood left of the words does not come along.
    beside: {
        css: '.grid{width:1100px;margin:0 auto;display:grid;grid-template-columns:1fr 1fr;gap:60px}canvas{width:100%;height:300px;background:#eeeeee}section{padding:80px 0}',
        body: '<section><div class="grid"><canvas width="500" height="300"></canvas><div><h2>Our way</h2><p>We talk first, and then we draw it.</p><p><a href="/more">Read on</a></p></div></div></section><section><p>After</p></section>',
        check({ now, at }) {
            for (const text of ['Our way', 'We talk first, and then we draw it.', 'Read on']) assert.ok(now[text].x >= 160 && now[text].x < 760, at + '“' + text + '” keeps away from the edge of the window: ' + now[text].x);
        },
        widths: [1440],
    },
    // A closing section that is a form: its words stay, its fields don't.
    form: {
        css: '.end{padding:80px 60px;background:#112233;color:#ffffff}h2{font-size:44px}button{margin-top:20px;background:#ff5522;color:#ffffff;border:0;padding:16px 28px;font:700 16px Arial}input{display:block;margin-top:20px;height:40px}.find{padding:20px}',
        body: '<section><h1>Parts</h1><form class="find"><input placeholder="Search"><button>Find</button></form></section><form class="end"><h2>Send the drawing</h2><p>An engineer looks at it today.</p><label>Your name <input name="n"></label><button>Upload it</button></form>',
        check({ same, now, report, counts, at }) {
            for (const text of ['Send the drawing', 'An engineer looks at it today.', 'Upload it']) assert.ok(now[text], at + '“' + text + '” is there');
            assert.equal(now['Send the drawing'].size, 44);
            assert.ok(!now.Find && !Object.keys(now).some(text => /Your name/.test(text)), at + 'fields and their names stay behind');
            assert.ok(report.some(line => line.kind === 'form' && line.what.includes('Your name')) && report.some(line => line.kind === 'form' && line.what.includes('Search')), at + 'the fields are listed');
            assert.ok(report.some(line => line.kind === 'button' && line.what === 'Upload it'), at + 'the button is listed');
            assert.deepEqual(counts.texts, [4, 4]);
        },
    },
};
/** Colours that a different way of drawing the same thing gives are the same. */
const near = color => color.map(part => Math.round(part / 40));
/** The button of the menu lies on nothing. */
const clear = (menu, now, at) => {
    for (const [text, own] of Object.entries(now)) assert.ok(Math.min(menu.x + menu.width, own.x + own.width) <= Math.max(menu.x, own.x) || Math.min(menu.y + menu.height, own.y + own.height) <= Math.max(menu.y, own.y), at + 'the menu button lies on “' + text + '”');
};

const { outputFiles } = await build({
    stdin: { contents: `export { localPage } from './localDocument'; export { compare } from './compare';`, resolveDir: new URL('../../resources/js/layout', import.meta.url).pathname, loader: 'ts' },
    // As strict as the modules of the admin are.
    bundle: true, write: false, format: 'iife', globalName: 'editor', banner: { js: '"use strict";' },
});
// The stylesheet of the page format itself, on the parts as the import sends them.
const edition = readFileSync(new URL('../../resources/css/edition-3.css', import.meta.url), 'utf8')
    .replaceAll('.sve-layout.sve-inline-page', 'body').replace(/ ?> \.sve-sheet|\.sve-sheet /g, ' ').replaceAll('.sv-edition-3', '[data-edition="3"]').replaceAll('.sv-element', ':is(body *)').replaceAll('.sv-shape', '[data-shape]').replaceAll('.sv-flow-rail', '[data-flow=rail]');
const channel = process.env.BROWSER_CHANNEL ?? 'chrome';
const browser = await chromium.launch(channel === 'bundled' ? {} : { channel });
try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.route('**/*', route => route.request().url() === 'https://editor.test/' ? route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }) : route.abort());
    await page.goto('https://editor.test/');
    await page.addScriptTag({ content: outputFiles[0].text.replace('var editor', 'window.editor') });
    for (const [name, { css, body, check, base: own = base, head = '', files = {}, widths = [1440, 390] }] of Object.entries(pages)) {
        if (process.argv[2] && process.argv[2] !== name) continue;
        const seen = await page.evaluate(async ([css, body, head, extra, edition, widths]) => {
            const sheet = Object.assign(document.createElement('canvas'), { width: 1200, height: 800 });
            const pen = sheet.getContext('2d');
            pen.fillStyle = '#88aacc';
            pen.fillRect(0, 0, 1200, 800);
            const picture = await new Promise(done => sheet.toBlob(done, 'image/png'));
            const html = '<!doctype html><html><head>' + head + '<style>' + css + '</style></head><body>' + body + '</body></html>';
            const files = [new File([html], 'index.html', { type: 'text/html' }), new File([picture], 'a.png', { type: 'image/png' }), ...Object.entries(extra).map(([name, text]) => new File([text], name))];
            for (const file of files) Object.defineProperty(file, 'webkitRelativePath', { value: 'site/' + file.name });
            const doc = await window.editor.localPage(files), screens = { phone: 767, tablet: 1023 };
            await doc.measure(screens);
            const made = doc.page({ values: doc.parts.map(part => part.value), design: { text: {}, images: {} }, fields: Object.fromEntries(doc.images.map((_, i) => [i, 'photo' + i])), widths: screens, adapt: true });
            const { html: out, files: sheets } = JSON.parse(made.body);
            const draw = async (text, width) => {
                const frame = document.createElement('iframe');
                frame.style.cssText = 'width:' + width + 'px;height:900px;border:0';
                document.body.append(frame);
                const view = frame.contentDocument;
                view.write(text.replace(/<script[^]*?<\/script>|<link[^>]*>/g, ''));
                for (const img of view.images) { img.src = sheet.toDataURL(); await img.decode(); }
                return frame;
            };
            // The site has the font of the file here, so that lines break where they did.
            const styles = 'body{margin:0}body *{font-family:Arial,sans-serif!important}' + edition + sheets[0].css.replace(/(grid-(?:row|column):\d+) (\d+)/g, '$1 / $2');
            const looks = frame => {
                const view = frame.contentDocument, found = {};
                for (const walk = view.createTreeWalker(view.body, 4); walk.nextNode();) {
                    const node = walk.currentNode, el = node.parentElement, text = node.data.replace(/\s+/g, ' ').trim();
                    if (!text || el.closest('style,script,svg') || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
                    const range = view.createRange();
                    range.selectNodeContents(node);
                    const box = range.getBoundingClientRect(), style = frame.contentWindow.getComputedStyle(el);
                    if (box.width < 2) continue;
                    el.scrollIntoView({ block: 'center' });
                    const line = range.getClientRects()[0], top = view.elementFromPoint(line.x + line.width / 2, line.y + line.height / 2);
                    frame.contentWindow.scrollTo(0, 0);
                    found[text] ??= { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height), color: style.color, size: Math.round(parseFloat(style.fontSize)), weight: Number(style.fontWeight), align: style.textAlign.replace('start', 'left'), under: !top || !(el.contains(top) || top.contains(el)), last: Math.round(range.getClientRects()[range.getClientRects().length - 1].x) };
                }
                return found;
            };
            const result = { report: made.report, counts: made.counts, notes: doc.notes, unread: made.plan?.unread, menuless: made.plan?.menuless, on: {} };
            for (const width of widths) {
                const [one, two] = [await draw(html, width), await draw('<!doctype html><style>' + styles + '</style>' + out.replace(/<link[^>]*>/, ''), width)];
                const view = two.contentDocument;
                result.on[width] = { was: looks(one), now: looks(two), long: [one, two].map(frame => frame.contentDocument.documentElement.scrollHeight), wide: view.documentElement.scrollWidth, drawings: view.querySelectorAll('[data-emblem]').length, emblems: Array.from(view.querySelectorAll('[data-emblem]'), el => JSON.parse(el.dataset.emblem)),
                    menu: Array.from(view.querySelectorAll('[data-menu]')).filter(el => el.offsetWidth).map(el => { const { x, y, width, height } = el.getBoundingClientRect(); return { x, y, width, height }; }) };
                result.on[width].html = [one, two].map(frame => frame.contentDocument.documentElement.outerHTML);
                one.remove(); two.remove();
            }
            return result;
        }, [own + css, body, head, files, edition, widths]);
        const shots = {};
        if (/colors/.test(String(check))) for (const width of widths) shots[width] = await Promise.all(seen.on[width].html.map(async html => {
            const look = await browser.newPage({ viewport: { width, height: 1200 } });
            await look.setContent(html);
            const png = await look.screenshot();
            if (process.env.SHOT) writeFileSync(process.env.SHOT + '-' + name + '-' + seen.on[width].html.indexOf(html) + '.png', png);
            const pixels = await look.evaluate(async data => {
                const img = new Image(); img.src = data; await img.decode();
                const canvas = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }), pen = canvas.getContext('2d');
                pen.drawImage(img, 0, 0);
                window.pixel = (x, y) => Array.from(pen.getImageData(Math.round(x * img.width), y, 1, 1).data.slice(0, 3));
                return Array.from({ length: 101 }, (_, x) => Array.from({ length: 120 }, (_, y) => window.pixel(Math.min(0.999, x / 100), y * 10)));
            }, 'data:image/png;base64,' + png.toString('base64'));
            await look.close();
            return (x, y) => pixels[Math.round(x * 100)][Math.round(y / 10)];
        }));
        for (const width of widths) delete seen.on[width].html;
        if (process.env.SHOW) console.log(name, JSON.stringify(seen, null, 1));
        for (const width of widths) {
            const own = seen.on[width], at = name + ' at ' + width + ': ';
            assert.ok(own.wide <= width, at + 'nothing beside the page');
            /** These words stand where they did, and look as they did. */
            const same = (texts, { move = 6 } = {}) => {
                for (const text of texts) {
                    const [a, z] = [own.was[text], own.now[text]];
                    assert.ok(a && z, at + '“' + text + '” is there');
                    assert.deepEqual([z.color, z.size, z.weight, z.under], [a.color, a.size, a.weight, a.under], at + 'the look of “' + text + '”');
                    assert.ok(Math.abs(a.x - z.x) <= move && Math.abs(a.y - z.y) <= move, at + '“' + text + '” stands at ' + [z.x, z.y] + ', and in the file at ' + [a.x, a.y]);
                }
            };
            /** The colours at these spots: a share of the width, and pixels from the top. */
            const colors = spots => ({ was: spots.map(([x, y]) => shots[width][0](x, y)), now: spots.map(([x, y]) => shots[width][1](x, y)) });
            check({ ...seen, ...own, width, at, same, colors });
        }
    }
    // What can't be read is named: the file, the line, and what to do.
    for (const [css, says] of Object.entries({
        '\n\n.a{width:calc(1px)}\n@media (width <= 600px){.a{color:red}}': /^“css\/site\.css”, line 4: there is a “<”.*max-width: 600px/,
        '/* one\ntwo */\n@import "more.css";': /^“css\/site\.css”, line 3: it loads another stylesheet with @import\. Put a link/,
        '.a{}\n.b:before{content:"\\41"}': /^“css\/site\.css”, line 2: there is a “\\”/,
        // A name with a sign in it is read. One that hides a letter, or a word of the stylesheet, is not.
        '.a{}\n.md\\:\\66 lex{display:flex}': /^“css\/site\.css”, line 2: there is a “\\”/,
        '.md\\:flex{display:flex}\n\\40 import "more.css";': /^“css\/site\.css”, line 2: there is a “\\”/,
        '.md\\:flex{background:u\\72l(https://example.com/a.png)}': /^“css\/site\.css”, line 1: there is a “\\”/,
        // Not read to its end, and a sign in a text that only looks like a name.
        '.a{}\n.md\\:gr\u00f6\u00dfe{color:red}': /^“css\/site\.css”, line 2: there is a “\\”/,
        '.a{}\n.b:before{content:"Fine.\\""}': /^“css\/site\.css”, line 2: there is a “\\”/,
        '.a{}\n/* open': /^“css\/site\.css”, line 2: a comment starts there/,
    })) {
        const said = await page.evaluate(async css => {
            const file = (name, text) => Object.defineProperty(new File([text], name), 'webkitRelativePath', { value: 'site/' + name });
            return window.editor.localPage([file('index.html', '<!doctype html><link rel="stylesheet" href="css/site.css"><h1>Hello</h1>'), file('css/site.css', css)]).then(() => '', error => error.message);
        }, css);
        assert.match(said, says);
        assert.match(said, /Then choose the folder again\.$/);
    }
    if (!process.argv[2]) {
        const said = await page.evaluate(async () => {
            const file = (name, text) => Object.defineProperty(new File([text], name), 'webkitRelativePath', { value: 'site/' + name });
            const open = html => window.editor.localPage([file('index.html', html)]).then(doc => doc.apart.join(' '), error => error.message);
            const began = performance.now(), slow = [];
            // Imports that never end, and many blank lines before many styles.
            for (const css of ['@import url(' + ' '.repeat(60000), '@import url(//x.example/) '.repeat(4000) + '{', '@import '.repeat(12000), ('@import'.repeat(550) + '""').repeat(50), '@import url(//x.example/'.repeat(8000)]) slow.push(await open('<style>' + css + '</style><h1>Hello</h1>'));
            await open('\n'.repeat(300000) + '<h1>Hello</h1>' + '<p style="color:red">Words</p>'.repeat(1000));
            // A script of one endless word.
            await open('<h1>Hello</h1><div id="a"></div><script>var a=document.getElementById("a");' + 'render'.repeat(80000) + '</script>');
            // Many looked up, and then nothing but blanks.
            await open('<h1>Hello</h1>' + Array.from({ length: 100 }, (_, n) => '<div id="s' + n + '"></div>').join('') + '<script>' + Array.from({ length: 100 }, (_, n) => 'v' + n + '=$("#s' + n + '");v' + n + '.style;').join('') + ' '.repeat(16000) + '</script>');
            // Long scripts that look up, write and hand on again and again, by class and by name.
            for (const code of ['document.querySelector(".a").append(b);', 'var x=document.querySelector(".a");x.forEach(y=>{y.style;run(x)});', 'x.append(y);{', 'var x=document.querySelector(".a");x.style.top=0;', 'function f(){x.append(y)}f();', '$("."+g).append(', 'q(".a").insertAdjacentHTML("afterend",z);({', '.a\\:', '.\\111111', '."\\"', './*'])
                await open('<h1 class="a">Hello</h1><div class="a"></div><p><b data-count="5"></b></p><style>' + (code[0] === '.' ? code.repeat(60000) + '\u00f6b{}' : '') + '</style><script>' + code.repeat(400000 / code.length) + '</script>').catch(() => {});
            const took = performance.now() - began;
            return {
                took, slow,
                windows: await open('<!doctype html>\r\n<h1>Hello</h1>\r\n<style>\r\n.a{}\r\np:before{content:"\\41"}\r\n</style>'),
                written: await open('<h1>Hello</h1>\n<p style="background:url(&quot;a.png&quot;) \\0">Words</p>'),
                // Only for paper; and one that is for the screen as soon as it is there.
                paper: await open('<link rel="stylesheet" media="print" href="https://cdn.example.com/print.css"><h1>Hello</h1>'),
                late: await open('<link rel="stylesheet" media="print" onload="this.media=\'all\'" href="https://cdn.example.com/print.css"><h1>Hello</h1>'),
                // These say so too when the page is not measured. A name with “icon” in it is no icon sheet.
                kit: await open('<style>@import "https://cdn.silicon.example/main.css";</style><h1>Hello</h1>'),
            };
        });
        assert.deepEqual([said.paper, /“print\.css”/.test(said.late)], ['', true]);
        assert.ok(said.took < 6000 && said.slow.every(text => /^“index\.html”, line 1: /.test(text)), JSON.stringify(said).slice(0, 600));
        assert.match(said.windows, /^“index\.html”, line 5: there is a “\\”/);
        assert.match(said.written, /^“index\.html”: there is a “\\”/);
        assert.match(said.kit, /^Your file takes its look from “main\.css” of cdn\.silicon\.example\./);
    }
    // A frame that is wider than the window, sent by hand, is cut off at its edge.
    if (!process.argv[2]) {
        const published = ['layout-inline', 'fragment', 'edition-3'].map(name => readFileSync(new URL('../../resources/css/' + name + '.css', import.meta.url), 'utf8')).join('');
        const wide = await page.evaluate(css => {
            const frame = document.createElement('iframe');
            frame.style.cssText = 'width:390px;height:900px;border:0';
            document.body.append(frame);
            frame.contentDocument.write('<!doctype html><style>' + css + '</style><div class="sve-layout sve-inline-page"><div class="sve-sheet"><div class="sv-element sv-edition-3" style="width:1920px;margin-left:200px"><p class="sv-element">Text</p></div></div></div>');
            return frame.contentDocument.documentElement.scrollWidth;
        }, published);
        assert.equal(wide, 390, 'A wide frame does not make the page scroll sideways');
    }
    console.log('Small pages: ' + Object.keys(pages).length + ' faults of before stay away.');
} finally {
    await browser.close();
}
