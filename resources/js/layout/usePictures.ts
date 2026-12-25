import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Picture, Section } from './model';
import { asPicture, libraryField, libraryFields, libraryId, lookUp } from './pictures';

/** Looks up the library images the draft uses, each once, and takes in the one just chosen. */
export function usePictures(endpoint: string | null | undefined, locale: string, tree: Section[]) {
    const [pictures, setPictures] = useState<Record<string, Picture | null>>({});
    const [attempt, setAttempt] = useState(0);
    const asked = useRef(new Set<string>());
    const fields = useMemo(() => libraryFields(tree).join(), [tree]);
    useEffect(() => {
        const wanted = fields ? fields.split(',').filter(field => !asked.current.has(field)) : [];
        if (!wanted.length) return;
        wanted.forEach(field => asked.current.add(field));
        if (!endpoint) {
            setPictures(known => ({ ...known, ...Object.fromEntries(wanted.map(field => [field, null])) }));
            return;
        }
        for (let at = 0; at < wanted.length; at += 100) {
            const part = wanted.slice(at, at + 100);
            lookUp(endpoint, part.map(field => libraryId(field)!)).then(items => {
                const found = part.map(field => {
                    const picture = asPicture(items.find(item => libraryField(item.id) === field), locale);
                    return [field, typeof picture === 'string' ? null : picture];
                });
                setPictures(known => ({ ...known, ...Object.fromEntries(found) }));
            }, () => {
                part.forEach(field => asked.current.delete(field));
                if (attempt < 3) setTimeout(() => setAttempt(attempt + 1), 3000);
            });
        }
    }, [attempt, endpoint, fields, locale]);
    const keep = useCallback((picture: Picture) => {
        asked.current.add(libraryField(picture.id));
        setPictures(known => ({ ...known, [libraryField(picture.id)]: picture }));
    }, []);
    return { pictures, keep };
}
