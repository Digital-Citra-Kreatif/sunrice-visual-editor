import { t } from '../lib/i18n.ts';
export type PageLink = { url: string; path: string; locale: string; title: string | null; current: boolean; task: 'review' | 'publish' | null };

const tasks = { review: t('to review'), publish: t('to publish') };

/** A title on one line, without the signs nobody sees: some of them turn the words after them around. Those that join letters stay. */
const clean = (title: string | null) => title?.replace(/[^\P{Cf}\u200c\u200d]/gu, '').replace(/[\p{Cc}\s]+/gu, ' ').trim() || null;

/** What to call a page in a question about it: its title in the CMS, with the address that tells two of them apart. */
export function pageTitle(page: { title: string | null; page: string }): string {
    return clean(page.title) ?? (page.page === '/' ? t('Home') : page.page);
}

export function pageName(page: PageLink): string {
    const name = clean(page.title) ?? (page.path === '/' ? t('Home') : page.path);
    return name + ' · ' + page.locale.toUpperCase() + (page.task ? ' · ' + tasks[page.task] : '');
}

/** Said before a page is approved or published while the media library still has to make smaller copies of its photos. */
export function largePhotos(count: number): string {
    return (count === 1 ? t('A smaller copy of 1 photo is not ready yet. Published now, the page keeps sending it to phones in full size, which is slow.')
        : t('Smaller copies of :count photos are not ready yet. Published now, the page keeps sending them to phones in full size, which is slow.', { count })) + ' '
        + t('Wait a few minutes, then reload before you approve or publish: an approval given earlier has to be given again once they are ready. If this message stays, you can still publish, and ask your developer whether the site’s queue is running.');
}

/** What the question before going back to an earlier version adds: the pictures that are gone since. */
export function missingPictures(preview: { data?: { notes?: string[] } } | null): string {
    if (!preview?.data) return '\n\n' + t('This version could not be drawn here, so check the page for missing pictures afterwards.');
    return preview.data.notes?.length ? '\n\n' + preview.data.notes.join('\n') : '';
}
