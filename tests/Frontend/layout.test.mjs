import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EVERYTHING, readLayout, shareOf, siding, writeLayout } from '../../resources/js/lib/layout.ts';

const store = (kept = {}) => ({ getItem: (key) => kept[key] ?? null, setItem: (key, value) => void (kept[key] = value) });

test('shows everything the first time', () => {
    assert.deepEqual(readLayout(store()), EVERYTHING);
    assert.deepEqual(EVERYTHING, { left: true, right: true, share: 0.4 });
});

test('hides a side and shows it again', () => {
    const hidden = siding(EVERYTHING, 'right');
    assert.deepEqual(hidden, { ...EVERYTHING, right: false });
    assert.deepEqual(siding(hidden, 'right'), EVERYTHING);
    assert.equal(siding(hidden, 'right', false), hidden);
    assert.deepEqual(siding(hidden, 'left', false), { ...EVERYTHING, left: false, right: false });
});

test('remembers how the editor was left', () => {
    const kept = store();
    const left = { ...siding(EVERYTHING, 'left'), share: 0.55 };
    writeLayout(left, kept);
    assert.deepEqual(readLayout(kept), left);
});

test('keeps the code\'s width within bounds', () => {
    assert.equal(shareOf(0.05), 0.2);
    assert.equal(shareOf(0.95), 0.7);
    assert.equal(shareOf('wide'), EVERYTHING.share);
    assert.equal(shareOf(Number.NaN), EVERYTHING.share);
});

test('reads what it does not know as the first time', () => {
    assert.deepEqual(readLayout(store({ 'sunrice-visual-editor:layout:2': '[1, 2]' })), EVERYTHING);
    assert.deepEqual(readLayout(store({ 'sunrice-visual-editor:layout:2': '{' })), EVERYTHING);
    assert.deepEqual(readLayout({ getItem: () => { throw new Error('forbidden'); }, setItem: () => {} }), EVERYTHING);
    assert.deepEqual(readLayout(store({ 'sunrice-visual-editor:layout:2': '{"left":false,"folded":["a"],"share":9}' })), { ...EVERYTHING, left: false, share: 0.7 });
});

import { changes, draftPayload, copyIdentity, duplicate, inherited, override } from '../../resources/js/layout/model.ts';

test('phone reset restores tablet and then base without mutating earlier revisions', () => {
    const node = { spacing: 'normal', children: [] };
    const tablet = override(undefined, 'tablet', 'spacing', 'roomy');
    const phone = override(tablet, 'phone', 'spacing', 'compact');
    assert.deepEqual(override(phone, 'phone', 'spacing', ''), tablet);
    assert.equal(inherited({ ...node, styles: phone }, 'phone', 'spacing'), 'roomy');
    assert.equal(inherited({ ...node, styles: tablet }, 'tablet', 'spacing'), 'normal');
    assert.equal(override(tablet, 'tablet', 'spacing', ''), undefined);
    assert.equal(changes([node], [{ ...node, styles: phone }]).length, 1);
});

test('duplicating a group gives all cards fresh identities and retains bindings', () => {
    const card = { id: 'card', field: 'title', children: [] };
    const copy = duplicate({ id: 'group', children: [card] });
    assert.notEqual(copy.id, 'group');
    assert.notEqual(copy.children[0].id, card.id);
    assert.equal(copy.children[0].field, card.field);
});

test('conflict copies and duplicate images retain the import restriction with fresh IDs', () => {
    const source = 'f5ed1700-53c2-4b39-833c-c26bdea1e65c';
    const fresh = crypto.randomUUID();
    assert.equal(copyIdentity('main', fresh), fresh);
    assert.equal(copyIdentity(source, fresh), 'f5ed1700-' + fresh.slice(9));
    const image = duplicate({ id: source, type: 'image', children: [] });
    assert.match(image.id, /^f5ed1700-/);
    assert.notEqual(image.id, source);
});

import { paint } from '../../resources/js/layout/paint.ts';
import { descendants } from '../../resources/js/layout/model.ts';

test('imported layers retain nested order and compile only closed presentation tokens', () => {
    const leaf = { children: [], paint: {
        'grid-template-columns':['fit',300], padding:['fluid',20,5,80],
        margin:['px',0,'auto'], 'box-shadow':['shadow',0,4,12,'22222266'],
        'background-image':['choice','url(bad)'], color:['hex','fff;background:url(bad)'],
    }};
    const parent = { children:[leaf] };
    const root = { children:[parent] };
    assert.deepEqual(descendants([root]),[root,parent,leaf]);
    assert.deepEqual(paint(leaf), {
        gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,300px),1fr))',
        paddingTop:'clamp(20px,5cqw,80px)', paddingRight:'clamp(20px,5cqw,80px)',
        paddingBottom:'clamp(20px,5cqw,80px)', paddingLeft:'clamp(20px,5cqw,80px)',
        marginTop:'0px', marginRight:'auto', marginBottom:'0px', marginLeft:'auto',
        boxShadow:'0px 4px 12px #22222266', color:undefined,
    });
});

test('imported shorthand edits preserve the last declaration for each side', () => {
    const node = { paint: {
        padding: ['px', 20], 'padding-left': ['px', 10],
        'margin-left': ['px', 1], margin: ['px', 2, 3, 4, 5],
        gap: ['px', 12, 16], 'row-gap': ['px', 8],
        border: ['edge', 1, 'solid', 'fff'], 'border-color': ['hex', 'aaa'],
        'border-left': ['edge', 3, 'dotted', '333'],
    }};
    node.paint.padding = ['px', 34];
    const style = paint(node);
    assert.deepEqual([style.paddingTop, style.paddingLeft, style.marginLeft], ['34px', '10px', '5px']);
    assert.deepEqual([style.rowGap, style.columnGap], ['8px', '16px']);
    assert.deepEqual([style.borderTopColor, style.borderLeftColor, style.borderLeftWidth], ['#aaa', '#333', '3px']);
    assert.equal(style.padding, undefined);
});

test('linked declarations follow canvas width, declaration order and inline overrides', () => {
    const node = { cascade: [
        [0, null, { padding: ['px', 10], color: ['hex','abc'] }],
        [0, 767, { 'padding-left': ['px', 12] }],
        [768, 1023, { padding: ['px', 20] }],
        [1024, null, { 'padding-right': ['px', 30] }],
    ], paint: { color: ['hex','123'] } };
    assert.equal(paint(node,767).paddingLeft,'12px');
    assert.equal(paint(node,768).paddingLeft,'20px');
    assert.equal(paint(node,1023).paddingRight,'20px');
    assert.equal(paint(node,1024).paddingRight,'30px');
    assert.equal(paint(node,1440).color,'#123');
    node.paint.padding = ['px', 42];
    assert.equal(paint(node,390).paddingLeft,'42px');
});

import { deviceAt, editPaint } from '../../resources/js/layout/paint.ts';

test('device edits compose with imported rules, custom project edges and all-width edits without mutating history', () => {
    const widths = { base:null, phone:650, tablet:950 };
    const original = { cascade:[[0,800,{'padding-left':['px',12]}]], paint:{color:['hex','abc']} };
    const global = {...original, edits:editPaint(original,'all','color',['hex','123'])};
    const mobile = {...global, edits:editPaint(global,'phone','color',['hex','fff'])};
    const node = {...mobile, edits:editPaint(mobile,'desktop','padding-left',['px',33])};
    const at = w => paint(node,w,deviceAt(w,widths));
    assert.deepEqual(at(650),{paddingLeft:'12px',color:'#fff'});
    assert.deepEqual(at(651),{paddingLeft:'12px',color:'#123'});
    assert.deepEqual(at(950),{color:'#123'});
    assert.deepEqual(at(951),{color:'#123',paddingLeft:'33px'});
    assert.deepEqual(editPaint(node,'desktop'),mobile.edits);
    assert.deepEqual(editPaint(mobile,'phone','color'),global.edits);
    assert.equal(editPaint(global,'all'),undefined);
    assert.deepEqual(paint(original,390),{color:'#abc',paddingLeft:'12px'});
});

test('typed gradients and fluid lengths use the canvas container and reject recovered URL tokens', () => {
    const node = {paint:{'background-image':['gradient',90,'111','222aaa'], gap:['vw',2.5], 'line-height':['px',22]}};
    assert.deepEqual(paint(node),{backgroundImage:'linear-gradient(90deg,#111,#222aaa)', rowGap:'2.5cqw',columnGap:'2.5cqw',lineHeight:'22px'});
    for (const bad of [['gradient',0,'aaa','fff);url(x)'],['choice','url(foo)'],['choice','inherit']]) {
        assert.equal(paint({edits:{phone:{'background-image':bad}}},390,'phone').backgroundImage,undefined);
    }
});

import { insertSibling } from '../../resources/js/layout/model.ts';
import { fluidWidth } from '../../resources/js/layout/paint.ts';

test('canvas slots insert within the same group without swapping distant siblings', () => {
    const items = ['a','b','c','d'].map(id => ({id,children:[]}));
    const other = {id:'other',children:[]};
    const tree = [other,{id:'group',children:items}];
    const moved = insertSibling(tree,items,0,4);
    assert.deepEqual(moved[1].children.map(n=>n.id),['b','c','d','a']);
    assert.equal(moved[0],other);
    assert.equal(moved[1].children[3],items[0]);
    assert.deepEqual(insertSibling(moved,moved[1].children,3,0),tree);
    for (const slot of [-1,1,2,5,1.5]) assert.equal(insertSibling(tree,items,1,slot),tree);
    assert.equal(insertSibling(tree,items.slice(),0,3),tree);
    assert.equal(insertSibling(tree,items,8,3),tree);
});

test('fluid handles round to integer percentages and reset only this width', () => {
    assert.deepEqual([-5,0,9,60.7,101].map(fluidWidth),[10,10,10,61,100]);
    const node = { paint:{width:['px',450]}, edits:{tablet:{width:['%',90]},phone:{height:['px',120]}} };
    const edits = editPaint(node,'phone','width',['%',fluidWidth(78.9)]);
    assert.equal(paint({...node,edits},390,'phone').width,'79%');
    assert.equal(paint({...node,edits},768,'tablet').width,'90%');
    assert.equal(paint({...node,edits},1440,'desktop').width,'450px');
    assert.deepEqual(editPaint({...node,edits},'phone','width'),node.edits);
});

import { resolved } from '../../resources/js/layout/model.ts';

test('projects published copy without overwriting the original import, width edits or fallback alt text', () => {
    const original = { id: 'a', type: 'fragment', title: 'Original', children: [], edits: { phone: { width: ['%', 65] } } };
    const mapped = { ...original, bindings: { title: 'intro' } };
    const inline = { published: { intro: 'Live' } };
    const view = resolved(mapped, inline);
    assert.equal(view.title, 'Live');
    assert.equal(mapped.title, original.title);
    assert.strictEqual(view.edits, original.edits);
    assert.equal(resolved(mapped, { published: {} }).title, 'Original');
    assert.match(changes([original], [mapped]).join(), /content from the CMS changed.*intro/);
    assert.match(changes([], [mapped]).join(), /content from the CMS: .*intro/);
    const photo = { field: 'garden', media: 2, alt: 'Local', bindings: { image: { field: 'cover', id: 3, alt: 'New' } } };
    assert.equal(resolved(photo, inline).alt, 'New');
    assert.equal(resolved(photo, inline).media, 3);
    assert.equal(photo.alt, 'Local');
});

test('sends identical import bytes without changing the recovery tree', () => {
    const draft = { workspace: 'f5ed1700-1234', base: null, operation: 'op', tree: [{ caption: '  🌱  ' }] };
    const payload = draftPayload(draft, 'scope');
    assert.equal(payload, JSON.stringify({ ...draft, scope: 'scope' }));
    assert.equal(draftPayload({ ...draft, workspace: 'main' }).tree, draft.tree);
});

test('unequal imported columns keep their ratio without accepting arbitrary tracks', () => {
    const grid = (...values) => paint({paint:{'grid-template-columns':['tracks', ...values]}}).gridTemplateColumns;
    assert.equal(grid(125, 200, 75), 'minmax(0,1.25fr) minmax(0,2fr) minmax(0,0.75fr)');
    for (const bad of [[1,10],[10,1201],['auto',20],[100],Array(13).fill(100)]) assert.equal(grid(...bad), undefined);
});

test('copied targets stay unique and moving the backdrop restores normal image flow', () => {
    const image = { id: 'image', element: 'img', children: [] };
    const heading = { id: 'title', element: 'h1', children: [], anchor: 'sv-target-2' };
    const hero = { id: 'hero', anchor: 'sv-target-1', cover: 'bottom', children: [image, heading] };
    const copy = duplicate(hero);
    assert.equal(copy.anchor, undefined);
    assert.equal(copy.children[1].anchor, undefined);
    assert.equal(copy.cover, 'bottom');
    assert.equal(insertSibling([hero], hero.children, 0, 2)[0].cover, undefined);
    assert.equal(hero.cover, 'bottom');
});

import { mobileLinks } from '../../resources/js/layout/model.ts';

test('mobile navigation uses visible CMS labels and keeps distinct actions at the same destination', () => {
    const brand = { element: 'a', href: '/', label: 'Brand', children: [] };
    const contact = { element: 'a', href: '/contact', label: 'Contact', children: [] };
    const action = { ...contact, label: 'Quote', bindings: { label: 'cta' } };
    const nodes = [brand, { children: [contact, action, { hidden: true, children: [contact] }] }];
    const view = mobileLinks(nodes, { published: { cta: 'Request quote' } });
    assert.deepEqual(view.map(item => item.label), ['Contact', 'Request quote']);
    assert.equal(action.label, 'Quote');
});

test('image focus accepts every anchor, applies at each device and resets to the imported crop', () => {
    const node = {paint:{'object-position':['focus',20,0]}};
    for (const x of [0,50,100]) for (const y of [0,50,100]) {
        const edits = editPaint(node,'phone','object-position',['focus',x,y]);
        const current = {...node,edits};
        assert.equal(paint(current,390,'phone').objectPosition,x+'% '+y+'%');
        assert.equal(paint(current,1440,'desktop').objectPosition,'20% 0%');
        assert.equal(editPaint(current,'phone','object-position'),undefined);
    }
    for (const bad of [['focus',101,0],['focus',0,-1],['focus',0,'50'],['focus',20.5,10],['focus',0,50,0],['choice','other']])
        assert.equal(paint({paint:{'object-position':bad}}).objectPosition,undefined);
});
