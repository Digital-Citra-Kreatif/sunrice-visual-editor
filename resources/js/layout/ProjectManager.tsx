import { useState } from 'react';
import { manageProject, type ProjectCard, projectError } from './canvasProject';
import { t } from '../lib/i18n.ts';

export function ProjectManager({
    items,
    endpoint,
    resume,
    refresh,
    pending,
    locked,
    select,
    space,
}: {
    items: ProjectCard[];
    endpoint: string;
    resume: (item: ProjectCard) => void;
    refresh: () => Promise<void>;
    pending: (v: boolean) => void;
    locked: boolean;
    select: (v: number) => void;
    space: number;
}) {
    const [editing, edit] = useState<{ card: ProjectCard; copy: boolean }>();
    const [name, setName] = useState('');
    const [error, fail] = useState('');
    const free = Array.from({ length: 8 }, (_, i) => i).filter((i) => !items.some((c) => c.number === i));
    function start(card: ProjectCard, copy: boolean) {
        fail('');
        edit({ card, copy });
        setName(copy ? card.name.slice(0, 53) + ' copy' : card.name);
    }
    async function apply() {
        if (!editing || locked || !name.trim() || (editing.copy && !free.includes(space))) return;
        pending(true);
        fail('');
        try {
            await manageProject(endpoint, editing.card, name.trim(), editing.copy ? space : undefined);
            edit(undefined);
            await refresh();
        } catch (e) {
            fail(projectError(e));
        } finally {
            pending(false);
        }
    }
    return (
        <fieldset disabled={locked}>
            <div className="sv-row">
                <p>{t(':count of 8 projects. Only this copy of the layout has them.', { count: items.length })}</p>
                {free.length > 0 && (
                    <label>
                        {t('Destination for new projects')}{' '}
                        <select value={space} onChange={(e) => select(+e.target.value)}>
                            {free.map((i) => (
                                <option key={i} value={i}>
                                    {t('Space :number', { number: i + 1 })}
                                </option>
                            ))}
                        </select>
                    </label>
                )}
            </div>
            {error && <p role="alert">{error}</p>}
            <div className="sv-projects">
                {items.map((card) => (
                    <article key={card.number} aria-label={card.name}>
                        {card.cover ? (
                            <img alt="" loading="lazy" src={'data:image/jpeg;base64,' + card.cover} />
                        ) : (
                            <div aria-hidden="true">{card.name.slice(0, 1).toUpperCase()}</div>
                        )}
                        <section>
                            <small>{t('Space :number', { number: card.number + 1 })}</small>
                            <h3>{card.name}</h3>
                            {editing?.card === card ? (
                                <>
                                    <label>
                                        {editing.copy ? t('Copy name') : t('Project name')}
                                        <input
                                            autoFocus
                                            maxLength={60}
                                            value={name}
                                            onChange={(e) => setName(e.target.value)}
                                        />
                                    </label>
                                    <div className="sv-row">
                                        <button
                                            onClick={() => {
                                                edit(undefined);
                                                fail('');
                                            }}
                                        >
                                            {t('Cancel')}
                                        </button>
                                        <button
                                            className="sv-primary"
                                            disabled={!name.trim()}
                                            onClick={() => void apply()}
                                        >
                                            {editing.copy ? t('Create copy') : t('Save name')}
                                        </button>
                                    </div>
                                </>
                            ) : (
                                <div className="sv-row">
                                    <button className="sv-primary" onClick={() => resume(card)}>
                                        {t('Open')}
                                    </button>
                                    <button onClick={() => start(card, false)}>{t('Rename')}</button>
                                    <button disabled={!free.length} onClick={() => start(card, true)}>
                                        {t('Duplicate')}
                                    </button>
                                </div>
                            )}
                        </section>
                    </article>
                ))}
            </div>
            {free.length ? (
                <h3>{t('Add a website to space :number', { number: space + 1 })}</h3>
            ) : (
                <p>{t('All spaces are in use. Use another layout copy to add more.')}</p>
            )}
        </fieldset>
    );
}
