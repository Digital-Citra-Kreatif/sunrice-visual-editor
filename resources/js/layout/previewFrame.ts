export type FrameData = { revision: string | null; html: string; css: string };

/**
 * What a preview may do in its frame: be drawn. Its styles, a style attribute among them, can
 * load no address: pictures come from this site alone, fonts too, and all else is refused. The
 * frame's sandbox keeps scripts out as well.
 */
export function framePolicy(origin: string, nonce: string): string {
    return ["default-src 'none'", 'style-src ' + (nonce ? "'nonce-" + nonce + "'" : "'unsafe-inline'"),
        // The page has some of its own, such as the space beside a small logo. A nonce can't be given to those.
        "style-src-attr 'unsafe-inline'", 'font-src ' + origin + '/sve-fonts/ data:', 'img-src ' + origin, "base-uri 'none'", "form-action 'none'"].join('; ');
}

/** The page as it is drawn in that frame. `panelNonce`: the panel's own, which its policy asks of the styles here as well. */
export function frameDocument(data: Pick<FrameData, 'html' | 'css'>, origin: string, panelNonce: string): string {
    const nonce = /^[a-zA-Z0-9+/_=-]+$/.test(panelNonce) ? panelNonce : '';
    return '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
        + '<meta http-equiv="Content-Security-Policy" content="' + framePolicy(origin, nonce) + '">'
        + '<style' + (nonce ? ' nonce="' + nonce + '"' : '') + '>body{margin:0;font:16px/1.5 system-ui,sans-serif}' + data.css + '</style>' + data.html;
}
