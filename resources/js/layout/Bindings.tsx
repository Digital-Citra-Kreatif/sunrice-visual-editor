import { Choice, Option } from './Choice';
import { publishedCards, type Inline, type Section } from './model';
import { t } from '../lib/i18n.ts';

type Slot = 'title' | 'caption' | 'label' | 'cards';
const labels = { title: t('Heading from the CMS'), caption: t('Caption from the CMS'), label: t('Button label from the CMS'), cards: t('Cards from the CMS') };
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
    const count = (n: number) => n === 1 ? t('1 card') : t(':count cards', { count: n });
    return <fieldset className="sv-bind">
        <legend>{t('Published in the CMS')} · {inline.locale}</legend>
        <small>{t('Page')} · {path}</small>
        {slots.map(slot => {
            const heading = !tag && slot === 'title';
            const selected = (heading ? node.field : node.bindings?.[slot]) ?? '';
            const options = slot === 'cards' ? Object.keys(cards) : Object.keys(inline.published)
                .filter(key => inline.published[key].trim() && [...inline.published[key]].length <= limits[slot]);
            const rows = slot === 'cards' ? publishedCards(node, inline) : undefined;
            const fallback = slot === 'cards' ? count(node.children.length) : node[slot];
            return <div key={slot}>
                <label>{labels[slot]}
                    <Choice value={selected} onChange={nextValue => {
                        if (heading) {
                            patch({ field: nextValue || null });
                            return;
                        }
                        const bindings = { ...node.bindings };
                        if (nextValue) bindings[slot] = nextValue;
                        else delete bindings[slot];
                        patch({ bindings: Object.keys(bindings).length ? bindings : undefined });
                    }}>
                        <Option value="">{slot === 'cards' ? t('Cards on this page') : t('Typed on the page')}</Option>
                        {selected && !options.includes(selected) && <Option disabled value={selected}>{selected} · {t('not available')}</Option>}
                        {options.map(key => <Option key={key} value={key}>{key}</Option>)}
                    </Choice>
                </label>
                {selected && <div aria-live="polite">
                    {options.includes(selected)
                        ? <strong>{rows ? count(rows.length) + ' · ' + rows[0].title : inline.published[selected]}</strong>
                        : <strong role="alert">{t('This is no longer available. Choose something else, then save.')}</strong>}
                    <p>{t('On this page')} · {fallback || t('Empty')}</p>
                </div>}
                {!options.length && <small>{t('No published text of this page fits here.')}</small>}
            </div>;
        })}
        <p>{t('The same on every screen. Publishing in the CMS updates it here. Choose the first option to go back to what is on the page.')}</p>
    </fieldset>;
}
