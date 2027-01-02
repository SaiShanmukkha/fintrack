'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { DashboardIcon } from '@/components/dashboard-icon';
import { ConfirmDialog } from '@/components/confirm-dialog';
import {
  FormDiscardDialog,
  FormDraftBanner,
  useUncontrolledFormDraft,
} from '@/components/form-draft-guard';
import { useToast } from '@/components/toast-provider';
import { useCanManageFinance } from '@/components/auth-controls';
import { formatMoney } from '@/lib/format-money';
import type {
  AccountRecord,
  CategoryRecord,
  RecurringCadence,
  RecurringScheduleRecord,
  RecurringType,
} from './types';

const cadenceLabels: Record<RecurringCadence, string> = {
  weekly: 'Every week',
  biweekly: 'Every 2 weeks',
  monthly: 'Every month',
  quarterly: 'Every 3 months',
  yearly: 'Every year',
};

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

export function RecurringManagement() {
  const canManage = useCanManageFinance();
  const toast = useToast();
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [schedules, setSchedules] = useState<RecurringScheduleRecord[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [type, setType] = useState<RecurringType>('expense');
  const recurringDraft = useUncontrolledFormDraft('recurring', showForm);
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [autoPost, setAutoPost] = useState(false);
  const [today, setToday] = useState('');
  const [paymentDates, setPaymentDates] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [busyScheduleId, setBusyScheduleId] = useState('');
  const [pendingStatusSchedule, setPendingStatusSchedule] =
    useState<RecurringScheduleRecord | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const createRequest = useRef<{ fingerprint: string; key: string } | null>(null);

  const activeAccounts = useMemo(() => accounts.filter((account) => !account.archived), [accounts]);
  const availableCategories = useMemo(
    () => categories.filter((category) => !category.archived && category.type === type),
    [categories, type],
  );
  const selectedAccount = activeAccounts.find((account) => account.id === accountId);

  const loadData = useCallback(async () => {
    try {
      const [scheduleResponse, accountResponse, categoryResponse] = await Promise.all([
        fetch('/api/recurring', { cache: 'no-store' }),
        fetch('/api/accounts', { cache: 'no-store' }),
        fetch('/api/categories', { cache: 'no-store' }),
      ]);
      const [scheduleBody, accountBody, categoryBody] = await Promise.all([
        scheduleResponse.json(),
        accountResponse.json(),
        categoryResponse.json(),
      ]);
      if (!scheduleResponse.ok) throw new Error(scheduleBody.error ?? 'Could not load schedules.');
      if (!accountResponse.ok) throw new Error(accountBody.error ?? 'Could not load accounts.');
      if (!categoryResponse.ok) throw new Error(categoryBody.error ?? 'Could not load categories.');
      setSchedules(scheduleBody.schedules as RecurringScheduleRecord[]);
      const loadedAccounts = accountBody.accounts as AccountRecord[];
      const loadedCategories = categoryBody.categories as CategoryRecord[];
      setAccounts(loadedAccounts);
      setCategories(loadedCategories);
      setAccountId((current) => current || loadedAccounts.find((item) => !item.archived)?.id || '');
      setCategoryId(
        (current) =>
          current ||
          loadedCategories.find((item) => !item.archived && item.type === 'expense')?.id ||
          '',
      );
      setStartDate((current) => current || localDateString(new Date()));
      setToday(localDateString(new Date()));
      setError('');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load recurring data.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // Load reference data and schedules after the page mounts.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadData();
  }, [loadData]);

  function changeType(nextType: RecurringType) {
    setType(nextType);
    setCategoryId(
      categories.find((category) => !category.archived && category.type === nextType)?.id ?? '',
    );
  }

  async function createSchedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setSuccess('');
    const formElement = event.currentTarget;
    const payload = {
      ...Object.fromEntries(new FormData(formElement).entries()),
      autoPost,
    };
    const fingerprint = JSON.stringify(payload);
    if (createRequest.current?.fingerprint !== fingerprint) {
      createRequest.current = { fingerprint, key: crypto.randomUUID() };
    }
    setIsSaving(true);
    try {
      const response = await fetch('/api/recurring', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': createRequest.current.key,
        },
        body: JSON.stringify(payload),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not save recurring schedule.');
      recurringDraft.clearDraft(true);
      setAutoPost(false);
      createRequest.current = null;
      setShowForm(false);
      const message = `${body.schedule.name} was added to your schedule.`;
      setSuccess(message);
      toast.success({ title: 'Schedule created', description: message });
      await loadData();
    } catch (saveError) {
      const message =
        saveError instanceof Error ? saveError.message : 'Could not save recurring schedule.';
      setError(message);
      toast.error({ title: 'Could not save schedule', description: message });
    } finally {
      setIsSaving(false);
    }
  }

  async function updateStatus(schedule: RecurringScheduleRecord) {
    setError('');
    setSuccess('');
    setBusyScheduleId(schedule.id);
    try {
      const status = schedule.status === 'active' ? 'paused' : 'active';
      const response = await fetch(`/api/recurring/${schedule.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not update schedule.');
      const message = `${schedule.name} is ${status}.`;
      setSuccess(message);
      toast.success({
        title: status === 'paused' ? 'Schedule paused' : 'Schedule resumed',
        description: message,
      });
      setPendingStatusSchedule(null);
      await loadData();
    } catch (updateError) {
      const message =
        updateError instanceof Error ? updateError.message : 'Could not update schedule.';
      setError(message);
      toast.error({ title: 'Update failed', description: message });
    } finally {
      setBusyScheduleId('');
    }
  }

  async function toggleAutoPost(schedule: RecurringScheduleRecord) {
    setError('');
    setSuccess('');
    setBusyScheduleId(schedule.id);
    try {
      const nextAutoPost = !schedule.autoPost;
      const response = await fetch(`/api/recurring/${schedule.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ autoPost: nextAutoPost }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not update auto-post setting.');
      const message = nextAutoPost
        ? `${schedule.name} will auto-post when due.`
        : `${schedule.name} switched back to manual recording.`;
      setSuccess(message);
      toast.success({
        title: nextAutoPost ? 'Auto-post enabled' : 'Auto-post disabled',
        description: message,
      });
      await loadData();
    } catch (updateError) {
      const message =
        updateError instanceof Error ? updateError.message : 'Could not update auto-post setting.';
      setError(message);
      toast.error({ title: 'Update failed', description: message });
    } finally {
      setBusyScheduleId('');
    }
  }

  async function recordPayment(schedule: RecurringScheduleRecord) {
    setError('');
    setSuccess('');
    setBusyScheduleId(schedule.id);
    const chosenDate = paymentDates[schedule.id] || localDateString(new Date());
    try {
      const response = await fetch(`/api/recurring/${schedule.id}/payments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({
          transactionDate: chosenDate,
          dueDate: schedule.nextDueDate,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not record payment.');
      const message = `${schedule.name} was added to your transaction history.`;
      setSuccess(message);
      toast.success({ title: 'Payment recorded', description: message });
      await loadData();
    } catch (paymentError) {
      const message =
        paymentError instanceof Error ? paymentError.message : 'Could not record payment.';
      setError(message);
      toast.error({ title: 'Could not record payment', description: message });
    } finally {
      setBusyScheduleId('');
    }
  }

  const activeCount = schedules.filter((schedule) => schedule.status === 'active').length;

  return (
    <div className="management-page recurring-page">
      <div className="management-heading">
        <div>
          <p className="eyebrow">STAY AHEAD OF THE NEXT BILL</p>
          <h1>Recurring payments</h1>
          <p className="heading-subtitle">
            Keep regular bills and income on a schedule. Record each occurrence when it happens.
          </p>
        </div>
        {canManage && (
          <button
            className="primary-button"
            type="button"
            onClick={() => {
              if (showForm) {
                recurringDraft.requestClose(() => {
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
            {showForm ? 'Close form' : 'Add a schedule'}
          </button>
        )}
      </div>

      <div className="management-note">
        <span className="sample-dot" /> Manual tracking only <span>|</span> no money moves
        automatically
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
        <section
          className="panel entry-panel recurring-entry-panel"
          aria-labelledby="recurring-form-title"
        >
          <div className="panel-heading">
            <div>
              <h2 id="recurring-form-title">Create a schedule</h2>
              <p>We&apos;ll remind you here when the next occurrence is due.</p>
            </div>
            <span className="panel-heading-icon">
              <DashboardIcon name="calendar" size={19} />
            </span>
          </div>
          {activeAccounts.length === 0 ? (
            <div className="transaction-no-accounts">
              <p>Add an account before creating a schedule.</p>
              <Link className="text-link" href="/accounts">
                Set up an account
              </Link>
            </div>
          ) : (
            <>
              <FormDraftBanner
                visible={recurringDraft.hasDraft || recurringDraft.isDirty}
                restored={recurringDraft.draftRestored}
                onClear={() => {
                  recurringDraft.clearDraft(true);
                  setAutoPost(false);
                }}
              />
              <form
                ref={(el) => recurringDraft.attachForm(el)}
                className="finance-form recurring-form"
                onSubmit={createSchedule}
                onInput={recurringDraft.handleFormChange}
                onChange={recurringDraft.handleFormChange}
              >
                <label className="form-field">
                  <span>
                    Schedule name <b>*</b>
                  </span>
                  <input name="name" required maxLength={80} placeholder="e.g. Apartment rent" />
                </label>
                <label className="form-field">
                  <span>
                    Type <b>*</b>
                  </span>
                  <select
                    name="type"
                    value={type}
                    onChange={(event) => changeType(event.target.value as RecurringType)}
                  >
                    <option value="expense">Expense</option>
                    <option value="income">Income</option>
                  </select>
                </label>
                <label className="form-field">
                  <span>
                    Account <b>*</b>
                  </span>
                  <select
                    name="accountId"
                    value={accountId}
                    onChange={(event) => setAccountId(event.target.value)}
                    required
                  >
                    <option value="" disabled>
                      Select an account
                    </option>
                    {activeAccounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name} · {account.currency}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="form-field">
                  <span>
                    Category <b>*</b>
                  </span>
                  <select
                    name="categoryId"
                    value={categoryId}
                    onChange={(event) => setCategoryId(event.target.value)}
                    required
                  >
                    <option value="" disabled>
                      Select a category
                    </option>
                    {availableCategories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="form-field">
                  <span>
                    Amount <b>*</b>
                  </span>
                  <div className="amount-input">
                    <span>{selectedAccount?.currency ?? 'USD'}</span>
                    <input
                      name="amount"
                      type="text"
                      inputMode="decimal"
                      pattern="[0-9]{1,12}(\.[0-9]{1,4})?"
                      required
                      placeholder="0.00"
                    />
                  </div>
                </label>
                <label className="form-field">
                  <span>
                    Frequency <b>*</b>
                  </span>
                  <select name="cadence" defaultValue="monthly" required>
                    {Object.entries(cadenceLabels).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="form-field">
                  <span>
                    First due date <b>*</b>
                  </span>
                  <input
                    name="startDate"
                    type="date"
                    value={startDate}
                    onChange={(event) => setStartDate(event.target.value)}
                    required
                  />
                </label>
                <label className="form-field form-field-full">
                  <span className="checkbox-inline">
                    <input
                      type="checkbox"
                      checked={autoPost}
                      onChange={(event) => setAutoPost(event.target.checked)}
                    />{' '}
                    <strong>Auto-post to ledger when due</strong>
                  </span>
                  <small className="field-hint">
                    When enabled, the in-app scheduler automatically records this schedule on its
                    due date (still ledger-only — no real bank transfers).
                  </small>
                </label>
                <div className="form-actions">
                  <span>
                    {autoPost
                      ? 'This schedule will be added to the ledger automatically on each due date.'
                      : 'Each payment is added to the ledger only after you record it.'}
                  </span>
                  <div className="form-actions-buttons">
                    <button
                      className="filter-button"
                      type="button"
                      onClick={() =>
                        recurringDraft.requestClose(() => {
                          setShowForm(false);
                          setError('');
                        })
                      }
                    >
                      Cancel
                    </button>
                    <button className="primary-button" type="submit" disabled={isSaving}>
                      {isSaving ? 'Saving…' : 'Create schedule'}
                      {!isSaving && <DashboardIcon name="arrow-up" size={15} />}
                    </button>
                  </div>
                </div>
              </form>
            </>
          )}
        </section>
      )}

      <section className="recurring-overview">
        <div className="section-title-row">
          <div>
            <h2>
              Your schedule <span className="count-pill">{activeCount} active</span>
            </h2>
            <p>
              Upcoming dates are estimates. Recording a payment updates your transaction history.
            </p>
          </div>
        </div>
        {isLoading ? (
          <div className="panel recurring-empty">Loading your schedules…</div>
        ) : schedules.length === 0 ? (
          <div className="panel recurring-empty">
            <span className="recurring-empty-icon">
              <DashboardIcon name="calendar" size={23} />
            </span>
            <h3>No recurring schedules yet</h3>
            <p>
              Add rent, subscriptions, utilities, or regular income to see what&apos;s coming up.
            </p>
            <button className="text-link" type="button" onClick={() => setShowForm(true)}>
              Create your first schedule
            </button>
          </div>
        ) : (
          <div className="recurring-list">
            {schedules.map((schedule) => {
              const due = schedule.nextDueDate <= today;
              const busy = busyScheduleId === schedule.id;
              return (
                <article className={`panel recurring-card ${schedule.status}`} key={schedule.id}>
                  <span className={`recurring-card-icon ${schedule.type}`}>
                    <DashboardIcon
                      name={schedule.type === 'income' ? 'arrow-down' : 'calendar'}
                      size={18}
                    />
                  </span>
                  <div className="recurring-card-main">
                    <div className="recurring-card-title">
                      <h3>{schedule.name}</h3>
                      <span className={`recurring-status ${schedule.status}`}>
                        {schedule.status}
                      </span>
                      {schedule.autoPost && (
                        <span className="recurring-status active">auto-post</span>
                      )}
                    </div>
                    <p>
                      {schedule.categoryName} <i>·</i> {schedule.accountName} <i>·</i>{' '}
                      {cadenceLabels[schedule.cadence]}
                    </p>
                    <small>
                      {due ? 'Due' : 'Next due'} {prettyDate(schedule.nextDueDate)}
                      {schedule.lastPaidDate
                        ? ` · Last recorded ${prettyDate(schedule.lastPaidDate)}`
                        : ''}
                    </small>
                  </div>
                  <strong className={`recurring-card-amount ${schedule.type}`}>
                    {schedule.type === 'income' ? '+' : '−'}
                    {formatMoney(schedule.amountMinorUnits, schedule.currency)}
                  </strong>
                  <div className="recurring-card-actions">
                    {canManage && schedule.status === 'active' && due && (
                      <>
                        <input
                          type="date"
                          className="recurring-date-input"
                          aria-label={`Payment date for ${schedule.name}`}
                          min={schedule.lastPaidDate ?? schedule.startDate}
                          max={today}
                          value={paymentDates[schedule.id] ?? today}
                          onChange={(event) =>
                            setPaymentDates((current) => ({
                              ...current,
                              [schedule.id]: event.target.value,
                            }))
                          }
                          disabled={busy}
                        />
                        <button
                          className="primary-button recurring-record-button"
                          type="button"
                          onClick={() => void recordPayment(schedule)}
                          disabled={busy}
                        >
                          {busy ? 'Recording…' : 'Record payment'}
                        </button>
                      </>
                    )}
                    {canManage && (
                      <>
                        <button
                          className="filter-button"
                          type="button"
                          onClick={() => void toggleAutoPost(schedule)}
                          disabled={busy}
                          title="Toggle automatic ledger posting when due"
                        >
                          {schedule.autoPost ? 'Auto-post: On' : 'Auto-post: Off'}
                        </button>
                        <button
                          className="filter-button"
                          type="button"
                          onClick={() => setPendingStatusSchedule(schedule)}
                          disabled={busy}
                        >
                          {busy ? 'Updating…' : schedule.status === 'active' ? 'Pause' : 'Resume'}
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={pendingStatusSchedule !== null}
        title={
          pendingStatusSchedule?.status === 'active'
            ? `Pause "${pendingStatusSchedule.name}"?`
            : `Resume "${pendingStatusSchedule?.name ?? 'schedule'}"?`
        }
        description={
          pendingStatusSchedule?.status === 'active'
            ? 'Paused schedules stop showing due reminders until you resume them. Existing ledger entries stay intact.'
            : 'This schedule will resume tracking upcoming due dates.'
        }
        confirmLabel={
          pendingStatusSchedule?.status === 'active' ? 'Pause schedule' : 'Resume schedule'
        }
        tone={pendingStatusSchedule?.status === 'active' ? 'warning' : 'primary'}
        busy={busyScheduleId !== ''}
        onCancel={() => setPendingStatusSchedule(null)}
        onConfirm={() => {
          if (pendingStatusSchedule) void updateStatus(pendingStatusSchedule);
        }}
      />
      <FormDiscardDialog
        open={recurringDraft.confirmOpen}
        onConfirm={recurringDraft.confirmDiscard}
        onCancel={recurringDraft.cancelDiscard}
      />
    </div>
  );
}
