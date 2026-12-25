import { useId, useInsertionEffect, useRef, type CSSProperties } from 'react';

// An imported layer's own styles, as a rule with the selector the published page gives them
// (Responsive::decorate). As inline styles they would win over the presets that win over them
// there, and the canvas would show something visitors never see.
let sheet: CSSStyleSheet | undefined;
const free: CSSStyleRule[] = [];

function claim(name: string): CSSStyleRule {
    const selector = '.sve-layout.sve-inline-page .sve-sheet .sv-element.' + name;
    const spare = free.pop();
    if (spare) {
        spare.selectorText = selector;
        return spare;
    }
    if (!sheet) {
        sheet = new CSSStyleSheet();
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    }
    const at = sheet.cssRules.length;
    sheet.insertRule(selector + '{}', at);
    return sheet.cssRules[at] as CSSStyleRule;
}

/** The class that gives one drawn layer these styles. They are there before the toolbar measures the layer. */
export function useCanvasStyle(style: CSSProperties): string {
    const name = 'sv-c-' + useId().replace(/\W/g, '');
    const rule = useRef<CSSStyleRule | null>(null);
    const text = Object.entries(style).map(([key, value]) => key.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase()) + ':' + value).join(';');
    useInsertionEffect(() => {
        const own = rule.current = claim(name);
        return () => {
            own.style.cssText = '';
            free.push(own);
            rule.current = null;
        };
    }, [name]);
    useInsertionEffect(() => {
        rule.current!.style.cssText = text;
    }, [name, text]);
    return name;
}
