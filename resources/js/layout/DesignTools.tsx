import { useState } from 'react';
import { LocalPicker } from './LocalPicker';
import { changePicture, pictureAt, type Picture, device, changeStyle, type StyledText } from './localDesign';
import type { LocalPage } from './localDocument';
import { leading, sizes, weights, type LocalDesign, type Typography } from './localDesign';
import { t } from '../lib/i18n.ts';
import { deviceNames } from './names';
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
    const onlyHere = { Desktop: t('Desktop only'), Tablet: t('Tablet only'), Phone: t('Mobile only') }[device(width)];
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
                        {individual ? t('Same as all devices') + (base[key] ? ' · ' + base[key] : '') : t('Original')}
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
                    {t('Image on page')}
                    <select
                        aria-label={t('Image on page')}
                        value={image ? target!.id : ''}
                        onChange={(e) => {
                            if (e.target.value !== '') patch({ kind: 'images', id: +e.target.value }, undefined);
                        }}
                    >
                        <option value="">{t('Choose image…')}</option>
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
                        {t('Apply image to')}
                        <select
                            aria-label={t('Apply image to')}
                            value={specific ? 'device' : 'all'}
                            onChange={(e) => setSpecific(e.target.value === 'device')}
                        >
                            <option value="all">{t('All devices')}</option>
                            <option value="device">{onlyHere}</option>
                        </select>
                    </label>
                    <label>
                        {t('Replace with')}
                        <select
                            aria-label={t('Replace with')}
                            value={image.path}
                            onChange={(e) => replace({ ...image, path: e.target.value })}
                        >
                            {image.path.startsWith('@cms/') && (
                                <option value={image.path}>{t('From the media library')} · #{image.path.split('/')[1]}</option>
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
                        {t('Alt text')}
                        <input
                            maxLength={500}
                            value={image.alt}
                            onChange={(e) => replace({ ...image, alt: e.target.value })}
                        />
                    </label>
                    <button onClick={() => replace(null)}>{t('Reset image')}</button>
                    {design.images[target.id]?.devices?.[device(width)] ? (
                        <small>{t('The image for :device counts here.', { device: deviceNames[device(width).toLowerCase() as keyof typeof deviceNames].toLowerCase() })}</small>
                    ) : specific ? (
                        <small>{t('Shows the image for all screens.')}</small>
                    ) : null}
                </>
            ) : target ? (
                <>
                    <label>
                        {t('Apply style to')}
                        <select
                            aria-label={t('Apply style to')}
                            value={individual ? 'device' : 'all'}
                            onChange={(e) => selectScope(e.target.value === 'device')}
                        >
                            <option value="all">{t('All devices')}</option>
                            <option value="device">{onlyHere}</option>
                        </select>
                    </label>
                    <label>
                        {t('Color')}
                        <input
                            type="color"
                            value={style.color ?? base.color ?? '#000000'}
                            onChange={(e) => update({ ...style, color: e.target.value })}
                        />
                    </label>
                    {style.color && (
                        <button onClick={() => update({ ...style, color: undefined })}>
                            {individual ? t('Inherit color') : t('Original color')}
                        </button>
                    )}
                    {numeric('size', t('Size (px)'), sizes)}
                    {numeric('weight', t('Font weight'), weights)}
                    {numeric('line', t('Line height'), leading)}
                    <button onClick={() => update(null)}>{t('Reset style')}</button>
                    {!individual && devices?.[device(width)] && <small>{t('The style for :device counts here.', { device: deviceNames[device(width).toLowerCase() as keyof typeof deviceNames].toLowerCase() })}</small>}
                </>
            ) : (
                <span>{t('Select text or an image to change its appearance.')}</span>
            )}
        </div>
    );
}
