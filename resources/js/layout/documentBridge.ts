// Serialized into the isolated edit frame. Keep this function self-contained.
// Only the parent can supply the private port, and only plain text leaves it.
function bridge() {
    window.addEventListener('message', function connect(event) {
        if (event.source !== window.parent || event.data !== 'sunrice-edit' || event.ports.length !== 1) return;
        window.removeEventListener('message', connect);
        const port = event.ports[0];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_COMMENT);
        const nodes = new Map<Node, number>();
        const changes = new Map<number, string>();
        while (walker.nextNode()) {
            const marker = walker.currentNode;
            const match = /^sv-text-(\d+)$/.exec(marker.nodeValue || '');
            if (match && marker.nextSibling?.nodeType === 3) nodes.set(marker.nextSibling, Number(match[1]));
        }
        if (!nodes.size) return;
        let current: HTMLSpanElement | null = null;
        let commit: (() => void) | null = null;
        let last = -1;
        let invalid = false;
        function start(node: Node) {
            const index = nodes.get(node);
            if (index === undefined || current || !node.parentElement) return;
            const before = node.textContent || '';
            const field = document.createElement('span');
            field.contentEditable = 'plaintext-only';
            if (field.contentEditable !== 'plaintext-only') return;
            field.setAttribute('role', 'textbox');
            field.setAttribute('aria-label', 'Edit website text');
            field.spellcheck = false;
            const single = !node.parentElement.childElementCount && node.parentElement.childNodes.length === 2;
            field.style.cssText =
                'font:inherit!important;color:inherit!important;letter-spacing:inherit!important;display:' +
                (single ? 'block' : 'inline') +
                '!important;margin:0!important;padding:0!important;border:none!important;position:static!important;background:transparent!important;outline:2px solid #00886e!important;outline-offset:3px!important;white-space:pre-wrap!important;-webkit-user-modify:read-write-plaintext-only!important';
            field.textContent = before;
            node.parentElement.replaceChild(field, node);
            current = field;
            let cancel = false;
            field.onkeydown = (e) => {
                if (!e.isComposing && (e.key === 'Escape' || e.key === 'Enter')) {
                    e.preventDefault();
                    cancel = e.key === 'Escape';
                    field.blur();
                }
            };
            commit = field.onblur = () => {
                if (current !== field) return;
                commit = null;
                const text = field.textContent ?? '';
                if (!cancel && text !== before) {
                    if (text.trim() && text.length <= 10000) {
                        node.textContent = text;
                        invalid = false;
                        changes.set(index, text);
                        last = index;
                        port.postMessage({ count: changes.size });
                    } else {
                        invalid = true;
                        port.postMessage({ invalid: true });
                    }
                }
                field.replaceWith(node);
                current = null;
            };
            field.focus();
            window.getSelection()?.selectAllChildren(field);
        }
        document.addEventListener('drop', (e) => e.preventDefault(), true);
        document.addEventListener('click', (e) => {
            if (!(e.target instanceof Element) || current) return;
            const candidates = Array.from(e.target.childNodes).filter((n) => nodes.has(n));
            if (candidates.length === 1 && !e.target.childElementCount) {
                e.preventDefault();
                start(candidates[0]);
                return;
            }
            const range = document.createRange();
            for (const n of candidates) {
                range.selectNodeContents(n);
                if (
                    Array.from(range.getClientRects()).some(
                        (r) =>
                            r.left <= e.clientX && e.clientX <= r.right && r.top <= e.clientY && e.clientY <= r.bottom,
                    )
                ) {
                    e.preventDefault();
                    start(n);
                    return;
                }
            }
        });
        port.onmessage = (e) => {
            if (e.data === 'apply') {
                commit?.();
                if (invalid) {
                    invalid = false;
                    port.postMessage({ retry: true });
                    return;
                }
                port.postMessage({ edits: Array.from(changes), last });
            }
        };
        port.postMessage({ ready: true });
    });
}
export const documentBridge = '(' + bridge.toString() + ')()';
