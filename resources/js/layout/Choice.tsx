import type { ReactNode } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@imajiner/admin-sdk/ui';

// The editor uses '' for inherited settings. Radix reserves it for clearing
// the selection, so prefix every value, including arbitrary field names.
export function Choice({ value, onChange, disabled, children, ...trigger }: {
    value: string | number | undefined;
    onChange(value: string): void;
    disabled?: boolean;
    children: ReactNode;
    'aria-label'?: string;
    title?: string;
    className?: string;
}) {
    return <Select value={':' + (value ?? '')} disabled={disabled} onValueChange={next => onChange(next.slice(1))}>
        <SelectTrigger data-value={value} size="sm" {...trigger}><SelectValue /></SelectTrigger>
        <SelectContent>{children}</SelectContent>
    </Select>;
}

export function Option({ value, ...props }: { value: string | number; disabled?: boolean; children: ReactNode }) {
    return <SelectItem data-value={value} value={':' + value} {...props} />;
}
