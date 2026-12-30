import { useRef, useState, useEffect } from 'react';
import { listMedia, loadMedia, thumbnail, type Item } from './localMedia';
import { t } from '../lib/i18n.ts';

function Photo({ item }: { item: Item }) {
    const ref = useRef<HTMLSpanElement>(null);
    const [src, set] = useState<string>();
    useEffect(() => {
        const controller = new AbortController();
        const observer = new IntersectionObserver(([entry]) => {
            if (!entry.isIntersecting) return;
            observer.disconnect();
            const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
            void thumbnail(item, signal)
                .then((data) => {
                    if (!signal.aborted) set(data);
                })
                .catch(() => {
                    /* The filename remains selectable. */
                });
        });
        observer.observe(ref.current!);
        return () => {
            observer.disconnect();
            controller.abort();
        };
    }, [item]);
    return (
        <span className="sv-photo" ref={ref}>
            {src ? <img alt="" src={src} /> : item.mimeType.slice(6).toUpperCase()}
        </span>
    );
}
export function LocalPicker({
    url,
    choose,
}: {
    url: string;
    choose: (photo: Awaited<ReturnType<typeof loadMedia>>) => void;
}) {
    const modal = useRef<HTMLDialogElement>(null);
    const [data, results] = useState<Awaited<ReturnType<typeof listMedia>>>();
    const [query, type] = useState('');
    const [where, set] = useState({ search: '', folder: 0, page: 1 });
    const [busy, wait] = useState(false);
    const [error, fail] = useState('');
    const active = useRef<AbortController | null>(null);
    useEffect(() => () => active.current?.abort(), []);
    async function request(next: typeof where, id?: number) {
        active.current?.abort();
        const controller = (active.current = new AbortController());
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
        if (!id) results(undefined);
        wait(true);
        fail('');
        try {
            if (id) {
                const photo = await loadMedia(url, id, signal);
                if (!signal.aborted && modal.current?.open) {
                    choose(photo);
                    modal.current?.close();
                }
            } else {
                const items = await listMedia(
                    url,
                    {
                        search: next.search,
                        page: String(next.page),
                        ...(next.folder ? { folder: String(next.folder) } : {}),
                    },
                    signal,
                );
                if (!signal.aborted && modal.current?.open) {
                    results(items);
                    set(next);
                }
            }
        } catch {
            if (!controller.signal.aborted)
                fail(t('Image unavailable. Check access and choose a local PNG, JPEG or WebP up to 2 MB.'));
        } finally {
            if (!controller.signal.aborted) wait(false);
        }
    }
    return (
        <>
            <button
                type="button"
                onClick={() => {
                    modal.current?.showModal();
                    results(undefined);
                    void request(where);
                }}
            >
                {t('Media Library')}
            </button>
            <dialog
                className="sv-library sv-local-picker"
                aria-label={t('CMS images')}
                ref={modal}
                onCancel={(e) => e.stopPropagation()}
                onClose={(e) => {
                    e.stopPropagation();
                    active.current?.abort();
                    results(undefined);
                }}
            >
                <div className="sv-row">
                    <strong>{t('Media Library')}</strong>
                    <button type="button" onClick={() => modal.current?.close()}>
                        {t('Close library')}
                    </button>
                </div>
                <p>{t('Choose a photo for the selected scope. The original stays in the library.')}</p>
                <div className="sv-row">
                    <input
                        aria-label={t('Search images')}
                        type="search"
                        placeholder={t('Search all folders')}
                        maxLength={200}
                        value={query}
                        onChange={(e) => type(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                e.preventDefault();
                                if (!busy) void request({ search: query, folder: 0, page: 1 });
                            }
                        }}
                    />
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => request({ search: query, folder: 0, page: 1 })}
                    >
                        {t('Search')}
                    </button>
                    {(where.folder > 0 || where.search) && (
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                                type('');
                                void request({ search: '', folder: 0, page: 1 });
                            }}
                        >
                            {t('All folders')}
                        </button>
                    )}
                </div>
                {error && <p role="alert">{error}</p>}
                {busy && <p role="status">{t('Loading…')}</p>}
                <fieldset disabled={busy} className="sv-doc-edit">
                    {data?.folders?.map((f) => (
                        <button type="button" key={f.id} onClick={() => request({ search: '', page: 1, folder: f.id })}>
                            {t('Folder')} · {f.name}
                        </button>
                    ))}
                    {!busy && data && !data.items.length && <p>{t('No image of this page fits here.')}</p>}
                    <div className="sv-local-images">
                        {data?.items.map((i) => (
                            <button type="button" key={i.id} onClick={() => request(where, i.id)}>
                                <Photo key={i.thumbnail} item={i} />
                                <strong>{i.title || i.filename}</strong>
                                <small>
                                    {i.title ? i.filename + ' · ' : ''}
                                    {Math.ceil(i.size / 1024)} KB
                                </small>
                            </button>
                        ))}
                    </div>
                    {where.page > 1 && (
                        <button type="button" onClick={() => request({ ...where, page: where.page - 1 })}>
                            {t('Previous page')}
                        </button>
                    )}
                    {data?.nextPage && (
                        <button type="button" onClick={() => request({ ...where, page: where.page + 1 })}>
                            {t('Next page')}
                        </button>
                    )}
                </fieldset>
            </dialog>
        </>
    );
}
