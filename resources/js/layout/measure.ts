// What the browser makes of the file: where things stand and how they look, on three screens.
// The copy that is measured is the inert one of the local preview: no scripts, no requests.

export type Look = {
    x: number; y: number; width: number; height: number;
    /** Out of the flow: what lies over something else takes no place in a row. */
    loose: boolean;
    /** How a picture is made itself, as height over width. */
    ratio?: number;
    style: Record<string, string>;
};
/** Desktop, tablet, phone. Without a look, the element isn't seen on that screen. */
export type Looks = [Look | undefined, Look | undefined, Look | undefined];

const read = ['color', 'background-color', 'background-image', 'background-clip', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-transform',
    'text-align', 'text-decoration-line', 'max-width', 'display', 'justify-content', 'align-items', 'object-fit', 'object-position', 'box-shadow',
    ...['top', 'right', 'bottom', 'left'].flatMap(side => ['padding-' + side, 'border-' + side + '-width', 'border-' + side + '-style', 'border-' + side + '-color']),
    'border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius'] as const;

let pixel: CanvasRenderingContext2D | null | undefined;
/** Colours in the newer ways of writing them, as the red, green and blue they come to. */
function plain(value: string): string {
    return value.replace(/\b(?:oklch|oklab|lch|lab|color)\([^()]*\)/g, color => {
        pixel ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
        if (!pixel) return color;
        pixel.clearRect(0, 0, 1, 1);
        pixel.fillStyle = '#000000';
        pixel.fillStyle = color;
        pixel.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = pixel.getImageData(0, 0, 1, 1).data;
        return a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${Math.round(a / 255 * 100) / 100})`;
    });
}

export async function measure(html: string, order: Element[], widths: { phone: number | null; tablet: number | null }): Promise<{ looks: Map<Element, Looks>; page: Looks }> {
    const frame = document.createElement('iframe');
    // Same origin to read it, and nothing else: scripts, forms and popups stay off.
    frame.setAttribute('sandbox', 'allow-same-origin');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    Object.assign(frame.style, { position: 'fixed', left: '-9999px', top: '0', width: '1440px', height: '900px', border: '0', visibility: 'hidden' });
    const looks = new Map<Element, Looks>();
    const page: Looks = [undefined, undefined, undefined];
    try {
        await new Promise<void>((done, fail) => {
            const late = setTimeout(() => fail(Error('The page took too long to draw.')), 15000);
            frame.onload = () => { clearTimeout(late); done(); };
            frame.srcdoc = html;
            document.body.append(frame);
        });
        const inner = frame.contentDocument!;
        const view = frame.contentWindow!;
        // A picture that can't be read has no size. That is no reason to stop.
        await Promise.race([
            Promise.all([inner.fonts.ready, ...Array.from(inner.images, img => img.decode().catch(() => undefined))]),
            new Promise(done => setTimeout(done, 5000)),
        ]);
        // On its way from one look to the next, a part would still have that of the wider screen.
        const still = new (view as unknown as typeof globalThis).CSSStyleSheet();
        still.replaceSync('*,*::before,*::after{transition:none!important;animation:none!important}');
        inner.adoptedStyleSheets = [still];
        // A rule of the file can be just as strong. Nothing in it is stronger than this.
        for (const el of inner.querySelectorAll<HTMLElement>('*')) for (const name of ['transition', 'animation']) el.style.setProperty(name, 'none', 'important');
        const tablet = widths.tablet ?? 1023;
        for (const [at, width] of [1440, Math.min(820, tablet), Math.min(390, widths.phone ?? 767)].entries()) {
            frame.style.width = width + 'px';
            await new Promise(done => setTimeout(done));
            const look = (el: Element, always = false): Look | undefined => {
                const box = el.getBoundingClientRect();
                if (!always && (box.width < 1 || box.height < 1)) return;
                const style = view.getComputedStyle(el);
                if (!always && style.visibility !== 'visible') return;
                const image = el.localName === 'img' ? el as HTMLImageElement : undefined;
                return {
                    x: box.x, y: box.y, width: box.width, height: box.height,
                    loose: style.position === 'absolute' || style.position === 'fixed',
                    ...(image?.naturalWidth ? { ratio: image.naturalHeight / image.naturalWidth } : {}),
                    style: Object.fromEntries(read.map(name => [name, plain(style.getPropertyValue(name))])),
                };
            };
            // Also without a height of its own, when all that is in it floats.
            page[at] = look(inner.body, true);
            const back = view.getComputedStyle(inner.documentElement).backgroundColor;
            if (page[at] && /^rgba\(.*, 0\)$|^transparent$/.test(page[at].style['background-color'])) page[at].style['background-color'] = back;
            for (const el of inner.querySelectorAll('[data-sv-n]')) {
                const source = order[Number(el.getAttribute('data-sv-n'))];
                if (!source) continue;
                const found = look(el);
                if (!found) continue;
                const all = looks.get(source) ?? [undefined, undefined, undefined];
                all[at] = found;
                looks.set(source, all);
            }
        }
        return { looks, page };
    } finally {
        frame.remove();
    }
}
