// Builds a page the way the canvas does, and prints what would be sent to the server.
// With `id`, the panel speaks Indonesian while it does.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const said = new Set();
if (process.argv[2] === 'id') {
    const texts = JSON.parse(readFileSync(new URL('../../../lang/id.json', import.meta.url), 'utf8'));
    globalThis.Sunrice = { t: (text, values = {}) => {
        if (texts[text]) said.add(texts[text]);
        return (texts[text] ?? text).replace(/:([a-z]+)/gi, (all, name) => String(values[name] ?? all));
    } };
}
let count = 0;
globalThis.crypto.randomUUID = () => createHash('md5').update(String(++count)).digest('hex').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');

const model = await import('../../../resources/js/layout/model.ts');
const styles = await import('../../../resources/js/layout/styleEdit.ts');
const { asLink, asText, places } = await import('../../../resources/js/layout/linkEdit.ts');
const { readLink } = await import('../../../resources/js/layout/links.ts');

const change = (node, values) => ({ ...node, ...values });
let tree = [];
for (const type of Object.keys(model.presets)) for (const version of [1, 2]) tree = model.insertSection(tree, tree.at(0)?.id ?? '', model.preset(type, version));
tree = tree.map(node => model.upgrade(node));
tree.push(model.duplicate(tree[0]));
tree[0] = change(tree[0], styles.setToken(tree[0], 'phone', 'spacing', 'compact'));
tree[1] = change(tree[1], styles.setToken(tree[1], 'base', 'spacing', 'roomy'));
const part = { id: crypto.randomUUID(), type: 'fragment', element: 'p', title: '', caption: 'Write to us', field: null, media: null, spacing: 'normal', children: [], paint: { color: ['hex', '112233'] } };
const link = change(part, asLink(part, readLink('stay@example.com').href));
tree.push(change(part, { id: crypto.randomUUID(), anchor: 'sv-target-1' }), link, change(link, { id: crypto.randomUUID(), ...asText(link) }));
tree[2] = change(tree[2], styles.setPaint(tree[2], 'phone', 'color', ['hex', '445566']));
places(tree);

const save = { workspace: 'main', base: null, source: null, operation: crypto.randomUUID(), tree: model.insertSibling(tree, tree, 0, 3) };
const summary = model.changes([], save.tree);
process.stdout.write(JSON.stringify({ sent: JSON.stringify(model.draftPayload(save, 'scope')), imported: model.draftPayload({ ...save, workspace: 'f5ed1700-1' }), summary, said: said.size }));
