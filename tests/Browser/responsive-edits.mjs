import { selectChoice } from './panel.mjs';
import assert from 'node:assert/strict';

export async function waitForViewport(page, frame, width) {
    await page.waitForFunction(w => document.querySelector('iframe[title=Proposed]')?.clientWidth === w, width);
    // The sandbox viewport can update one frame after its host element.
    for (let attempt = 0; attempt < 30; attempt++) {
        if (await frame.locator('body').evaluate(el => el.clientWidth) === width) return;
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
    }
    assert.equal(await frame.locator('body').evaluate(el => el.clientWidth), width);
}

// Exercise the actual saved iframe with the outer browser held at desktop width.
export async function responsiveEdits(page, shot) {
    const width = n => selectChoice(page.getByLabel('Preview width'), String(n));
    const click = name => page.getByRole('button', { name, exact:true }).click();
    const saved = () => page.getByText('Draft saved', { exact:true }).waitFor();
    const title = page.locator('.sv-stage h1');
    const read = target => target.evaluate(el => {
        const css = getComputedStyle(el);
        return [css.color, css.fontSize, css.fontWeight];
    });
    const edges = [390,767,768,850,851,1023,1024,1440];
    const before = new Map();
    for (const w of edges) {
        await width(w);
        before.set(w, await read(title));
    }
    await width(390);
    await title.click();
    const scope = page.getByLabel('Change it on');
    assert.equal(await scope.getAttribute('data-value'), 'phone');
    await shot('phone-original');
    await page.getByLabel('Font size · px', { exact: true }).fill('32');
    assert.equal((await read(title))[1], '32px');
    await click('Undo');
    assert.deepEqual(await read(title), before.get(390));
    await click('Redo');
    await page.getByLabel('Settings of the selected layer', { exact: true }).getByLabel('Text color',{exact:true}).fill('#923318');
    await saved();
    await shot('phone-edited');
    const viewport = page.viewportSize();
    await page.setViewportSize({width:390,height:844});
    await click('Layers');
    await page.getByLabel('Font size · px', { exact: true }).scrollIntoViewIfNeeded();
    await shot('narrow-inspector');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
        [...document.querySelectorAll('.sv-work header, .sv-work aside')].every(el => el.scrollWidth <= el.clientWidth)));
    await page.setViewportSize(viewport);
    await page.reload();
    const expected = new Map();
    for (const w of edges) {
        await width(w);
        const original = before.get(w);
        const result = w <= 767 ? ['rgb(146, 51, 24)','32px',original[2]] : original;
        expected.set(w, result);
        assert.deepEqual(await read(title), result);
    }
    await title.click();
    await shot('desktop-after-phone');
    await click('Compare');
    const frame = page.frameLocator('iframe[title=Proposed]');
    for (const w of edges) {
        await width(w);
        await waitForViewport(page, frame, w);
        assert.deepEqual(await read(frame.locator('h1')), expected.get(w));
        console.log('Saved and canvas agree', w, expected.get(w));
    }
    await click('Compare');
    await width(768);
    await title.click();
    await page.getByLabel('Font size · px', { exact: true }).fill('44');
    await selectChoice(scope, 'all');
    await page.getByLabel('Font size · px', { exact: true }).fill('54');
    await saved();
    await page.reload();
    for (const w of edges) {
        await width(w);
        assert.equal((await read(title))[1], w <= 767 ? '32px' : w <= 1023 ? '44px' : '54px');
    }
    await click('Compare');
    for (const w of edges) {
        await width(w);
        await waitForViewport(page, frame, w);
        assert.equal((await read(frame.locator('h1')))[1], w <= 767 ? '32px' : w <= 1023 ? '44px' : '54px');
    }
    await click('Compare');
    await width(390);
    await title.click();
    await click('Reset Font size · px');
    assert.equal((await read(title))[1],'54px');
    await click('Reset phone edits');
    assert.equal((await read(title))[0],before.get(390)[0]);
    await click('Restore imported styles');
    await saved();
    await page.reload();
    for (const w of edges) {
        await width(w);
        assert.deepEqual(await read(title),before.get(w));
    }
    console.log('Undo, redo, scope precedence, individual, device and full resets passed');
}
