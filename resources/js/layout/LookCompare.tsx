import { useEffect, useMemo, useRef, useState } from 'react';
import { compare, type Drawn, type Outline, type Verdict } from './compare';
import { Sample } from './Library';
import { type Inline, type Section } from './model';

const screens = [['Computer', 1440], ['Tablet', 820], ['Phone', 390]] as const;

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
    const page = root.querySelector('.sve-sheet')!.getBoundingClientRect();
    const parts = new Map(Array.from(root.querySelectorAll('[data-part]'), el => [el.getAttribute('data-part'), el]));
    return { length: page.height, boxes: plan.spots.map((_, n) => {
        const el = ids[n] && parts.get(ids[n]);
        if (!el || !el.checkVisibility()) return undefined;
        // A photo that did not load takes its room, and shows nothing.
        const photo = plan.spots[n].kind === 'photo' ? el.querySelector('img') ?? el : undefined;
        if (photo instanceof HTMLImageElement && !photo.naturalWidth) return undefined;
        const own = el.getBoundingClientRect();
        return own.width >= 1 ? { x: own.x - page.x, y: own.y - page.y, width: own.width, height: own.height } : undefined;
    }) };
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
            catch { result = { level: 'far', lines: ['The comparison did not finish. Compare the two pictures yourself.'], sections: [] }; }
            setVerdict(result);
            judged(result);
        })();
        return () => { gone = true; };
    }, [plan, tree]);
    const [, width] = screens[screen];
    const scale = Math.min(1, room / width);
    const length = plan?.lengths[screen] ?? 6000;
    return <div className="sv-look">
        {!plan && own ? <div className="sv-look-verdict" data-level="check" role="status"><p><strong>The new page keeps the file’s own CSS, so it was not compared for you.</strong></p><p>Look at both pictures on every screen before you go on.</p></div>
            : !plan ? <div className="sv-look-verdict" data-level="far" role="alert"><p><strong>The new page could not be compared with your file.</strong></p><p>Its colours, sizes and columns could not be read. Look at both pictures before you go on: the new page may look very different.</p></div>
            : !verdict ? <p role="status">Comparing the new page with your file…</p>
            : <div className="sv-look-verdict" data-level={verdict.level} role={verdict.level === 'far' ? 'alert' : 'status'}>
                <p><strong>{verdict.level === 'far' ? 'The new page does not look like your file.' : verdict.level === 'check' ? 'The new page looks like your file, but not everywhere.' : 'The new page is as long as your file, and its photos and sections stand where they did.'}</strong></p>
                {verdict.level === 'far' && <p>Import it only if you want to rebuild those parts on the canvas.</p>}
                {verdict.level === 'close' && <p>Letters can differ where this site does not have the fonts of the file, and what a script adds to the file is in neither picture. Compare the two.</p>}
                {verdict.lines.length > 0 && <ul>{verdict.lines.slice(0, 8).map(line => <li key={line}>{line}</li>)}</ul>}
                {verdict.lines.length > 8 && <p>And {verdict.lines.length === 9 ? '1 more photo' : verdict.lines.length - 8 + ' more photos'}.</p>}
                {verdict.sections.length > 0 && <><p>Look at {verdict.sections.length === 1 ? 'this section' : 'these sections'} first:</p>
                    <ul>{verdict.sections.slice(0, 6).map(({ name, why }) => <li key={name}><strong>{name}</strong>: {why}.</li>)}</ul>
                    {verdict.sections.length > 6 && <p>And {verdict.sections.length === 7 ? '1 more section' : verdict.sections.length - 6 + ' more sections'}.</p>}</>}
            </div>}
        <div className="sv-look-screens" role="group" aria-label="Screen">{screens.map(([name], i) => <button type="button" key={name} aria-pressed={screen === i} onClick={() => show(i)}>{name}</button>)}</div>
        <div className="sv-look-pair" ref={view} role="region" tabIndex={0} aria-label="Your file and the new page beside each other">
            <figure><figcaption>Your file</figcaption><div style={{ height: length * scale }}>
                <iframe title="Your file" sandbox="" referrerPolicy="no-referrer" tabIndex={-1} srcDoc={html} style={{ width, height: length, transform: 'scale(' + scale + ')' }}/>
            </div></figure>
            <figure><figcaption>The new page</figcaption><div inert style={{ zoom: scale, width }}><Sample node={tree} inline={inline} at={width}/></div></figure>
        </div>
        {plan && !verdict && <div className="sv-look-stage" ref={stage} inert aria-hidden="true">{screens.map(([name, width]) => <div key={name} style={{ width }}><Sample node={tree} inline={inline} at={width}/></div>)}</div>}
    </div>;
}
