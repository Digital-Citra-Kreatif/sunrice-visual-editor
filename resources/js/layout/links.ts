import { t } from '../lib/i18n.ts';
// Where a link may lead: the closed list the server keeps too (src/Layout/LinkTarget.php).
// What people type or a design holds is tidied into one plain form, or refused with a reason.

const host = '(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])';
const page = /^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]*$/;
const web = new RegExp('^https://' + host + '(?::([1-9][0-9]{0,4}))?(?:[/?#](?:[a-zA-Z0-9._~!$()*+,;:@/?#&=-]|%[a-fA-F0-9]{2})*)?$');
const mailbox = /^[a-zA-Z0-9._+-]{1,64}@(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,24}$/;
const phone = /^\+?[0-9]{3,20}$/;
const anchor = /^#sv-target-[1-9][0-9]{0,2}$/;

export type Link = { href: string } | { error: string };

export const linkHelp = t('Use a page of this site (/visit), a web address (https://…), an email address or a phone number.');

const encode = (text: string) => encodeURIComponent(text).replace(/'/g, '%27');

function mail(text: string): Link {
    const [address, query = ''] = text.split(/\?(.*)/s);
    let box = address;
    try { box = decodeURIComponent(address); } catch { /* not an address either way */ }
    if (!mailbox.test(box)) return { error: t('Write one email address, like halo@example.com.') };
    // Only a subject and a text go along: other fields could add recipients nobody sees.
    const given = new URLSearchParams(query.replaceAll('+', '%2B'));
    const parts = (['subject', 'body'] as const).flatMap(key => {
        const value = given.get(key)?.replace(key === 'subject' ? /\s+/g : /\r/g, key === 'subject' ? ' ' : '').trim();
        return value ? [key + '=' + encode(value)] : [];
    });
    return { href: 'mailto:' + box + (parts.length ? '?' + parts.join('&') : '') };
}

function site(text: string): Link {
    let url: URL;
    try { url = new URL(text); } catch { return { error: t('This web address isn’t complete. It looks like https://example.com/page.') }; }
    if (url.username || url.password) return { error: t('Leave the user name and password out of the web address.') };
    const href = url.href.replace(/['"<>`{}|\\^[\]]/g, char => '%' + char.charCodeAt(0).toString(16).toUpperCase());
    return web.test(href) ? { href } : { error: t('Use the site’s own name in the web address, like https://example.com/page.') };
}

/** The link in the form that is stored, or why it can't be one. Nothing typed means no link yet. */
export function readLink(input: string): Link {
    const text = input.trim();
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f\\]/.test(text)) return { error: linkHelp };
    const result = classify(text);
    return 'href' in result && result.href.length > 500 ? { error: t('This link is too long. Use up to 500 characters.') } : result;
}

function classify(text: string): Link {
    if (text === '' || anchor.test(text)) return { href: text };
    if (text.startsWith('/') && !text.startsWith('//')) {
        return page.test(text) && text.length <= 240 ? { href: text } : { error: t('Write the page’s path with letters, digits, - and _ only, like /about/team.') };
    }
    const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(text)?.[1].toLowerCase();
    const number = (scheme === 'tel' ? text.slice(4) : text).replace(/[\s().-]/g, '');
    if (scheme === 'tel' || (!scheme && /^[+(\d][\d\s().-]*$/.test(text))) {
        return phone.test(number) ? { href: 'tel:' + number } : { error: t('Write the phone number with digits, like +62 811 0000 0000.') };
    }
    if (scheme === 'mailto') return mail(text.slice(7));
    if (scheme === 'whatsapp') {
        const query = new URLSearchParams(text.split('?')[1]);
        const to = (query.get('phone') ?? '').replace(/\D/g, '');
        if (!phone.test(to)) return { error: t('Write the WhatsApp number with its country code, like https://wa.me/628110000000.') };
        return { href: 'https://wa.me/' + to + (query.get('text') ? '?text=' + encode(query.get('text')!) : '') };
    }
    if (scheme === 'https' && /^https:\/\/[^/]/i.test(text)) return /\s/.test(text) ? { error: t('Take the space out of the web address.') } : site(text);
    if (scheme === 'http') return { error: t('This address isn’t secure. Use the one that starts with https://.') };
    if (!scheme && !/\s/.test(text)) {
        if (text.includes('@') && !text.includes('/')) return mail(text);
        if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(?:[/?#].*)?$/i.test(text) && !/\.html?$/i.test(text)) return site('https://' + text);
    }
    return { error: linkHelp };
}

/** Whether a stored link is one the server accepts too. Drafts kept in the browser are checked before they are drawn. */
export function storedLink(href: unknown): href is string {
    return typeof href === 'string' && href.length <= 500 && (page.test(href) || anchor.test(href) || (web.test(href) && Number(web.exec(href)![1] ?? 0) <= 65535)
        || (href.startsWith('mailto:') && 'href' in mail(href.slice(7)) && !/["'<>\s]/.test(href)) || (href.startsWith('tel:') && phone.test(href.slice(4))));
}

/** What following the link does, in words. */
export function describeLink(href: string): string {
    if (!href) return t('No link yet. Visitors see the text, and nothing happens when they press it.');
    if (href.startsWith('#')) return t('Goes to a place on this page.');
    if (href.startsWith('/')) return t('Opens the page :path of this site.', { path: href });
    if (href.startsWith('mailto:')) return t('Starts an email to :address.', { address: href.slice(7).split('?')[0] });
    if (href.startsWith('tel:')) return t('Calls :number.', { number: href.slice(4) });
    // Not through URL: a stored name the browser can't read must not take the editor down.
    const [, name = '', rest = ''] = /^https:\/\/([^/?#:]+)(.*)$/.exec(href) ?? [];
    const number = name === 'wa.me' ? /^\/(\d+)/.exec(rest)?.[1] : name === 'api.whatsapp.com' ? /[?&]phone=(\d+)/.exec(rest)?.[1] : '';
    return number ? t('Opens a WhatsApp chat with :number in a new tab.', { number }) : t('Opens :site in a new tab.', { site: name });
}
