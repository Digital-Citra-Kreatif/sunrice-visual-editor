import { useState } from 'react';
import { LocalPicker } from './LocalPicker';
import { changePicture, pictureAt, type Picture, device, changeStyle, type StyledText } from './localDesign';
import type { LocalPage } from './localDocument';
import { leading, sizes, weights, type LocalDesign, type Typography } from './localDesign';
export type Selection = { kind: 'text' | 'images'; id: number };
export function DesignTools({
    doc,
    design,
    target,
    patch,
    width,
    picker,
}: {
    doc: LocalPage;
    width: number;
    picker?: string | null;
    design: LocalDesign;
    target: Selection | null;
    patch: (target: Selection, value: LocalDesign['images'][number] | StyledText | null | undefined) => void;
}) {
    const [specific, setSpecific] = useState(false);
    const photo = target?.kind === 'images' ? (design.images[target.id] ?? doc.images[target.id]) : null;
    const image = photo ? (specific ? pictureAt(photo, width) : { path: photo.path, alt: photo.alt }) : null;
    const replace = (picture: Picture | null) =>
        patch(
            target!,
            changePicture(doc.images[target!.id], design.images[target!.id], specific ? device(width) : 'All', picture),
        );
    const [individual, selectScope] = useState(false);
    const scope = individual ? device(width) : 'All';
    const existing = target?.kind === 'text' ? (design.text[target.id] ?? {}) : {};
    const { devices, ...base } = existing;
    const style = individual ? (devices?.[device(width)] ?? {}) : base;
    const update = (value: Typography | null) => patch(target!, changeStyle(existing, scope, value));
    function numeric(key: 'size' | 'line' | 'weight', label: string, choices: number[]) {
        return (
            <label>
                {label}
                <select
                    aria-label={label}
                    value={style[key] ?? ''}
                    onChange={(e) => update({ ...style, [key]: e.target.value ? Number(e.target.value) : undefined })}
                >
                    <option value="">
                        {individual ? 'Inherit' + (base[key] ? ' · ' + base[key] : '') : 'Original'}
                    </option>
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
                        Apply image to
                        <select
                            aria-label="Apply image to"
                            value={specific ? 'device' : 'all'}
                            onChange={(e) => setSpecific(e.target.value === 'device')}
                        >
                            <option value="all">All devices</option>
                            <option value="device">{device(width)} only</option>
                        </select>
                    </label>
                    <label>
                        Replace with
                        <select
                            aria-label="Replace with"
                            value={image.path}
                            onChange={(e) => replace({ ...image, path: e.target.value })}
                        >
                            {image.path.startsWith('@cms/') && (
                                <option value={image.path}>CMS #{image.path.split('/')[1]}</option>
                            )}
                            {Array.from(doc.assets.keys())
                                .filter((p) => !p.startsWith('@cms/'))
                                .map((path) => (
                                    <option key={path} value={path}>
                                        {path}
                                    </option>
                                ))}
                        </select>
                    </label>
                    {picker && (
                        <LocalPicker
                            key={target.id}
                            url={picker}
                            choose={({ path, data, alt }) => {
                                doc.assets.set(path, data);
                                replace({ path, alt });
                            }}
                        />
                    )}
                    <label>
                        Alt text
                        <input
                            maxLength={500}
                            value={image.alt}
                            onChange={(e) => replace({ ...image, alt: e.target.value })}
                        />
                    </label>
                    <button onClick={() => replace(null)}>Reset image</button>
                    {design.images[target.id]?.devices?.[device(width)] ? (
                        <small>{device(width)} image takes priority.</small>
                    ) : specific ? (
                        <small>Inherits the shared image.</small>
                    ) : null}
                </>
            ) : target ? (
                <>
                    <label>
                        Apply style to
                        <select
                            aria-label="Apply style to"
                            value={individual ? 'device' : 'all'}
                            onChange={(e) => selectScope(e.target.value === 'device')}
                        >
                            <option value="all">All devices</option>
                            <option value="device">{device(width)} only</option>
                        </select>
                    </label>
                    <label>
                        Color
                        <input
                            type="color"
                            value={style.color ?? base.color ?? '#000000'}
                            onChange={(e) => update({ ...style, color: e.target.value })}
                        />
                    </label>
                    {style.color && (
                        <button onClick={() => update({ ...style, color: undefined })}>
                            {individual ? 'Inherit color' : 'Original color'}
                        </button>
                    )}
                    {numeric('size', 'Size (px)', sizes)}
                    {numeric('weight', 'Weight', weights)}
                    {numeric('line', 'Line height', leading)}
                    <button onClick={() => update(null)}>Reset style</button>
                    {!individual && devices?.[device(width)] && <small>{device(width)} styles take priority.</small>}
                </>
            ) : (
                <span>Select text or an image to change its appearance.</span>
            )}
        </div>
    );
}
