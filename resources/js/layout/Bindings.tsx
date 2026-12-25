import { publishedCards, type Inline, type Section } from './model';

type Slot = 'title' | 'caption' | 'label' | 'cards';
const labels = { title: 'heading', caption: 'caption', label: 'button label', cards: 'cards' };
const limits = { title: 180, caption: 1000, label: 60 };

export function Bindings({ node, inline, patch }: {
    node: Section;
    inline: Inline;
    patch(data: Partial<Section>): void;
}) {
    const slots: Slot[] = [];
    const tag = node.element;
    if (tag ? /^h[1-6]$/.test(tag) : node.type !== 'image') slots.push('title');
    if (tag ? ['li', 'p', 'figcaption'].includes(tag) && !node.children.length : node.type !== 'card-group') slots.push('caption');
    if (node.type === 'cta') slots.push('label');
    if (node.type === 'card-group') slots.push('cards');
    if (!slots.length || !inline.bindings) return null;
    const { cards, path } = inline.bindings;
    const count = (n: number) => n === 1 ? '1 card' : n + ' cards';
    return <fieldset className="sv-bind">
        <legend>Published CMS · {inline.locale}</legend>
        <small>Page · {path}</small>
        {slots.map(slot => {
            const heading = !tag && slot === 'title';
            const selected = (heading ? node.field : node.bindings?.[slot]) ?? '';
            const options = slot === 'cards' ? Object.keys(cards) : Object.keys(inline.published)
                .filter(key => inline.published[key].trim() && [...inline.published[key]].length <= limits[slot]);
            const rows = slot === 'cards' ? publishedCards(node, inline) : undefined;
            const fallback = slot === 'cards' ? count(node.children.length) : node[slot];
            return <div key={slot}>
                <label>Published {labels[slot]}
                    <select value={selected} onChange={event => {
                        if (heading) {
                            patch({ field: event.target.value || null });
                            return;
                        }
                        const bindings = { ...node.bindings };
                        if (event.target.value) bindings[slot] = event.target.value;
                        else delete bindings[slot];
                        patch({ bindings: Object.keys(bindings).length ? bindings : undefined });
                    }}>
                        <option value="">{slot === 'cards' ? 'Cards on this page' : 'Typed on the page'}</option>
                        {selected && !options.includes(selected) && <option disabled value={selected}>{selected} · unavailable</option>}
                        {options.map(key => <option key={key}>{key}</option>)}
                    </select>
                </label>
                {selected && <div aria-live="polite">
                    {options.includes(selected)
                        ? <strong>{rows ? count(rows.length) + ' · ' + rows[0].title : inline.published[selected]}</strong>
                        : <strong role="alert">Unavailable. Choose another source to save.</strong>}
                    <p>On this page · {fallback || 'Empty'}</p>
                </div>}
                {!options.length && <small>No compatible published field available.</small>}
            </div>;
        })}
        <p>The same on every screen. Publishing in the CMS updates it here. Choose the first option to go back to what is on the page.</p>
    </fieldset>;
}
