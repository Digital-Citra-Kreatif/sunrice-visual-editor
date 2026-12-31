import type { ClipboardEventHandler, ReactNode } from 'react';
import { Dialog, DialogContent, DialogTitle } from '@imajiner/admin-sdk/ui';

export function PanelDialog({ open, close, title, className, busy, unsaved, children, onPaste }: {
    open: boolean;
    close(): void;
    title: string;
    className: string;
    busy?: boolean;
    unsaved?: boolean;
    children: ReactNode;
    onPaste?: ClipboardEventHandler<HTMLDivElement>;
}) {
    return <Dialog open={open} dirty={unsaved && !busy} onOpenChange={next => { if (!next && !busy) close(); }}>
        <DialogContent className={className} aria-describedby={undefined} showCloseButton={false}
            onKeyDown={event => event.stopPropagation()} onPaste={onPaste}>
            <DialogTitle className="sve-sr-only">{title}</DialogTitle>
            {children}
        </DialogContent>
    </Dialog>;
}
