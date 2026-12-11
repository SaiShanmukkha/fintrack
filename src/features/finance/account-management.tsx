'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { formatMoney } from '@/lib/format-money';
import { DashboardIcon } from '@/components/dashboard-icon';
import { useCanManageFinance } from '@/components/auth-controls';
import { accountTypes, type AccountRecord, type AccountType } from './types';

const typeLabels: Record<AccountType, string> = {
  checking: 'Checking',
  savings: 'Savings',
  cash: 'Cash',
  'credit-card': 'Credit card',
  investment: 'Investment',
  other: 'Other',
};

export function AccountManagement() {
  const canManage = useCanManageFinance();
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showArchived, setShowArchived] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [currency, setCurrency] = useState('USD');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadAccounts = useCallback(async () => {
    try {
      const response = await fetch(`/api/accounts${showArchived ? '?includeArchived=true' : ''}`);
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not load accounts.');
      setAccounts(body.accounts as AccountRecord[]);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load accounts.');
    } finally {
      setIsLoading(false);
    }
  }, [showArchived]);

  useEffect(() => {
    // The loader updates state only after its asynchronous MongoDB-backed request settles.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadAccounts();
  }, [loadAccounts]);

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
      setShowForm(false);
      setSuccess(`${body.account.name} was added.`);
      formElement.reset();
      setCurrency('USD');
      await loadAccounts();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save account.');
    }
  }

  async function setArchived(account: AccountRecord) {
    setError('');
    try {
      const response = await fetch(`/api/accounts/${account.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ archived: !account.archived }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not update account.');
      setSuccess(
        account.archived ? `${account.name} was restored.` : `${account.name} was archived.`,
      );
      await loadAccounts();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not update account.');
    }
  }

  return (
    <div className="management-page">
      <div className="management-heading">
        <div>
          <p className="eyebrow">YOUR FINANCIAL FOUNDATION</p>
          <h1>Accounts</h1>
          <p className="heading-subtitle">
            Keep your cash, cards, and savings organized in one place.
          </p>
        </div>
        {canManage && (
          <button
            className="primary-button"
            type="button"
            onClick={() => {
              setShowForm((open) => !open);
              setError('');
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
              <p>Start with the balance you have today.</p>
            </div>
            <span className="form-step">
              01 <i>/</i> 02
            </span>
          </div>
          <form className="finance-form" onSubmit={createAccount}>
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
              <span>Bank or institution</span>
              <input
                name="institution"
                maxLength={80}
                placeholder="e.g. Northstar Bank"
                autoComplete="organization"
              />
            </label>
            <label className="form-field">
              <span>
                Account type <b>*</b>
              </span>
              <select name="type" required defaultValue="checking">
                {accountTypes.map((type) => (
                  <option value={type} key={type}>
                    {typeLabels[type]}
                  </option>
                ))}
              </select>
            </label>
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
                Starting balance <b>*</b>
              </span>
              <div className="amount-input">
                <span>{currency}</span>
                <input
                  name="openingBalance"
                  inputMode="decimal"
                  pattern="-?[0-9]+(\.[0-9]{1,4})?"
                  required
                  placeholder="0.00"
                />
              </div>
              <small>
                Use a negative balance for an overdraft. For a credit card, enter the amount owed.
              </small>
            </label>
            <div className="form-actions">
              <span>Balances stay in the account&apos;s own currency.</span>
              <button className="primary-button" type="submit">
                Save account <DashboardIcon name="arrow-up" size={15} />
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="account-overview">
        <div className="section-title-row">
          <div>
            <h2>
              Your accounts{' '}
              <span className="count-pill">
                {accounts.filter((account) => !account.archived).length}
              </span>
            </h2>
            <p>Balances are kept separate by currency.</p>
          </div>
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
        </div>
        {isLoading ? (
          <div className="empty-state panel">
            <span className="loading-orbit" />
            <strong>Loading your accounts</strong>
            <p>Connecting to your private finance workspace...</p>
          </div>
        ) : accounts.length === 0 ? (
          <div className="empty-state panel">
            <span className="empty-icon">
              <DashboardIcon name="wallet" size={22} />
            </span>
            <strong>{showArchived ? 'No archived accounts' : 'Your accounts start here'}</strong>
            <p>Add a checking account, savings, or a card to get your finances organized.</p>
            {canManage && (
              <button className="text-link" type="button" onClick={() => setShowForm(true)}>
                Add your first account <span aria-hidden="true">&gt;</span>
              </button>
            )}
          </div>
        ) : (
          <div className="account-card-grid">
            {accounts.map((account) => (
              <article
                className={`account-card ${account.archived ? 'is-archived' : ''}`}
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
                  {canManage && (
                    <button
                      className="more-button"
                      type="button"
                      aria-label={`More options for ${account.name}`}
                      onClick={() => void setArchived(account)}
                    >
                      <DashboardIcon name="more" size={19} />
                    </button>
                  )}
                </div>
                <p className="account-type-label">
                  {typeLabels[account.type]}
                  {account.archived && <span className="archived-badge">Archived</span>}
                </p>
                <h3>{account.name}</h3>
                <p className="account-institution">{account.institution || 'Personal account'}</p>
                <div className="account-card-divider" />
                <div className="account-card-bottom">
                  <span>Current balance</span>
                  <strong>{formatMoney(account.currentBalanceMinorUnits, account.currency)}</strong>
                </div>
                {canManage && (
                  <button
                    className="account-archive-link"
                    type="button"
                    onClick={() => void setArchived(account)}
                  >
                    {account.archived ? 'Restore account' : 'Archive account'}
                  </button>
                )}
              </article>
            ))}
            {!showArchived && canManage && (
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
          Account balances are starting values for now. They will update automatically as you add
          transactions.
        </span>
      </div>
    </div>
  );
}
