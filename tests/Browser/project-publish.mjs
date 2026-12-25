import assert from 'node:assert/strict';
import { mkdir, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const site = process.env.BASE_URL;
const dir = process.env.EVIDENCE_DIR;
const password = process.env.SVE_LAB_PASSWORD;
if (!site || !dir || !password || !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(site))
    throw Error('Use a disposable loopback lab and test accounts.');
const layout = site + '/admin/visual-editor/layout';
await mkdir(dir, { recursive: true });
const folder = await mkdtemp(dir + '/trial-');
const full = process.env.FULL_PAGE === '1';
const adapt = full && process.env.ADAPT_PAGE === '1';
if (adapt) {
    await writeFile(folder + '/brand.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.5"><defs><linearGradient id="ink"><stop offset="0" stop-color="#057"/><stop offset="100%" stop-color="#fa0"/></linearGradient></defs><g transform="translate(1,1)"><g fill="url(#ink)"><circle cx="9" cy="9" r="8" stroke="none"/></g><path d="M0 0L18 5L3 9Z"/></g></svg>');
}
if (full) {
    await writeFile(
        folder + '/cover.png',
        Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
            'base64',
        ),
    );
    await writeFile(
        folder + '/main.css',
        (adapt ? 'body{font-family:Coastal,sans-serif}.steps{overflow-x:auto}.topbar{position:absolute;background:#15324a}.hero{height:clamp(600px,56vw,860px)}' : '') +
            'header,footer{padding:18px;background-color:#163d34;font-family:system-ui;color:#ffffff}a{color:#ffffff}main{display:flex;flex-direction:column;padding:32px;background-color:#eef5ef;color:#163d34;text-align:center;font-family:system-ui}h1{font-size:48px;margin:0}@media (max-width:767px){h1{font-size:28px}}img{width:85%;max-width:640px;align-self:center}',
    );
}
const title = full ? 'Coastal seedlings' : 'Coastal seedlings ' + Date.now();
await writeFile(
    folder + '/index.html',
    adapt
        ? '<link rel="stylesheet" href="main.css"><header class="topbar"><a href="/about"><img src="brand.svg" alt="About"></a><nav><a href="#news">News</a></nav></header><main><section class="hero" id="news"><img src="cover.png" alt="Greenhouse"><h1>Coastal <strong>seedlings</strong></h1><p>Fresh herbs</p><p>Sun<strong>rice</strong> $<b>99</b>.99<br>per box</p><svg></svg><button>Drop this</button></section><section><ul class="steps"><li><article><h3>Plan</h3><p>Budget<strong><small>Rp</small>30<small>juta</small></strong></p></article></li><li><article><h3>Build</h3><p><strong>$99<small>.99</small></strong></p></article></li><li><article><h3>Check</h3></article></li></ul></section></main><footer><a href="/"><svg viewBox="0 0 24 24" fill="#abc" stroke="#fff" stroke-width="2"><path d="M1 1L6 6Z" stroke="none"/></svg>Studio</a><p>Visit the coast</p></footer>'
        : full
          ? '<link rel="stylesheet" href="main.css"><header><a href="/about">About</a></header><main><h1>' +
            title +
            '</h1><p>Fresh herbs</p><img src="cover.png" alt="Greenhouse"></main><footer><p>Visit the coast</p></footer><script>window.privateScript=true</script>'
          : '<h1>' + title + '</h1><p>Not selected for publication</p><script>window.privateScript=true</script>',
);
const browser = await chromium.launch({ channel: 'chrome' });
const visitor = await browser.newPage();
const button = (page, name) => page.getByRole('button', { name, exact: true });
const click = (page, name) => button(page, name).click();
const shot = (page, name) => page.screenshot({ path: dir + '/' + name + '.png' });
let current;
async function login(role) {
    const page = (current = await browser.newPage({ viewport: { width: 1500, height: 960 } }));
    page.setDefaultTimeout(50000);
    await page.route('**/*', (r) =>
        r
            .request()
            .url()
            .startsWith(site + '/')
            ? r.continue()
            : r.abort(),
    );
    page.on('response', (r) => {
        if (r.status() >= 400) console.log(new URL(r.url()).pathname, r.status());
    });
    await page.goto(site + '/admin/login');
    await page.locator('#email').fill(role + '@example.com');
    await page.locator('#password').fill(password);
    await Promise.all([
        page.waitForURL((url) => !url.pathname.endsWith('/login')),
        page.locator('button[type=submit]').click(),
    ]);
    await page.goto(layout);
    console.log(role);
    return page;
}
async function publicPage() {
    const response = await visitor.request.get(site + '/');
    assert.equal(response.status(), 200);
    return response.text();
}
try {
    const initial = await publicPage();
    assert.ok(initial.includes('Seeds for coastal gardens.'));
    const designer = await login('designer');
    if (full) await designer.goto(layout + '?copy=' + crypto.randomUUID());
    await click(designer, 'Import HTML');
    await click(designer, 'Open local website');
    await designer.locator('.sv-document input[webkitdirectory]').setInputFiles(folder);
    if (full) {
        await click(designer, 'Save to CMS');
        await designer.getByText('Private draft saved in Sunrice.').waitFor();
        await click(designer, 'Store project files');
        await click(designer, 'Store private copy');
        await designer.getByText('Project files saved. Open them again with Open a saved website.').waitFor();
        await designer.reload();
        await click(designer, 'Import HTML');
        await click(designer, 'Open a saved website');
        await click(designer, 'Open');
        await designer.getByText('Private draft loaded.').waitFor();
        console.log('Reopened from CMS');
    }
    await click(designer, 'Use in Sunrice');
    if (full) {
        await click(designer, 'Import the whole page');
        await designer.getByLabel('Photo for Greenhouse').selectOption('cover');
        await shot(designer, 'mapping');
        if (!adapt) {
            await designer.getByText('More options').click();
            await designer.getByLabel('Keep the file’s own CSS').check();
        }
        await click(designer, 'Review');
        await button(designer, 'Create private draft').waitFor();
        if (adapt) {
            assert.ok(await button(designer, 'Create private draft').isDisabled());
            await designer.getByLabel(/I have read/).check();
        }
    } else {
        await designer.getByRole('button', { name: /^Prepare (for publishing|text only)$/ }).click();
        await click(designer, 'Review selected text (1)');
    }
    let revision;
    if (full) {
        await Promise.all([designer.waitForURL(/copy=f5ed/), click(designer, 'Create private draft')]);
        await button(designer, 'Request review').waitFor();
        revision = await designer.evaluate(() => JSON.parse(document.querySelector('script[data-page]')?.textContent || document.querySelector('[data-page]').dataset.page).props.head.id);
    } else {
        const response = designer.waitForResponse(
            (r) => r.url() === layout + '/import' && r.request().headers()['x-confirm-import'] !== undefined,
        );
        await click(designer, 'Create private copy');
        ({ revision } = await (await response).json());
    }
    assert.ok(revision);
    await click(designer, full ? 'Request review' : 'Submit text layout for review');
    if (full) await click(designer, 'Send for review');
    await designer.getByText(/Sent to the reviewer|Waiting for|In review/).first().waitFor();
    await shot(designer, 'submitted');
    assert.ok(!(await publicPage()).includes(title));
    const reviewer = await login('reviewer');
    const compare = async (p) => {
        await p.getByLabel('Version to review').selectOption(revision);
        await p.frameLocator('iframe[title=Proposed]').getByText(title).waitFor();
    };
    await compare(reviewer);
    assert.equal(await button(reviewer, 'Publish now').count(), 0);
    await click(reviewer, 'Approve this version');
    await reviewer.getByText(/^Approved\./).waitFor();
    const publisher = await login('publisher');
    await compare(publisher);
    await publisher.getByText(/^Approved for /).waitFor();
    await shot(publisher, 'approved');
    publisher.once('dialog', (d) => d.dismiss());
    await click(publisher, 'Publish now');
    assert.ok(!(await publicPage()).includes(title));
    publisher.once('dialog', (d) => {
        assert.ok(d.message().includes(revision.slice(0, 6)));
        return d.accept();
    });
    const published = publisher.waitForResponse((r) => r.url() === layout + '/activate');
    await click(publisher, 'Publish now');
    assert.equal((await published).status(), 200);
    try {
        const html = await publicPage();
        assert.ok(
            html.includes(title) && !html.includes('privateScript') && !html.includes('Not selected for publication'),
        );
        await visitor.goto(site + '/');
        await shot(visitor, 'published');
        if (full) {
            assert.ok(
                html.includes('Fresh herbs') && html.includes('Visit the coast') && html.includes('href="/about"'),
            );
            if (adapt) {
                assert.ok(html.includes('Drop this') && !html.includes('brand.svg'));
                assert.ok(html.includes('sv-body-coastal') && !html.includes('svf-coastal'));
                assert.equal(await visitor.locator('header a svg path, footer a svg path').count(), 3);
                assert.equal(await visitor.locator('header svg path[stroke="currentColor"][fill="none"][stroke-width="2.5"]').count(), 1);
                assert.equal(await visitor.locator('footer svg path[fill="#abc"][stroke="none"]').count(), 1);
                assert.equal((await visitor.locator('header a[href="/about"]').first().textContent()).trim(), 'About');
                const paint = await visitor.locator('header svg linearGradient').getAttribute('id');
                assert.ok(paint.startsWith('sv-paint-'));
                assert.equal(await visitor.locator('header svg path').first().getAttribute('fill'), 'url(#' + paint + ')');
                assert.equal(await visitor.locator('header svg path').first().getAttribute('transform'), 'translate(1 1)');
                assert.ok(html.includes('Sunrice $99.99 per box'));
                assert.equal(await visitor.locator('section#sv-target-1.sv-cover-bottom').count(), 1);
                assert.equal(await visitor.locator('header > nav a[href="#sv-target-1"]').count(), 1);
            }
            await writeFile(dir + '/released.html', html);
            for (const [width, file, size] of [
                [1280, 'cover.png', '48px'],
                [768, 'cover.png', '48px'],
                [390, 'cover.png', '28px'],
            ]) {
                const device = await browser.newPage({ viewport: { width, height: 900 } });
                await device.goto(site + '/');
                if (adapt && width === 390) {
                    const rail = device.locator('.sv-flow-steps');
                    assert.equal(await rail.getAttribute('tabindex'), '0');
                    assert.match(await rail.innerText(), /Budget Rp 30 juta/);
                    assert.ok((await rail.innerText()).includes('$99.99'));
                    await rail.focus();
                    await rail.locator(':scope > div').last().scrollIntoViewIfNeeded();
                    await rail.evaluate((el) => {
                        if (el.scrollLeft <= 0 || el.lastElementChild.getBoundingClientRect().right > el.getBoundingClientRect().right + 2)
                            throw Error('Last card is unreachable');
                    });
                    await device.evaluate(() => scrollTo(0, 0));
                    const rotated = await browser.newPage();
                    await rotated.goto(site + '/');
                    for (const [w, h] of [
                        [844, 390],
                        [390, 900],
                    ]) {
                        await rotated.setViewportSize({ width: w, height: h });
                        const toggle = rotated.locator('.sv-menu summary');
                        await toggle.click();
                        const nav = rotated.locator('.sv-menu nav');
                        const bounds = await nav.boundingBox();
                        assert.ok(
                            bounds &&
                                bounds.y >= 0 &&
                                bounds.y + bounds.height <= h &&
                                bounds.x >= 0 &&
                                bounds.x + bounds.width <= w,
                        );
                        assert.equal(await nav.locator('a').getAttribute('href'), '#sv-target-1');
                        await toggle.press('Enter');
                        await nav.waitFor({ state: 'hidden' });
                    }
                    await rotated.close();
                }
                const img = device.locator('main img');
                await img.evaluate((el) => el.decode());
                const src = new URL(await img.evaluate((el) => el.currentSrc));
                assert.equal(src.origin, site);
                assert.equal(src.pathname, '/storage/' + file);
                assert.equal(await device.locator('main h1').evaluate((el) => getComputedStyle(el).fontSize), size);
                const downloaded = await device.evaluate(() =>
                    performance
                        .getEntriesByType('resource')
                        .filter((r) => r.initiatorType === 'img')
                        .map((r) => new URL(r.name).pathname),
                );
                assert.deepEqual(downloaded, ['/storage/' + file]);
                console.log(width, src.pathname, size, 'one image');
                await shot(device, 'public-' + width);
                const [responsive, bare] = await img.evaluate((el) => {
                    const rect = () => {
                        const { x, y, width, height } = el.getBoundingClientRect();
                        return [x, y, width, height];
                    };
                    const before = rect();
                    el.src = el.currentSrc;
                    el.parentElement.replaceWith(el);
                    return [before, rect()];
                });
                assert.deepEqual(responsive, bare);
                if (adapt) {
                    const check = await img.evaluate((image) => {
                        const section = image.closest('section');
                        image.style.height = 'auto';
                        const fills = image.offsetHeight === section.offsetHeight;
                        section.classList.remove('sv-cover-bottom');
                        const style = getComputedStyle(section);
                        return [fills, style.display, style.color, getComputedStyle(image).position];
                    });
                    assert.deepEqual(check, [true, 'block', 'rgb(32, 41, 51)', 'static']);
                }
                await device.close();
            }
        }
    } finally {
        await publisher.getByText(/^Live now · (?!Original page)/).first().waitFor();
        publisher.once('dialog', (d) => d.accept());
        await publisher.getByLabel('Go back to').selectOption('original');
        await click(publisher, 'Restore this version');
        await publisher.getByText('Restored. Visitors see the original page now.').waitFor();
    }
    assert.ok((await publicPage()).includes('Seeds for coastal gardens.'));
    console.log('Private transfer, approval, cancellation, direct publish and rollback passed.');
} catch (e) {
    if (current) {
        await shot(current, 'failure');
        console.log((await current.locator('body').innerText()).slice(-640));
    }
    throw e;
} finally {
    await browser.close();
    await rm(folder, { recursive: true, force: true });
}
