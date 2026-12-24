import { useState } from 'react';
import { manageProject, type ProjectCard, projectError } from './canvasProject';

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
                <p>{items.length} of 8 projects · Private to this layout copy</p>
                {free.length > 0 && (
                    <label>
                        Destination for new projects{' '}
                        <select value={space} onChange={(e) => select(+e.target.value)}>
                            {free.map((i) => (
                                <option key={i} value={i}>
                                    Space {i + 1}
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
                            <small>Space {card.number + 1}</small>
                            <h3>{card.name}</h3>
                            {editing?.card === card ? (
                                <>
                                    <label>
                                        {editing.copy ? 'Copy name' : 'Project name'}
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
                                            Cancel
                                        </button>
                                        <button
                                            className="sv-primary"
                                            disabled={!name.trim()}
                                            onClick={() => void apply()}
                                        >
                                            {editing.copy ? 'Create copy' : 'Save name'}
                                        </button>
                                    </div>
                                </>
                            ) : (
                                <div className="sv-row">
                                    <button className="sv-primary" onClick={() => resume(card)}>
                                        Open
                                    </button>
                                    <button onClick={() => start(card, false)}>Rename</button>
                                    <button disabled={!free.length} onClick={() => start(card, true)}>
                                        Duplicate
                                    </button>
                                </div>
                            )}
                        </section>
                    </article>
                ))}
            </div>
            {free.length ? (
                <h3>Add a website to space {space + 1}</h3>
            ) : (
                <p>All spaces are in use. Use another layout copy to add more.</p>
            )}
        </fieldset>
    );
}
