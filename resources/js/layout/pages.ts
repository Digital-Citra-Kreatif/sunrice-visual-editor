export type PageLink = { url: string; path: string; locale: string; title: string | null; current: boolean; task: 'review' | 'publish' | null };

const tasks = { review: 'to review', publish: 'to publish' };

export function pageName(page: PageLink): string {
    const name = page.title ?? (page.path === '/' ? 'Home' : page.path);
    return name + ' · ' + page.locale.toUpperCase() + (page.task ? ' · ' + tasks[page.task] : '');
}
