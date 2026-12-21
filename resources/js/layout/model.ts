export type SectionType = 'hero' | 'image' | 'card-group' | 'card';
export type Section = {
    id: string;
    type: SectionType;
    title: string;
    caption: string;
    field: string | null;
    media: number | null;
    spacing: 'compact' | 'normal' | 'roomy';
    children: Section[];
    styles?: Tokens;
    hidden?: boolean;
    alt?: string;
    decorative?: boolean;
};

export type Revision = { id: string | null; parent: string | null; savedAt: string | null; tree: Section[] };
export type PendingSave = { workspace: string; base: string | null; operation: string; tree: Section[] };

export class LayoutRequestError extends Error {
    readonly status: number;

    constructor(message: string, status: number) {
        super(message);
        this.status = status;
    }
}

export async function layoutRequest<T>(url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    const token = document.cookie.split('; ').find(value => value.startsWith('XSRF-TOKEN='))?.slice(11) ?? '';
    const response = await fetch(url, {
        credentials: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal,
        method: body === undefined ? 'GET' : 'POST',
        headers: {
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...(body === undefined ? {} : { 'Content-Type': 'application/json', 'X-XSRF-TOKEN': decodeURIComponent(token) }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok && !(response.status === 409 && data.conflict)) {
        throw new LayoutRequestError(Object.values(data.errors ?? {}).flat().join(' ') || data.message || 'The server refused the request.', response.status);
    }
    return data as T;
}

export function moveSection(tree: Section[], index: number, shift: number): Section[] {
    const destination = index + shift;
    if (destination < 0 || destination >= tree.length) return tree;
    const result = tree.slice();
    [result[index], result[destination]] = [result[destination], result[index]];
    return result;
}

export function changes(before: Section[], after: Section[]): string[] {
    type Item = { label: string; position: string; values: Omit<Section, 'children'> };
    const flatten = (nodes: Section[], prefix = ''): Map<string, Item> => {
        const found = new Map<string, Item>();
        nodes.forEach(({ children, ...section }, index) => {
            found.set(section.id, { label: section.title || section.type, position: prefix + index, values: section });
            flatten(children, prefix + section.id + '/').forEach((value, id) => found.set(id, value));
        });
        return found;
    };
    const old = flatten(before);
    const next = flatten(after);
    const labels = { title: 'heading', caption: 'caption', field: 'CMS field', media: 'media', spacing: 'spacing', styles: 'responsive styles', hidden: 'hidden', alt: 'alt text', decorative: 'decorative' } as const;
    const display = (value: unknown) => {
        if (value === null || value === '') return 'empty';
        const text = typeof value === 'object' ? JSON.stringify(value) : String(value ?? 'default');
        return '“' + (text.length > 100 ? text.slice(0, 100) + '…' : text) + '”';
    };
    const result: string[] = [];
    next.forEach((section, id) => {
        const previous = old.get(id);
        if (!previous) result.push('Added ' + section.label);
        else {
            for (const field of Object.keys(labels) as (keyof typeof labels)[]) {
                const prior = previous.values[field];
                const current = section.values[field];
                if (JSON.stringify(prior) !== JSON.stringify(current)) result.push(section.label + ' · ' + labels[field] + ' changed from ' + display(prior) + ' to ' + display(current));
            }
            if (section.position !== previous.position) result.push('Moved ' + section.label);
        }
    });
    old.forEach((section, id) => {
        if (!next.has(id)) result.push('Removed ' + section.label);
    });
    return result;
}

export type Size = 'base' | 'tablet' | 'phone';
export type Tokens = Partial<Record<Size, Record<string, string>>>;
export type EntryDraft = { title: string; version: number; review: string };
export type Inline = {
    widths: Record<Size, number | null>;
    scope: string;
    locale: string;
    saveTitle: string;
    entry: EntryDraft | null;
    published: Record<string, string>;
    images: Record<string, { id: number; url: string; alt: string; width: number | null; height: number | null }>;
};

export function duplicate(node: Section): Section {
    return { ...node, id: crypto.randomUUID(), children: node.children.map(duplicate) };
}

export function inherited(node: Section, size: Size, key: string): string {
    return (size === 'phone' ? node.styles?.tablet?.[key] : undefined)
        ?? (size !== 'base' ? node.styles?.base?.[key] : undefined)
        ?? (key === 'spacing' ? node.spacing : 'theme');
}

export function override(styles: Tokens = {}, size: Size, key: string, value: string): Tokens | undefined {
    const group = { ...styles[size], [key]: value };
    if (!value) delete group[key];
    const next = { ...styles, [size]: group };
    if (!Object.keys(group).length) delete next[size];
    return Object.keys(next).length ? next : undefined;
}
