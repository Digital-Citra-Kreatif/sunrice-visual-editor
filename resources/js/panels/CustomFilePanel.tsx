import { useConfirm, Button } from '@imajiner/admin-sdk/ui';
import { useEffect, useMemo, useState } from 'react';
import { ApiError, readCustomCss, readCustomJs, saveCustomJs, saveStylesheet, type CustomFile, type Loaded } from '../lib/api';
import { PlainCode, RichCode, useCodeScript } from './CodePanel';
import { savedDraft } from '../lib/drafts';
import { checkNote, cssProblem, jsProblem, troubleParts, type Problem } from '../lib/syntax';
import { t } from '../lib/i18n.ts';

/** What each kind of custom file is: how it is read and saved, and what is said about it. */
const KINDS = {
    css: {
        label: () => t('Custom CSS'),
        read: readCustomCss,
        save: (file: CustomFile, text: string) => saveStylesheet(file.path, file.version, text, null).then((written) => written.file.version),
        note: (file: CustomFile) =>
            file.injected
                ? t('Every page of the site links this file through its layout’s :stack. Save to see it on the page.', { stack: `@stack('${file.stack}')` })
                : t('Pages don’t link this file by themselves here (custom_css.inject is off): link :file from your layout.', { file: file.url }),
        locked: () => t('You may read the custom CSS here, not change it.'),
        problem: cssProblem,
    },
    js: {
        label: () => t('Custom JS'),
        read: readCustomJs,
        save: (file: CustomFile, text: string) => saveCustomJs(file.version, text).then((written) => written.version),
        note: (file: CustomFile) =>
            file.injected
                ? t('Public pages load this script, deferred, through the layout’s :stack. Automatic loading is skipped in editor previews. Test it with View page. For a script one template needs, write :push in that template instead.', { stack: `@stack('${file.stack}')`, push: `@push('${file.stack}') … @endpush` })
                : t('Pages don’t load this script by themselves here (custom_js.inject is off): load :file from your layout.', { file: file.url }),
        locked: () => t('The custom script runs in every visitor’s browser: changing it takes the permission to edit code.'),
        problem: jsProblem,
    },
} as const;

type Props = {
    kind: keyof typeof KINDS;
    /** The tab is in view: its language is fetched the first time it is. The panel is there, hidden, from the start. */
    shown?: boolean;
    /** Whether whoever is editing may change this file: without it the text is shown, not changed. */
    mayEdit: boolean;
    /** Where the code editor's script is fetched from; null for the plain text field alone. */
    editorScript: string | null;
    /** Whether there is CSS typed and not saved. */
    onUnsaved(unsaved: boolean): void;
    /** The file was written: the page is drawn again with it. */
    onSaved(path: string): void;
};

type Trouble = { conflict: boolean; message: string; line: number | null };

const message = (error: unknown) => (error instanceof Error ? error.message : t('Something went wrong.'));

/**
 * The site's custom CSS, or its custom script, as one text beside the
 * page. Each is a file of the configured theme (public/cms/custom.css and
 * custom.js) that every page of the site loads by itself, through a stack
 * of its layout: no template is changed for it. Saving writes the file
 * and draws the page again.
 */
export function CustomFilePanel({ kind, shown = true, mayEdit, editorScript, onUnsaved, onSaved }: Props) {
    const how = KINDS[kind];
    const script = useCodeScript(editorScript);
    const [file, setFile] = useState<Loaded<CustomFile>>({ state: 'idle' });
    const [readings, setReadings] = useState(0);
    const [draft, setDraft] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [trouble, setTrouble] = useState<Trouble | null>(null);
    /** A line the cursor is asked to go to: Go to line N. */
    const [lineAsked, setLineAsked] = useState<{ line: number; asked: number } | null>(null);
    const goToLine = (line: number) => setLineAsked((was) => ({ line, asked: (was?.asked ?? 0) + 1 }));

    useEffect(() => {
        let stale = false;
        setFile((was) => (was.state === 'ready' ? was : { state: 'loading' }));
        how.read()
            .then((data) => {
                if (!stale) {
                    setFile({ state: 'ready', data });
                    setTrouble(null);
                }
            })
            .catch((error: unknown) => !stale && setFile({ state: 'failed', error: message(error) }));

        return () => {
            stale = true;
        };
    }, [readings]);

    const changed = draft !== null;
    useEffect(() => onUnsaved(changed), [changed]);
    const typedText = file.state === 'ready' && file.data.source !== null ? (draft ?? file.data.source) : '';
    /** What the editor's JavaScript parser could not read, as it last read the text: a hint, Node.js decides. */
    const [ask, question] = useConfirm();
    const [parsed, setParsed] = useState<Problem[]>([]);
    /** What the check as it is typed finds: marked before Save is pressed. Brackets, strings and comments first, then the parser. */
    const checked = useMemo(() => (mayEdit ? how.problem(typedText) : null), [typedText, mayEdit, kind]);
    const problem = checked ?? (mayEdit && kind === 'js' ? (parsed[0] ?? null) : null);

    if (file.state !== 'ready') {
        return <p className="sve-empty sve-code__none">{file.state === 'failed' ? file.error : t('Loading…')}</p>;
    }
    const css = file.data;
    if (css.source === null) {
        return <p className="sve-empty sve-code__none">{t(':file is not UTF-8 text and can’t be shown here. Save it as UTF-8 in a code editor first.', { file: css.path })}</p>;
    }
    const saved = css.source;
    const text = draft ?? saved;
    const readOnly = !mayEdit;
    const typed = (now: string) => setDraft(now === saved ? null : now);

    const save = (approved = false) => {
        if (!changed || saving || readOnly) {
            return;
        }
        if (problem !== null && !approved) {
            ask(`${t('Line :line: :problem', { line: problem.line, problem: problem.message })}\n\n${t('Save anyway?')}`,
                () => save(true), { label: t('Save anyway') });
            return;
        }
        setSaving(true);
        setTrouble(null);
        const sent = { text, base: { source: saved, version: css.version } };
        how.save(css, text)
            .then((version) => {
                setFile({ state: 'ready', data: { ...css, source: text, version, exists: true } });
                setDraft((current) => savedDraft(
                    current === null ? undefined : { text: current, base: sent.base },
                    sent,
                    { source: text, version },
                )?.text ?? null);
                onSaved(css.path);
            })
            .catch((error: unknown) => setTrouble({ conflict: error instanceof ApiError && error.reason === 'conflict', message: message(error), line: error instanceof ApiError ? error.line : null }))
            .finally(() => setSaving(false));
    };

    return (
        <section className={`sve-code sve-code--beside sve-custom sve-custom-${kind}`} aria-label={how.label()}>
            {question}
            <header className="sve-code__bar">
                <span className="sve-code__name" title={css.url}>
                    {css.displayPath}
                </span>
                {readOnly ? <span className="sve-tag">{t('Read-only')}</span> : changed && <span className="sve-tag sve-tag--changed">{t('Not saved')}</span>}
                <span className="sve-code__space" />
                {!readOnly && (
                    <>
                        <Button variant="outline" size="sm" type="button" className="sve-button" disabled={!changed || saving} onClick={() => { setTrouble(null); setDraft(null); }}>
                            {t('Revert')}
                        </Button>
                        <Button size="sm" type="button" className="sve-button" disabled={!changed || saving} onClick={() => save()} title={t('Ctrl+S or ⌘S')}>
                            {saving ? t('Saving…') : t('Save')}
                        </Button>
                    </>
                )}
            </header>

            <p className="sve-custom-css__note">{how.note(css)}</p>
            {kind === 'css' && <p className="sve-custom-css__note">{t('CSS changes public pages immediately and can hide content or load external images and fonts. Give edit permission only to trusted designers.')}</p>}
            <p className="sve-custom-css__note">{checkNote(kind, css.checker, css.checked)}</p>
            {readOnly && <p className="sve-code__banner">{how.locked()}</p>}

            {problem !== null && trouble === null && (
                <p className="sve-code__lint" role="status">
                    <span>
                        {t('Line :line: :problem', { line: problem.line, problem: problem.message })}
                    </span>
                    {script !== 'none' && script !== 'waiting' && (
                        <Button variant="outline" size="sm" type="button" className="sve-button" onClick={() => goToLine(problem.line)}>
                            {t('Go to line :line', { line: problem.line })}
                        </Button>
                    )}
                </p>
            )}

            {trouble !== null && (
                <div className="sve-code__trouble" role="alert">
                    <div className="sve-code__trouble-text">
                        <p>
                            <strong>{t('Not saved.')}{' '}</strong>
                            {troubleParts(trouble.message).said}
                        </p>
                        {troubleParts(trouble.message).output !== null && <pre className="sve-code__trouble-output">{troubleParts(trouble.message).output}</pre>}
                    </div>
                    {trouble.line !== null && script !== 'none' && script !== 'waiting' && (
                        <Button variant="outline" size="sm" type="button" className="sve-button" onClick={() => goToLine(trouble.line as number)}>
                            {t('Go to line :line', { line: trouble.line })}
                        </Button>
                    )}
                    {trouble.conflict && (
                        <Button variant="outline" size="sm"
                            type="button"
                            className="sve-button"
                            onClick={() => {
                                setDraft(null);
                                setTrouble(null);
                                setReadings((count) => count + 1);
                            }}
                        >
                            {t('Load the file as it is now')}
                        </Button>
                    )}
                </div>
            )}

            {script === 'waiting' ? (
                <div className="sve-code__scroll" aria-busy="true" />
            ) : script === 'none' ? (
                <PlainCode text={text} readOnly={readOnly} label={how.label()} onText={typed} onSave={save} />
            ) : (
                <RichCode
                    script={script}
                    name={`${kind}:${css.path}`}
                    text={text}
                    saved={saved}
                    readOnly={readOnly}
                    label={how.label()}
                    onText={typed}
                    onSave={save}
                    kept={[`${kind}:${css.path}`]}
                    goTo={null}
                    onCursor={() => {}}
                    fields={null}
                    problems={checked === null ? [] : [checked]}
                    goToLine={lineAsked}
                    language={kind}
                    languageWanted={shown}
                    onParsed={(found) => setParsed((was) => (JSON.stringify(was) === JSON.stringify(found) ? was : found))}
                />
            )}
        </section>
    );
}
