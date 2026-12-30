import { useCanvasStyle } from './canvasSheet';
import { transform } from './brand';
import { Fragment, memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { deviceAt, paint } from './paint';
import { CanvasTools } from './CanvasTools';
import { publishedCards, mobileLinks, resolved, insertSibling, inherited, type Change, type Inline, type Picture, type Section, type Size } from './model';
import { pictureOf } from './pictures';
import { t } from '../lib/i18n.ts';

type Props = {
    tree: Section[];
    current?: Section;
    siblings: Section[];
    update(tree: Section[]): void;
    active: boolean;
    focus(): void;
    inspect(): void;
    inline: Inline;
    selected: string;
    select(id: string): void;
    patch(id: string, data: Change, step?: string): void;
    size: Size;
    width: number;
    zoom: number;
    editing(active: boolean): void;
};

function Copy({ tag: Tag, value, locked, apply, editing, attrs }: {
    attrs?: React.HTMLAttributes<HTMLElement>;
    tag: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6' | 'li' | 'p' | 'figcaption';
    value: string;
    locked?: boolean;
    apply(text: string): void;
    editing(active: boolean): void;
}) {
    const ref = useRef<HTMLHeadingElement & HTMLParagraphElement & HTMLLIElement>(null);
    const [active, setActive] = useState(false);
    const caption = Tag === 'p' || Tag === 'figcaption' || Tag === 'li';
    const label = caption ? t('Caption') : t('Heading');
    const cancelled = useRef(false);
    useLayoutEffect(() => {
        const element = ref.current!;
        if (!active) element.textContent = value;
        else {
            element.focus();
            const selection = window.getSelection();
            if (!selection?.anchorNode || !element.contains(selection.anchorNode) || selection.isCollapsed) {
                selection?.selectAllChildren(element);
            }
        }
    }, [active, value]);
    function begin() {
        if (locked || active) return;
        cancelled.current = false;
        editing(true);
        setActive(true);
    }
    return <Tag {...attrs} ref={ref} tabIndex={0} role={active ? 'textbox' : undefined}
        data-locked={!!locked} data-placeholder={locked ? 'Published field' : caption ? t('Add a caption') : t('Add a heading')}
        aria-label={active || !value ? label : undefined} title={locked ? t('Published field · Edit in CMS') : t('Double-click or press Enter to edit')}
        contentEditable={active ? 'plaintext-only' : false} onDoubleClick={begin}
        onDrop={event => event.preventDefault()}
        onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (!active && !event.altKey && event.key === 'Enter') {
                event.preventDefault();
                begin();
            } else if (active && (event.key === 'Escape' || event.key === 'Enter')) {
                event.preventDefault();
                cancelled.current = event.key === 'Escape';
                event.currentTarget.blur();
                event.currentTarget.focus();
            }
        }}
        onBlur={event => {
            if (!active) return;
            const text = event.currentTarget.innerText.replace(/\r?\n/g, ' ').trim();
            if (!cancelled.current && text !== value) apply(text);
            editing(false);
            setActive(false);
        }} />;
}

// Mirror the fixed Responsive tokens. Never apply CSS or markup from the preview.
export function presentation(node: Section, size: Size) {
    const token = (name: string) => node.styles?.[size]?.[name] ?? inherited(node, size, name);
    const columns = ['theme','one','two','three'].indexOf(token('columns'));
    const fit = token('fit');
    return {
        box: {
            textAlign: ['start','center','end'].includes(token('align')) ? token('align') : undefined,
            padding: token('spacing') === 'compact' ? 12 : token('spacing') === 'roomy' ? '48px 24px' : 24,
            '--heading-size': ['20px','28px','40px'][['small','medium','large'].indexOf(token('scale'))] ?? 'initial',
        } as CSSProperties,
        grid: {
            gridTemplateColumns: columns > 0 ? 'repeat(' + columns + ',minmax(0,1fr))' : undefined,
            gap: [8,16,32][['small','medium','large'].indexOf(token('gap'))],
        },
        image: fit === 'cover' || fit === 'contain' ? { objectFit: fit, aspectRatio: '16/9' } as CSSProperties : {},
    };
}

export function edition(node: Section) {
    return node.version ? 'preset-' + node.type + ' edition-' + node.version : undefined;
}

/** Where an image can't be drawn: why. */
function Missing({ image }: { image: Picture | null | undefined }) {
    return image === null ? t('This image is no longer in the media library. Choose another.') : t('Choose an image');
}

type FragmentProps = { node: Section; inline: Inline; editor?: Props; sampleWidth?: number };

const textTags = ['p', 'figcaption', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li'] as const;
const containers = ['div', 'header', 'footer', 'aside', 'nav', 'main', 'section', 'article', 'figure', 'ul', 'ol', 'li'] as const;

function MobileMenu({ nodes, inline }: { nodes: Section[]; inline: Inline }) {
    const links = mobileLinks(nodes, inline);
    return links.length ? <details className="sv-menu" onClick={event => event.stopPropagation()}>
        <summary aria-label={t('Menu')}><span aria-hidden="true"/></summary>
        <nav aria-label={t('Menu')}>{links.map(item => <a key={item.id}>{item.label}</a>)}</nav>
    </details> : null;
}

/** Whether a link that leads somewhere is in it: then the page does not fold on it (Responsive::decorate). */
const leads = (node: Section): boolean => !node.hidden && ((node.element === 'a' && !!node.href) || node.children.some(leads));

/** Whether this layer is the selected one, or has it inside. */
const holds = (node: Section, id: string): boolean => node.id === id || node.children.some(child => holds(child, id));

function Mark({ raw }: { raw: string }) {
    const [prefix] = useState(() => 'sv-paint-' + crypto.randomUUID());
    if (raw.length > 4096) return null;
    try {
        const [box, width, height, ...paths]: [string, number, number, ...[string, string, string, number, string?, ('nonzero' | 'evenodd')?][]] = JSON.parse(raw);
        if (paths.length > 24 || !Number.isInteger(width) || !Number.isInteger(height)
            || width < 8 || height < 8 || width > 128 || height > 128) return null;
        return <svg aria-hidden="true" focusable="false" style={{ flex: 'none', verticalAlign: 'middle', marginInlineEnd: 8 }}
            viewBox={box.replace(/ none$/, '')} preserveAspectRatio={box.endsWith(' none') ? 'none' : undefined} width={width} height={height}>
            {paths.map(([d, fill, stroke, weight, matrix = '', rule = 'nonzero'], i) => {
                const solid = /^(none|currentColor|#[a-fA-F0-9]{3}(?:[a-fA-F0-9]{3})?)$/;
                const percent = /^(100|\d{1,2}(?:\.\d)?)%$/;
                if (!solid.test(stroke) || !['nonzero','evenodd'].includes(rule) || matrix.length > 192) return null;
                const id = prefix + '-' + i;
                let gradient;
                if (!solid.test(fill)) {
                    const parts: string[] = fill.split('|');
                    const kind = parts.shift();
                    if (kind !== 'linear' && kind !== 'radial') return null;
                    const [x,y,r,end] = parts.splice(0, kind === 'linear' ? 4 : 3);
                    if (![x,y,r,...(kind === 'linear' ? [end] : [])].every(v => percent.test(v)) || parts.length < 2 || parts.length > 6) return null;
                    const stops = parts.map((item, j) => {
                        const [offset,color,...rest] = item.split(':');
                        if (!percent.test(offset) || !solid.test(color) || color === 'none' || rest.length) throw Error();
                        return <stop key={j} offset={offset} stopColor={color}/>;
                    });
                    gradient = <defs>{kind === 'linear'
                        ? <linearGradient id={id} x1={x} y1={y} x2={r} y2={end}>{stops}</linearGradient>
                        : <radialGradient id={id} cx={x} cy={y} r={r}>{stops}</radialGradient>}</defs>;
                }
                return <g key={i}>{gradient}<path d={d} fill={gradient ? 'url(#'+id+')' : fill} stroke={stroke}
                    transform={transform(matrix) || undefined} fillRule={rule} strokeWidth={weight / 10} strokeLinejoin="round"/></g>;
            })}
        </svg>;
    } catch { return null; }
}

export function Element({ node, inline, editor, sampleWidth }: FragmentProps) {
    node = resolved(node, inline);
    const width = editor?.width ?? sampleWidth ?? 390;
    const [body, title] = node.fonts?.split(',') ?? [];
    const own = useCanvasStyle(paint(node, width, deviceAt(width, inline.widths)));
    const attrs = {
        className: own + ' ' + (node.edition ? 'sv-edition-' + node.edition + ' ' : '') + (node.skip ? 'sv-skip ' : '') + (node.shape ? 'sv-shape ' : node.menu ? 'sv-menu-button ' : node.fold ? 'sv-fold ' : '') + (body ? 'sv-element sv-body-' + body + (title ? ' sv-title-' + title : '') : node.flow && /^[a-z]{1,12}$/.test(node.flow) ? 'sv-element sv-flow-' + node.flow :
            node.masthead === 'glass' || node.masthead === 'inset' ? 'sv-element sv-bar-' + node.masthead :
            node.cover === 'center' || node.cover === 'bottom' ? 'sv-element sv-cover-' + node.cover : 'sv-element'),
        'data-node': editor && node.id,
        'data-part': editor ? undefined : node.id,
        'data-kind': node.element,
        'data-selected': editor && editor.selected === node.id,
        onClick(event: React.MouseEvent) { event.stopPropagation(); editor?.select(node.id); },
        onFocus(event: React.FocusEvent) { event.stopPropagation(); editor?.select(node.id); },
    };
    const tag = node.element;
    if (node.hidden || !tag) return null;
    if (tag === 'img') {
        const device = deviceAt(width, inline.widths);
        const source = device === 'phone' || device === 'tablet' ? node.sources?.[device] : undefined;
        const image = pictureOf(inline, source?.field ?? node.field);
        return image && image.id === (source?.id ?? node.media) ? <img {...attrs} tabIndex={editor ? 0 : undefined}
            src={image.url} alt={node.decorative ? '' : node.alt ?? image.alt}/> : <span {...attrs}><Missing image={image}/></span>;
    }
    // Without an address, so that a press selects it. The look of one that leads somewhere is added.
    if (tag === 'a') return <a {...attrs} aria-label={node.quiet && node.emblem ? node.label : undefined} data-link={node.href?.startsWith('#') ? 'jump' : !!node.href} tabIndex={editor ? 0 : undefined}>{node.emblem && <Mark raw={node.emblem}/>}{node.quiet && node.emblem ? null : node.label}</a>;
    const Tag = textTags.find(name => name === tag);
    if (Tag && !node.children.length) {
        const field = tag.startsWith('h') ? 'title' : 'caption';
        return editor ? <Copy attrs={attrs} tag={Tag} locked={!!node.bindings?.[field]} value={node[field]} editing={editor.editing}
            apply={text => editor.patch(node.id, { [field]: text })}/> : <Tag {...attrs}>{node[field]}</Tag>;
    }
    if (node.shape) return <div {...attrs} aria-hidden={editor ? undefined : true} tabIndex={editor ? -1 : undefined}>{node.emblem && <Mark raw={node.emblem}/>}</div>;
    if (node.menu) return <div {...attrs} tabIndex={editor ? -1 : undefined}><button type="button" tabIndex={-1} aria-label={t('Menu')}><span aria-hidden="true"/></button></div>;
    if (node.fold && node.children.length > 1 && !node.children[0].hidden && !leads(node.children[0])) {
        // On the canvas it opens for as long as something in it is selected, so that all of it can be edited.
        const open = node.fold === 'open' || (!!editor && holds(node, editor.selected));
        const [first, ...rest] = node.children;
        return <div {...attrs} data-open={open} tabIndex={editor ? -1 : undefined}><summary tabIndex={-1}><Element node={first} inline={inline} editor={editor} sampleWidth={sampleWidth}/></summary>
            {open && rest.map(child => <Fragment key={child.id}><Element node={child} inline={inline} editor={editor} sampleWidth={sampleWidth}/>{' '}</Fragment>)}
        </div>;
    }
    const Container = containers.find(name => name === tag);
    if (!Container) return null;
    return <Container {...attrs} tabIndex={node.flow && ['logos','stories','products','slides','steps','rail'].includes(node.flow) ? 0 : editor ? -1 : undefined}>
        {/* A space after each, as in the page's HTML: links beside each other break there. */}
        {node.children.map(child => <Fragment key={child.id}><Element node={child} inline={inline} editor={editor} sampleWidth={sampleWidth}/>{' '}</Fragment>)}
        {node.masthead && <MobileMenu nodes={node.children} inline={inline}/>}
    </Container>;
}

export function Cards({ node, inline, render }: { node: Section; inline: Inline; render(child: Section): React.ReactNode }) {
    const rows = publishedCards(node, inline);
    if (!rows) return node.children.filter(child => !child.hidden).map(render);
    return rows.map(row => <article key={row.id} className="space-normal"><h3>{row.title}</h3><p>{row.caption}</p></article>);
}

// Only a card group needs to know which descendant is selected. Other
// unchanged sections can keep their existing DOM and editing callbacks.
const SectionView = memo(function SectionContent({ node, inline, size, selected, select, patch, editing }:
    Pick<Props, 'inline' | 'size' | 'selected' | 'select' | 'patch' | 'editing'> & { node: Section }) {
    node = resolved(node, inline);
    const Tag = node.type === 'image' ? 'figure' : node.type === 'card' ? 'article' : 'section';
    const image = pictureOf(inline, node.field);
    const styles = presentation(node, size);
    return <Tag className={edition(node)} key={node.id} data-node={node.id} data-kind={node.type} data-selected={node.id === selected} style={styles.box}
        onFocus={event => { event.stopPropagation(); select(node.id); }}
        onClick={event => { event.stopPropagation(); select(node.id); }}>
        {node.type === 'image' ? image && image.id === node.media
            ? <img tabIndex={0} style={styles.image} src={image.url} alt={node.decorative ? '' : node.alt ?? image.alt}
                width={image.width ?? undefined} height={image.height ?? undefined} />
            : <span><Missing image={image}/></span>
            : <Copy tag={node.type === 'card' ? 'h3' : node.type === 'hero' || node.type === 'article-header' ? 'h1' : 'h2'}
                value={node.field ? inline.published[node.field] ?? '' : node.title} locked={!!node.field}
                editing={editing} apply={title => patch(node.id, { title })} />}
        {node.type === 'card-group' ? <div className="cards" style={styles.grid}><Cards node={node} inline={inline} render={child =>
            <SectionView key={child.id} node={child} inline={inline} size={size} selected={selected}
                select={select} patch={patch} editing={editing}/>}/></div>
            : <Copy tag={node.type === 'image' ? 'figcaption' : 'p'} value={node.caption} locked={!!node.bindings?.caption}
                editing={editing} apply={caption => patch(node.id, { caption })} />}
        {node.type === 'cta' && <span className="preset-action">{node.label}</span>}
    </Tag>;
});

export function Canvas(props: Props) {
    const { tree, selected, inline, select, patch, size, width, zoom, editing } = props;
    const stage = useRef<HTMLDivElement>(null);
    const [available, setAvailable] = useState(width);
    useEffect(() => {
        const observer = new ResizeObserver(([entry]) => setAvailable(entry.contentRect.width));
        observer.observe(stage.current!);
        return () => observer.disconnect();
    }, []);
    const scale = zoom || Math.min(1, available / width);
    function render(node: Section) {
        if (node.hidden) return null;
        if (node.element) return <Element key={node.id} node={node} inline={inline} editor={props}/>;
        return <SectionView key={node.id} node={node} inline={inline} size={size}
            selected={node.type === 'card-group' || node.id === selected ? selected : ''}
            select={select} patch={patch} editing={editing}/>;
    }
    const { current, siblings, focus, inspect } = props;
    function move(slot: number) {
        if (!current) return;
        const next = insertSibling(tree, siblings, siblings.indexOf(current), slot);
        if (next !== tree) {
            props.update(next);
            requestAnimationFrame(() => {
                focus();
                stage.current?.querySelector('[data-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            });
        }
    }
    return <div className="sv-board" onKeyDown={event => {
        if (!current || props.active) return;
        if (event.key === 'Escape') focus();
        if (event.altKey && ['ArrowUp','ArrowDown'].includes(event.key)) {
            event.preventDefault();
            move(siblings.indexOf(current)+(event.key === 'ArrowUp' ? -1 : 2));
        }
    }}>
        {current && !props.active && <CanvasTools node={current} device={deviceAt(width, inline.widths)}
            {...{ stage, siblings, focus, inspect, scale, move, patch, tree, inline, width, size }} />}
        <div className="sv-stage" ref={stage} aria-label={t('Editable canvas')}>
            <div style={{ width, zoom: scale, margin: 'auto' }}>
                <div className="sve-layout sve-inline-page"><div className="sve-sheet">{tree.length ? tree.map(render) : <p className="sv-empty">{t('This page is empty. Add a section to start.')}</p>}</div></div>
            </div>
        </div>
    </div>;
}
