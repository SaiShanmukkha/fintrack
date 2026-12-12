'use client';

import { useEffect, useId, useRef } from 'react';
import { DashboardIcon } from './dashboard-icon';

export type ConfirmDialogProps = {
  open: boolean;
  title: string;
  description: string;
  detail?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'warning' | 'danger';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

export function ConfirmDialog({
  open,
  title,
  description,
  detail,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId();
  const descId = useId();
  const confirmButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    confirmButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busy) {
        onCancel();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      className="confirm-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      }}
    >
      <div
        className={`confirm-dialog confirm-tone-${tone}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
      >
        <div className="confirm-dialog-head">
          <span className={`confirm-dialog-icon ${tone}`} aria-hidden="true">
            <DashboardIcon
              name={tone === 'danger' ? 'trash' : tone === 'warning' ? 'alert' : 'check'}
              size={19}
            />
          </span>
          <div className="confirm-dialog-copy">
            <h2 id={titleId}>{title}</h2>
            <p id={descId}>{description}</p>
          </div>
          <button
            type="button"
            className="confirm-dialog-close"
            aria-label="Close confirmation dialog"
            disabled={busy}
            onClick={onCancel}
          >
            <DashboardIcon name="close" size={16} />
          </button>
        </div>
        {detail && <div className="confirm-dialog-detail">{detail}</div>}
        <div className="confirm-dialog-actions">
          <button
            type="button"
            className="confirm-cancel-button"
            disabled={busy}
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          <button
            ref={confirmButtonRef}
            type="button"
            className={`confirm-submit-button ${tone}`}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
