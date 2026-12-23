import type { LocalPage } from './localDocument';
import { leading, sizes, weights, type LocalDesign, type Typography } from './localDesign';
export type Selection = { kind: 'text' | 'images'; id: number };
export function DesignTools({
    doc,
    design,
    target,
    patch,
}: {
    doc: LocalPage;
    design: LocalDesign;
    target: Selection | null;
    patch: (target: Selection, value: LocalDesign['images'][number] | Typography | null | undefined) => void;
}) {
    const image = target?.kind === 'images' ? (design.images[target.id] ?? doc.images[target.id]) : null;
    const style = target?.kind === 'text' ? (design.text[target.id] ?? {}) : {};
    function numeric(key: 'size' | 'line' | 'weight', label: string, choices: number[]) {
        return (
            <label>
                {label}
                <select
                    aria-label={label}
                    value={style[key] ?? ''}
                    onChange={(e) =>
                        patch(target!, { ...style, [key]: e.target.value ? Number(e.target.value) : undefined })
                    }
                >
                    <option value="">Original</option>
                    {choices.map((n) => (
                        <option key={n} value={n}>
                            {n}
                        </option>
                    ))}
                </select>
            </label>
        );
    }
    return (
        <div className="sv-design-tools">
            {doc.images.length > 0 && (
                <label>
                    Image on page
                    <select
                        aria-label="Image on page"
                        value={image ? target!.id : ''}
                        onChange={(e) => {
                            if (e.target.value !== '') patch({ kind: 'images', id: +e.target.value }, undefined);
                        }}
                    >
                        <option value="">Choose image…</option>
                        {doc.images.map((pic, i) => (
                            <option key={i} value={i}>
                                {i + 1} · {pic.alt || pic.path}
                            </option>
                        ))}
                    </select>
                </label>
            )}
            {target && image ? (
                <>
                    <label>
                        Replace with
                        <select
                            aria-label="Replace with"
                            value={image.path}
                            onChange={(e) => patch(target, { ...image, path: e.target.value })}
                        >
                            {Array.from(doc.assets.keys(), (path) => (
                                <option key={path} value={path}>
                                    {path}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label>
                        Alt text
                        <input
                            maxLength={500}
                            value={image.alt}
                            onChange={(e) => patch(target, { ...image, alt: e.target.value })}
                        />
                    </label>
                    <button onClick={() => patch(target, null)}>Reset image</button>
                </>
            ) : target ? (
                <>
                    <label>
                        Color
                        <input
                            type="color"
                            value={style.color ?? '#000000'}
                            onChange={(e) => patch(target, { ...style, color: e.target.value })}
                        />
                    </label>
                    {numeric('size', 'Size (px)', sizes)}
                    {numeric('weight', 'Weight', weights)}
                    {numeric('line', 'Line height', leading)}
                    <button onClick={() => patch(target, null)}>Reset style</button>
                </>
            ) : (
                <span>Select text or an image to change its appearance.</span>
            )}
        </div>
    );
}
