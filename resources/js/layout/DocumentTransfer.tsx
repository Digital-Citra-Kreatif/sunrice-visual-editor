import { Button } from '@imajiner/admin-sdk/ui';
import { useState } from 'react';
import { GuidedImport } from './GuidedImport';
import { descendants, layoutRequest, type Inline, type Section } from './model';
import type { LocalDesign } from './localDesign';
import type { LocalPage, TextPart } from './localDocument';
import { t } from '../lib/i18n.ts';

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
                throw Error(t('Text :number needs 1 to :limit characters.', { number: i + 1, limit }));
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
        throw Error(t('Choose 1–50 text blocks within 100 KB.'));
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
    const [whole, setWhole] = useState(false);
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
            fail(e instanceof Error ? e.message : t('Review request failed. The private copy is still saved.'));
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
                    throw Error(t('Use a single line of 1–180 characters.'));
                await saveTitle(title);
                finish(entry.review);
                return;
            }
            const text = fragment(parts, values, chosen);
            const body = publishing ? '<section style="padding:24px">' + text + '</section>' : text;
            if (new TextEncoder().encode(body).length > 100000) throw Error(t('Keep the converted page within 100 KB.'));
            if (!proof) {
                const data = await layoutRequest<Proof>(inline.importUrl, body, undefined, '');
                if (!data.ticket || !data.tree?.length) throw Error(t('No text was converted.'));
                review(data);
            } else {
                const { workspace, revision } = await layoutRequest<{ workspace: string; revision: string }>(
                    inline.importUrl,
                    body,
                    undefined,
                    proof.ticket,
                );
                if (!workspace || !proof.ticket.startsWith(workspace + '.'))
                    throw Error(t('Check the saved copy before retrying.'));
                const url = new URL(location.href);
                url.searchParams.set('copy', workspace);
                setRevision(revision);
                finish(url.href);
            }
        } catch (e) {
            fail(e instanceof Error ? e.message : t('The draft could not be saved. Check your drafts before you try again.'));
        } finally {
            pending(false);
        }
    }
    if (whole) return <GuidedImport inline={inline} page={page} opened={{ doc, design, values }} disabled={locked} pending={pending} back={() => setWhole(false)}/>;
    return (
        <section className="sv-transfer" aria-label={t('Use in Sunrice')}>
            <div className="sv-row">
                <Button variant="outline" size="sm" disabled={locked} onClick={back}>
                    {t('Back to website')}
                </Button>
                <strong>
                    {page} · {inline.locale}
                </strong>
            </div>
            {result ? (
                <>
                    <p role="status">
                        {titleMode ? t('CMS title draft saved.') : t('Private text copy saved.')}{' '}
                        <a target="_blank" rel="noopener noreferrer" href={result}>
                            {titleMode ? t('Review in CMS') : t('Open editable canvas')}
                        </a>
                    </p>
                    {publishing && inline.submitUrl && savedRevision && (
                        <section aria-label={t('Publish text layout')}>
                            <p>
                                {t('Only this text layout will replace the page layout after review and publication. The source website, images and scripts stay private.')}
                            </p>
                            {submitted ? (
                                <p role="status">{t('Sent to the reviewer. The live page is unchanged.')}</p>
                            ) : (
                                <Button size="sm" disabled={locked} onClick={() => void requestReview()}>
                                    {t('Submit text layout for review')}
                                </Button>
                            )}
                            {error && <p role="alert">{error}</p>}
                        </section>
                    )}
                </>
            ) : (
                <>
                    {!proof && (
                        <div className="sv-row">
                            {inline.importUrl && (
                                <Button size="sm" disabled={locked} onClick={() => { mode(false); prepare(false); fail(''); setWhole(true); }}>
                                    {t('Import the whole page')}
                                </Button>
                            )}
                            {(entry ? [false, true] : [false]).map((value) => (
                                <Button variant="outline" size="sm"
                                    key={String(value)}
                                    disabled={locked}
                                    aria-pressed={!publishing && titleMode === value}
                                    onClick={() => {
                                        prepare(false);
                                        mode(value);
                                        fail('');
                                    }}
                                >
                                    {value ? t('CMS page title') : t('Selected text only')}
                                </Button>
                            ))}
                            {inline.submitUrl && (
                                <Button variant="outline" size="sm"
                                    disabled={locked}
                                    aria-pressed={publishing}
                                    onClick={() => {
                                        mode(false);
                                        prepare(true);
                                        fail('');
                                    }}
                                >
                                    {inline.pageRelease ? t('Prepare text only') : t('Prepare for publishing')}
                                </Button>
                            )}
                        </div>
                    )}
                    {publishing && (
                        <p>
                            {t('The selected text becomes a new page layout with text only. It replaces the current one only after it is approved.')}
                        </p>
                    )}
                    {titleMode && entry ? (
                        <>
                            <p>{t('Replace only the title in this CMS draft. Publication requires a separate review.')}</p>
                            <h3>{t('Current draft title')}</h3>
                            <p>{entry.title}</p>
                            <h3>{t('New title')}</h3>
                            <p>{title}</p>
                        </>
                    ) : proof ? (
                        <>
                            <p>
                                {t('Check the converted text before saving a separate private layout. The original design stays private.')}
                            </p>
                            <ol>
                                {descendants(proof.tree).map((n) => (
                                    <li key={n.id}>
                                        <strong>{n.title}</strong> {n.caption} {n.label}{' '}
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
                            <Button variant="outline" size="sm"
                                disabled={locked}
                                onClick={() => {
                                    review(undefined);
                                    fail('');
                                }}
                            >
                                {t('Change selection')}
                            </Button>
                        </>
                    ) : (
                        <>
                            <p>
                                {t('Send only checked text to Sunrice for conversion. Headings and paragraphs will use the canvas layout. Styles, files and images are excluded.')}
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
                    <Button size="sm"
                        disabled={
                            locked ||
                            (titleMode
                                ? !entry || !title || title === entry.title
                                : !chosen.length)
                        }
                        onClick={() => void submit()}
                    >
                        {locked
                            ? t('Please wait…')
                            : titleMode
                              ? t('Save CMS title draft')
                              : proof
                                ? t('Create private copy')
                                : t('Check the selected texts (:count)', { count: chosen.length })}
                    </Button>
                </>
            )}
        </section>
    );
}
