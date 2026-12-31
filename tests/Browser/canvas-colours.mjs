// The layout canvas in the panel's colours: its bars, panels and dialogs follow dark mode and the
// brand colour, what it draws on the page shows on any page, and the page itself never changes with them.
// Reads the built stylesheet beside a small copy of the panel's colours; needs Chrome and no site.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const css = readFileSync(new URL('../../dist/visual-editor.css', import.meta.url), 'utf8');
const panel = `
:root { --background: oklch(0.978 0 0); --foreground: oklch(0.24 0 0); --card: oklch(1 0 0); --popover: oklch(1 0 0); --popover-foreground: var(--foreground);
    --primary: oklch(0.29 0 0); --primary-foreground: oklch(0.985 0 0); --secondary: oklch(0.945 0 0); --secondary-foreground: oklch(0.36 0 0);
    --muted: oklch(0.956 0 0); --muted-foreground: oklch(0.51 0 0); --accent: oklch(0.94 0 0); --accent-foreground: oklch(0.36 0 0);
    --destructive: oklch(0.577 0.245 27.325); --border: oklch(0.919 0 0); --input: oklch(0.88 0 0); --ring: oklch(0.56 0 0); --radius: 0.5rem;
    --accent-tint: color-mix(in oklch, var(--primary) 7%, transparent); --sunrice-shadow-card: 0 2px 12px -5px #0001; --sunrice-shadow-pop: 0 6px 16px -8px #0003; }
.dark { --background: oklch(0.175 0 0); --foreground: oklch(0.94 0 0); --card: oklch(0.215 0 0); --popover: oklch(0.235 0 0); --popover-foreground: oklch(0.985 0 0);
    --primary: oklch(0.87 0 0); --primary-foreground: oklch(0.22 0 0); --secondary: oklch(0.274 0 0); --secondary-foreground: oklch(0.985 0 0);
    --muted: oklch(0.274 0 0); --muted-foreground: oklch(0.72 0 0); --accent: oklch(0.3 0 0); --accent-foreground: oklch(0.985 0 0);
    --destructive: oklch(0.66 0.19 25.723); --border: oklch(0.32 0 0); --input: oklch(0.38 0 0); --ring: oklch(0.73 0 0); }
*, ::before, ::after { box-sizing: border-box; margin: 0; padding: 0; border: 0 solid var(--border); }
button, input, select { font: inherit; color: inherit; background: transparent; }
[data-variant=default] { background: var(--primary); color: var(--primary-foreground); }
[data-slot=dialog-content] { background: var(--popover); color: var(--popover-foreground); }
body { background: var(--background); color: var(--foreground); }`;
const page = `<div class="sve-layout sve-inline-page"><div class="sve-sheet">
    <section class="preset-hero edition-2" data-node="1" data-selected="true"><h1 contenteditable="false">Grow by the sea</h1><p>Seeds</p></section>
    <section class="preset-cta" data-node="2"><h2 id="typed" contenteditable="plaintext-only">Visit</h2><span class="preset-action">Plan</span></section>
    <div class="sv-element" data-node="3"><a class="sv-element" data-link="true">A link</a><input class="sv-element" value="A field"></div></div></div>`;
const canvas = `<main class="sve-layout-admin sv-work"><header><h1>Home <small>EN</small></h1><button id="plain">Import</button><button class="sv-library-open">Sections</button>
        <div class="sv-devices"><button aria-pressed="true">Desktop</button><select><option>1024 px</option></select></div>
        <button class="sv-save"><span role="status">Draft saved</span></button><button id="main" data-variant="default">Request review</button></header>
    <div class="sve-live-notice"><strong>Older</strong></div><div class="sve-live-notice" data-state="original"><strong>Not shown</strong></div><div class="sv-message">Not saved</div>
    <div class="sv-body"><aside class="sv-layers"><h2>Layers</h2><button aria-pressed="true"><span>Hero</span></button></aside>
        <div class="sv-board"><div class="sv-context"><strong>Hero</strong><span>Move</span></div>
            <div class="sv-style"><div class="sv-style-main"><span class="sv-reach">All screens</span></div><p class="sv-overruled">Set by the page</p></div>
            <div class="sv-overlay"><div class="sv-selected"></div><button id="handle">⠿</button><div class="sv-guide"><span>After hero</span></div></div>
            <div class="sv-stage">${page}</div></div>
        <aside><h2>Hero</h2><p>Help</p><div class="sv-property"><div>Color<small>Not set</small></div></div><div class="sve-layout-picker"><button><span>Garden</span></button></div></aside></div>
    <div class="sve-layout-preview"><iframe srcdoc="<p>The site"></iframe></div><div class="sv-doc-frame"><iframe srcdoc="<p>Local"></iframe></div>
    <div role="dialog" data-slot="dialog-content" class="sv-library sv-import"><h2>Library</h2><div class="sv-look-verdict" data-level="far"><p>Far</p></div><div class="sv-sample">${page}</div></div>
    <div role="dialog" data-slot="dialog-content" class="sve-review-dialog"><h2>Send</h2><p>Name</p></div></main>`;

const browser = await chromium.launch(process.env.BROWSER_PATH ? { executablePath: process.env.BROWSER_PATH } : { channel: process.env.BROWSER_CHANNEL ?? 'chrome' });
try {
    const tab = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    await tab.setContent(`<style>${panel}</style><style>${css}</style><style id="brand"></style>${canvas}`);
    const look = (dark, brand = '') => tab.evaluate(([dark, brand]) => {
        document.documentElement.classList.toggle('dark', dark);
        document.querySelector('#brand').textContent = brand && `html:root { --primary: ${brand}; --primary-foreground: #fff; }`;
        const brush = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
        // As the screen shows it, over what is under it.
        const light = (...colours) => {
            brush.fillStyle = '#000'; brush.fillRect(0, 0, 1, 1);
            for (const colour of colours) { brush.fillStyle = colour; brush.fillRect(0, 0, 1, 1); }
            const [r, g, b] = [...brush.getImageData(0, 0, 1, 1).data].map(n => (n /= 255) <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4);
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const ratio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        const css = (selector, key) => getComputedStyle(document.querySelector(selector))[key];
        const own = [...document.querySelectorAll('.sve-layout-admin, .sve-layout-admin *')].filter(el => !el.closest('.sve-layout, iframe') && el.checkVisibility());
        const grounds = el => { const all = []; for (let up = el; up; up = up.parentElement) all.unshift(getComputedStyle(up).backgroundColor); return all; };
        const said = own.filter(el => [...el.childNodes].some(node => node.nodeType === 3 && node.data.trim())).map(el => {
            const ground = grounds(el), under = light(...ground);
            return { what: el.className + ' ' + el.textContent.trim().slice(0, 20), under, ratio: ratio(light(...ground, getComputedStyle(el).color), under), size: parseFloat(getComputedStyle(el).fontSize) };
        });
        // What is drawn: not the panel's colours by name, nor the colour of a border that has no width.
        const every = el => Object.fromEntries([...getComputedStyle(el)].filter(key => !/^(outline|caret|--)/.test(key) && !(/^border-.*-color$/.test(key) && getComputedStyle(el).getPropertyValue(key.replace('color', 'width')) === '0px')).map(key => [key, getComputedStyle(el).getPropertyValue(key)]));
        return {
            said,
            // The sheet's own edge and the lines of the canvas are around the page, not in it.
            page: [...document.querySelectorAll('.sve-layout *')].flatMap(el => [every(el), getComputedStyle(el, '::before').content]),
            schemes: [...document.querySelectorAll('.sve-layout, iframe')].map(el => getComputedStyle(el).colorScheme),
            papers: [...document.querySelectorAll('.sve-layout, iframe')].map(el => light(...grounds(el))),
            scheme: css('.sve-layout-admin', 'colorScheme'),
            main: [css('#main', 'backgroundColor'), css('#handle', 'backgroundColor'), css('.sv-guide', 'backgroundColor'), css('.sv-selected', 'boxShadow')],
            primary: css('html', '--primary'),
            mark: ['#fff', '#000'].map(page => ratio(light(css('#typed', 'outlineColor')), light(page))),
            typed: [css('#typed', 'backgroundColor'), css('#typed', 'caretColor') === css('#typed', 'color')],
        };
    }, [dark, brand]);

    const day = await look(false), night = await look(true);
    for (const [name, now] of [['light', day], ['dark', night]]) {
        assert.ok(now.said.length > 20);
        for (const text of now.said) {
            assert.ok(text.ratio >= 4.5, `${name}: “${text.what}” reads at ${text.ratio.toFixed(2)}:1`);
            assert.ok(text.size >= 12, `“${text.what}” is ${text.size}px`);
        }
    }
    // The primary button is the light one there.
    for (const text of night.said.filter(text => !/Request review|^ ⠿|After hero/.test(text.what))) assert.ok(text.under < 0.1, `Dark: “${text.what}” stands on a light ground`);
    assert.equal(night.scheme, 'dark', 'Lists and scrollbars are dark too.');
    assert.deepEqual(new Set([...day.schemes, ...night.schemes]), new Set(['light']));
    for (const paper of [...day.papers, ...night.papers]) assert.ok(paper > 0.99, 'A page without a background of its own stands on white, as in a browser.');
    assert.deepEqual(night.page, day.page, 'The page is the same, whatever the panel looks like.');
    assert.deepEqual(day.typed, ['rgba(0, 0, 0, 0)', true], 'Typing keeps the page’s own colours.');

    for (const brand of ['#b4235a', '#0f766e', '#1d4ed8', '#facc15', '#7f1d1d', '#111111', '#f5f5f5']) for (const dark of [false, true]) {
        const now = await look(dark, brand);
        const wanted = await tab.evaluate(brand => { const el = document.body.appendChild(document.createElement('i')); el.style.color = brand; const read = getComputedStyle(el).color; el.remove(); return read; }, brand);
        for (const used of now.main) assert.ok(used.includes(wanted), `${brand}: ${used}`);
        assert.ok(now.main[3].includes('rgb(255, 255, 255)'), 'The frame of what is selected has a second colour.');
        const [white, black] = now.mark;
        assert.ok(white >= 3 && black >= 3, `${brand}: a line shows at ${white.toFixed(2)}:1 on white and ${black.toFixed(2)}:1 on black`);
        assert.deepEqual(now.page, day.page);
    }
    console.log('ok   the canvas follows the panel’s colours, and the page does not');
} finally {
    await browser.close();
}
