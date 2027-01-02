'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { DashboardIcon } from '@/components/dashboard-icon';
import { DateTimePicker } from '@/components/date-time-picker';
import { useCanManageFinance } from '@/components/auth-controls';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { TransactionEntryModal } from './transaction-entry-form';
import { useToast } from '@/components/toast-provider';
import { formatMoney } from '@/lib/format-money';
import { markdownPlainPreview } from '@/lib/markdown';
import {
  accountTypes,
  type AccountDetailSummary,
  type AccountType,
  type TransactionRecord,
} from './types';

const typeLabels: Record<AccountType, string> = {
  checking: 'Checking',
  savings: 'Savings',
  cash: 'Cash',
  'credit-card': 'Credit card',
  'gift-card': 'Gift card',
  investment: 'Investment',
  other: 'Other',
};

type PendingAction =
  | { kind: 'archive'; nextArchived: boolean }
  | { kind: 'recycle' }
  | { kind: 'restore-bin' }
  | { kind: 'permanent-delete' }
  | {
      kind: 'edit';
      payload: {
        name: string;
        institution: string;
        type: AccountType;
        openingBalance?: string;
        openingBalanceDate?: string | null;
      };
    };

function formatEditableAmount(minorUnits: number, currency: string): string {
  const digits =
    new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 2;
  const divisor = 10 ** digits;
  return (minorUnits / divisor).toFixed(digits);
}

export function AccountDetail({ accountId }: { accountId: string }) {
  const router = useRouter();
  const canManage = useCanManageFinance();
  const toast = useToast();
  const [detail, setDetail] = useState<AccountDetailSummary | null>(null);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [totalTransactions, setTotalTransactions] = useState(0);
  const [voidedCount, setVoidedCount] = useState(0);
  const [showVoided, setShowVoided] = useState(false);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingTx, setIsLoadingTx] = useState(true);
  const [showEdit, setShowEdit] = useState(false);
  const [showAddTxModal, setShowAddTxModal] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  const loadAccount = useCallback(async () => {
    try {
      const response = await fetch(`/api/accounts/${accountId}`, { cache: 'no-store' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not load account details.');
      setDetail(body as AccountDetailSummary);
      setError('');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load account details.');
    } finally {
      setIsLoading(false);
    }
  }, [accountId]);

  const loadTransactions = useCallback(async () => {
    setIsLoadingTx(true);
    try {
      const params = new URLSearchParams({
        accountId,
        page: String(page),
        includeVoided: String(showVoided),
      });
      if (activeQuery.trim()) params.set('q', activeQuery.trim());
      const response = await fetch(`/api/transactions?${params.toString()}`, { cache: 'no-store' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not load related transactions.');
      setTransactions(body.transactions as TransactionRecord[]);
      setTotalTransactions(body.total as number);
      setVoidedCount(Number(body.voidedCount ?? 0));
    } catch (loadError) {
      toast.error(
        loadError instanceof Error ? loadError.message : 'Could not load related transactions.',
      );
    } finally {
      setIsLoadingTx(false);
    }
  }, [accountId, page, activeQuery, showVoided, toast]);

  useEffect(() => {
    // Load account detail after the view mounts or the selected account changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadAccount();
  }, [loadAccount]);

  useEffect(() => {
    // Load related ledger entries after the view mounts or filters change.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadTransactions();
  }, [loadTransactions]);

  function submitEditForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get('name') ?? '').trim();
    const institution = String(form.get('institution') ?? '').trim();
    const type = String(form.get('type') ?? 'checking') as AccountType;
    const openingBalance = String(form.get('openingBalance') ?? '').trim();
    const openingBalanceDateRaw = String(form.get('openingBalanceDate') ?? '').trim();
    setPendingAction({
      kind: 'edit',
      payload: {
        name,
        institution,
        type,
        ...(openingBalance ? { openingBalance } : {}),
        openingBalanceDate: openingBalanceDateRaw || null,
      },
    });
  }

  async function executePendingAction() {
    if (!pendingAction || !detail) return;
    setIsSubmitting(true);
    try {
      if (pendingAction.kind === 'permanent-delete') {
        const response = await fetch(`/api/accounts/${accountId}`, { method: 'DELETE' });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? 'Could not permanently delete account.');
        toast.success(`${detail.account.name} was permanently deleted.`);
        setPendingAction(null);
        router.push('/accounts');
        return;
      }

      const bodyPayload =
        pendingAction.kind === 'archive'
          ? { archived: pendingAction.nextArchived }
          : pendingAction.kind === 'recycle'
            ? { recycled: true }
            : pendingAction.kind === 'restore-bin'
              ? { recycled: false }
              : pendingAction.payload;

      const response = await fetch(`/api/accounts/${accountId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not update account.');

      if (pendingAction.kind === 'archive') {
        toast.success(
          pendingAction.nextArchived
            ? `${detail.account.name} was archived.`
            : `${detail.account.name} was restored.`,
        );
      } else if (pendingAction.kind === 'recycle') {
        toast.success(`${detail.account.name} was moved to the recycle bin.`);
      } else if (pendingAction.kind === 'restore-bin') {
        toast.success(`${detail.account.name} was restored from the recycle bin.`);
      } else {
        toast.success(`${pendingAction.payload.name} was updated.`);
        setShowEdit(false);
      }

      setPendingAction(null);
      await loadAccount();
    } catch (actionError) {
      const message =
        actionError instanceof Error ? actionError.message : 'Could not complete account update.';
      setError(message);
      toast.error(message);
      setPendingAction(null);
    } finally {
      setIsSubmitting(false);
    }
  }

  const account = detail?.account;
  const pageCount = Math.max(1, Math.ceil(totalTransactions / 25));

  const confirmConfig = (() => {
    if (!pendingAction || !account) return null;
    switch (pendingAction.kind) {
      case 'edit':
        return {
          title: 'Save account changes?',
          description: `Update details for "${account.name}".`,
          confirmLabel: 'Save changes',
          tone: 'primary' as const,
        };
      case 'archive':
        return {
          title: pendingAction.nextArchived ? 'Archive account?' : 'Restore archived account?',
          description: pendingAction.nextArchived
            ? `Archive "${account.name}"? It will be hidden from active dropdowns while preserving its ledger history.`
            : `Restore "${account.name}" back to your active accounts?`,
          confirmLabel: pendingAction.nextArchived ? 'Archive account' : 'Restore account',
          tone: 'warning' as const,
        };
      case 'recycle':
        return {
          title: 'Move account to recycle bin?',
          description: `Send "${account.name}" to the recycle bin.`,
          detail:
            account.transactionCount > 0
              ? `This account has ${account.transactionCount} linked ${account.transactionCount === 1 ? 'transaction' : 'transactions'}. Items in the recycle bin are never deleted automatically, and accounts with transactions cannot be permanently deleted.`
              : 'Items in the recycle bin are never deleted automatically. You can restore or permanently delete this empty account later from the recycle bin.',
          confirmLabel: 'Move to recycle bin',
          tone: 'warning' as const,
        };
      case 'restore-bin':
        return {
          title: 'Restore account from recycle bin?',
          description: `Move "${account.name}" back out of the recycle bin.`,
          confirmLabel: 'Restore account',
          tone: 'primary' as const,
        };
      case 'permanent-delete':
        return {
          title: 'Delete account permanently?',
          description: `Permanently delete "${account.name}" from the recycle bin. This cannot be undone.`,
          confirmLabel: 'Delete permanently',
          tone: 'danger' as const,
        };
    }
  })();

  return (
    <div className="management-page detail-page">
      <div className="detail-breadcrumb">
        <Link href="/accounts" className="detail-back-link">
          <DashboardIcon name="arrow-left" size={15} />
          Back to accounts
        </Link>
      </div>

      {isLoading ? (
        <div className="empty-state panel" role="status">
          <span className="loading-orbit" />
          <strong>Loading account details</strong>
        </div>
      ) : error && !account ? (
        <div className="empty-state panel" role="alert">
          <strong>Account unavailable</strong>
          <p>{error}</p>
          <Link className="text-link" href="/accounts">
            Return to accounts
          </Link>
        </div>
      ) : account && detail ? (
        <>
          <div className="management-heading">
            <div>
              <p className="eyebrow">
                {typeLabels[account.type].toUpperCase()} · {account.currency}
              </p>
              <div className="detail-title-row">
                <h1>{account.name}</h1>
                {account.recycledAt ? (
                  <span className="status-pill status-recycled">In recycle bin</span>
                ) : account.archived ? (
                  <span className="status-pill status-archived">Archived</span>
                ) : (
                  <span className="status-pill status-active">Active</span>
                )}
              </div>
              <p className="heading-subtitle">
                {account.institution || 'Personal account'} · {detail.transactionCount}{' '}
                {detail.transactionCount === 1 ? 'transaction' : 'transactions'}
              </p>
            </div>
            {canManage && (
              <div className="detail-actions">
                {!account.recycledAt ? (
                  <>
                    <Link
                      href={`/timeline?accountId=${account.id}`}
                      className="filter-button detail-action-button"
                    >
                      <DashboardIcon name="history" size={14} />
                      Timeline
                    </Link>
                    <button
                      type="button"
                      className="filter-button detail-action-button"
                      onClick={() => setShowEdit((open) => !open)}
                    >
                      <DashboardIcon name="edit" size={14} />
                      {showEdit ? 'Close edit' : 'Edit'}
                    </button>
                    <button
                      type="button"
                      className="filter-button detail-action-button"
                      disabled={!account.archived && account.currentBalanceMinorUnits !== 0}
                      title={
                        !account.archived && account.currentBalanceMinorUnits !== 0
                          ? 'Only accounts with a zero balance can be archived'
                          : undefined
                      }
                      onClick={() =>
                        setPendingAction({ kind: 'archive', nextArchived: !account.archived })
                      }
                    >
                      {account.archived ? 'Restore' : 'Archive'}
                    </button>
                    <button
                      type="button"
                      className="filter-button detail-action-danger"
                      disabled={
                        account.transactionCount > 0 || account.currentBalanceMinorUnits !== 0
                      }
                      title={
                        account.transactionCount > 0
                          ? 'Accounts with transactions cannot be deleted — archive once balance is zero'
                          : account.currentBalanceMinorUnits !== 0
                            ? 'Zero out the balance before moving to the recycle bin'
                            : 'Move to recycle bin'
                      }
                      onClick={() => setPendingAction({ kind: 'recycle' })}
                    >
                      <DashboardIcon name="trash" size={14} />
                      Recycle bin
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="primary-button"
                      onClick={() => setPendingAction({ kind: 'restore-bin' })}
                    >
                      <DashboardIcon name="restore" size={15} />
                      Restore account
                    </button>
                    <button
                      type="button"
                      className="filter-button detail-action-danger"
                      disabled={account.transactionCount > 0}
                      title={
                        account.transactionCount > 0
                          ? 'Accounts with transactions cannot be permanently deleted'
                          : 'Delete permanently'
                      }
                      onClick={() => setPendingAction({ kind: 'permanent-delete' })}
                    >
                      <DashboardIcon name="trash" size={14} />
                      Delete permanently
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {account.recycledAt && (
            <div className="detail-notice warning-notice" role="status">
              <DashboardIcon name="alert" size={16} />
              <span>
                This account is in the recycle bin (moved on{' '}
                {new Date(account.recycledAt).toLocaleDateString()}). Recycled accounts are never
                deleted automatically.
                {account.transactionCount > 0
                  ? ' Permanent deletion is disabled because it has linked transactions.'
                  : ' You can restore it or permanently delete it here.'}
              </span>
            </div>
          )}

          {error && (
            <p className="form-alert error-alert" role="alert">
              {error}
            </p>
          )}

          <section className="account-detail-metrics" aria-label="Account financial summary">
            <article className="panel account-detail-metric">
              <small>Current balance</small>
              <strong>{formatMoney(account.currentBalanceMinorUnits, account.currency)}</strong>
            </article>
            <article className="panel account-detail-metric">
              <small>
                Starting balance
                {account.openingBalanceDate ? ` · as of ${account.openingBalanceDate}` : ''}
              </small>
              <strong>{formatMoney(account.openingBalanceMinorUnits, account.currency)}</strong>
            </article>
            <article className="panel account-detail-metric">
              <small>Total inflows</small>
              <strong className="report-positive">
                +{formatMoney(detail.totalInflowMinorUnits, account.currency)}
              </strong>
            </article>
            <article className="panel account-detail-metric">
              <small>Total outflows</small>
              <strong className="report-negative">
                −{formatMoney(detail.totalOutflowMinorUnits, account.currency)}
              </strong>
            </article>
          </section>

          {canManage && showEdit && !account.recycledAt && (
            <section className="panel entry-panel" aria-labelledby="edit-account-title">
              <div className="panel-heading">
                <div>
                  <h2 id="edit-account-title">Edit account details</h2>
                  <p>
                    Currency stays fixed. You can update the starting balance and its &ldquo;as
                    of&rdquo; date anytime as you backfill earlier months.
                  </p>
                </div>
              </div>
              <form className="finance-form" onSubmit={submitEditForm}>
                <label className="form-field">
                  <span>
                    Account name <b>*</b>
                  </span>
                  <input name="name" required maxLength={80} defaultValue={account.name} />
                </label>
                <label className="form-field">
                  <span>Bank or institution</span>
                  <input name="institution" maxLength={80} defaultValue={account.institution} />
                </label>
                <label className="form-field">
                  <span>
                    Account type <b>*</b>
                  </span>
                  <select name="type" required defaultValue={account.type}>
                    {accountTypes.map((type) => (
                      <option key={type} value={type}>
                        {typeLabels[type]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="form-field">
                  <span>Starting balance ({account.currency})</span>
                  <input
                    name="openingBalance"
                    inputMode="decimal"
                    pattern="-?[0-9]+(\.[0-9]{1,4})?"
                    defaultValue={formatEditableAmount(
                      account.type === 'credit-card'
                        ? Math.abs(account.openingBalanceMinorUnits)
                        : account.openingBalanceMinorUnits,
                      account.currency,
                    )}
                  />
                </label>
                <div className="form-field">
                  <span>Balance as of date</span>
                  <DateTimePicker
                    mode="date"
                    name="openingBalanceDate"
                    defaultValue={account.openingBalanceDate ?? ''}
                    maxDate={new Date().toISOString().slice(0, 10)}
                    ariaLabel="Balance as of date"
                  />
                  <small className="field-hint">
                    Leave blank to include all transactions in current balance, or set a date so
                    only transactions on/after it change current balance.
                  </small>
                </div>
                <div className="form-actions">
                  <span>Changes apply immediately across your ledger and reports.</span>
                  <button className="primary-button" type="submit">
                    Save changes
                  </button>
                </div>
              </form>
            </section>
          )}

          <section className="account-detail-transactions" aria-labelledby="account-tx-heading">
            <div className="section-title-row">
              <div>
                <h2 id="account-tx-heading">
                  Related transactions <span className="count-pill">{totalTransactions}</span>
                </h2>
                <p>All ledger entries touching this account as source or transfer destination.</p>
              </div>
              <div className="account-view-controls">
                <button
                  type="button"
                  role="switch"
                  aria-checked={showVoided}
                  className={`timeline-archived-toggle ${showVoided ? 'is-on' : ''}`}
                  onClick={() => {
                    setPage(1);
                    setShowVoided((current) => !current);
                  }}
                >
                  <span className="timeline-archived-switch" aria-hidden="true">
                    <span className="timeline-archived-thumb" />
                  </span>
                  <span>{showVoided ? 'Showing voided' : 'Show voided'}</span>
                  {voidedCount > 0 && (
                    <span className="timeline-archived-bubble" aria-label={`${voidedCount} voided`}>
                      {voidedCount}
                    </span>
                  )}
                </button>
                {canManage && !account.archived && !account.recycledAt && (
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => setShowAddTxModal(true)}
                  >
                    <DashboardIcon name="plus" size={16} />
                    Add transaction
                  </button>
                )}
              </div>
            </div>

            <form
              className="panel account-tx-search"
              onSubmit={(event) => {
                event.preventDefault();
                setPage(1);
                setActiveQuery(query);
              }}
            >
              <label className="transaction-search-field">
                <DashboardIcon name="search" size={16} />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  maxLength={80}
                  placeholder="Search this account's transactions…"
                  aria-label="Search account transactions"
                />
              </label>
              <button className="primary-button transaction-search-submit" type="submit">
                Search
              </button>
            </form>

            {isLoadingTx ? (
              <div className="empty-state panel" role="status">
                <span className="loading-orbit" />
                <strong>Loading related transactions</strong>
              </div>
            ) : transactions.length === 0 ? (
              <div className="empty-state panel">
                <span className="empty-icon">
                  <DashboardIcon name="activity" size={22} />
                </span>
                <strong>No transactions found for this account</strong>
                <p>
                  {activeQuery
                    ? 'Try clearing the search query to see all transactions.'
                    : 'Transactions recorded against this account will appear here.'}
                </p>
              </div>
            ) : (
              <div className="transaction-ledger panel" aria-label="Account transactions">
                {transactions.map((transaction) => {
                  const isIncomingTransfer =
                    transaction.type === 'transfer' &&
                    transaction.destinationAccountId === account.id;
                  const isPositive =
                    transaction.type === 'income' ||
                    transaction.type === 'refund' ||
                    transaction.type === 'card-payment' ||
                    isIncomingTransfer;
                  const amountTone =
                    transaction.type === 'transfer'
                      ? isIncomingTransfer
                        ? 'income'
                        : 'expense'
                      : transaction.type;
                  return (
                    <article className="ledger-row" key={transaction.id}>
                      <span className={`ledger-type-icon ${transaction.type}`}>
                        <DashboardIcon
                          name={
                            transaction.type === 'income' || transaction.type === 'refund'
                              ? 'arrow-down'
                              : transaction.type === 'transfer'
                                ? 'repeat'
                                : 'arrow-up'
                          }
                          size={17}
                        />
                      </span>
                      <span className="ledger-primary">
                        <Link
                          className="ledger-title-link"
                          href={`/transactions/${transaction.id}`}
                        >
                          <strong>{transaction.description}</strong>
                        </Link>
                        <small>
                          {transaction.type === 'transfer'
                            ? `${transaction.accountName} → ${transaction.destinationAccountName}`
                            : transaction.type === 'card-payment'
                              ? 'Card payment (cash)'
                              : transaction.type === 'loan-payment'
                                ? `${transaction.loanName} | ${transaction.accountName}`
                                : `${transaction.categoryName} | ${transaction.accountName}`}
                          {transaction.receiptCount > 0 && (
                            <span className="ledger-receipt-pill">
                              <DashboardIcon name="paperclip" size={11} />
                              {transaction.receiptCount}
                            </span>
                          )}
                        </small>
                        {transaction.notes && (
                          <small className="ledger-notes">
                            {markdownPlainPreview(transaction.notes, 110)}
                          </small>
                        )}
                      </span>
                      <time className="ledger-date" dateTime={transaction.transactionDate}>
                        {new Intl.DateTimeFormat('en-US', {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                          timeZone: 'UTC',
                        }).format(new Date(`${transaction.transactionDate}T00:00:00Z`))}
                      </time>
                      <div className="ledger-row-end">
                        <strong className={`ledger-amount ${amountTone}`}>
                          {isPositive ? '+' : '−'}
                          {formatMoney(transaction.amountMinorUnits, transaction.currency)}
                        </strong>
                        <Link
                          className="ledger-detail-link"
                          href={`/transactions/${transaction.id}`}
                        >
                          Details ›
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {totalTransactions > 25 && (
              <div className="transaction-pagination">
                <span>
                  Showing {Math.min((page - 1) * 25 + 1, totalTransactions)}–
                  {Math.min(page * 25, totalTransactions)} of {totalTransactions}
                </span>
                <div>
                  <button
                    type="button"
                    className="filter-button"
                    disabled={page <= 1}
                    onClick={() => setPage((current) => current - 1)}
                  >
                    Previous
                  </button>
                  <span>
                    Page {page} of {pageCount}
                  </span>
                  <button
                    type="button"
                    className="filter-button"
                    disabled={page >= pageCount}
                    onClick={() => setPage((current) => current + 1)}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </section>
        </>
      ) : null}

      <ConfirmDialog
        open={confirmConfig !== null}
        title={confirmConfig?.title ?? ''}
        description={confirmConfig?.description ?? ''}
        detail={confirmConfig?.detail}
        confirmLabel={confirmConfig?.confirmLabel}
        tone={confirmConfig?.tone}
        busy={isSubmitting}
        onConfirm={() => void executePendingAction()}
        onCancel={() => setPendingAction(null)}
      />
      <TransactionEntryModal
        open={showAddTxModal}
        defaultAccountId={account?.id}
        onClose={() => setShowAddTxModal(false)}
        onSaved={async () => {
          setShowAddTxModal(false);
          setPage(1);
          await Promise.all([loadAccount(), loadTransactions()]);
          router.refresh();
        }}
      />
    </div>
  );
}
