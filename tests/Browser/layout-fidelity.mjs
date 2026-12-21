import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const base = process.env.BASE_URL;
if (!base || !['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('Use a disposable loopback import fixture.');
const dir = process.env.EVIDENCE_DIR ?? '/tmp/sve-import';
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome' });
const viewport = { width: 1440, height: 940 };
const auth = await browser.newPage();
try {
    await auth.goto(base + '/admin/login');
    await auth.locator('#email').fill('designer@example.com');
    await auth.locator('#password').fill('Sunrice-Demo-2026!');
    await Promise.all([auth.waitForURL(url => !url.pathname.endsWith('/login')), auth.locator('button[type=submit]').click()]);
    const page = await browser.newPage({ viewport, storageState: await auth.context().storageState(),
        ...(process.env.RECORD_IMPORT && { recordVideo: { dir, size: viewport } }) });
    page.setDefaultTimeout(15000);
    const shot = async name => {
        await page.screenshot({ path: dir + '/' + name + '.png' });
        if (process.env.RECORD_IMPORT) await page.waitForTimeout(1150);
    };
    const button = name => page.getByRole('button', { name, exact: true });
    await page.context().grantPermissions(['clipboard-write'], { origin: base });
    const original = base + '/admin/visual-editor/layout?copy=' + crypto.randomUUID();
    await page.goto(original);
    const external = [];
    await page.route('**/*', route => {
        if (route.request().url().startsWith(base + '/')) return route.continue();
        external.push(route.request().url());
        return route.abort();
    });
    const paste = async (text, status = 200) => {
        await page.locator('.sv-paste').click();
        await page.evaluate(value => navigator.clipboard.writeText(value), text);
        const start = performance.now();
        const received = page.waitForResponse(response => response.url().endsWith('/layout/import'));
        await page.keyboard.press('Control+v');
        const response = await received;
        console.log('Review', response.status(), Math.round(performance.now() - start), 'ms');
        assert.equal(response.status(), status);

    };
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const open = () => button('Import HTML').click();
    const mode = process.env.BASELINE ? 'stripped' : 'improved';
    for (const name of ['tideline','studio']) {
        await page.goto(original);
        const html = await readFile(new URL('./fixtures/import/' + name + '.html', import.meta.url), 'utf8');
        await open();
        if (mode === 'stripped') {
            await paste(html, 422);
            await page.getByRole('alert').first().waitFor();
            const reduced = html.replace(/ style="[^"]+"/g,'').replaceAll('figure>', 'div>').replaceAll('figcaption>', 'p>').replaceAll('article>', 'div>');
            await paste(reduced);
        } else await paste(html);
        await page.locator('.sv-proof img').evaluate(el => el.decode());
        await shot(name+'-'+mode+'-review');
        const start = performance.now();
        await button('Create private draft').click();
        await page.waitForURL(url => url.searchParams.get('copy')?.startsWith('f5ed1700-'));
        const stage = page.locator('.sv-stage');
        await stage.locator('img').evaluate(el => el.decode());
        console.log(name, 'confirm to decoded canvas', Math.round(performance.now()-start), 'ms');
        const src = await stage.locator('img').evaluate(el=>el.src);
        await shot(name+'-'+mode+'-editor');
        const canvas = new Map();
        if (mode==='improved') {
            await page.locator('.sv-layers').getByRole('button',{name:'header',exact:true}).click();
            await page.locator('.sv-stage header[data-selected=true]').waitFor();
            assert.equal(await page.locator('.sv-stage header').evaluate(el=>document.activeElement===el),true);
            await page.getByLabel('Zoom',{exact:true}).selectOption('1');
            for(const width of [1440,390]) {
                await page.getByLabel('Preview width').selectOption(String(width));
                const dims = await stage.locator('.sve-layout').evaluate(body=>[body.clientWidth,body.scrollWidth,...['h1','img'].map(tag=>body.querySelector(tag).getBoundingClientRect().toJSON())]);
                canvas.set(width, dims);
                await writeFile(dir+'/'+name+'-'+width+'-canvas.json',JSON.stringify(dims));
                assert.equal(dims[1],width);
            }
        }
        await button('Compare').click();
        const frame = page.frameLocator('iframe[title=Proposed]');
        await frame.locator('img').evaluate(el => el.decode());
        const ref = await browser.newPage();
        await ref.route('**/*', route=>route.request().url()===src ? route.continue() : route.abort());
        // Only repository-owned reference fixtures, never pasted input.
        await ref.setContent('<!doctype html><style>body{margin:0}</style>'+html.replace('src="garden"', 'src="'+src+'"'));
        await ref.locator('img').evaluate(el=>el.decode());
        for (const width of [1440,390]) {
            const size = {width,height:width===390 ? 1600 : 1050};
            await page.setViewportSize(size);
            await ref.setViewportSize(size);
            await page.locator('iframe[title=Proposed]').evaluate((el,{width,height})=>{
                Object.assign(el.style,{position:'fixed',top:0,left:0,width:width+'px',height:height+'px',transform:'none',zIndex:9999,border:0,maxWidth:'none',background:'white'});
            },size);
            let reference;
            for (const [target,label] of [[ref,'original'],[frame,mode]]) {
                const file = dir+'/'+name+'-'+width+'-'+label;
                const dims = await target.locator('body').evaluate(body=>[body.clientWidth,body.scrollWidth, ...['h1','img'].map(tag=>body.querySelector(tag).getBoundingClientRect().toJSON())]);
                console.log(file,dims[0],dims[1],dims[2].width,dims[3].width);
                assert.equal(dims[0],width);
                if (label==='original') reference=dims;
                if (label==='improved') {
                    assert.deepEqual(dims,reference);
                    for (const i of [2,3]) {
                        for (const axis of ['width','height']) assert.equal(canvas.get(width)[i][axis],dims[i][axis]);
                    }
                }
                await writeFile(file+'.json', JSON.stringify(dims));
                await (label==='original'?ref:page).screenshot({path:file+'.png'});
            }
        }
        await ref.close();
        await page.setViewportSize(viewport);
        if (mode === 'improved') {
            await page.reload();
            const other=await browser.newPage({viewport,storageState:await page.context().storageState()});
            await other.route('**/*', route=>route.request().url().startsWith(base+'/') ? route.continue() : route.abort());
            await other.goto(page.url());
            const stale=other.locator('.sv-stage h1');
            await stale.waitFor();
            await stage.locator('h1').press('Enter');
            await page.keyboard.insertText('Revised title');
            await page.keyboard.press('Enter');
            await stage.locator('h1').click();
            await page.getByLabel('Text color',{exact:true}).fill('#bc3679');
            await stage.locator('img').click();
            const saving=page.waitForResponse(r=>r.url().endsWith('/layout/save'));
            await page.locator('.sve-layout-picker').getByRole('button',{name:/cover/}).first().click();
            const response=await saving;
            assert.equal(response.status(),200);
            await response.finished();
            console.log(name,'save request',Math.round(response.request().timing().responseEnd),'ms');
            await page.getByText('Draft saved',{exact:true}).waitFor();
            await page.reload();
            await stage.getByText('Revised title').waitFor();
            assert.equal(await stage.locator('h1').evaluate(el=>getComputedStyle(el).color),'rgb(188, 54, 121)');
            assert.notEqual(await stage.locator('img').evaluate(el=>el.src),src);
            await shot(name+'-edited');
            await stale.press('Enter');
            await other.keyboard.insertText('Separate revision');
            await other.keyboard.press('Enter');
            await other.getByRole('button',{name:'Save as private copy'}).click();
            await other.waitForURL(url=>url.href!==page.url() && url.searchParams.get('copy')?.startsWith('f5ed1700-'));
            await other.reload();
            await other.locator('.sv-stage').getByText('Separate revision').waitFor();
            assert.equal(await other.locator('.sv-stage img').evaluate(el=>el.src),src);
            await page.reload();
            await stage.getByText('Revised title').waitFor();
            await other.close();
            console.log(name, 'separate conflict copy retained');
        }
    }
    if (mode === 'improved') {
        await page.goto(original);
        await open();
        await paste('<h1 style="padding:20px;padding-left:10px">Spacing</h1>');
        await button('Create private draft').click();
        await page.waitForURL(url => url.searchParams.get('copy')?.startsWith('f5ed1700-'));
        const padding = el => [getComputedStyle(el).paddingTop, getComputedStyle(el).paddingLeft];
        const title = page.locator('.sv-stage h1');
        assert.deepEqual(await title.evaluate(padding), ['20px','10px']);
        await page.getByRole('spinbutton', { name: /^padding · px$/ }).fill('34');
        assert.deepEqual(await title.evaluate(padding), ['34px','10px']);
        await page.getByText('Draft saved', { exact: true }).waitFor();
        await button('Compare').click();
        const preview = page.frameLocator('iframe[title=Proposed]').locator('h1');
        assert.deepEqual(await preview.evaluate(padding), ['34px','10px']);
        console.log('Edited padding and padding-left agree on canvas and saved preview');
    }
    assert.deepEqual(errors,[]);
    assert.deepEqual(external,[]);
} finally { await browser.close(); }
