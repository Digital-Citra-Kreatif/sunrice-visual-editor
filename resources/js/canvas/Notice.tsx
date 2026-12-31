import { Button } from '@imajiner/admin-sdk/ui';
import { useEffect } from 'react';
import { t } from '../lib/i18n.ts';

/** Something to tell the person: a change that was refused, or one that was made elsewhere than they are looking. */
/** `ready`, asked each time the notice is drawn: false while the action can't be done yet, and its button waits. */
export type Notice = { kind: 'problem' | 'done'; text: string; at: number; action?: { label: string; run(): void; ready?(): boolean } };

/** How long word of something done stays. A problem stays until it is dismissed or the next change goes through. */
const DONE_FOR = 4000;

type Props = {
    notice: Notice | null;
    onDismiss(): void;
};

/**
 * What the editor has to say, over the top of the page. The editor's page
 * has no admin layout around it, and with the layout went the admin's own
 * toasts: this is in their place.
 */
export function NoticeBar({ notice, onDismiss }: Props) {
    useEffect(() => {
        if (notice === null || notice.kind !== 'done') {
            return;
        }
        const timer = window.setTimeout(onDismiss, DONE_FOR);

        return () => window.clearTimeout(timer);
    }, [notice]);

    if (notice === null) {
        return null;
    }

    return (
        <div className={`sve-notice sve-notice--${notice.kind}`} role={notice.kind === 'problem' ? 'alert' : 'status'}>
            <span className="sve-notice__text">{notice.text}</span>
            {notice.action !== undefined && (
                <Button size="sm" type="button" className="sve-button sve-notice__action" onClick={notice.action.run} disabled={notice.action.ready?.() === false}>
                    {notice.action.label}
                </Button>
            )}
            <Button variant="ghost" size="sm" type="button" className="sve-notice__dismiss" onClick={onDismiss} aria-label={t('Dismiss')} title={t('Dismiss')}>
                <span aria-hidden="true">×</span>
            </Button>
        </div>
    );
}
