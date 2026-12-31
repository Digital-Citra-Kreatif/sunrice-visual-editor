import { Button } from '@imajiner/admin-sdk/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { compare, drawnParts, type Drawn, type Outline, type Verdict } from './compare';
import { Sample } from './Library';
import { type Inline, type Section } from './model';
import { t } from '../lib/i18n.ts';

const screens = [[t('Computer'), 1440], [t('Tablet'), 820], [t('Mobile'), 390]] as const;

/** What the comparison knows, and what only someone who looks can tell. It stands under every result. */
const checked = t('Measured were the length of the page, where its photos and texts stand, and the size, colour and weight of the letters. Backgrounds, shadows, drawings, the menu and what a script adds were not. Look at Computer and at Mobile below, from top to bottom. Once the draft is made, open its phone menu under Compare.');

/** Waits until every photo is there, or can't be; a page without them has another length. */
async function settled(root: Element) {
    await Promise.race([
        Promise.all(Array.from(root.querySelectorAll('img'), img => { img.loading = 'eager'; return img.decode().catch(() => undefined); })),
        new Promise(done => setTimeout(done, 10000)),
    ]);
    await document.fonts.ready;
    await new Promise(done => requestAnimationFrame(() => setTimeout(done)));
}

/** The parts of the outline as this drawing of the page has them. */
function read(root: HTMLElement, plan: Outline, ids: (string | undefined)[]): Drawn {
    const parts = new Map(Array.from(root.querySelectorAll('[data-part]'), el => [el.getAttribute('data-part'), el]));
    return drawnParts(root.querySelector('.sve-sheet')!, plan.spots.map((spot, n) => [spot.kind, ids[n] === undefined ? undefined : parts.get(ids[n])]));
}

/**
 * The file and the new page beside each other. It draws the new page on the three screens, out of
 * sight, and says where it differs from the file.
 */
export function LookCompare({ html, plan, own, tree, inline, judged }: {
    /** The page of the file, inert. */
    html: string;
    plan?: Outline;
    /** Whether someone chose to keep the CSS of the file, which is not measured. */
    own?: boolean;
    tree: Section[];
    inline: Inline;
    judged(verdict: Verdict | undefined): void;
}) {
    const stage = useRef<HTMLDivElement>(null);
    const view = useRef<HTMLDivElement>(null);
    const [verdict, setVerdict] = useState<Verdict>();
    const [screen, show] = useState(0);
    const [room, setRoom] = useState(300);
    const ids = useMemo(() => plan?.spots.map(({ path }) => path.reduce<Section | undefined>((node, n) => node?.children[n], tree[0])?.id) ?? [], [plan, tree]);
    useEffect(() => {
        const observer = new ResizeObserver(([entry]) => setRoom(Math.max(120, (entry.contentRect.width - 16) / 2)));
        observer.observe(view.current!);
        return () => observer.disconnect();
    }, []);
    useEffect(() => {
        let gone = false;
        setVerdict(undefined);
        judged(undefined);
        if (!plan) return;
        void (async () => {
            const pages = Array.from(stage.current!.children) as HTMLElement[];
            await Promise.all(pages.map(settled));
            if (gone) return;
            let result: Verdict;
            try { result = compare(plan, pages.map(page => read(page, plan, ids))); }
            catch { result = { level: 'far', lines: [t('The comparison did not finish. Compare the two pictures yourself.')], sections: [] }; }
            setVerdict(result);
            judged(result);
        })();
        return () => { gone = true; };
    }, [plan, tree]);
    const [, width] = screens[screen];
    const scale = Math.min(1, room / width);
    const length = plan?.lengths[screen] ?? 6000;
    return <div className="sv-look">
        {!plan && own ? <div className="sv-look-verdict" data-level="check" role="status"><p><strong>{t('The new page keeps the file’s own CSS, so it was not compared for you.')}</strong></p><p>{t('Look at both pictures on every screen before you go on.')}</p></div>
            : !plan ? <div className="sv-look-verdict" data-level="far" role="alert"><p><strong>{t('The new page could not be compared with your file.')}</strong></p><p>{t('Its colours, sizes and columns could not be read. Look at both pictures before you go on: the new page may look very different.')}</p></div>
            : !verdict ? <p role="status">{t('Comparing the new page with your file…')}</p>
            : <div className="sv-look-verdict" data-level={verdict.level} role={verdict.level === 'far' ? 'alert' : 'status'}>
                <p><strong>{verdict.level === 'far' ? t('The new page does not look like your file.') : verdict.level === 'check' ? t('The new page looks like your file, but not everywhere.') : t('No large difference was measured. That is no approval: compare the two pages yourself.')}</strong></p>
                {verdict.level === 'far' && <p>{t('Import it only if you want to rebuild those parts on the canvas.')}</p>}
                {verdict.lines.length > 0 && <ul>{verdict.lines.slice(0, 8).map(line => <li key={line}>{line}</li>)}</ul>}
                {verdict.lines.length > 8 && <p>{verdict.lines.length === 9 ? t('And 1 more photo.') : t('And :count more photos.', { count: verdict.lines.length - 8 })}</p>}
                {verdict.sections.length > 0 && <><p>{verdict.sections.length === 1 ? t('Look at this section first:') : t('Look at these sections first:')}</p>
                    <ul>{verdict.sections.slice(0, 6).map(({ name, why }) => <li key={name}><strong>{name}</strong>: {why}.</li>)}</ul>
                    {verdict.sections.length > 6 && <p>{verdict.sections.length === 7 ? t('And 1 more section.') : t('And :count more sections.', { count: verdict.sections.length - 6 })}</p>}</>}
                <p>{checked}</p>
            </div>}
        <div className="sv-look-screens" role="group" aria-label={t('Screen')}>{screens.map(([name], i) => <Button variant="outline" size="sm" type="button" key={name} aria-pressed={screen === i} onClick={() => show(i)}>{name}</Button>)}</div>
        <div className="sv-look-pair" ref={view} role="region" tabIndex={0} aria-label={t('Your file and the new page beside each other')}>
            <figure><figcaption>{t('Your file')}</figcaption><div style={{ height: length * scale }}>
                <iframe title={t('Your file')} sandbox="" referrerPolicy="no-referrer" tabIndex={-1} srcDoc={html} style={{ width, height: length, transform: 'scale(' + scale + ')' }}/>
            </div></figure>
            <figure><figcaption>{t('The new page')}</figcaption><div inert style={{ zoom: scale, width }}><Sample node={tree} inline={inline} at={width}/></div></figure>
        </div>
        {plan && !verdict && <div className="sv-look-stage" ref={stage} inert aria-hidden="true">{screens.map(([name, width]) => <div key={name} style={{ width }}><Sample node={tree} inline={inline} at={width}/></div>)}</div>}
    </div>;
}
