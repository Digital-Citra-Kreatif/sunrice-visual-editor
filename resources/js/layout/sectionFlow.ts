import type { Section } from './model';

// Infer structure only. Never run a selector supplied by a document.
export class SectionFlow {
    private scroll = new Set<string>();
    private backdrops = new Set<string>();
    private gradients = new Set<string>();

    inspect(selector: string, style: CSSStyleDeclaration) {
        if (style.position === 'absolute') {
            const image = /^\.([\w-]{1,40})(?: > | )img$/.exec(selector);
            if (image) this.backdrops.add(image[1]);
        }
        if (style.overflowX === 'auto' || style.overflowX === 'scroll') {
            const attribute = /^\[(data-[\w-]{1,40})\]$/.exec(selector);
            if (attribute) this.scroll.add(attribute[1]);
            if (/^\.[\w-]{1,40}$/.test(selector)) this.scroll.add(selector);
        }
        if (/^\.[\w-]{1,40}$/.test(selector) && style.backgroundImage.startsWith('linear-gradient('))
            this.gradients.add(selector.slice(1));
    }

    choose(el: Element, next: HTMLElement): Section['flow'] {
        const tag = el.localName;
        if (!/^(footer|dl|ul|ol|div|section)$/.test(tag)) return;
        const children = Array.from(next.children);
        if (!children.length || next.dataset.cover) return;
        if (tag === 'section' && children.length === 1 && children[0].matches('[data-flow="slides"],[data-flow="metrics"]')) return 'flush';
        if (tag === 'footer' && next.querySelector('nav')) return 'directory';
        if (tag === 'dl' && children.length > 1) {
            if (children.every((c) => c.localName === 'div')) return 'metrics';
            if (children.length % 2 === 0 && children.every((c) => c.localName === 'p')) return 'facts';
        }
        if (tag === 'ul' || tag === 'ol') {
            if (children.length < 2 || !children.every((c) => c.localName === 'div')) return;
            const rail =
                Array.from(el.attributes).some((a) => this.scroll.has(a.name)) ||
                Array.from(el.classList).some((c) => this.scroll.has('.' + c));
            if (children.every((c) => c.querySelector('[data-flow="facts"]') && c.querySelector('img')))
                return 'records';
            if (rail && children.every((c) => c.querySelector('article h3'))) return 'steps';
            if (rail && children.every((c) => c.querySelector('img'))) {
                if (children.every((c) => c.childElementCount === 2 &&
                    c.firstElementChild?.localName === 'img' && c.lastElementChild?.localName === 'div'))
                    return children.every((c) => c.querySelector('h2')) ? 'slides' : 'stories';
                if (children.every((c) => c.querySelector('h3'))) return 'products';
            }
            if (
                children.every((c) => c.childElementCount === 1 && c.firstElementChild?.localName === 'p') &&
                el.querySelector('svg')
            )
                return 'logos';
        }
        if (
            tag === 'div' &&
            Array.from(el.classList).some((c) => this.gradients.has(c)) &&
            next.querySelector('[data-flow="slides"]')
        )
            return 'stage';
        if (children[0].localName !== 'img' || !next.querySelector('h2')) return;
        const hasBackdrop = (element: Element | null) =>
            element && Array.from(element.classList).some((c) => this.backdrops.has(c));
        if (tag === 'section' && hasBackdrop(el)) return next.querySelector('h3') ? 'services' : 'banner';
        if (tag === 'div' && children.length === 2 && hasBackdrop(el.parentElement)) return 'feature';
    }
}
