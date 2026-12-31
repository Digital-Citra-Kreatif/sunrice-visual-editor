// The panel renders the choices and confirmations in portals on the page.
export async function selectChoice(trigger, value) {
    await trigger.click();
    const list = trigger.page().getByRole('listbox');
    const option = typeof value === 'string' ? list.locator('[data-value=' + JSON.stringify(value) + ']')
        : value.label ? list.getByRole('option', { name: value.label }) : list.getByRole('option').nth(value.index);
    await option.click();
    await list.waitFor({ state: 'hidden' });
}

export async function answer(page, name) {
    const dialog = page.getByRole('alertdialog');
    const question = await dialog.innerText();
    await dialog.getByRole('button', { name, exact: true }).click();
    return question;
}
