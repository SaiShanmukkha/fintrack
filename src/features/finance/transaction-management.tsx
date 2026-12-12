'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { DashboardIcon } from '@/components/dashboard-icon';
import { useCanManageFinance } from '@/components/auth-controls';
import { MarkdownNotesEditor } from '@/components/markdown-notes-editor';
import { useToast } from '@/components/toast-provider';
import { formatMoney } from '@/lib/format-money';
import { markdownPlainPreview } from '@/lib/markdown';
import type {
  AccountRecord,
  CategoryRecord,
  ManualTransactionType,
  TransactionRecord,
} from './types';

type FilterDraft = { query: string; type: string; accountId: string; from: string; to: string };

function localDateString(date: Date): string {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

function moneyInputValue(minorUnits: number, currency: string): string {
  const fractionDigits =
    new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits ?? 2;
  return (minorUnits / 10 ** fractionDigits).toFixed(fractionDigits);
}

const emptyFilters: FilterDraft = { query: '', type: '', accountId: '', from: '', to: '' };

export function TransactionManagement() {
  const canManage = useCanManageFinance();
  const toast = useToast();
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [receiptStorageConfigured, setReceiptStorageConfigured] = useState(false);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [type, setType] = useState<ManualTransactionType>('expense');
  const [refundTarget, setRefundTarget] = useState<TransactionRecord | null>(null);
  const [sourceAccountId, setSourceAccountId] = useState('');
  const [destinationAccountId, setDestinationAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [transactionDate, setTransactionDate] = useState('');
  const [notes, setNotes] = useState('');
  const [pendingReceipts, setPendingReceipts] = useState<File[]>([]);
  const [draftFilters, setDraftFilters] = useState<FilterDraft>(emptyFilters);
  const [activeFilters, setActiveFilters] = useState<FilterDraft>(emptyFilters);
  const [filtersExpanded, setFiltersExpanded] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const idempotencyKey = useRef<string | null>(null);
  const isRefunding = refundTarget !== null;

  const activeAccounts = useMemo(() => accounts.filter((account) => !account.archived), [accounts]);
  const visibleCategories = useMemo(
    () => categories.filter((category) => !category.archived && category.type === type),
    [categories, type],
  );
  const sourceAccount = activeAccounts.find((account) => account.id === sourceAccountId);
  const activeFilterCount = [
    activeFilters.type,
    activeFilters.accountId,
    activeFilters.from,
    activeFilters.to,
  ].filter(Boolean).length;
  const hasDraftFilters = Boolean(
    draftFilters.query.trim() ||
    draftFilters.type ||
    draftFilters.accountId ||
    draftFilters.from ||
    draftFilters.to,
  );
  const hasActiveFilters = Boolean(activeFilters.query.trim() || activeFilterCount > 0);
  const destinationAccounts = activeAccounts.filter(
    (account) => account.id !== sourceAccountId && account.currency === sourceAccount?.currency,
  );

  const loadTransactions = useCallback(
    async (requestedPage = page) => {
      const params = new URLSearchParams({ page: String(requestedPage) });
      if (activeFilters.query.trim()) params.set('q', activeFilters.query.trim());
      if (activeFilters.type) params.set('type', activeFilters.type);
      if (activeFilters.accountId) params.set('accountId', activeFilters.accountId);
      if (activeFilters.from) params.set('from', activeFilters.from);
      if (activeFilters.to) params.set('to', activeFilters.to);
      try {
        const response = await fetch(`/api/transactions?${params.toString()}`);
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? 'Could not load transactions.');
        setTransactions(body.transactions as TransactionRecord[]);
        setTotal(body.total as number);
        setReceiptStorageConfigured(Boolean(body.receiptStorageConfigured));
        setError('');
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : 'Could not load transactions.');
      } finally {
        setIsLoading(false);
      }
    },
    [activeFilters, page],
  );

  useEffect(() => {
    // The request resolves after rendering and populates the transaction history.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadTransactions();
  }, [loadTransactions]);

  useEffect(() => {
    let cancelled = false;
    async function loadReferenceData() {
      try {
        const [accountResponse, categoryResponse] = await Promise.all([
          fetch('/api/accounts'),
          fetch('/api/categories'),
        ]);
        const [accountBody, categoryBody] = await Promise.all([
          accountResponse.json(),
          categoryResponse.json(),
        ]);
        if (!accountResponse.ok) throw new Error(accountBody.error ?? 'Could not load accounts.');
        if (!categoryResponse.ok)
          throw new Error(categoryBody.error ?? 'Could not load categories.');
        if (cancelled) return;
        const loadedAccounts = accountBody.accounts as AccountRecord[];
        const loadedCategories = categoryBody.categories as CategoryRecord[];
        setAccounts(loadedAccounts);
        setCategories(loadedCategories);
        setSourceAccountId(loadedAccounts.find((account) => !account.archived)?.id ?? '');
        setDestinationAccountId('');
        setCategoryId(
          loadedCategories.find((category) => !category.archived && category.type === 'expense')
            ?.id ?? '',
        );
        setTransactionDate(localDateString(new Date()));
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : 'Could not load form options.');
        }
      }
    }
    void loadReferenceData();
    return () => {
      cancelled = true;
    };
  }, []);

  function changeType(nextType: ManualTransactionType) {
    setType(nextType);
    setCategoryId(
      categories.find((category) => !category.archived && category.type === nextType)?.id ?? '',
    );
  }

  async function saveTransaction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setSuccess('');
    const formElement = event.currentTarget;
    const payload = Object.fromEntries(new FormData(formElement).entries());
    if (!refundTarget) payload.type = type;
    payload.transactionDate = transactionDate;
    payload.notes = notes;
    if (type === 'transfer') delete payload.categoryId;
    const requestKey = idempotencyKey.current ?? crypto.randomUUID();
    idempotencyKey.current = requestKey;
    setIsSaving(true);
    try {
      const response = await fetch(
        refundTarget ? `/api/transactions/${refundTarget.id}/refunds` : '/api/transactions',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': requestKey },
          body: JSON.stringify(payload),
        },
      );
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not save transaction.');
      idempotencyKey.current = null;
      const createdId = (body.transaction as TransactionRecord | undefined)?.id;
      let uploadedReceipts = 0;
      if (createdId && pendingReceipts.length > 0 && receiptStorageConfigured) {
        for (const file of pendingReceipts) {
          const formData = new FormData();
          formData.append('file', file);
          const uploadRes = await fetch(`/api/transactions/${createdId}/receipts`, {
            method: 'POST',
            body: formData,
          });
          if (uploadRes.ok) {
            uploadedReceipts += 1;
          } else {
            const uploadBody = await uploadRes.json().catch(() => ({}));
            toast.error(uploadBody.error ?? `Could not upload receipt ${file.name}.`);
          }
        }
      }
      const message = refundTarget
        ? `Refund recorded for ${refundTarget.description}.`
        : uploadedReceipts > 0
          ? `Transaction added with ${uploadedReceipts} ${uploadedReceipts === 1 ? 'receipt' : 'receipts'}.`
          : 'Transaction added to your ledger.';
      setSuccess(message);
      toast.success(message);
      setShowForm(false);
      setRefundTarget(null);
      setNotes('');
      setPendingReceipts([]);
      formElement.reset();
      setPage(1);
      const [accountResponse] = await Promise.all([fetch('/api/accounts'), loadTransactions(1)]);
      const accountBody = await accountResponse.json();
      if (accountResponse.ok) setAccounts(accountBody.accounts as AccountRecord[]);
    } catch (saveError) {
      const message =
        saveError instanceof Error ? saveError.message : 'Could not save transaction.';
      setError(message);
      toast.error(message);
    } finally {
      setIsSaving(false);
    }
  }

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setActiveFilters({ ...draftFilters });
    setFiltersExpanded(false);
  }

  function clearFilters() {
    setPage(1);
    setDraftFilters(emptyFilters);
    setActiveFilters(emptyFilters);
  }

  function startRefund(transaction: TransactionRecord) {
    const refundAccount =
      activeAccounts.find(
        (account) =>
          account.id === transaction.accountId && account.currency === transaction.currency,
      ) ?? activeAccounts.find((account) => account.currency === transaction.currency);
    setRefundTarget(transaction);
    setType('expense');
    setSourceAccountId(refundAccount?.id ?? '');
    setNotes('');
    setPendingReceipts([]);
    setShowForm(true);
    setError('');
    setSuccess('');
    idempotencyKey.current = null;
  }

  const pageCount = Math.max(1, Math.ceil(total / 25));

  return (
    <div className="management-page transaction-page">
      <div className="management-heading">
        <div>
          <p className="eyebrow">YOUR MONEY, IN CONTEXT</p>
          <h1>Transactions</h1>
          <p className="heading-subtitle">
            Record the movement of money and keep each account balance up to date.
          </p>
        </div>
        {canManage && (
          <button
            className="primary-button"
            type="button"
            onClick={() => {
              if (showForm) {
                idempotencyKey.current = null;
                setRefundTarget(null);
                setNotes('');
                setPendingReceipts([]);
              }
              setShowForm((open) => !open);
              setError('');
            }}
          >
            <DashboardIcon name="plus" size={18} />
            {showForm ? 'Close form' : 'Add transaction'}
          </button>
        )}
      </div>

      <div className="management-note">
        <span className="sample-dot" /> Income, expenses, refunds, and same-currency transfers are
        private to your signed-in profile.
      </div>

      {error && (
        <p className="form-alert error-alert" role="alert">
          {error}
        </p>
      )}
      {success && (
        <p className="form-alert success-alert" role="status">
          {success}
        </p>
      )}

      {canManage && showForm && (
        <section className="panel entry-panel transaction-entry-panel">
          <div className="panel-heading">
            <div>
              <h2>{isRefunding ? `Refund ${refundTarget.description}` : 'Record a transaction'}</h2>
              <p>
                {isRefunding
                  ? `Up to ${formatMoney(refundTarget.amountMinorUnits - refundTarget.refundedMinorUnits, refundTarget.currency)} remains refundable. This refund will stay linked to its original expense.`
                  : 'Balances update from each entry. Transfers move money without counting as income or spending.'}
              </p>
            </div>
          </div>
          {activeAccounts.length === 0 ? (
            <div className="transaction-no-accounts">
              <p>Add an account before recording activity.</p>
              <Link className="text-link" href="/accounts">
                Set up an account <span aria-hidden="true">&gt;</span>
              </Link>
            </div>
          ) : (
            <form
              key={refundTarget?.id ?? 'new-transaction'}
              className="finance-form transaction-form"
              onSubmit={saveTransaction}
            >
              {!isRefunding && (
                <label className="form-field">
                  <span>
                    Entry type <b>*</b>
                  </span>
                  <select
                    name="type"
                    value={type}
                    onChange={(event) => changeType(event.target.value as ManualTransactionType)}
                  >
                    <option value="expense">Expense</option>
                    <option value="income">Income</option>
                    <option value="transfer">Transfer between accounts</option>
                  </select>
                </label>
              )}
              <label className="form-field">
                <span>
                  {isRefunding
                    ? 'Refund to account'
                    : type === 'transfer'
                      ? 'From account'
                      : 'Account'}{' '}
                  <b>*</b>
                </span>
                <select
                  name="accountId"
                  required
                  value={sourceAccountId}
                  onChange={(event) => {
                    const nextId = event.target.value;
                    setSourceAccountId(nextId);
                    const account = activeAccounts.find((item) => item.id === nextId);
                    setDestinationAccountId(
                      activeAccounts.find(
                        (item) => item.id !== nextId && item.currency === account?.currency,
                      )?.id ?? '',
                    );
                  }}
                >
                  <option value="" disabled>
                    Select an account
                  </option>
                  {activeAccounts.map((account) => (
                    <option value={account.id} key={account.id}>
                      {account.name} · {account.currency}
                    </option>
                  ))}
                </select>
              </label>
              {isRefunding ? (
                <label className="form-field">
                  <span>Original expense category</span>
                  <input readOnly value={refundTarget.categoryName ?? 'Expense'} />
                  <small>Refunds reduce spending in the original category.</small>
                </label>
              ) : type === 'transfer' ? (
                <label className="form-field">
                  <span>
                    To account <b>*</b>
                  </span>
                  <select
                    name="destinationAccountId"
                    required
                    value={destinationAccountId}
                    onChange={(event) => setDestinationAccountId(event.target.value)}
                  >
                    <option value="" disabled>
                      Select destination
                    </option>
                    {destinationAccounts.map((account) => (
                      <option value={account.id} key={account.id}>
                        {account.name} · {account.currency}
                      </option>
                    ))}
                  </select>
                  {destinationAccounts.length === 0 && (
                    <small>
                      Add another active account in {sourceAccount?.currency ?? 'the same currency'}{' '}
                      to transfer money.
                    </small>
                  )}
                </label>
              ) : (
                <label className="form-field">
                  <span>
                    Category <b>*</b>
                  </span>
                  <select
                    name="categoryId"
                    required
                    value={categoryId}
                    onChange={(event) => setCategoryId(event.target.value)}
                  >
                    <option value="" disabled>
                      Select a category
                    </option>
                    {visibleCategories.map((category) => (
                      <option value={category.id} key={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </select>
                  {visibleCategories.length === 0 && (
                    <small>
                      <Link href="/categories">Create a {type} category</Link> first.
                    </small>
                  )}
                </label>
              )}
              <label className="form-field">
                <span>
                  Amount <b>*</b>
                </span>
                <div className="amount-input">
                  <span>{sourceAccount?.currency ?? 'USD'}</span>
                  <input
                    name="amount"
                    type="text"
                    inputMode="decimal"
                    pattern="[0-9]{1,12}(\.[0-9]{1,4})?"
                    required
                    placeholder="0.00"
                    defaultValue={
                      refundTarget
                        ? moneyInputValue(
                            refundTarget.amountMinorUnits - refundTarget.refundedMinorUnits,
                            refundTarget.currency,
                          )
                        : ''
                    }
                  />
                </div>
              </label>
              <label className="form-field">
                <span>
                  Date <b>*</b>
                </span>
                <input
                  type="date"
                  name="transactionDate"
                  required
                  max={localDateString(new Date())}
                  min={isRefunding ? refundTarget.transactionDate : undefined}
                  value={transactionDate}
                  onChange={(event) => setTransactionDate(event.target.value)}
                />
              </label>
              <label className="form-field">
                <span>
                  {isRefunding
                    ? 'Refund source'
                    : type === 'income'
                      ? 'From'
                      : type === 'transfer'
                        ? 'Transfer label'
                        : 'Payee'}{' '}
                  <b>*</b>
                </span>
                <input
                  name="description"
                  required
                  maxLength={120}
                  placeholder={
                    isRefunding
                      ? `e.g. Refund from ${refundTarget.description}`
                      : type === 'income'
                        ? 'e.g. Monthly paycheck'
                        : 'e.g. Grocery store'
                  }
                  defaultValue={isRefunding ? `Refund: ${refundTarget.description}` : ''}
                  autoComplete="off"
                />
              </label>
              <div className="form-field form-field-full">
                <span>Notes (Markdown supported)</span>
                <MarkdownNotesEditor
                  id="transaction-notes"
                  name="notes"
                  value={notes}
                  onChange={setNotes}
                  rows={5}
                />
              </div>
              <div className="form-field form-field-full">
                <span>Receipts (optional)</span>
                {receiptStorageConfigured ? (
                  <div className="receipt-picker">
                    <label className="filter-button receipt-picker-button">
                      <DashboardIcon name="paperclip" size={14} />
                      <span>Attach receipt files</span>
                      <input
                        type="file"
                        multiple
                        accept="image/jpeg,image/png,image/webp,application/pdf"
                        onChange={(event) => {
                          const files = Array.from(event.target.files ?? []);
                          if (files.length) {
                            setPendingReceipts((current) => [...current, ...files].slice(0, 10));
                          }
                          event.target.value = '';
                        }}
                      />
                    </label>
                    <small>JPEG, PNG, WebP, or PDF up to 5 MB each.</small>
                    {pendingReceipts.length > 0 && (
                      <div className="receipt-picker-chips">
                        {pendingReceipts.map((file, index) => (
                          <span className="receipt-chip" key={`${file.name}-${index}`}>
                            <DashboardIcon name="file" size={12} />
                            <span>{file.name}</span>
                            <button
                              type="button"
                              aria-label={`Remove ${file.name}`}
                              onClick={() =>
                                setPendingReceipts((current) =>
                                  current.filter((_, idx) => idx !== index),
                                )
                              }
                            >
                              <DashboardIcon name="close" size={12} />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <small>
                    Receipt uploads require S3-compatible storage (configure{' '}
                    <code>S3_ENDPOINT</code>, <code>S3_BUCKET</code>, <code>S3_ACCESS_KEY_ID</code>,
                    and <code>S3_SECRET_ACCESS_KEY</code>).
                  </small>
                )}
              </div>
              <div className="form-actions">
                <span>
                  {isRefunding
                    ? 'Refunds are capped at the remaining amount and credited to the selected account.'
                    : 'Amounts are stored in exact minor units. Transfers must use the same currency.'}
                </span>
                <button className="primary-button" type="submit" disabled={isSaving}>
                  {isSaving ? 'Saving...' : isRefunding ? 'Record refund' : 'Save transaction'}{' '}
                  {!isSaving && <DashboardIcon name="arrow-up" size={15} />}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      <section className="transaction-overview">
        <div className="section-title-row">
          <div>
            <h2>
              Ledger <span className="count-pill">{total}</span>
            </h2>
            <p>Newest entries first. Use filters to find a specific item.</p>
          </div>
        </div>
        <form className="transaction-filters panel" onSubmit={applyFilters}>
          <div className="transaction-filter-toolbar">
            <label className="transaction-search-field">
              <DashboardIcon name="search" size={16} />
              <input
                value={draftFilters.query}
                onChange={(event) =>
                  setDraftFilters({ ...draftFilters, query: event.target.value })
                }
                maxLength={80}
                placeholder="Search descriptions and notes"
                aria-label="Search transactions"
              />
            </label>
            <button
              className={`transaction-filter-toggle ${filtersExpanded || activeFilterCount > 0 ? 'is-active' : ''}`}
              type="button"
              aria-expanded={filtersExpanded}
              aria-controls="transaction-advanced-filters"
              onClick={() => setFiltersExpanded((expanded) => !expanded)}
            >
              <DashboardIcon name="sliders" size={15} />
              <span>Filters</span>
              {activeFilterCount > 0 && (
                <span className="transaction-filter-count">{activeFilterCount}</span>
              )}
              <DashboardIcon name="chevron-down" size={14} className="transaction-filter-chevron" />
            </button>
            <button className="primary-button transaction-search-submit" type="submit">
              Search
            </button>
          </div>
          <div
            className="transaction-advanced-filters"
            id="transaction-advanced-filters"
            hidden={!filtersExpanded}
          >
            <label className="transaction-filter-group">
              <span className="transaction-filter-label">Type</span>
              <span className="transaction-filter-field">
                <select
                  aria-label="Filter by transaction type"
                  value={draftFilters.type}
                  onChange={(event) =>
                    setDraftFilters({ ...draftFilters, type: event.target.value })
                  }
                >
                  <option value="">All types</option>
                  <option value="income">Income</option>
                  <option value="expense">Expenses</option>
                  <option value="transfer">Transfers</option>
                  <option value="refund">Refunds</option>
                  <option value="loan-payment">Loan payments</option>
                </select>
              </span>
            </label>
            <label className="transaction-filter-group">
              <span className="transaction-filter-label">Account</span>
              <span className="transaction-filter-field">
                <select
                  aria-label="Filter by account"
                  value={draftFilters.accountId}
                  onChange={(event) =>
                    setDraftFilters({ ...draftFilters, accountId: event.target.value })
                  }
                >
                  <option value="">All accounts</option>
                  {activeAccounts.map((account) => (
                    <option value={account.id} key={account.id}>
                      {account.name}
                    </option>
                  ))}
                </select>
              </span>
            </label>
            <label className="transaction-filter-group">
              <span className="transaction-filter-label">From date</span>
              <span className="transaction-filter-field date-filter-field">
                <input
                  type="date"
                  aria-label="From date"
                  value={draftFilters.from}
                  onChange={(event) =>
                    setDraftFilters({ ...draftFilters, from: event.target.value })
                  }
                />
              </span>
            </label>
            <label className="transaction-filter-group">
              <span className="transaction-filter-label">To date</span>
              <span className="transaction-filter-field date-filter-field">
                <input
                  type="date"
                  aria-label="To date"
                  value={draftFilters.to}
                  onChange={(event) => setDraftFilters({ ...draftFilters, to: event.target.value })}
                />
              </span>
            </label>
            {(hasDraftFilters || hasActiveFilters) && (
              <div className="transaction-filter-footer">
                <button className="transaction-filter-clear" type="button" onClick={clearFilters}>
                  Clear filters
                </button>
              </div>
            )}
          </div>
        </form>

        {isLoading ? (
          <div className="empty-state panel">
            <span className="loading-orbit" />
            <strong>Loading your ledger</strong>
            <p>Getting your latest activity...</p>
          </div>
        ) : transactions.length === 0 ? (
          <div className="empty-state panel transaction-empty-state">
            <span className="empty-icon">
              <DashboardIcon name="activity" size={22} />
            </span>
            <strong>
              {total === 0 ? 'Your ledger starts here' : 'No transactions match those filters'}
            </strong>
            <p>
              {total === 0
                ? 'Add your first income, expense, or transfer to see account balances update.'
                : 'Try changing the search, account, type, or date range.'}
            </p>
            {total === 0 && activeAccounts.length === 0 ? (
              <Link className="text-link" href="/accounts">
                Add an account
              </Link>
            ) : total === 0 ? (
              <button className="text-link" type="button" onClick={() => setShowForm(true)}>
                Add your first transaction
              </button>
            ) : null}
          </div>
        ) : (
          <div className="transaction-ledger panel" aria-label="Transactions">
            {transactions.map((transaction) => (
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
                  <Link className="ledger-title-link" href={`/transactions/${transaction.id}`}>
                    <strong>{transaction.description}</strong>
                  </Link>
                  <small>
                    {transaction.type === 'transfer' ? (
                      <>
                        <Link
                          className="ledger-account-link"
                          href={`/accounts/${transaction.accountId}`}
                        >
                          {transaction.accountName}
                        </Link>{' '}
                        to{' '}
                        {transaction.destinationAccountId ? (
                          <Link
                            className="ledger-account-link"
                            href={`/accounts/${transaction.destinationAccountId}`}
                          >
                            {transaction.destinationAccountName}
                          </Link>
                        ) : (
                          transaction.destinationAccountName
                        )}
                      </>
                    ) : transaction.type === 'loan-payment' ? (
                      <>
                        {transaction.loanName} |{' '}
                        <Link
                          className="ledger-account-link"
                          href={`/accounts/${transaction.accountId}`}
                        >
                          {transaction.accountName}
                        </Link>
                      </>
                    ) : (
                      <>
                        {transaction.categoryName} |{' '}
                        <Link
                          className="ledger-account-link"
                          href={`/accounts/${transaction.accountId}`}
                        >
                          {transaction.accountName}
                        </Link>
                      </>
                    )}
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
                  {transaction.type === 'loan-payment' && (
                    <small className="ledger-refund-summary">
                      Principal {formatMoney(transaction.principalMinorUnits, transaction.currency)}{' '}
                      / Interest {formatMoney(transaction.interestMinorUnits, transaction.currency)}
                    </small>
                  )}
                  {transaction.type === 'expense' && transaction.refundedMinorUnits > 0 && (
                    <small className="ledger-refund-summary">
                      Refunded {formatMoney(transaction.refundedMinorUnits, transaction.currency)} ·{' '}
                      {formatMoney(
                        transaction.amountMinorUnits - transaction.refundedMinorUnits,
                        transaction.currency,
                      )}{' '}
                      remaining
                    </small>
                  )}
                  {transaction.type === 'expense' &&
                    canManage &&
                    transaction.refundedMinorUnits < transaction.amountMinorUnits && (
                      <button
                        className="ledger-refund-action"
                        type="button"
                        aria-label={`Record refund for ${transaction.description}`}
                        onClick={() => startRefund(transaction)}
                      >
                        Record refund
                      </button>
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
                  <strong className={`ledger-amount ${transaction.type}`}>
                    {transaction.type === 'income' || transaction.type === 'refund'
                      ? '+'
                      : transaction.type === 'expense' || transaction.type === 'loan-payment'
                        ? '-'
                        : ''}
                    {formatMoney(transaction.amountMinorUnits, transaction.currency)}
                  </strong>
                  <Link className="ledger-detail-link" href={`/transactions/${transaction.id}`}>
                    Details ›
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}
        {total > 0 && (
          <div className="transaction-pagination">
            <span>
              Showing {Math.min((page - 1) * 25 + 1, total)}–{Math.min(page * 25, total)} of {total}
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
    </div>
  );
}
