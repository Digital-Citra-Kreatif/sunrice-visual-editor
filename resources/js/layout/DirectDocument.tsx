import { useEffect, useRef, useState } from 'react';

export function DirectDocument({
    html,
    values,
    width,
    resize,
    finish,
    cancel,
}: {
    html: string;
    values: string[];
    width: number;
    resize(n: number): void;
    finish(next: string[], last: number): void;
    cancel(): void;
}) {
    const holder = useRef<HTMLDivElement>(null);
    const port = useRef<MessagePort | null>(null);
    const [scale, zoom] = useState(1);
    const [ready, enable] = useState(false);
    const [count, note] = useState(0);
    const [error, fail] = useState('');
    const [busy, wait] = useState(false);
    useEffect(() => {
        const observer = new ResizeObserver(([entry]) => {
            if (entry.contentRect.width) zoom(Math.min(1, entry.contentRect.width / width));
        });
        observer.observe(holder.current!);
        return () => observer.disconnect();
    }, [width]);
    useEffect(
        () => () => {
            port.current?.close();
            port.current = null;
        },
        [],
    );
    useEffect(() => {
        if (ready && !busy) return;
        const timer = setTimeout(() => {
            fail('Editor unavailable. Discard this session and use the text panel.');
            wait(false);
        }, 10000);
        return () => clearTimeout(timer);
    }, [ready, busy]);
    const applying = useRef(false);
    function connect(frame: HTMLIFrameElement) {
        port.current?.close();
        const channel = new MessageChannel();
        const local = channel.port1;
        port.current = local;
        local.onmessage = ({ data }) => {
            if (local !== port.current || !data) return;
            if (data.ready === true) {
                enable(true);
                fail('');
                return;
            }
            if (data.invalid === true) {
                fail('Empty or oversized edit reverted. Use 1–10,000 characters.');
                return;
            }
            if (Number.isInteger(data.count)) {
                note(data.count);
                fail('');
                return;
            }
            if (!applying.current) return;
            applying.current = false;
            wait(false);
            if (data.retry === true) {
                fail('Invalid edit reverted. Check the page and apply again.');
                return;
            }
            try {
                const { edits, last } = data;
                if (!Array.isArray(edits) || edits.length > values.length) throw Error();
                const next = values.slice();
                for (const [i, text] of edits) {
                    if (
                        !Number.isInteger(i) ||
                        i < 0 ||
                        i >= next.length ||
                        typeof text !== 'string' ||
                        !text.trim() ||
                        text.length > 10000
                    )
                        throw Error();
                    next[i] = text;
                }
                if (next.join('').length > 250000) throw Error();
                finish(next, Number.isInteger(last) && last >= 0 && last < next.length ? last : -1);
            } catch {
                fail('Unable to apply edits. Check text lengths.');
            }
        };
        // Opaque sandbox origins cannot be addressed by an origin string.
        // The handshake contains no admin data or capabilities beyond text edits.
        frame.contentWindow?.postMessage('sunrice-edit', '*', [channel.port2]);
    }
    return (
        <>
            <div className="sv-row">
                <select aria-label="Edit width" value={width} onChange={(e) => resize(+e.target.value)}>
                    <option value="1440">Desktop · 1440</option>
                    <option value="768">Tablet · 768</option>
                    <option value="390">Phone · 390</option>
                </select>
                <span role="status">
                    {ready
                        ? 'Click text to edit. Enter keeps it, Esc reverts it. · ' + count + ' changed'
                        : 'Preparing editor…'}
                </span>
                <button onClick={cancel}>Discard session</button>
                <button
                    className="sv-primary"
                    disabled={!ready || busy}
                    onClick={() => {
                        applying.current = true;
                        wait(true);
                        port.current?.postMessage('apply');
                    }}
                >
                    Apply to local preview
                </button>
            </div>
            {error && <p role="alert">{error}</p>}
            <div className="sv-doc-frame sv-direct" ref={holder}>
                <iframe
                    title="Edit website"
                    sandbox="allow-scripts"
                    referrerPolicy="no-referrer"
                    srcDoc={html}
                    onLoad={(e) => connect(e.currentTarget)}
                    style={{ width, height: 100 / scale + '%', transform: 'scale(' + scale + ')' }}
                />
            </div>
        </>
    );
}
