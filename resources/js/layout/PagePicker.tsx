import { pageName, type PageLink } from './pages';
import { t } from '../lib/i18n.ts';

/** The other pages someone works on, and what waits for them there. Unsaved work stays in the browser tab. */
export function PagePicker({ pages }: { pages: PageLink[] }) {
    return <select aria-label={t('Page')} value={pages.find(page => page.current)?.url} onChange={event => location.assign(event.target.value)}>
        {pages.map(page => <option key={page.url} value={page.url}>{pageName(page)}</option>)}
    </select>;
}
