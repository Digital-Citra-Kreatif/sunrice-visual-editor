import { importFonts } from './fontImport';
import { useState } from 'react';
import { descendants, layoutRequest, type Inline, type Section } from './model';
import { pictureAt, type LocalDesign } from './localDesign';
import type { LocalPage, TextPart } from './localDocument';

export type Destination = { page: string; inline: Inline; tree: Section[]; saveTitle(title: string): Promise<void> };

// Only the text of explicitly selected blocks enters the regular two-step importer.
function fragment(parts: TextPart[], values: string[], selected: number[]) {
    const html = selected
        .map((i) => {
            const text = values[i].trim();
            const heading = /^h[1-6]$/.test(parts[i].tag);
            const tag = heading ? (parts[i].tag === 'h1' ? 'h1' : 'h2') : 'p';
            const limit = heading ? 180 : 1000;
            if (!text || Array.from(text).length > limit)
                throw Error('Block ' + (i + 1) + ' needs 1–' + limit + ' characters.');
            return (
                '<' +
                tag +
                '>' +
                text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') +
                '</' +
                tag +
                '>'
            );
        })
        .join('');
    if (!selected.length || selected.length > 50 || new TextEncoder().encode(html).length > 100000)
        throw Error('Choose 1–50 text blocks within 100 KB.');
    return html;
}

type Proof = { ticket: string; tree: Section[]; warnings: string[] };

export function DocumentTransfer({
    destination,
    doc,
    design,
    parts,
    values,
    active,
    back,
    pending,
    locked,
}: {
    destination: Destination;
    doc: LocalPage;
    design: LocalDesign;
    parts: TextPart[];
    values: string[];
    active: number;
    back(): void;
    pending(value: boolean): void;
    locked: boolean;
}) {
    const { inline, page, saveTitle } = destination;
    const [chosen, choose] = useState([active]);
    const [proof, review] = useState<Proof>();
    const [publishing, prepare] = useState(false);
    const [titleMode, mode] = useState(false);
    const [error, fail] = useState('');
    const [result, finish] = useState('');
    const oversized = doc.images.length > 24;
    const [adapt, setAdapt] = useState(false);
    const [checked, acknowledge] = useState(false);
    const [whole, setWhole] = useState(false);
    const [fields, map] = useState<Record<string, string>>({});
    const title = values[active]?.trim() ?? '';
    const entry = inline.entry;
    const [savedRevision, setRevision] = useState('');
    const [submitted, setSubmitted] = useState(false);
    async function requestReview() {
        if (locked || !inline.submitUrl || !savedRevision || submitted) return;
        pending(true);
        fail('');
        try {
            await layoutRequest(inline.submitUrl, { revision: savedRevision });
            setSubmitted(true);
        } catch (e) {
            fail(e instanceof Error ? e.message : 'Review request failed. The private copy is still saved.');
        } finally {
            pending(false);
        }
    }
    async function submit() {
        if (locked || result || !inline.importUrl) return;
        pending(true);
        fail('');
        try {
            if (titleMode) {
                if (!entry || !title || Array.from(title).length > 180 || /[\r\n]/.test(title))
                    throw Error('Use a single line of 1–180 characters.');
                await saveTitle(title);
                finish(entry.review);
                return;
            }
            const text = whole ? '' : fragment(parts, values, chosen);
            const pageData = whole ? doc.page({ values, design, fields, widths: inline.widths, adapt }) : undefined;
            const body = pageData
                ? pageData.body
                : publishing
                  ? '<section style="padding:24px">' + text + '</section>'
                  : text;
            if (new TextEncoder().encode(body).length > 100000) throw Error('Keep the converted page within 100 KB.');
            if (!proof) {
                const fonts = pageData && inline.fontImport ? await importFonts(doc.files, pageData.fonts, inline.fontImport) : [];
                const data = await layoutRequest<Proof>(inline.importUrl, body, undefined, '');
                if (!data.ticket || !data.tree?.length) throw Error('No text was converted.');
                acknowledge(false);
                review({ ...data, warnings: [...fonts, ...(pageData?.warnings ?? []), ...data.warnings] });
            } else {
                const { workspace, revision } = await layoutRequest<{ workspace: string; revision: string }>(
                    inline.importUrl,
                    body,
                    undefined,
                    proof.ticket,
                );
                if (!workspace || !proof.ticket.startsWith(workspace + '.'))
                    throw Error('Check the saved copy before retrying.');
                const url = new URL(location.href);
                url.searchParams.set('copy', workspace);
                setRevision(revision);
                finish(url.href);
            }
        } catch (e) {
            fail(e instanceof Error ? e.message : 'Unable to save. Check your drafts before retrying.');
        } finally {
            pending(false);
        }
    }
    return (
        <section className="sv-transfer" aria-label="Use in Sunrice">
            <div className="sv-row">
                <button disabled={locked} onClick={back}>
                    Back to website
                </button>
                <strong>
                    {page} · {inline.locale}
                </strong>
            </div>
            {result ? (
                <>
                    <p role="status">
                        {titleMode
                            ? 'CMS title draft saved.'
                            : whole
                              ? 'Private page saved.'
                              : 'Private text copy saved.'}{' '}
                        <a target="_blank" rel="noopener noreferrer" href={result}>
                            {titleMode ? 'Review in CMS' : 'Open editable canvas'}
                        </a>
                    </p>
                    {publishing && inline.submitUrl && savedRevision && (
                        <section aria-label={whole ? 'Publish page' : 'Publish text layout'}>
                            <p>
                                {whole
                                    ? 'Check the responsive preview before approving this replacement. Only mapped CMS images are published.'
                                    : 'Only this text layout will replace the page layout after review and publication. The source website, images and scripts stay private.'}
                            </p>
                            {submitted ? (
                                <p role="status">Sent to the reviewer. The live page is unchanged.</p>
                            ) : (
                                <button className="sv-primary" disabled={locked} onClick={() => void requestReview()}>
                                    {whole ? 'Submit page for review' : 'Submit text layout for review'}
                                </button>
                            )}
                            {error && <p role="alert">{error}</p>}
                        </section>
                    )}
                </>
            ) : (
                <>
                    {!proof && (entry || inline.submitUrl) && (
                        <div className="sv-row">
                            {(entry ? [false, true] : [false]).map((value) => (
                                <button
                                    key={String(value)}
                                    disabled={locked}
                                    aria-pressed={!publishing && titleMode === value}
                                    onClick={() => {
                                        setWhole(false);
                                        prepare(false);
                                        mode(value);
                                        fail('');
                                    }}
                                >
                                    {value ? 'CMS page title' : 'Private canvas copy'}
                                </button>
                            ))}
                            {inline.submitUrl && (
                                <button
                                    disabled={locked}
                                    aria-pressed={publishing && !whole}
                                    onClick={() => {
                                        mode(false);
                                        setWhole(false);
                                        prepare(true);
                                        fail('');
                                    }}
                                >
                                    {inline.pageRelease ? 'Prepare text only' : 'Prepare for publishing'}
                                </button>
                            )}
                            {inline.submitUrl && inline.pageRelease && (
                                <button
                                    disabled={locked || oversized}
                                    aria-pressed={whole}
                                    onClick={() => {
                                        mode(false);
                                        prepare(true);
                                        setWhole(true);
                                        fail('');
                                    }}
                                >
                                    Prepare full page
                                </button>
                            )}
                        </div>
                    )}
                    {oversized && inline.pageRelease && <p>Use up to 24 images for a full page.</p>}
                    {whole && (
                        <p>
                            Local review · Replace the entire managed layout. Check all text, links, styles and device
                            images. Scripts, private files and embedded content are excluded.
                        </p>
                    )}
                    {publishing && !whole && (
                        <p>
                            Local release · Selected text will form a new static page layout. Only an approved revision
                            can replace the current layout.
                        </p>
                    )}
                    {titleMode && entry ? (
                        <>
                            <p>Replace only the title in this CMS draft. Publication requires a separate review.</p>
                            <h3>Current draft title</h3>
                            <p>{entry.title}</p>
                            <h3>New title</h3>
                            <p>{title}</p>
                        </>
                    ) : proof ? (
                        <>
                            <p>
                                {whole
                                    ? 'Review all converted elements and warnings. Open the saved canvas to check each device.'
                                    : 'Check the converted text before saving a separate private layout. The original design stays private.'}
                            </p>
                            <ol>
                                {descendants(proof.tree).map((n) => (
                                    <li key={n.id}>
                                        <strong>{n.title || (whole ? n.element : '')}</strong> {n.caption} {n.label}{' '}
                                        {n.href} {n.field}{' '}
                                        {Object.entries(n.sources ?? {})
                                            .map(([k, v]) => k + ' ' + v.field)
                                            .join(' ')}
                                    </li>
                                ))}
                            </ol>
                            {[...new Set(proof.warnings)].map((w) => (
                                <p key={w}>{w}</p>
                            ))}
                            {whole && adapt && (
                                <label>
                                    <input
                                        type="checkbox"
                                        disabled={locked}
                                        checked={checked}
                                        onChange={(e) => acknowledge(e.target.checked)}
                                    />{' '}
                                    I reviewed the static conversion and omissions
                                </label>
                            )}
                            <button
                                disabled={locked}
                                onClick={() => {
                                    review(undefined);
                                    fail('');
                                }}
                            >
                                Change selection
                            </button>
                        </>
                    ) : whole ? (
                        <>
                            <label>
                                <input
                                    type="checkbox"
                                    checked={adapt}
                                    disabled={locked}
                                    onChange={(e) => {
                                        setAdapt(e.target.checked);
                                        fail('');
                                    }}
                                />{' '}
                                Adapt complex website to static layout
                            </label>
                            {adapt && (
                                <p>
                                    {inline.fontImport && "Preparing installs matching site-approved WOFF2 files publicly, even if you cancel later. "}
                                    Rebuild in reading order with responsive defaults and supported heading styles.
                                    Menus, forms, icons, scripts and custom fonts may be lost. Check all content,
                                    including text previously hidden by CSS.
                                </p>
                            )}
                            {doc.notes.map((note) => (
                                <p key={note}>{note}</p>
                            ))}
                            {doc.images.length > 0 && (
                                <p>
                                    Choose published fields. Tablet and phone use the desktop field unless overridden.
                                    One alt text applies to all sizes.
                                </p>
                            )}
                            {doc.images.length > 0 && !Object.keys(inline.images).length && (
                                <p role="alert">
                                    No published images available. Check the entry fields and media permission.
                                </p>
                            )}
                            {doc.images.map((original, i) => {
                                const photo = design.images[i] ?? original;
                                return (
                                    <fieldset key={i}>
                                        <legend>
                                            Image {i + 1} · {pictureAt(photo, 1440).alt}
                                        </legend>
                                        {[1440, 768, 390].map((width, j) => {
                                            const key = [String(i), i + '-tablet', i + '-phone'][j];
                                            const label = ['Desktop', 'Tablet', 'Phone'][j];
                                            const choice = inline.images[fields[key] || fields[i]];
                                            return (
                                                <label className="sv-row" key={key}>
                                                    {label} · {pictureAt(photo, width).path}
                                                    <select
                                                        aria-label={label + ' image ' + (i + 1)}
                                                        value={fields[key] ?? ''}
                                                        disabled={locked}
                                                        onChange={(e) => map({ ...fields, [key]: e.target.value })}
                                                    >
                                                        <option value="">{j ? 'Use desktop' : 'Choose field'}</option>
                                                        {Object.entries(inline.images).map(([name, img]) => (
                                                            <option key={name} value={name}>
                                                                {name} · {img.alt}
                                                            </option>
                                                        ))}
                                                    </select>
                                                    {choice && (
                                                        <img
                                                            width={64}
                                                            height={40}
                                                            loading="lazy"
                                                            src={choice.url}
                                                            alt={choice.alt}
                                                        />
                                                    )}
                                                </label>
                                            );
                                        })}
                                    </fieldset>
                                );
                            })}
                        </>
                    ) : (
                        <>
                            <p>
                                Send only checked text to Sunrice for conversion. Headings and paragraphs will use the
                                canvas layout. Styles, files and images are excluded.
                            </p>
                            <div className="sv-text-list">
                                {parts.map((part, i) => (
                                    <label key={i}>
                                        <input
                                            type="checkbox"
                                            checked={chosen.includes(i)}
                                            disabled={locked || (!chosen.includes(i) && chosen.length >= 50)}
                                            onChange={(e) =>
                                                choose(
                                                    e.target.checked
                                                        ? [...chosen, i].sort((a, b) => a - b)
                                                        : chosen.filter((j) => j !== i),
                                                )
                                            }
                                        />
                                        <span>
                                            {i + 1} · {part.tag}
                                        </span>{' '}
                                        {values[i]}
                                    </label>
                                ))}
                            </div>
                        </>
                    )}
                    {error && <p role="alert">{error}</p>}
                    <button
                        className="sv-primary"
                        disabled={
                            locked ||
                            (titleMode
                                ? !entry || !title || title === entry.title
                                : whole
                                  ? (adapt && !!proof && !checked) || doc.images.some((_, i) => !fields[i])
                                  : !chosen.length)
                        }
                        onClick={() => void submit()}
                    >
                        {locked
                            ? 'Please wait…'
                            : titleMode
                              ? 'Save CMS title draft'
                              : proof
                                ? 'Create private copy'
                                : whole
                                  ? 'Review full page'
                                  : 'Review selected text (' + chosen.length + ')'}
                    </button>
                </>
            )}
        </section>
    );
}
