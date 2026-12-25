import { pageName, type PageLink } from './pages';

/** The other pages someone works on, and what waits for them there. Unsaved work stays in the browser tab. */
export function PagePicker({ pages }: { pages: PageLink[] }) {
    return <select aria-label="Page" value={pages.find(page => page.current)?.url} onChange={event => location.assign(event.target.value)}>
        {pages.map(page => <option key={page.url} value={page.url}>{pageName(page)}</option>)}
    </select>;
}
