'use client';

import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { DashboardIcon } from '@/components/dashboard-icon';
import { DateTimePicker } from '@/components/date-time-picker';
import { useCanManageFinance } from '@/components/auth-controls';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { MarkdownContent } from '@/components/markdown-content';
import { MarkdownNotesEditor } from '@/components/markdown-notes-editor';
import { ReceiptViewerModal } from '@/components/receipt-viewer-modal';
import { useToast } from '@/components/toast-provider';
import { formatMoney } from '@/lib/format-money';
import {
  paymentMethodLabels,
  paymentMethods,
  transactionFlags,
  type CategoryRecord,
  type PaymentMethod,
  type TransactionDetailRecord,
  type TransactionFlag,
  type TransactionReceiptRecord,
} from './types';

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

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso));
}

function localDateString(date: Date): string {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

type PendingAction =
  | {
      kind: 'edit';
      payload: {
        description: string;
        notes: string;
        flag: TransactionFlag | null;
        paymentMethod: PaymentMethod | null;
        tags: string[];
        transactionDate: string;
        transactionTime?: string;
        categoryId?: string;
      };
    }
  | { kind: 'delete-receipt'; receipt: TransactionReceiptRecord };

export function TransactionDetail({ transactionId }: { transactionId: string }) {
  const router = useRouter();
  const canManage = useCanManageFinance();
  const toast = useToast();
  const [detail, setDetail] = useState<TransactionDetailRecord | null>(null);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [showEdit, setShowEdit] = useState(false);
  const [showVoidDialog, setShowVoidDialog] = useState(false);
  const [isVoiding, setIsVoiding] = useState(false);
  const [editDescription, setEditDescription] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editTime, setEditTime] = useState('');
  const [editCategoryId, setEditCategoryId] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editFlag, setEditFlag] = useState<TransactionFlag | ''>('');
  const [editPaymentMethod, setEditPaymentMethod] = useState<PaymentMethod | ''>('');
  const [editTags, setEditTags] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [viewingReceipt, setViewingReceipt] = useState<TransactionReceiptRecord | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadDetail = useCallback(async () => {
    try {
      const [detailRes, catRes] = await Promise.all([
        fetch(`/api/transactions/${transactionId}`, { cache: 'no-store' }),
        fetch('/api/categories', { cache: 'no-store' }),
      ]);
      const detailBody = await detailRes.json();
      if (!detailRes.ok) throw new Error(detailBody.error ?? 'Could not load transaction details.');
      const nextDetail = detailBody as TransactionDetailRecord;
      setDetail(nextDetail);
      setEditDescription(nextDetail.transaction.description);
      setEditDate(nextDetail.transaction.transactionDate);
      setEditTime(nextDetail.transaction.transactionTime ?? '');
      setEditCategoryId(nextDetail.transaction.categoryId ?? '');
      setEditNotes(nextDetail.transaction.notes);
      setEditFlag(nextDetail.transaction.flag ?? '');
      setEditPaymentMethod(nextDetail.transaction.paymentMethod ?? '');
      setEditTags(nextDetail.transaction.tags.join(', '));
      if (catRes.ok) {
        const catBody = await catRes.json();
        setCategories(catBody.categories as CategoryRecord[]);
      }
      setError('');
    } catch (loadError) {
      setError(
        loadError instanceof Error ? loadError.message : 'Could not load transaction details.',
      );
    } finally {
      setIsLoading(false);
    }
  }, [transactionId]);

  useEffect(() => {
    // Load transaction details, receipts, and change ledger after the page mounts.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadDetail();
  }, [loadDetail]);

  function handleEditSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    const isCategorizable =
      detail.transaction.type === 'income' || detail.transaction.type === 'expense';
    setPendingAction({
      kind: 'edit',
      payload: {
        description: editDescription.trim(),
        notes: editNotes.trim(),
        flag: editFlag || null,
        paymentMethod: editPaymentMethod || null,
        tags: editTags
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean),
        transactionDate: editDate,
        transactionTime: editTime.trim(),
        ...(isCategorizable && editCategoryId ? { categoryId: editCategoryId } : {}),
      },
    });
  }

  async function handleVoidTransaction() {
    if (!detail) return;
    setIsVoiding(true);
    setError('');
    try {
      const response = await fetch(`/api/transactions/${transactionId}/void`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not void transaction.');
      setDetail(body as TransactionDetailRecord);
      setShowVoidDialog(false);
      toast.success('Transaction voided.');
      router.refresh();
    } catch (voidError) {
      const message =
        voidError instanceof Error ? voidError.message : 'Could not void transaction.';
      setError(message);
      toast.error(message);
    } finally {
      setIsVoiding(false);
    }
  }

  async function executePendingAction() {
    if (!pendingAction) return;
    setIsSubmitting(true);
    try {
      if (pendingAction.kind === 'edit') {
        const response = await fetch(`/api/transactions/${transactionId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(pendingAction.payload),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? 'Could not update transaction.');
        setDetail(body as TransactionDetailRecord);
        setShowEdit(false);
        toast.success('Transaction updated and recorded in the change ledger.');
        router.refresh();
      } else {
        const response = await fetch(
          `/api/transactions/${transactionId}/receipts/${pendingAction.receipt.id}`,
          { method: 'DELETE' },
        );
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? 'Could not remove receipt.');
        toast.success(`Removed receipt ${pendingAction.receipt.fileName}.`);
        await loadDetail();
      }
      setPendingAction(null);
    } catch (actionError) {
      const message =
        actionError instanceof Error ? actionError.message : 'Could not complete update.';
      setError(message);
      toast.error(message);
      setPendingAction(null);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleReceiptUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setIsUploading(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('file', file);
      const response = await fetch(`/api/transactions/${transactionId}/receipts`, {
        method: 'POST',
        body: formData,
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not upload receipt.');
      toast.success(`Attached receipt ${body.receipt.fileName}.`);
      await loadDetail();
    } catch (uploadError) {
      const message =
        uploadError instanceof Error ? uploadError.message : 'Could not upload receipt.';
      setError(message);
      toast.error(message);
    } finally {
      setIsUploading(false);
    }
  }

  const transaction = detail?.transaction;
  const editableCategories = categories.filter(
    (category) => !category.archived && category.type === transaction?.type,
  );

  return (
    <div className="management-page detail-page">
      <div className="detail-breadcrumb">
        <Link href="/transactions" className="detail-back-link">
          <DashboardIcon name="arrow-left" size={15} />
          Back to transactions
        </Link>
      </div>

      {isLoading ? (
        <div className="empty-state panel" role="status">
          <span className="loading-orbit" />
          <strong>Loading transaction details</strong>
        </div>
      ) : error && !transaction ? (
        <div className="empty-state panel" role="alert">
          <strong>Transaction unavailable</strong>
          <p>{error}</p>
          <Link className="text-link" href="/transactions">
            Return to transactions
          </Link>
        </div>
      ) : transaction && detail ? (
        <>
          <div className="management-heading">
            <div>
              <p className="eyebrow">{transaction.type.replace('-', ' ').toUpperCase()}</p>
              <h1>{transaction.description}</h1>
              {(transaction.flag || transaction.paymentMethod || transaction.tags.length > 0) && (
                <div className="entity-title-row" style={{ marginTop: 6 }}>
                  {transaction.paymentMethod && (
                    <span className="status-pill muted">
                      {paymentMethodLabels[transaction.paymentMethod]}
                    </span>
                  )}
                  {transaction.flag && (
                    <span className={`status-pill ${flagTone(transaction.flag)}`}>
                      {flagLabels[transaction.flag]}
                    </span>
                  )}
                  {transaction.tags.map((tag) => (
                    <span className="status-pill muted" key={tag}>
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
              <p className="heading-subtitle">
                <Link className="detail-inline-link" href={`/accounts/${transaction.accountId}`}>
                  {transaction.accountName}
                </Link>
                {transaction.destinationAccountId && transaction.destinationAccountName && (
                  <>
                    {' '}
                    →{' '}
                    <Link
                      className="detail-inline-link"
                      href={`/accounts/${transaction.destinationAccountId}`}
                    >
                      {transaction.destinationAccountName}
                    </Link>
                  </>
                )}
                {transaction.categoryName && ` · ${transaction.categoryName}`}
                {transaction.merchantName && ` · ${transaction.merchantName}`}
                {transaction.loanName && ` · ${transaction.loanName}`} ·{' '}
                {new Intl.DateTimeFormat('en-US', {
                  month: 'long',
                  day: 'numeric',
                  year: 'numeric',
                  timeZone: 'UTC',
                }).format(new Date(`${transaction.transactionDate}T00:00:00Z`))}
                {transaction.transactionTime ? ` at ${transaction.transactionTime}` : ''}
              </p>
            </div>
            <div className="detail-amount-box">
              <strong className={`detail-amount ${transaction.type}`}>
                {transaction.type === 'income' ||
                transaction.type === 'refund' ||
                transaction.type === 'card-payment'
                  ? '+'
                  : transaction.type === 'expense' || transaction.type === 'loan-payment'
                    ? '−'
                    : ''}
                {formatMoney(transaction.amountMinorUnits, transaction.currency)}
              </strong>
              {canManage && !transaction.voidedAt && (
                <button
                  type="button"
                  className="filter-button detail-action-button"
                  onClick={() => setShowEdit((open) => !open)}
                >
                  <DashboardIcon name="edit" size={14} />
                  {showEdit ? 'Close edit' : 'Edit details'}
                </button>
              )}
              {canManage && !transaction.voidedAt && transaction.type !== 'loan-payment' && (
                <button
                  type="button"
                  className="account-footer-btn is-danger detail-action-button"
                  onClick={() => setShowVoidDialog(true)}
                >
                  <DashboardIcon name="trash" size={13} />
                  Void transaction
                </button>
              )}
            </div>
          </div>

          {transaction.voidedAt && (
            <p className="form-alert error-alert" role="status">
              This transaction was voided on{' '}
              {new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(
                new Date(transaction.voidedAt),
              )}
              {transaction.voidReason ? ` — ${transaction.voidReason}` : ''}. It is excluded from
              account balances and reports.
            </p>
          )}

          {error && (
            <p className="form-alert error-alert" role="alert">
              {error}
            </p>
          )}

          {canManage && showEdit && (
            <section className="panel entry-panel" aria-labelledby="edit-tx-title">
              <div className="panel-heading">
                <div>
                  <h2 id="edit-tx-title">Edit transaction details</h2>
                  <p>Every saved edit is permanently logged in the change ledger below.</p>
                </div>
              </div>
              <form className="finance-form transaction-form" onSubmit={handleEditSubmit}>
                <label className="form-field">
                  <span>
                    Description <b>*</b>
                  </span>
                  <input
                    required
                    maxLength={120}
                    value={editDescription}
                    onChange={(event) => setEditDescription(event.target.value)}
                  />
                </label>
                <div className="form-field">
                  <span>
                    Date <b>*</b>
                  </span>
                  <DateTimePicker
                    mode="date"
                    required
                    maxDate={localDateString(new Date())}
                    value={editDate}
                    onChange={setEditDate}
                    ariaLabel="Transaction date"
                  />
                </div>
                <label className="form-field">
                  <span>Time (optional)</span>
                  <input
                    type="time"
                    value={editTime}
                    onChange={(event) => setEditTime(event.target.value)}
                  />
                </label>
                {(transaction.type === 'income' || transaction.type === 'expense') && (
                  <label className="form-field">
                    <span>Category</span>
                    <select
                      value={editCategoryId}
                      onChange={(event) => setEditCategoryId(event.target.value)}
                    >
                      {editableCategories.map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="form-field">
                  <span>Payment method</span>
                  <select
                    value={editPaymentMethod}
                    onChange={(event) =>
                      setEditPaymentMethod(event.target.value as PaymentMethod | '')
                    }
                  >
                    <option value="">N/A</option>
                    {paymentMethods.map((method) => (
                      <option value={method} key={method}>
                        {paymentMethodLabels[method]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="form-field">
                  <span>Mark / flag</span>
                  <select
                    value={editFlag}
                    onChange={(event) => setEditFlag(event.target.value as TransactionFlag | '')}
                  >
                    <option value="">None</option>
                    {transactionFlags.map((flag) => (
                      <option value={flag} key={flag}>
                        {flagLabels[flag]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="form-field">
                  <span>Tags (comma-separated)</span>
                  <input
                    maxLength={160}
                    value={editTags}
                    onChange={(event) => setEditTags(event.target.value)}
                    placeholder="e.g. warranty, tax, work-trip"
                  />
                </label>
                <div className="form-field form-field-full">
                  <span>Notes (Markdown supported)</span>
                  <MarkdownNotesEditor
                    id="edit-transaction-notes"
                    value={editNotes}
                    onChange={setEditNotes}
                    rows={6}
                  />
                </div>
                <div className="form-actions">
                  <span>Amounts and accounts remain immutable to protect ledger balances.</span>
                  <button className="primary-button" type="submit">
                    Save changes
                  </button>
                </div>
              </form>
            </section>
          )}

          <div className="tx-detail-grid">
            {transaction.splits.length > 0 && (
              <section className="panel tx-detail-card" aria-labelledby="tx-splits-heading">
                <div className="panel-heading">
                  <div>
                    <h2 id="tx-splits-heading">Split categories</h2>
                    <p>This expense is divided across {transaction.splits.length} categories.</p>
                  </div>
                </div>
                <div className="entity-list">
                  {transaction.splits.map((split, idx) => (
                    <div className="entity-row" key={`${split.categoryId}-${idx}`}>
                      <div className="entity-main">
                        <div>
                          <strong>{split.categoryName}</strong>
                          {split.note && <p className="entity-meta">{split.note}</p>}
                        </div>
                      </div>
                      <strong>{formatMoney(split.amountMinorUnits, transaction.currency)}</strong>
                    </div>
                  ))}
                </div>
              </section>
            )}
            {transaction.type === 'income' && transaction.grossAmountMinorUnits !== null && (
              <section
                className="panel tx-detail-card"
                aria-labelledby="tx-income-breakdown-heading"
              >
                <div className="panel-heading">
                  <div>
                    <h2 id="tx-income-breakdown-heading">Paycheck taxes &amp; benefits</h2>
                    <p>
                      Gross{' '}
                      <strong>
                        {formatMoney(transaction.grossAmountMinorUnits, transaction.currency)}
                      </strong>{' '}
                      → Net deposited{' '}
                      <strong>
                        {formatMoney(transaction.amountMinorUnits, transaction.currency)}
                      </strong>
                    </p>
                  </div>
                </div>
                {transaction.incomeDeductions.length > 0 ? (
                  <div className="entity-list">
                    {transaction.incomeDeductions.map((item, idx) => (
                      <div className="entity-row" key={`${item.label}-${idx}`}>
                        <div className="entity-main">
                          <div>
                            <div className="entity-title-row">
                              <strong>{item.label}</strong>
                              <span className="status-pill">{item.kind}</span>
                              <span className="status-pill muted">
                                {item.payer === 'employer' ? 'Employer' : 'My share'}
                              </span>
                            </div>
                          </div>
                        </div>
                        <strong>{formatMoney(item.amountMinorUnits, transaction.currency)}</strong>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="empty-copy">No itemized deductions recorded.</p>
                )}
              </section>
            )}
            <section className="panel tx-detail-card" aria-labelledby="tx-notes-heading">
              <div className="panel-heading">
                <div>
                  <h2 id="tx-notes-heading">Notes</h2>
                  <p>Rendered Markdown documentation attached to this entry.</p>
                </div>
              </div>
              <div className="tx-notes-body">
                <MarkdownContent
                  content={transaction.notes}
                  emptyText="No notes recorded for this transaction."
                />
              </div>
              {transaction.type === 'loan-payment' && (
                <div className="tx-meta-strip">
                  <span>
                    Principal:{' '}
                    <strong>
                      {formatMoney(transaction.principalMinorUnits, transaction.currency)}
                    </strong>
                  </span>
                  <span>
                    Interest:{' '}
                    <strong>
                      {formatMoney(transaction.interestMinorUnits, transaction.currency)}
                    </strong>
                  </span>
                </div>
              )}
              {transaction.refundOfTransactionId && (
                <div className="tx-meta-strip">
                  <span>Linked expense:</span>
                  <Link
                    className="detail-inline-link"
                    href={`/transactions/${transaction.refundOfTransactionId}`}
                  >
                    View original expense ›
                  </Link>
                </div>
              )}
              {detail.refunds.length > 0 && (
                <div className="tx-linked-refunds">
                  <h3>Linked refunds</h3>
                  <ul>
                    {detail.refunds.map((refund) => (
                      <li key={refund.id}>
                        <Link href={`/transactions/${refund.id}`}>{refund.description}</Link>
                        <strong className="report-positive">
                          +{formatMoney(refund.amountMinorUnits, refund.currency)}
                        </strong>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            <section className="panel tx-detail-card" aria-labelledby="tx-receipts-heading">
              <div className="panel-heading">
                <div>
                  <h2 id="tx-receipts-heading">
                    Receipts <span className="count-pill">{detail.receipts.length}</span>
                  </h2>
                  <p>Upload JPEG, PNG, WebP, or PDF receipts (up to 5 MB each).</p>
                </div>
                {canManage && detail.receiptStorageConfigured && (
                  <label
                    className={`primary-button receipt-upload-button ${isUploading ? 'is-disabled' : ''}`}
                  >
                    <DashboardIcon name="upload" size={15} />
                    <span>{isUploading ? 'Uploading…' : 'Add receipt'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      disabled={isUploading}
                      onChange={(event) => void handleReceiptUpload(event)}
                    />
                  </label>
                )}
              </div>

              {!detail.receiptStorageConfigured && (
                <div className="detail-notice" role="status">
                  <DashboardIcon name="paperclip" size={15} />
                  <span>
                    Receipt uploads require S3-compatible storage (configure{' '}
                    <code>S3_ENDPOINT</code>, <code>S3_BUCKET</code>, <code>S3_ACCESS_KEY_ID</code>,
                    and <code>S3_SECRET_ACCESS_KEY</code> in your server environment).
                  </span>
                </div>
              )}

              {detail.receipts.length === 0 ? (
                <div className="receipt-empty">
                  <DashboardIcon name="file" size={22} />
                  <p>No receipts attached to this transaction yet.</p>
                </div>
              ) : (
                <div className="receipt-list">
                  {detail.receipts.map((receipt) => (
                    <div className="receipt-row" key={receipt.id}>
                      <span className="receipt-row-icon">
                        <DashboardIcon
                          name={receipt.contentType === 'application/pdf' ? 'file' : 'receipt'}
                          size={16}
                        />
                      </span>
                      <div className="receipt-row-copy">
                        <strong>{receipt.fileName}</strong>
                        <small>
                          {formatBytes(receipt.sizeBytes)} · Uploaded{' '}
                          {formatDateTime(receipt.createdAt)}
                        </small>
                      </div>
                      <div className="receipt-row-actions">
                        <button
                          type="button"
                          className="filter-button"
                          onClick={() => setViewingReceipt(receipt)}
                        >
                          <DashboardIcon name="eye" size={14} />
                          View
                        </button>
                        <a
                          className="filter-button"
                          href={`/api/transactions/${transactionId}/receipts/${receipt.id}?download=true`}
                          aria-label={`Download ${receipt.fileName}`}
                        >
                          <DashboardIcon name="download" size={14} />
                        </a>
                        {canManage && (
                          <button
                            type="button"
                            className="filter-button detail-action-danger"
                            aria-label={`Delete ${receipt.fileName}`}
                            onClick={() => setPendingAction({ kind: 'delete-receipt', receipt })}
                          >
                            <DashboardIcon name="trash" size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <section className="panel tx-audit-card" aria-labelledby="tx-audit-heading">
            <div className="panel-heading">
              <div>
                <h2 id="tx-audit-heading">
                  Change ledger <span className="count-pill">{detail.auditLog.length}</span>
                </h2>
                <p>Immutable audit history of creation, edits, refunds, and receipt updates.</p>
              </div>
              <DashboardIcon name="history" size={18} />
            </div>

            {detail.auditLog.length === 0 ? (
              <p className="md-empty">
                No change log entries recorded for this legacy transaction yet. Future edits or
                receipt changes will appear here.
              </p>
            ) : (
              <ol className="audit-timeline">
                {detail.auditLog.map((entry) => (
                  <li className="audit-entry" key={entry.id}>
                    <span className={`audit-dot audit-${entry.action}`} aria-hidden="true" />
                    <div className="audit-entry-body">
                      <div className="audit-entry-head">
                        <strong>{entry.summary}</strong>
                        <small>
                          {entry.actorName} · {formatDateTime(entry.createdAt)}
                        </small>
                      </div>
                      {entry.changes.length > 0 && (
                        <div className="audit-changes">
                          {entry.changes.map((change, idx) => (
                            <div className="audit-change-row" key={`${entry.id}-${idx}`}>
                              <span className="audit-change-field">{change.field}</span>
                              {change.before !== null && (
                                <span className="audit-change-before">{change.before}</span>
                              )}
                              {change.before !== null && change.after !== null && (
                                <span className="audit-change-arrow" aria-hidden="true">
                                  →
                                </span>
                              )}
                              {change.after !== null && (
                                <span className="audit-change-after">{change.after}</span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </>
      ) : null}

      <ReceiptViewerModal
        receipt={viewingReceipt}
        transactionId={transactionId}
        onClose={() => setViewingReceipt(null)}
      />

      <ConfirmDialog
        open={pendingAction !== null}
        title={
          pendingAction?.kind === 'delete-receipt' ? 'Delete receipt?' : 'Save transaction changes?'
        }
        description={
          pendingAction?.kind === 'delete-receipt'
            ? `Remove "${pendingAction.receipt.fileName}" from this transaction and delete it from storage?`
            : 'Apply these updates and record them in this transaction’s change ledger?'
        }
        confirmLabel={pendingAction?.kind === 'delete-receipt' ? 'Delete receipt' : 'Save changes'}
        tone={pendingAction?.kind === 'delete-receipt' ? 'danger' : 'primary'}
        busy={isSubmitting}
        onConfirm={() => void executePendingAction()}
        onCancel={() => setPendingAction(null)}
      />
      <ConfirmDialog
        open={showVoidDialog}
        title="Void this transaction?"
        description="Voiding marks this entry as reversed and removes it from account balances and reports while keeping a permanent audit trail."
        detail="Voided transactions cannot be edited or refunded."
        confirmLabel="Void transaction"
        tone="danger"
        busy={isVoiding}
        onConfirm={() => void handleVoidTransaction()}
        onCancel={() => setShowVoidDialog(false)}
      />
    </div>
  );
}
