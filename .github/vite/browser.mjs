// The editor in a real browser on a site whose CSS is Tailwind served by
// Vite's dev server (.github/vite-check.sh starts both and runs this).
//
//   BASE_URL=http://127.0.0.1:8091 node .github/vite/browser.mjs
import { chromium } from 'playwright-core';

const base = process.env.BASE_URL ?? 'http://127.0.0.1:8091';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'chrome' });
const page = await browser.newPage({ viewport: { width: 1440, height: 860 } });
page.on('pageerror', (error) => console.log(`page error: ${error.message}`));

const step = async (name, action) => {
    try {
        await action();
        console.log(`ok   ${name}`);
    } catch (error) {
        console.log(`FAIL ${name}\n     ${String(error.message).split('\n')[0]}\n     at ${page.url()}`);
        await browser.close();
        process.exit(1);
    }
};

const frame = page.frameLocator('iframe.sve-frame');
const idle = () => page.waitForFunction(() => document.querySelector('.sve-shell')?.getAttribute('aria-busy') !== 'true');

/**
 * The header's code, as the code editor beside the page holds it, changed and saved: how a class is given on the screen.
 * The site's name is found by the start of its class list: the checks before this one may have left classes of their own on it.
 */
const saveHeader = async (change) => {
    await frame.locator('.site-header .site-name').first().click();
    await page.waitForFunction(() => document.querySelector('.sve-tab--open .sve-tab__name')?.firstChild?.textContent === 'layout');
    // The header's own code: until it has been read, the code beside the page still shows the template before.
    const code = page.locator('section[aria-label="Code of layout.blade.php"] .sve-code__editor');
    await code.locator('.cm-editor').waitFor();
    await page.waitForFunction((from) => document.querySelector('section[aria-label="Code of layout.blade.php"] .sve-code__editor')?.sveCodeEditor?.text().includes(from) === true, change[0]);
    await code.evaluate((holder, [from, to]) => {
        const text = holder.sveCodeEditor.text();
        if (!text.includes(from)) {
            throw new Error(`The header has no ${from}`);
        }
        holder.sveCodeEditor.setText(text.replace(from, to));
    }, change);
    await page.locator('section[aria-label^="Code of"] .sve-code__bar').getByRole('button', { name: 'Save', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('section[aria-label^="Code of"] .sve-code__bar .sve-tag') === null);
};
const none = (colour) => colour === 'rgba(0, 0, 0, 0)' || colour === 'transparent';
/** The background of an element of the page in the frame, asked until it is a colour. */
const coloured = async (selector) => {
    let last = '';
    for (let attempt = 0; attempt < 60; attempt++) {
        last = await frame
            .locator(selector)
            .first()
            .evaluate((element) => getComputedStyle(element).backgroundColor)
            .catch((error) => `no answer: ${String(error.message).split('\n')[0]}`);
        if (/^(rgb|oklch|oklab|lab|lch|color)/.test(last) && !none(last)) {
            return last;
        }
        await page.waitForTimeout(500);
    }
    throw new Error(`The background of ${selector} is ${last}`);
};

await step('sign in', async () => {
    await page.goto(`${base}/admin/login`);
    await page.fill('#email', 'admin@example.com');
    await page.fill('#password', 'Sunrice-Demo-2026!');
    await Promise.all([page.waitForURL((url) => !url.pathname.endsWith('/login')), page.click('button[type=submit]')]);
});

await step('show a page whose CSS comes from the dev server, marked for the editor', async () => {
    await page.goto(`${base}/admin/visual-editor?url=/about`);
    await page.waitForSelector('.sve-template', { state: 'attached' });
    await frame.locator('script[src*="@vite/client"]').first().waitFor({ state: 'attached' });
    await frame.locator('[data-sve]').first().waitFor({ state: 'attached' });
    // The preview can be marked before the editor has opened the page’s own template.
    await page.locator('.sve-code__editor .cm-editor').first().waitFor();
});

await step('add a Tailwind class no rule was written for yet, and see its colour on the page', async () => {
    await saveHeader(['class="site-name', 'class="site-name bg-sky-400']);
    await frame.locator('.site-header .bg-sky-400').first().waitFor();
    console.log(`     it is ${await coloured('.site-header .bg-sky-400')}`);
});

await step('keep the editor in step with the page while Vite reloads it: the template stays open, the page stays marked', async () => {
    await idle();
    // Vite reloads a page whose Blade file changed, on top of the editor drawing it again.
    await page.waitForTimeout(2500);
    await idle();
    await frame.locator('.site-header .bg-sky-400[data-sve]').first().waitFor({ state: 'attached' });
    await page.waitForFunction(() => document.querySelector('.sve-tab--open .sve-tab__name')?.firstChild?.textContent === 'layout');
    await frame.locator('.site-header .site-name').first().click();
    await page.locator('.sve-layer[aria-selected="true"]').waitFor();
    await page.locator('.sve-outline--selected').first().waitFor();
});

await step('take the class off, and it goes from the page', async () => {
    await saveHeader(['class="site-name bg-sky-400', 'class="site-name']);
    await idle();
    for (let attempt = 0; attempt < 40 && (await frame.locator('.site-header .bg-sky-400').count()) > 0; attempt++) {
        await page.waitForTimeout(250);
    }
    if ((await frame.locator('.site-header .bg-sky-400').count()) > 0) {
        throw new Error('The class is still on the page.');
    }
});

await browser.close();
