'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { formatMoney } from '@/lib/format-money';
import { DashboardIcon } from '@/components/dashboard-icon';
import { DateTimePicker } from '@/components/date-time-picker';
import { useCanManageFinance } from '@/components/auth-controls';
import { AutosuggestInput } from '@/components/autosuggest-input';
import { ConfirmDialog } from '@/components/confirm-dialog';
import {
  FormDiscardDialog,
  FormDraftBanner,
  useUncontrolledFormDraft,
} from '@/components/form-draft-guard';
import { useToast } from '@/components/toast-provider';
import { accountTypes, type AccountRecord, type AccountType } from './types';

const typeLabels: Record<AccountType, string> = {
  checking: 'Checking',
  savings: 'Savings',
  cash: 'Cash',
  'credit-card': 'Credit card',
  'gift-card': 'Gift card',
  investment: 'Investment',
  other: 'Other',
};

type PendingAccountAction =
  | { kind: 'archive'; account: AccountRecord }
  | { kind: 'recycle'; account: AccountRecord }
  | { kind: 'restore-bin'; account: AccountRecord }
  | { kind: 'permanent-delete'; account: AccountRecord };

export function AccountManagement() {
  const canManage = useCanManageFinance();
  const toast = useToast();
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [recycledCount, setRecycledCount] = useState(0);
  const [view, setView] = useState<'active' | 'recycle-bin'>('active');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [currency, setCurrency] = useState('USD');
  const [selectedType, setSelectedType] = useState<AccountType>('checking');
  const accountDraft = useUncontrolledFormDraft('account', showForm);
  const [institutionSuggestions, setInstitutionSuggestions] = useState<string[]>([]);
  const [pendingAction, setPendingAction] = useState<PendingAccountAction | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadAccounts = useCallback(async () => {
    if (hasLoaded) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }
    try {
      const url =
        view === 'recycle-bin'
          ? '/api/accounts?recycled=true'
          : `/api/accounts${showArchived ? '?includeArchived=true' : ''}`;
      const response = await fetch(url, { cache: 'no-store' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not load accounts.');
      const list = body.accounts as AccountRecord[];
      setAccounts(list);
      if (view === 'recycle-bin') {
        setRecycledCount(list.length);
      } else if (typeof body.recycledCount === 'number') {
        setRecycledCount(body.recycledCount);
      }
      setError('');
      setHasLoaded(true);
    } catch (loadError) {
      const message = loadError instanceof Error ? loadError.message : 'Could not load accounts.';
      setError(message);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [hasLoaded, showArchived, view]);

  useEffect(() => {
    // Load owner-scoped accounts after the page mounts or the selected view changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadAccounts();
  }, [loadAccounts]);

  useEffect(() => {
    let cancelled = false;
    async function loadSuggestions() {
      try {
        const response = await fetch('/api/suggestions', { cache: 'no-store' });
        if (!response.ok) return;
        const body = (await response.json()) as { institutions?: string[] };
        if (!cancelled && Array.isArray(body.institutions)) {
          setInstitutionSuggestions(body.institutions);
        }
      } catch {
        // Suggestions are optional.
      }
    }
    void loadSuggestions();
    return () => {
      cancelled = true;
    };
  }, [accounts.length]);

  async function createAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setSuccess('');
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const payload = Object.fromEntries(form.entries());
    try {
      const response = await fetch('/api/accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not save account.');
      const message = `${body.account.name} was added.`;
      accountDraft.clearDraft(true);
      setShowForm(false);
      setSuccess(message);
      toast.success(message);
      formElement.reset();
      setCurrency('USD');
      setSelectedType('checking');
      setView('active');
      await loadAccounts();
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : 'Could not save account.';
      setError(message);
      toast.error(message);
    }
  }

  async function executePendingAction() {
    if (!pendingAction) return;
    setError('');
    setSuccess('');
    setIsSubmitting(true);
    const { account } = pendingAction;
    try {
      if (pendingAction.kind === 'permanent-delete') {
        const response = await fetch(`/api/accounts/${account.id}`, { method: 'DELETE' });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? 'Could not permanently delete account.');
        const message = `${account.name} was permanently deleted.`;
        setSuccess(message);
        toast.success(message);
      } else {
        const payload =
          pendingAction.kind === 'archive'
            ? { archived: !account.archived }
            : pendingAction.kind === 'recycle'
              ? { recycled: true }
              : { recycled: false };
        const response = await fetch(`/api/accounts/${account.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? 'Could not update account.');
        const message =
          pendingAction.kind === 'archive'
            ? account.archived
              ? `${account.name} was restored.`
              : `${account.name} was archived.`
            : pendingAction.kind === 'recycle'
              ? `${account.name} was moved to the recycle bin.`
              : `${account.name} was restored from the recycle bin.`;
        setSuccess(message);
        toast.success(message);
      }
      setPendingAction(null);
      await loadAccounts();
    } catch (actionError) {
      const message =
        actionError instanceof Error ? actionError.message : 'Could not update account.';
      setError(message);
      toast.error(message);
      setPendingAction(null);
    } finally {
      setIsSubmitting(false);
    }
  }

  const confirmDialogProps = (() => {
    if (!pendingAction) return null;
    const { account } = pendingAction;
    switch (pendingAction.kind) {
      case 'archive':
        return {
          title: account.archived ? 'Restore archived account?' : 'Archive account?',
          description: account.archived
            ? `Restore "${account.name}" so it appears in your active accounts again?`
            : `Archive "${account.name}"? Existing transactions stay intact while it is hidden from new entry dropdowns.`,
          confirmLabel: account.archived ? 'Restore account' : 'Archive account',
          tone: 'warning' as const,
        };
      case 'recycle':
        return {
          title: 'Move account to recycle bin?',
          description: `Send "${account.name}" to the recycle bin.`,
          detail:
            account.transactionCount > 0
              ? `This account has ${account.transactionCount} linked ${account.transactionCount === 1 ? 'transaction' : 'transactions'}. Items in the recycle bin are never deleted automatically, and accounts with transactions cannot be permanently deleted.`
              : 'Items in the recycle bin are never deleted automatically. You can restore or permanently delete this empty account from the recycle bin.',
          confirmLabel: 'Move to recycle bin',
          tone: 'warning' as const,
        };
      case 'restore-bin':
        return {
          title: 'Restore from recycle bin?',
          description: `Restore "${account.name}" back to your accounts list?`,
          confirmLabel: 'Restore account',
          tone: 'primary' as const,
        };
      case 'permanent-delete':
        return {
          title: 'Permanently delete account?',
          description: `Permanently delete "${account.name}" from the recycle bin? This action cannot be undone.`,
          confirmLabel: 'Delete permanently',
          tone: 'danger' as const,
        };
    }
  })();

  return (
    <div className="management-page">
      <div className="management-heading">
        <div>
          <p className="eyebrow">YOUR FINANCIAL FOUNDATION</p>
          <h1>Accounts</h1>
          <p className="heading-subtitle">
            Keep your cash, cards, and savings organized in one place. Select any account to view
            its details and transactions.
          </p>
        </div>
        {canManage && (
          <button
            className="primary-button"
            type="button"
            onClick={() => {
              if (showForm) {
                accountDraft.requestClose(() => {
                  setShowForm(false);
                  setError('');
                });
              } else {
                setShowForm(true);
                setError('');
              }
            }}
          >
            <DashboardIcon name="plus" size={18} />
            {showForm ? 'Close form' : 'Add account'}
          </button>
        )}
      </div>

      <div className="management-note">
        <span className="sample-dot" /> Accounts and balances are private to your signed-in profile.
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
        <section className="panel entry-panel" aria-labelledby="account-form-title">
          <div className="panel-heading">
            <div>
              <h2 id="account-form-title">Add an account</h2>
              <p>
                Enter your balance as of today or any past start date if you plan to backfill
                earlier months.
              </p>
            </div>
            <span className="form-step">
              01 <i>/</i> 02
            </span>
          </div>
          <FormDraftBanner
            visible={accountDraft.hasDraft || accountDraft.isDirty}
            restored={accountDraft.draftRestored}
            onClear={() => {
              accountDraft.clearDraft(true);
              setSelectedType('checking');
              setCurrency('USD');
            }}
          />
          <form
            ref={(el) => accountDraft.attachForm(el)}
            className="finance-form"
            onSubmit={createAccount}
            onInput={accountDraft.handleFormChange}
            onChange={accountDraft.handleFormChange}
          >
            <label className="form-field">
              <span>
                Account name <b>*</b>
              </span>
              <input
                name="name"
                required
                maxLength={80}
                placeholder="e.g. Everyday checking"
                autoComplete="off"
              />
            </label>
            <label className="form-field">
              <span>Bank, company, or issuer</span>
              <AutosuggestInput
                name="institution"
                maxLength={80}
                placeholder="e.g. Chase, Walmart, Amazon"
                suggestions={institutionSuggestions}
              />
            </label>
            <label className="form-field">
              <span>
                Account type <b>*</b>
              </span>
              <select
                name="type"
                required
                value={selectedType}
                onChange={(event) => setSelectedType(event.target.value as AccountType)}
              >
                {accountTypes.map((type) => (
                  <option value={type} key={type}>
                    {typeLabels[type]}
                  </option>
                ))}
              </select>
            </label>
            {selectedType === 'credit-card' && (
              <>
                <label className="form-field">
                  <span>Credit limit (optional)</span>
                  <div className="amount-input">
                    <span>{currency}</span>
                    <input
                      name="creditLimit"
                      inputMode="decimal"
                      pattern="[0-9]{1,12}(\.[0-9]{1,4})?"
                      placeholder="5000.00"
                    />
                  </div>
                </label>
                <label className="form-field">
                  <span>Statement closing day (1-31)</span>
                  <input
                    name="statementClosingDay"
                    type="number"
                    min={1}
                    max={31}
                    placeholder="e.g. 20"
                  />
                </label>
                <label className="form-field">
                  <span>Payment due day (1-31)</span>
                  <input
                    name="paymentDueDay"
                    type="number"
                    min={1}
                    max={31}
                    placeholder="e.g. 15"
                  />
                </label>
              </>
            )}
            <label className="form-field">
              <span>
                Currency <b>*</b>
              </span>
              <select
                name="currency"
                required
                value={currency}
                onChange={(event) => setCurrency(event.target.value)}
              >
                <option value="USD">USD - US Dollar</option>
                <option value="CAD">CAD - Canadian Dollar</option>
                <option value="EUR">EUR - Euro</option>
                <option value="GBP">GBP - Pound sterling</option>
                <option value="INR">INR - Indian Rupee</option>
                <option value="JPY">JPY - Japanese Yen</option>
              </select>
            </label>
            <label className="form-field balance-field">
              <span>
                Latest balance <b>*</b>
              </span>
              <div className="amount-input">
                <span>{currency}</span>
                <input
                  name="latestBalance"
                  inputMode="decimal"
                  pattern="-?[0-9]+(\.[0-9]{1,4})?"
                  required
                  placeholder="0.00"
                />
              </div>
              <small>
                Your current or statement-ending balance. Use a negative balance for an overdraft;
                for a credit card, enter the amount owed.
              </small>
            </label>
            <div className="form-field">
              <span>
                Balance as of date <b>*</b>
              </span>
              <DateTimePicker
                mode="date"
                name="openingBalanceDate"
                required
                defaultValue={new Date().toISOString().slice(0, 10)}
                maxDate={new Date().toISOString().slice(0, 10)}
                ariaLabel="Balance as of date"
              />
              <small className="field-hint">
                Transactions before this date stay in history &amp; Timeline without double-counting
                your latest balance.
              </small>
            </div>
            <label className="form-field">
              <span>Month start balance (optional)</span>
              <div className="amount-input">
                <span>{currency}</span>
                <input
                  name="monthStartBalance"
                  inputMode="decimal"
                  pattern="-?[0-9]+(\.[0-9]{1,4})?"
                  placeholder="Optional (1st of month)"
                />
              </div>
              <small className="field-hint">
                If entered, FinTrack anchors the month start here and tracks the gap to your latest
                balance in Timeline as you add transactions.
              </small>
            </label>
            <div className="form-actions">
              <span>Balances stay in the account&apos;s own currency.</span>
              <div className="form-actions-buttons">
                <button
                  className="filter-button"
                  type="button"
                  onClick={() =>
                    accountDraft.requestClose(() => {
                      setShowForm(false);
                      setError('');
                    })
                  }
                >
                  Cancel
                </button>
                <button className="primary-button" type="submit">
                  Save account <DashboardIcon name="arrow-up" size={15} />
                </button>
              </div>
            </div>
          </form>
        </section>
      )}

      <section className="account-overview">
        <div className="section-title-row account-overview-bar">
          <div>
            <h2>
              {view === 'recycle-bin' ? 'Recycle bin' : 'Your accounts'}{' '}
              <span className="count-pill">
                {view === 'recycle-bin'
                  ? accounts.length
                  : accounts.filter((account) => !account.archived).length}
              </span>
            </h2>
            <p>
              {view === 'recycle-bin'
                ? 'Accounts in the recycle bin are never deleted automatically. Empty accounts can be permanently deleted here.'
                : 'Balances are kept separate by currency. Click an account to inspect its transactions.'}
            </p>
          </div>
          <div className="account-view-controls">
            <div className="segmented-tabs" role="tablist" aria-label="Account views">
              <button
                type="button"
                role="tab"
                aria-selected={view === 'active'}
                className={`segmented-tab ${view === 'active' ? 'is-active' : ''}`}
                onClick={() => setView('active')}
              >
                Accounts
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={view === 'recycle-bin'}
                className={`segmented-tab ${view === 'recycle-bin' ? 'is-active' : ''}`}
                onClick={() => setView('recycle-bin')}
              >
                <DashboardIcon name="trash" size={13} />
                Recycle bin
                {recycledCount > 0 && <span className="segmented-count">{recycledCount}</span>}
              </button>
            </div>
            {view === 'active' && (
              <label className="archived-toggle">
                <span className="archived-toggle-label">Show archived</span>
                <span className="settings-switch">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={showArchived}
                    onChange={(event) => setShowArchived(event.target.checked)}
                  />
                  <span className="settings-switch-track" aria-hidden="true" />
                </span>
              </label>
            )}
          </div>
        </div>

        {isLoading && !hasLoaded ? (
          <div className="empty-state panel">
            <span className="loading-orbit" />
            <strong>Loading your accounts</strong>
            <p>Connecting to your private finance workspace...</p>
          </div>
        ) : accounts.length === 0 ? (
          <div className="empty-state panel">
            <span className="empty-icon">
              <DashboardIcon name={view === 'recycle-bin' ? 'trash' : 'wallet'} size={22} />
            </span>
            <strong>
              {view === 'recycle-bin'
                ? 'Your recycle bin is empty'
                : showArchived
                  ? 'No archived accounts'
                  : 'Your accounts start here'}
            </strong>
            <p>
              {view === 'recycle-bin'
                ? 'Accounts moved to the recycle bin stay here indefinitely until you restore or permanently delete an empty account.'
                : 'Add a checking account, savings, or a card to get your finances organized.'}
            </p>
            {view === 'active' && canManage && (
              <button className="text-link" type="button" onClick={() => setShowForm(true)}>
                Add your first account <span aria-hidden="true">&gt;</span>
              </button>
            )}
          </div>
        ) : (
          <div className={`account-card-grid ${isRefreshing ? 'is-refreshing' : ''}`}>
            {accounts.map((account) => (
              <article
                className={`account-card ${account.archived ? 'is-archived' : ''} ${account.recycledAt ? 'is-recycled' : ''}`}
                key={account.id}
              >
                <div className="account-card-top">
                  <span
                    className={`account-type-icon ${account.type === 'credit-card' ? 'card-tone' : 'bank-tone'}`}
                  >
                    <DashboardIcon
                      name={account.type === 'credit-card' ? 'credit-card' : 'wallet'}
                      size={19}
                    />
                  </span>
                  <div className="account-card-top-links">
                    <Link
                      className="account-inspect-link"
                      href={`/timeline?accountId=${account.id}`}
                      aria-label={`View timeline for ${account.name}`}
                    >
                      Timeline
                    </Link>
                    <Link
                      className="account-inspect-link"
                      href={`/accounts/${account.id}`}
                      aria-label={`View details for ${account.name}`}
                    >
                      Details ›
                    </Link>
                  </div>
                </div>
                <Link className="account-card-link" href={`/accounts/${account.id}`}>
                  <p className="account-type-label">
                    {typeLabels[account.type]}
                    {account.recycledAt && <span className="recycled-badge">Recycle bin</span>}
                    {account.archived && !account.recycledAt && (
                      <span className="archived-badge">Archived</span>
                    )}
                    <span className="tx-count-badge">
                      {account.transactionCount}{' '}
                      {account.transactionCount === 1 ? 'entry' : 'entries'}
                    </span>
                  </p>
                  <h3>{account.name}</h3>
                  <p className="account-institution">{account.institution || 'Personal account'}</p>
                  <div className="account-card-divider" />
                  <div className="account-card-bottom">
                    <span>Current balance</span>
                    <strong>
                      {formatMoney(account.currentBalanceMinorUnits, account.currency)}
                    </strong>
                  </div>
                  {account.type === 'credit-card' && account.creditLimitMinorUnits !== null && (
                    <div className="card-utilization-meta">
                      <div className="card-utilization-row">
                        <span>
                          Utilization{' '}
                          {Math.min(
                            999,
                            Math.round(
                              (Math.max(0, -account.currentBalanceMinorUnits) /
                                account.creditLimitMinorUnits) *
                                1000,
                            ) / 10,
                          ).toFixed(1)}
                          %
                        </span>
                        <span>
                          Limit {formatMoney(account.creditLimitMinorUnits, account.currency)}
                          {account.paymentDueDay ? ` · Due day ${account.paymentDueDay}` : ''}
                        </span>
                      </div>
                      <div className="budget-progress-track" aria-hidden="true">
                        <div
                          className={`budget-progress-fill ${
                            Math.max(0, -account.currentBalanceMinorUnits) /
                              account.creditLimitMinorUnits >
                            0.7
                              ? 'over'
                              : Math.max(0, -account.currentBalanceMinorUnits) /
                                    account.creditLimitMinorUnits >
                                  0.3
                                ? 'warn'
                                : 'ok'
                          }`}
                          style={{
                            width: `${Math.min(
                              100,
                              Math.round(
                                (Math.max(0, -account.currentBalanceMinorUnits) /
                                  account.creditLimitMinorUnits) *
                                  100,
                              ),
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}
                </Link>
                {canManage && (
                  <div className="account-card-footer-actions">
                    {view === 'recycle-bin' ? (
                      <>
                        <button
                          className="account-footer-btn"
                          type="button"
                          onClick={() => setPendingAction({ kind: 'restore-bin', account })}
                        >
                          <DashboardIcon name="restore" size={12} />
                          Restore
                        </button>
                        <button
                          className="account-footer-btn is-danger"
                          type="button"
                          disabled={account.transactionCount > 0}
                          title={
                            account.transactionCount > 0
                              ? 'Accounts with transactions cannot be permanently deleted'
                              : `Permanently delete ${account.name}`
                          }
                          onClick={() => setPendingAction({ kind: 'permanent-delete', account })}
                        >
                          <DashboardIcon name="trash" size={12} />
                          {account.transactionCount > 0 ? 'Has transactions' : 'Delete permanently'}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          className="account-footer-btn"
                          type="button"
                          disabled={!account.archived && account.currentBalanceMinorUnits !== 0}
                          title={
                            !account.archived && account.currentBalanceMinorUnits !== 0
                              ? 'Only accounts with a zero balance can be archived'
                              : undefined
                          }
                          onClick={() => setPendingAction({ kind: 'archive', account })}
                        >
                          {account.archived ? 'Restore account' : 'Archive account'}
                        </button>
                        <button
                          className="account-footer-btn is-danger"
                          type="button"
                          disabled={
                            account.transactionCount > 0 || account.currentBalanceMinorUnits !== 0
                          }
                          title={
                            account.transactionCount > 0
                              ? 'Accounts with transactions cannot be deleted — archive once balance is zero'
                              : account.currentBalanceMinorUnits !== 0
                                ? 'Zero out the balance before moving to the recycle bin'
                                : `Move ${account.name} to recycle bin`
                          }
                          aria-label={`Move ${account.name} to recycle bin`}
                          onClick={() => setPendingAction({ kind: 'recycle', account })}
                        >
                          <DashboardIcon name="trash" size={12} />
                          Recycle bin
                        </button>
                      </>
                    )}
                  </div>
                )}
              </article>
            ))}
            {view === 'active' && !showArchived && canManage && (
              <button className="add-account-card" type="button" onClick={() => setShowForm(true)}>
                <span>
                  <DashboardIcon name="plus" size={19} />
                </span>
                <strong>Add another account</strong>
                <small>Checking, savings, cash, or more</small>
              </button>
            )}
          </div>
        )}
      </section>

      <div className="management-footnote">
        <DashboardIcon name="help" size={16} />
        <span>
          Accounts moved to the recycle bin are kept safely with no automatic deletion. Permanent
          deletion is available only inside the recycle bin for accounts with no transactions.
        </span>
      </div>

      <ConfirmDialog
        open={confirmDialogProps !== null}
        title={confirmDialogProps?.title ?? ''}
        description={confirmDialogProps?.description ?? ''}
        detail={confirmDialogProps?.detail}
        confirmLabel={confirmDialogProps?.confirmLabel}
        tone={confirmDialogProps?.tone}
        busy={isSubmitting}
        onConfirm={() => void executePendingAction()}
        onCancel={() => setPendingAction(null)}
      />
      <FormDiscardDialog
        open={accountDraft.confirmOpen}
        onConfirm={accountDraft.confirmDiscard}
        onCancel={accountDraft.cancelDiscard}
      />
    </div>
  );
}
