// The menu of an imported header opens, fits a phone upright and sideways, and closes again. It has no
// script, so only a browser with the real stylesheet can say so.
//
//   npm run test:bridge
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
// As the page's own template writes it.
const links = ['Home', 'About us', 'Services', 'Projects', 'Articles', 'Careers', 'Contact'];
const markup = read('resources/views/layout/fragment.blade.php').split('\n').filter(line => line.includes('popovertarget') || line.startsWith('<nav popover')).join('\n')
    .replace(/\{\{ \$node\['id'\] \}\}/g, 'one')
    .replace(/@isset.*?@endisset/g, '')
    .replace(/@foreach.*@endforeach/, () => links.map((name, n) => '<a href="#p' + n + '">' + name + '</a>').join(''));
assert.ok(markup.includes('popovertarget="sv-menu-one"') && !/\{\{|@/.test(markup), 'The template still has the menu: ' + markup);
const html = '<!doctype html><style>' + read('resources/css/edition-3.css') + '.sv-e-one{position:absolute;right:16px;top:16px;width:44px;height:44px}</style>'
    + '<div class="sve-layout sve-inline-page"><div class="sve-sheet"><div class="sv-edition-3"><header style="height:76px">' + markup + '</header>'
    + links.map((name, n) => '<section id="p' + n + '" style="height:700px">' + name + '</section>').join('') + '</div></div></div>';

const channel = process.env.BROWSER_CHANNEL ?? 'chrome';
const browser = await chromium.launch(channel === 'bundled' ? {} : { channel });
try {
    for (const [width, height] of [[390, 844], [844, 390]]) {
        const at = ' at ' + width + '×' + height;
        const page = await browser.newPage({ viewport: { width, height } });
        await page.setContent(html);
        const button = page.locator('.sv-menu-button > button');
        const menu = () => page.evaluate(() => {
            const nav = document.querySelector('.sv-menu-button > nav');
            if (!nav.checkVisibility({ opacityProperty: true })) return null;
            const { x, right, bottom } = nav.getBoundingClientRect();
            return { x, right, bottom, fits: nav.scrollHeight <= nav.clientHeight + 1, low: Math.min(...Array.from(nav.querySelectorAll('a'), link => link.getBoundingClientRect().height)) };
        });
        assert.equal(await menu(), null, 'Shut at first' + at);
        await button.click();
        const open = await menu();
        assert.ok(open, 'It opens' + at);
        assert.ok(open.x >= 0 && open.right <= width && open.bottom <= height && open.fits && open.low >= 40, 'Every link can be seen and pressed' + at + JSON.stringify(open));
        await page.keyboard.press('Escape');
        assert.equal(await menu(), null, 'Escape closes it' + at);
        await button.press('Enter');
        assert.ok(await menu(), 'The keyboard opens it' + at);
        await page.locator('.sv-menu-button nav > button').click();
        assert.equal(await menu(), null, 'Its own button closes it' + at);
        await button.click();
        await page.getByRole('link', { name: 'Projects' }).click();
        await page.waitForTimeout(50);
        assert.equal(await menu(), null, 'It is gone once a place on the page is chosen' + at);
        assert.ok(await page.evaluate(() => scrollY) > 1000, 'And the page is at that place' + at);
        await page.mouse.click(20, 200);
        await page.evaluate(() => scrollTo(0, 0));
        await button.click();
        assert.ok(await menu(), 'It opens again' + at);
        // Without a press beside it first, the browser still counts it as open. One press shows it all the same.
        for (const press of [() => button.click(), () => button.press('Enter')]) {
            await page.getByRole('link', { name: 'Projects' }).click();
            await page.waitForTimeout(50);
            await page.evaluate(() => scrollTo(0, 0));
            await press();
            assert.ok(await menu(), 'It opens again with one press' + at);
        }
        await page.mouse.click(8, 300);
        assert.equal(await menu(), null, 'A press beside it closes it' + at);
        // A button that is not under the menu, as in a header with its button on the left.
        await page.addStyleTag({ content: '.sv-e-one{right:auto!important;left:0}' });
        await button.click();
        assert.ok(await menu(), 'It opens from the left' + at);
        await page.mouse.click(20, 30);
        await page.waitForTimeout(50);
        assert.equal(await menu(), null, 'A second press on its button closes it' + at);
        await page.close();
    }
    console.log('Header menu: opens, fits, and closes with Escape, its button and a chosen link.');
} finally {
    await browser.close();
}
