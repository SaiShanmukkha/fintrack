'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { DashboardIcon } from '@/components/dashboard-icon';
import {
  FormDiscardDialog,
  FormDraftBanner,
  useUncontrolledFormDraft,
} from '@/components/form-draft-guard';
import { useToast } from '@/components/toast-provider';
import { useCanManageFinance } from '@/components/auth-controls';
import { formatMoney } from '@/lib/format-money';
import type { AccountRecord, LoanInterestMethod, LoanRecord, TransactionRecord } from './types';

const loanTypeLabels = {
  mortgage: 'Mortgage',
  auto: 'Auto loan',
  student: 'Student loan',
  personal: 'Personal loan',
  'credit-line': 'Line of credit',
  other: 'Other loan',
} as const;

function localDateString(date: Date): string {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

function prettyDate(value: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${value}T00:00:00.000Z`));
}

function formatRate(basisPoints: number): string {
  return `${(basisPoints / 100).toFixed(2)}%`;
}

function moneyInputValue(minorUnits: number, currency: string): string {
  const fractionDigits =
    new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2;
  return (minorUnits / 10 ** fractionDigits).toFixed(fractionDigits);
}

function nextMonthDate(value: string): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  const day = date.getUTCDate();
  const targetMonth = date.getUTCMonth() + 1;
  const year = date.getUTCFullYear() + Math.floor(targetMonth / 12);
  const month = targetMonth % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

type RequestKey = { fingerprint: string; key: string };

export function LoanManagement() {
  const canManage = useCanManageFinance();
  const toast = useToast();
  const [loans, setLoans] = useState<LoanRecord[]>([]);
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [payments, setPayments] = useState<Record<string, TransactionRecord[]>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [busyPaymentLoanId, setBusyPaymentLoanId] = useState('');
  const [showLoanForm, setShowLoanForm] = useState(false);
  const [interestMethod, setInterestMethod] = useState<LoanInterestMethod>('fixed-apr');
  const loanDraft = useUncontrolledFormDraft('loan', showLoanForm);
  const [paymentLoanId, setPaymentLoanId] = useState('');
  const [expandedLoanId, setExpandedLoanId] = useState('');
  const [originationDate, setOriginationDate] = useState('');
  const [firstPaymentDate, setFirstPaymentDate] = useState('');
  const [paymentDate, setPaymentDate] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const createRequest = useRef<RequestKey | null>(null);
  const paymentRequest = useRef<RequestKey | null>(null);

  const activeAccounts = useMemo(() => accounts.filter((account) => !account.archived), [accounts]);
  const selectedPaymentLoan = loans.find((loan) => loan.id === paymentLoanId);
  const paymentAccounts = activeAccounts.filter(
    (account) =>
      account.currency === selectedPaymentLoan?.currency && account.type !== 'credit-card',
  );

  const loadData = useCallback(async () => {
    try {
      const [loanResponse, accountResponse] = await Promise.all([
        fetch('/api/loans', { cache: 'no-store' }),
        fetch('/api/accounts', { cache: 'no-store' }),
      ]);
      const [loanBody, accountBody] = await Promise.all([
        loanResponse.json(),
        accountResponse.json(),
      ]);
      if (!loanResponse.ok) throw new Error(loanBody.error ?? 'Could not load loans.');
      if (!accountResponse.ok) throw new Error(accountBody.error ?? 'Could not load accounts.');
      setLoans(loanBody.loans as LoanRecord[]);
      setAccounts(accountBody.accounts as AccountRecord[]);
      setError('');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load loan data.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // Load owner-scoped loan and account data after the page mounts.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadData();
    const today = localDateString(new Date());
    setOriginationDate(today);
    setFirstPaymentDate(nextMonthDate(today));
    setPaymentDate(today);
  }, [loadData]);

  async function createLoan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setSuccess('');
    const formElement = event.currentTarget;
    const payload = Object.fromEntries(new FormData(formElement).entries());
    const fingerprint = JSON.stringify(payload);
    if (createRequest.current?.fingerprint !== fingerprint) {
      createRequest.current = { fingerprint, key: crypto.randomUUID() };
    }
    setIsSaving(true);
    try {
      const response = await fetch('/api/loans', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': createRequest.current.key,
        },
        body: JSON.stringify(payload),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not save loan.');
      createRequest.current = null;
      loanDraft.clearDraft(true);
      setInterestMethod('fixed-apr');
      setShowLoanForm(false);
      const message = `${body.loan.name} was added to your loans.`;
      setSuccess(message);
      toast.success({ title: 'Loan added', description: message });
      await loadData();
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : 'Could not save loan.';
      setError(message);
      toast.error({ title: 'Could not save loan', description: message });
    } finally {
      setIsSaving(false);
    }
  }

  async function togglePayments(loan: LoanRecord) {
    if (expandedLoanId === loan.id) {
      setExpandedLoanId('');
      return;
    }
    setExpandedLoanId(loan.id);
    if (payments[loan.id]) return;
    try {
      const response = await fetch(`/api/loans/${loan.id}/payments`, { cache: 'no-store' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not load payment history.');
      setPayments((current) => ({ ...current, [loan.id]: body.payments as TransactionRecord[] }));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load payment history.');
    }
  }

  async function recordPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedPaymentLoan) return;
    setError('');
    setSuccess('');
    const formElement = event.currentTarget;
    const payload = Object.fromEntries(new FormData(formElement).entries());
    const fingerprint = JSON.stringify(payload);
    if (paymentRequest.current?.fingerprint !== fingerprint) {
      paymentRequest.current = { fingerprint, key: crypto.randomUUID() };
    }
    setBusyPaymentLoanId(selectedPaymentLoan.id);
    try {
      const response = await fetch(`/api/loans/${selectedPaymentLoan.id}/payments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': paymentRequest.current.key,
        },
        body: JSON.stringify(payload),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not record loan payment.');
      paymentRequest.current = null;
      setPaymentLoanId('');
      setPayments((current) => ({
        ...current,
        [selectedPaymentLoan.id]: [
          body.transaction as TransactionRecord,
          ...(current[selectedPaymentLoan.id] ?? []),
        ],
      }));
      const message = `Payment recorded for ${selectedPaymentLoan.name}.`;
      setSuccess(message);
      toast.success({ title: 'Loan payment recorded', description: message });
      await loadData();
    } catch (paymentError) {
      const message =
        paymentError instanceof Error ? paymentError.message : 'Could not record payment.';
      setError(message);
      toast.error({ title: 'Could not record payment', description: message });
    } finally {
      setBusyPaymentLoanId('');
    }
  }

  return (
    <div className="management-page loan-page">
      <div className="management-heading">
        <div>
          <p className="eyebrow">BORROWING, MADE CLEAR</p>
          <h1>Loans</h1>
          <p className="heading-subtitle">
            Track what you owe and see every payment split between principal and interest.
          </p>
        </div>
        {canManage && (
          <button
            className="primary-button"
            type="button"
            onClick={() => {
              if (showLoanForm) {
                loanDraft.requestClose(() => {
                  setShowLoanForm(false);
                  setError('');
                });
              } else {
                setShowLoanForm(true);
                setError('');
              }
            }}
          >
            <DashboardIcon name="plus" size={18} />
            {showLoanForm ? 'Close form' : 'Add a loan'}
          </button>
        )}
      </div>

      <div className="management-note">
        <span className="sample-dot" /> Repayment estimates are informational
        <span>|</span> lender statements remain the source for actual interest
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

      {canManage && showLoanForm && (
        <section className="management-form panel" aria-labelledby="loan-form-title">
          <div className="panel-heading">
            <div>
              <h2 id="loan-form-title">Add loan details</h2>
              <p>Store the original balance, lender terms, and your first due date.</p>
            </div>
          </div>
          <FormDraftBanner
            visible={loanDraft.hasDraft || loanDraft.isDirty}
            restored={loanDraft.draftRestored}
            onClear={() => {
              loanDraft.clearDraft(true);
              setInterestMethod('fixed-apr');
            }}
          />
          <form
            ref={(el) => loanDraft.attachForm(el)}
            className="finance-form"
            onSubmit={createLoan}
            onInput={loanDraft.handleFormChange}
            onChange={loanDraft.handleFormChange}
          >
            <div className="form-grid">
              <label className="form-field">
                <span>
                  Loan name <b>*</b>
                </span>
                <input name="name" required maxLength={80} placeholder="e.g. Used car loan" />
              </label>
              <label className="form-field">
                <span>
                  Lender <b>*</b>
                </span>
                <input
                  name="lender"
                  required
                  maxLength={80}
                  placeholder="e.g. Community credit union"
                />
              </label>
              <label className="form-field">
                <span>
                  Loan type <b>*</b>
                </span>
                <select name="type" defaultValue="auto" required>
                  {Object.entries(loanTypeLabels).map(([value, label]) => (
                    <option value={value} key={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                <span>
                  Currency <b>*</b>
                </span>
                <select name="currency" defaultValue="USD" required>
                  {['USD', 'CAD', 'EUR', 'GBP', 'INR', 'JPY'].map((currency) => (
                    <option value={currency} key={currency}>
                      {currency}
                    </option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                <span>
                  Original principal <b>*</b>
                </span>
                <input
                  name="principal"
                  type="text"
                  inputMode="decimal"
                  pattern="[0-9]{1,12}(\.[0-9]{1,4})?"
                  required
                  placeholder="0.00"
                />
              </label>
              <label className="form-field">
                <span>
                  Interest tracking <b>*</b>
                </span>
                <select
                  name="interestMethod"
                  value={interestMethod}
                  onChange={(event) => setInterestMethod(event.target.value as LoanInterestMethod)}
                >
                  <option value="fixed-apr">Estimate from fixed APR</option>
                  <option value="manual">Enter statement interest</option>
                </select>
              </label>
              <label className="form-field">
                <span>Annual rate (%) {interestMethod === 'fixed-apr' && <b>*</b>}</span>
                <input
                  name="annualRatePercent"
                  type="number"
                  min="0"
                  max="1000"
                  step="0.01"
                  required={interestMethod === 'fixed-apr'}
                  placeholder={interestMethod === 'manual' ? 'Optional' : 'e.g. 6.75'}
                />
                {interestMethod === 'manual' && (
                  <small>Leave blank when the rate varies or is unknown.</small>
                )}
              </label>
              <label className="form-field">
                <span>Term (months) {interestMethod === 'fixed-apr' && <b>*</b>}</span>
                <input
                  name="termMonths"
                  type="number"
                  min="1"
                  max="600"
                  step="1"
                  required={interestMethod === 'fixed-apr'}
                  placeholder={interestMethod === 'manual' ? 'Optional' : 'e.g. 60'}
                />
              </label>
              <label className="form-field">
                <span>
                  Origination date <b>*</b>
                </span>
                <input
                  name="originationDate"
                  type="date"
                  max={localDateString(new Date())}
                  value={originationDate}
                  onChange={(event) => setOriginationDate(event.target.value)}
                  required
                />
              </label>
              <label className="form-field">
                <span>
                  First payment date <b>*</b>
                </span>
                <input
                  name="firstPaymentDate"
                  type="date"
                  min={originationDate || undefined}
                  value={firstPaymentDate}
                  onChange={(event) => setFirstPaymentDate(event.target.value)}
                  required
                />
              </label>
            </div>
            <div className="loan-assumption-note">
              <DashboardIcon name="help" size={16} />
              {interestMethod === 'fixed-apr'
                ? 'Fixed APR estimates one monthly interest period per payment. Use statement-based tracking for irregular timing or multiple payments in a period.'
                : 'Enter the interest amount shown by your lender for each payment. The remainder reduces principal.'}
            </div>
            <div className="form-actions">
              <span>Loan details stay private to your finance workspace.</span>
              <div className="form-actions-buttons">
                <button
                  className="filter-button"
                  type="button"
                  onClick={() =>
                    loanDraft.requestClose(() => {
                      setShowLoanForm(false);
                      setError('');
                    })
                  }
                >
                  Cancel
                </button>
                <button className="primary-button" type="submit" disabled={isSaving}>
                  {isSaving ? 'Saving…' : 'Save loan'}
                  {!isSaving && <DashboardIcon name="arrow-up" size={15} />}
                </button>
              </div>
            </div>
          </form>
        </section>
      )}

      <section className="loan-overview" aria-labelledby="loan-list-title">
        <div className="section-title-row">
          <div>
            <h2 id="loan-list-title">
              Your loans <span className="count-pill">{loans.length}</span>
            </h2>
            <p>Balances update when you record a lender payment.</p>
          </div>
        </div>

        {isLoading ? (
          <div className="recurring-empty panel" role="status">
            <strong>Loading your loans</strong>
            <p>Getting current balances and payment details…</p>
          </div>
        ) : loans.length === 0 ? (
          <div className="recurring-empty panel">
            <span className="recurring-empty-icon">
              <DashboardIcon name="credit-card" size={23} />
            </span>
            <h3>No loans yet</h3>
            <p>Add a loan to track its balance, interest, and repayments in one place.</p>
            <button className="primary-button" type="button" onClick={() => setShowLoanForm(true)}>
              <DashboardIcon name="plus" size={17} /> Add your first loan
            </button>
          </div>
        ) : (
          <div className="loan-list">
            {loans.map((loan) => {
              const progress =
                loan.originalPrincipalMinorUnits > 0
                  ? Math.min(
                      100,
                      Math.max(
                        0,
                        100 *
                          (1 -
                            loan.outstandingPrincipalMinorUnits / loan.originalPrincipalMinorUnits),
                      ),
                    )
                  : 100;
              const paymentBusy = busyPaymentLoanId === loan.id;
              return (
                <article className={`loan-card panel ${loan.status}`} key={loan.id}>
                  <div className="loan-card-head">
                    <span className="loan-card-icon">
                      <DashboardIcon name="credit-card" size={20} />
                    </span>
                    <div className="loan-card-title">
                      <div>
                        <h3>{loan.name}</h3>
                        <span className={`loan-status ${loan.status}`}>
                          {loan.status === 'paid-off' ? 'Paid off' : 'Active'}
                        </span>
                      </div>
                      <p>
                        {loanTypeLabels[loan.type]} <i>·</i> {loan.lender}
                      </p>
                    </div>
                    <div className="loan-card-balance">
                      <small>Outstanding principal</small>
                      <strong>
                        {formatMoney(loan.outstandingPrincipalMinorUnits, loan.currency)}
                      </strong>
                    </div>
                  </div>

                  <div
                    className="loan-progress"
                    aria-label={`${Math.round(progress)} percent of original principal paid`}
                  >
                    <div>
                      <span>Principal paid</span>
                      <strong>{Math.round(progress)}%</strong>
                    </div>
                    <span className="loan-progress-track">
                      <i style={{ width: `${progress}%` }} />
                    </span>
                  </div>

                  <div className="loan-metrics">
                    <div>
                      <small>Original principal</small>
                      <strong>
                        {formatMoney(loan.originalPrincipalMinorUnits, loan.currency)}
                      </strong>
                    </div>
                    <div>
                      <small>Interest rate</small>
                      <strong>
                        {loan.annualRateBasisPoints === null
                          ? 'Statement based'
                          : `${formatRate(loan.annualRateBasisPoints)} APR`}
                      </strong>
                    </div>
                    <div>
                      <small>Interest paid</small>
                      <strong>
                        {formatMoney(loan.totalInterestPaidMinorUnits, loan.currency)}
                      </strong>
                    </div>
                    <div>
                      <small>{loan.status === 'paid-off' ? 'Status' : 'Next payment'}</small>
                      <strong>
                        {loan.status === 'paid-off' ? 'Complete' : prettyDate(loan.nextPaymentDate)}
                      </strong>
                    </div>
                  </div>

                  {loan.estimatedMonthlyPaymentMinorUnits !== null && (
                    <p className="loan-estimate">
                      Estimated fixed payment:{' '}
                      <strong>
                        {formatMoney(loan.estimatedMonthlyPaymentMinorUnits, loan.currency)}
                      </strong>{' '}
                      / month
                    </p>
                  )}

                  <div className="loan-card-actions">
                    {canManage && loan.status === 'active' && (
                      <button
                        className="primary-button"
                        type="button"
                        onClick={() => {
                          setPaymentLoanId(paymentLoanId === loan.id ? '' : loan.id);
                          setError('');
                          paymentRequest.current = null;
                        }}
                      >
                        <DashboardIcon name="plus" size={16} />
                        {paymentLoanId === loan.id ? 'Close payment form' : 'Record payment'}
                      </button>
                    )}
                    <button
                      className="filter-button"
                      type="button"
                      onClick={() => void togglePayments(loan)}
                    >
                      {expandedLoanId === loan.id ? 'Hide history' : 'Payment history'}
                    </button>
                  </div>

                  {canManage && paymentLoanId === loan.id && loan.status === 'active' && (
                    <form className="loan-payment-form" onSubmit={recordPayment}>
                      <h4>Record a payment</h4>
                      <div className="form-grid">
                        <label className="form-field">
                          <span>
                            Pay from account <b>*</b>
                          </span>
                          <select name="accountId" required defaultValue="">
                            <option value="" disabled>
                              Select a {loan.currency} account
                            </option>
                            {activeAccounts
                              .filter(
                                (account) =>
                                  account.currency === loan.currency &&
                                  account.type !== 'credit-card',
                              )
                              .map((account) => (
                                <option value={account.id} key={account.id}>
                                  {account.name}
                                </option>
                              ))}
                          </select>
                          {paymentAccounts.length === 0 && (
                            <small>
                              Add an active {loan.currency} account before recording a payment.
                            </small>
                          )}
                        </label>
                        <label className="form-field">
                          <span>
                            Total payment <b>*</b>
                          </span>
                          <input
                            name="amount"
                            type="text"
                            inputMode="decimal"
                            pattern="[0-9]{1,12}(\.[0-9]{1,4})?"
                            required
                            placeholder="0.00"
                            defaultValue={
                              loan.estimatedMonthlyPaymentMinorUnits
                                ? moneyInputValue(
                                    loan.estimatedMonthlyPaymentMinorUnits,
                                    loan.currency,
                                  )
                                : ''
                            }
                          />
                        </label>
                        {loan.interestMethod === 'manual' && (
                          <label className="form-field">
                            <span>
                              Statement interest <b>*</b>
                            </span>
                            <input
                              name="interestAmount"
                              type="text"
                              inputMode="decimal"
                              pattern="[0-9]{1,12}(\.[0-9]{1,4})?"
                              required
                              placeholder="0.00"
                            />
                          </label>
                        )}
                        <label className="form-field">
                          <span>
                            Payment date <b>*</b>
                          </span>
                          <input
                            name="transactionDate"
                            type="date"
                            min={selectedPaymentLoan?.originationDate}
                            max={localDateString(new Date())}
                            value={paymentDate}
                            onChange={(event) => setPaymentDate(event.target.value)}
                            required
                          />
                        </label>
                        <label className="form-field">
                          <span>
                            Description <b>*</b>
                          </span>
                          <input
                            name="description"
                            required
                            maxLength={120}
                            defaultValue={`${loan.name} payment`}
                          />
                        </label>
                        <label className="form-field">
                          <span>Notes</span>
                          <input
                            name="notes"
                            maxLength={500}
                            placeholder="Optional lender statement details"
                          />
                        </label>
                      </div>
                      <div className="loan-assumption-note">
                        {loan.interestMethod === 'fixed-apr'
                          ? `One monthly interest period is estimated at ${formatRate(loan.annualRateBasisPoints ?? 0)} APR ÷ 12; the rest reduces principal.`
                          : 'The entered statement interest is separated from the principal reduction.'}
                      </div>
                      <div className="form-actions">
                        <span>Cash balance decreases by the full payment amount.</span>
                        <button
                          className="primary-button"
                          type="submit"
                          disabled={paymentBusy || paymentAccounts.length === 0}
                        >
                          {paymentBusy ? 'Recording…' : 'Save payment'}
                        </button>
                      </div>
                    </form>
                  )}

                  {expandedLoanId === loan.id && (
                    <div className="loan-history" aria-label={`${loan.name} payment history`}>
                      <h4>Payment history</h4>
                      {!payments[loan.id] ? (
                        <p>Loading payment history…</p>
                      ) : payments[loan.id].length === 0 ? (
                        <p>No payments recorded yet.</p>
                      ) : (
                        payments[loan.id].map((payment) => (
                          <div className="loan-history-row" key={payment.id}>
                            <div>
                              <Link
                                className="ledger-title-link"
                                href={`/transactions/${payment.id}`}
                              >
                                <strong>{payment.description}</strong>
                              </Link>
                              <small>
                                {prettyDate(payment.transactionDate)} <i>·</i> {payment.accountName}
                              </small>
                            </div>
                            <div>
                              <strong>
                                {formatMoney(payment.amountMinorUnits, payment.currency)}
                              </strong>
                              <small>
                                {formatMoney(payment.principalMinorUnits, payment.currency)}{' '}
                                principal <i>·</i>{' '}
                                {formatMoney(payment.interestMinorUnits, payment.currency)} interest
                              </small>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
      <FormDiscardDialog
        open={loanDraft.confirmOpen}
        onConfirm={loanDraft.confirmDiscard}
        onCancel={loanDraft.cancelDiscard}
      />
    </div>
  );
}
