'use client';

import { useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { DashboardIcon } from './dashboard-icon';
import { MarkdownContent } from './markdown-content';
import { formatMoney } from '@/lib/format-money';
import {
  paymentMethodLabels,
  type TransactionDetailRecord,
  type TransactionFlag,
} from '@/features/finance/types';

const flagLabels: Record<TransactionFlag, string> = {
  flagged: 'Flagged',
  'needs-review': 'Needs review',
  reconciled: 'Cleared',
  'tax-deductible': 'Tax deductible',
  reimbursable: 'Reimbursable',
  disputed: 'Disputed',
};

function flagTone(flag: TransactionFlag): string {
  if (flag === 'flagged' || flag === 'disputed') return 'danger';
  if (flag === 'needs-review' || flag === 'reimbursable') return 'warn';
  return '';
}

export function TransactionQuickViewModal({
  transactionId,
  onClose,
}: {
  transactionId: string | null;
  onClose: () => void;
}) {
  const titleId = useId();
  const [detail, setDetail] = useState<TransactionDetailRecord | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!transactionId) return;
    const controller = new AbortController();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKeyDown);

    async function fetchDetail() {
      setIsLoading(true);
      setError('');
      try {
        const res = await fetch(`/api/transactions/${transactionId}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? 'Could not load transaction details.');
        setDetail(body as TransactionDetailRecord);
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Could not load transaction details.');
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }
    void fetchDetail();

    return () => {
      controller.abort();
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose, transactionId]);

  if (!transactionId) return null;

  const tx = detail?.transaction ?? null;

  return (
    <div
      className="tx-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="tx-modal-card panel">
        <div className="tx-modal-header">
          <div>
            <p className="eyebrow">
              {tx ? tx.type.replace('-', ' ').toUpperCase() : 'TRANSACTION'}
            </p>
            <h2 id={titleId}>{tx ? tx.description : 'Loading transaction…'}</h2>
          </div>
          <button
            type="button"
            className="filter-button tx-modal-close"
            aria-label="Close transaction details"
            onClick={onClose}
          >
            <DashboardIcon name="close" size={16} />
          </button>
        </div>

        {isLoading && !tx ? (
          <div className="tx-modal-loading">
            <span className="loading-orbit" />
            <span>Loading details and notes…</span>
          </div>
        ) : error ? (
          <p className="form-alert error-alert" role="alert">
            {error}
          </p>
        ) : tx && detail ? (
          <div className="tx-modal-body">
            <div className="tx-modal-summary">
              <strong className={`detail-amount ${tx.type}`}>
                {tx.type === 'income' || tx.type === 'refund' || tx.type === 'card-payment'
                  ? '+'
                  : tx.type === 'expense' || tx.type === 'loan-payment'
                    ? '−'
                    : ''}
                {formatMoney(tx.amountMinorUnits, tx.currency)}
              </strong>
              <div className="entity-title-row">
                {tx.voidedAt && <span className="status-pill danger">Voided</span>}
                {tx.flag && (
                  <span className={`status-pill ${flagTone(tx.flag)}`}>{flagLabels[tx.flag]}</span>
                )}
                {tx.tags.map((tag) => (
                  <span className="status-pill muted" key={tag}>
                    #{tag}
                  </span>
                ))}
              </div>
            </div>

            <div className="tx-modal-meta-grid">
              <div>
                <span>Date &amp; time</span>
                <strong>
                  {tx.transactionDate}
                  {tx.transactionTime ? ` · ${tx.transactionTime}` : ''}
                </strong>
              </div>
              <div>
                <span>Account</span>
                <strong>{tx.accountName}</strong>
              </div>
              {tx.categoryName && (
                <div>
                  <span>Category</span>
                  <strong>{tx.categoryName}</strong>
                </div>
              )}
              {tx.merchantName && (
                <div>
                  <span>Merchant</span>
                  <strong>{tx.merchantName}</strong>
                </div>
              )}
              <div>
                <span>Payment method</span>
                <strong>{tx.paymentMethod ? paymentMethodLabels[tx.paymentMethod] : 'N/A'}</strong>
              </div>
            </div>

            <div className="tx-modal-section">
              <h3>Notes</h3>
              {tx.notes ? (
                <div className="tx-modal-notes">
                  <MarkdownContent content={tx.notes} />
                </div>
              ) : (
                <p className="entity-meta">No notes added to this transaction yet.</p>
              )}
            </div>

            {tx.splits.length > 0 && (
              <div className="tx-modal-section">
                <h3>Split categories</h3>
                <div className="entity-list">
                  {tx.splits.map((s, idx) => (
                    <div className="entity-row" key={`${s.categoryId}-${idx}`}>
                      <span>
                        {s.categoryName}
                        {s.note ? ` · ${s.note}` : ''}
                      </span>
                      <strong>{formatMoney(s.amountMinorUnits, tx.currency)}</strong>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {detail.auditLog.length > 0 && (
              <div className="tx-modal-section">
                <h3>Recent ledger trail</h3>
                <ul className="tx-modal-audit-list">
                  {detail.auditLog.slice(0, 4).map((entry) => (
                    <li key={entry.id}>
                      <strong>{entry.summary}</strong>
                      <small>
                        {entry.actorName} ·{' '}
                        {new Intl.DateTimeFormat('en-US', {
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        }).format(new Date(entry.createdAt))}
                      </small>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        ) : null}

        <div className="tx-modal-footer">
          <button type="button" className="filter-button" onClick={onClose}>
            Close
          </button>
          <Link
            className="primary-button"
            href={`/transactions/${transactionId}`}
            onClick={onClose}
          >
            Open full details &amp; edit
          </Link>
        </div>
      </div>
    </div>
  );
}
