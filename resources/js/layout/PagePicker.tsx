import { Choice, Option } from './Choice';
import { pageName, type PageLink } from './pages';
import { t } from '../lib/i18n.ts';

/** The other pages someone works on, and what waits for them there. Unsaved work stays in the browser tab. */
export function PagePicker({ pages }: { pages: PageLink[] }) {
    return <Choice className="sv-page" aria-label={t('Page')} value={pages.find(page => page.current)?.url} onChange={nextValue => location.assign(nextValue)}>
        {pages.map(page => <Option key={page.url} value={page.url}>{pageName(page)}</Option>)}
    </Choice>;
}
