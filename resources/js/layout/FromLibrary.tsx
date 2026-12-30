import { MediaPickerInput } from '@imajiner/admin-sdk/ui';
import { flushSync } from 'react-dom';
import { useId, useState, type SyntheticEvent } from 'react';
import type { Inline, Picture } from './model';
import { asPicture, libraryField, lookUp } from './pictures';
import { t } from '../lib/i18n.ts';

const images = ['image'];
const stop = (event: SyntheticEvent) => event.stopPropagation();

/**
 * The panel's own media library dialog: folders, search, pages of thumbnails and,
 * for those who may, upload. It answers an id; the picture is then looked up.
 * What pick answers runs once the picture is on the canvas.
 */
export function FromLibrary({ inline, label, pick }: { inline: Inline; label: string; pick(field: string, picture: Picture): void | (() => void) }) {
    const id = useId();
    const [error, setError] = useState('');
    if (!inline.mediaLibrary) return null;
    async function choose(chosen: number | number[] | null) {
        if (typeof chosen !== 'number') return;
        setError('');
        try {
            const items = await lookUp(inline.mediaLibrary!, [chosen]);
            const picture = asPicture(items.find(item => item.id === chosen), inline.locale);
            if (typeof picture === 'string') setError(picture);
            else {
                let then: void | (() => void);
                flushSync(() => {
                    inline.keep?.(picture);
                    then = pick(libraryField(picture.id), picture);
                });
                then!?.();
            }
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : t('The media library did not answer. Try again.'));
        }
    }
    // The dialog is drawn elsewhere on the page, but React still sends its events
    // through here: keep them from the canvas shortcuts.
    return <div className="sv-from-library" onKeyDown={stop} onClick={stop} onFocus={stop} onPointerDown={stop}>
        <span id={id + 'label'}>{label}</span>
        <MediaPickerInput id={id} triggerLabelId={id + 'label'} value={null} multiple={false} max={null} types={images} disabled={false} invalid={false} onChange={value => void choose(value)}/>
        {error && <p role="alert">{error}</p>}
    </div>;
}
