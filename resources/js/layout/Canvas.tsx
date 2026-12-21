import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { inherited, type Inline, type Section, type Size } from './model';

type Props = {
    tree: Section[];
    inline: Inline;
    selected: string;
    select(id: string): void;
    patch(id: string, data: Partial<Section>): void;
    size: Size;
    width: number;
    zoom: number;
    editing(active: boolean): void;
};

function Copy({ tag: Tag, value, locked, apply, editing }: {
    tag: 'h1' | 'h2' | 'h3' | 'p' | 'figcaption';
    value: string;
    locked?: boolean;
    apply(text: string): void;
    editing(active: boolean): void;
}) {
    const ref = useRef<HTMLHeadingElement & HTMLParagraphElement>(null);
    const [active, setActive] = useState(false);
    const caption = Tag === 'p' || Tag === 'figcaption';
    const label = caption ? 'Caption' : 'Heading';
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
    return <Tag ref={ref} tabIndex={0} role={active ? 'textbox' : undefined}
        data-locked={!!locked} data-placeholder={locked ? 'Published field' : 'Add ' + label.toLowerCase()}
        aria-label={active || !value ? label : undefined} title={locked ? 'Published field · Edit in CMS' : 'Double-click or press Enter to edit'}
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

export function Canvas({ tree, selected, inline, select, patch, size, width, zoom, editing }: Props) {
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
        const Tag = node.type === 'image' ? 'figure' : node.type === 'card' ? 'article' : 'section';
        const image = inline.images[node.field ?? ''];
        const styles = presentation(node, size);
        return <Tag className={edition(node)} key={node.id} data-node={node.id} data-kind={node.type} data-selected={node.id === selected} style={styles.box}
            onFocus={event => { event.stopPropagation(); select(node.id); }}
            onClick={event => { event.stopPropagation(); select(node.id); }}>
            {node.type === 'image' ? image && image.id === node.media
                ? <img tabIndex={0} style={styles.image} src={image.url} alt={node.decorative ? '' : node.alt ?? image.alt}
                    width={image.width ?? undefined} height={image.height ?? undefined} />
                : <span>Choose a published image</span>
                : <Copy tag={node.type === 'card' ? 'h3' : node.type === 'hero' || node.type === 'article-header' ? 'h1' : 'h2'}
                    value={node.field ? inline.published[node.field] ?? '' : node.title} locked={!!node.field}
                    editing={editing} apply={title => patch(node.id, { title })} />}
            {node.type === 'card-group' ? <div className="cards" style={styles.grid}>{node.children.map(render)}</div>
                : <Copy tag={node.type === 'image' ? 'figcaption' : 'p'} value={node.caption}
                    editing={editing} apply={caption => patch(node.id, { caption })} />}
            {node.type === 'cta' && <span className="preset-action">{node.label}</span>}
        </Tag>;
    }
    return <div className="sv-stage" ref={stage} aria-label="Editable canvas">
        <div style={{ width, zoom: scale, margin: 'auto' }}>
            <div className="sve-layout sve-inline-page"><div className="sve-sheet">{tree.map(render)}</div></div>
        </div>
    </div>;
}
