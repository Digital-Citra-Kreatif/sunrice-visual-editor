/**
 * A preview is drawn in a frame that may do nothing, and to a browser that is another site: it
 * gives that frame none of this site's font files. So they go along inside the styles.
 */
const address = /\/sve-fonts\/[a-f0-9]{64}\.woff2/g;
const known = new Map<string, Promise<string | null>>();

async function read(url: string, wait: number): Promise<string | null> {
    try {
        const answer = await fetch(url, { signal: AbortSignal.timeout(wait) });
        if (!answer.ok) return null;
        const bytes = new Uint8Array(await answer.arrayBuffer());
        let text = '';
        for (let start = 0; start < bytes.length; start += 8192) text += String.fromCharCode(...bytes.subarray(start, start + 8192));
        return 'data:font/woff2;base64,' + btoa(text);
    } catch {
        return null;
    }
}

/** The styles with the font files in them. One that can't be read, or not in time, keeps its address, and is drawn in the next font of its list. */
export async function withFonts(css: string, wait = 5000): Promise<string> {
    const files = new Map<string, string | null>();
    await Promise.all([...new Set(css.match(address))].map(async url => {
        if (!known.has(url)) known.set(url, read(url, wait));
        const file = await known.get(url)!;
        // Another try next time: the connection may be back.
        if (file === null) known.delete(url);
        files.set(url, file);
    }));
    return css.replace(address, url => files.get(url) ?? url);
}
