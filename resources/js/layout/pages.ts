export type PageLink = { url: string; path: string; locale: string; title: string | null; current: boolean; task: 'review' | 'publish' | null };

const tasks = { review: 'to review', publish: 'to publish' };

export function pageName(page: PageLink): string {
    const name = page.title ?? (page.path === '/' ? 'Home' : page.path);
    return name + ' · ' + page.locale.toUpperCase() + (page.task ? ' · ' + tasks[page.task] : '');
}

/** Said before a page is approved or published while the media library still has to make smaller copies of its photos. */
export function largePhotos(count: number): string {
    return (count === 1 ? 'A smaller copy of 1 photo is' : 'Smaller copies of ' + count + ' photos are') + ' not ready yet. Published now, the page keeps sending '
        + (count === 1 ? 'it' : 'them') + ' to phones in full size, which is slow. Wait a few minutes, then reload before you approve or publish: an approval given earlier has to be given again once they are ready. '
        + 'If this message stays, you can still publish, and ask your developer whether the site’s queue is running.';
}
