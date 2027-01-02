'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { DashboardIcon } from '@/components/dashboard-icon';
import { useCanManageFinance } from '@/components/auth-controls';
import { ConfirmDialog } from '@/components/confirm-dialog';
import {
  FormDiscardDialog,
  FormDraftBanner,
  useUncontrolledFormDraft,
} from '@/components/form-draft-guard';
import { useToast } from '@/components/toast-provider';
import { formatMoney } from '@/lib/format-money';
import type { BudgetRecord, CategoryRecord } from './types';

function currentYearMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function BudgetManagement() {
  const canManage = useCanManageFinance();
  const toast = useToast();
  const [month, setMonth] = useState(currentYearMonth);
  const [budgets, setBudgets] = useState<BudgetRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [currency, setCurrency] = useState('USD');
  const budgetDraft = useUncontrolledFormDraft('budget', showForm);
  const [pendingDelete, setPendingDelete] = useState<BudgetRecord | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadData = useCallback(async () => {
    if (hasLoaded) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }
    try {
      const [budgetRes, categoryRes] = await Promise.all([
        fetch(`/api/budgets?month=${encodeURIComponent(month)}`, { cache: 'no-store' }),
        fetch('/api/categories', { cache: 'no-store' }),
      ]);
      const [budgetBody, categoryBody] = await Promise.all([budgetRes.json(), categoryRes.json()]);
      if (!budgetRes.ok) throw new Error(budgetBody.error ?? 'Could not load budgets.');
      if (!categoryRes.ok) throw new Error(categoryBody.error ?? 'Could not load categories.');
      setBudgets(budgetBody.budgets as BudgetRecord[]);
      setCategories(
        (categoryBody.categories as CategoryRecord[]).filter(
          (c) => c.type === 'expense' && !c.archived,
        ),
      );
      setError('');
      setHasLoaded(true);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load budgets.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [hasLoaded, month]);

  useEffect(() => {
    // Load owner-scoped monthly budgets and active expense categories.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadData();
  }, [loadData]);

  async function saveBudget(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setSuccess('');
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const payload = {
      categoryId: String(form.get('categoryId') ?? ''),
      currency: String(form.get('currency') ?? 'USD'),
      monthlyLimit: String(form.get('monthlyLimit') ?? ''),
    };
    try {
      const response = await fetch('/api/budgets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not save budget.');
      const message = `Monthly budget saved for ${body.budget.categoryName}.`;
      setSuccess(message);
      toast.success(message);
      budgetDraft.clearDraft(true);
      setShowForm(false);
      formElement.reset();
      await loadData();
    } catch (saveError) {
      const message = saveError instanceof Error ? saveError.message : 'Could not save budget.';
      setError(message);
      toast.error(message);
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    setIsSubmitting(true);
    setError('');
    try {
      const response = await fetch(`/api/budgets/${pendingDelete.id}`, { method: 'DELETE' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? 'Could not remove budget.');
      const message = `Budget for ${pendingDelete.categoryName} was removed.`;
      setSuccess(message);
      toast.success(message);
      setPendingDelete(null);
      await loadData();
    } catch (delError) {
      const message = delError instanceof Error ? delError.message : 'Could not remove budget.';
      setError(message);
      toast.error(message);
      setPendingDelete(null);
    } finally {
      setIsSubmitting(false);
    }
  }

  const overBudgetCount = budgets.filter(
    (b) => b.spentMinorUnits > b.monthlyLimitMinorUnits,
  ).length;

  return (
    <div className="management-page">
      <div className="management-heading">
        <div>
          <p className="eyebrow">MONTHLY SPENDING TARGETS</p>
          <h1>Budgets</h1>
          <p className="heading-subtitle">
            Set monthly limits per expense category. Spending is calculated net of refunds and
            includes split transactions.
          </p>
        </div>
        {canManage && (
          <button
            className="primary-button"
            type="button"
            onClick={() => {
              if (showForm) {
                budgetDraft.requestClose(() => {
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
            {showForm ? 'Close form' : 'Set budget'}
          </button>
        )}
      </div>

      {overBudgetCount > 0 && (
        <p className="form-alert error-alert" role="status">
          {overBudgetCount} {overBudgetCount === 1 ? 'category is' : 'categories are'} over budget
          for {month}.
        </p>
      )}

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

      {showForm && canManage && (
        <section className="panel entry-panel" aria-labelledby="budget-form-title">
          <div className="panel-heading">
            <div>
              <h2 id="budget-form-title">Set a monthly category budget</h2>
              <p>If a budget already exists for that category and currency, it will be updated.</p>
            </div>
          </div>
          <FormDraftBanner
            visible={budgetDraft.hasDraft || budgetDraft.isDirty}
            restored={budgetDraft.draftRestored}
            onClear={() => {
              budgetDraft.clearDraft(true);
              setCurrency('USD');
            }}
          />
          <form
            ref={(el) => budgetDraft.attachForm(el)}
            className="finance-form"
            onSubmit={saveBudget}
            onInput={budgetDraft.handleFormChange}
            onChange={budgetDraft.handleFormChange}
          >
            <label className="form-field">
              <span>
                Expense category <b>*</b>
              </span>
              <select name="categoryId" required defaultValue={categories[0]?.id ?? ''}>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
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
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
              >
                <option value="USD">USD</option>
                <option value="CAD">CAD</option>
                <option value="EUR">EUR</option>
                <option value="GBP">GBP</option>
                <option value="INR">INR</option>
                <option value="JPY">JPY</option>
              </select>
            </label>
            <label className="form-field">
              <span>
                Monthly limit <b>*</b>
              </span>
              <div className="amount-input">
                <span>{currency}</span>
                <input
                  name="monthlyLimit"
                  type="text"
                  inputMode="decimal"
                  pattern="[0-9]{1,12}(\.[0-9]{1,4})?"
                  required
                  placeholder="500.00"
                />
              </div>
            </label>
            <div className="form-actions">
              <span>Budgets track posted expenses net of refunds.</span>
              <div className="form-actions-buttons">
                <button
                  className="filter-button"
                  type="button"
                  onClick={() =>
                    budgetDraft.requestClose(() => {
                      setShowForm(false);
                      setError('');
                    })
                  }
                >
                  Cancel
                </button>
                <button className="primary-button" type="submit">
                  Save budget <DashboardIcon name="arrow-up" size={15} />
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
              Monthly progress <span className="count-pill">{budgets.length}</span>
            </h2>
            <p>Inspect current or past months to see how your spending tracked against targets.</p>
          </div>
          <div className="account-view-controls">
            <label className="archived-toggle">
              <span className="archived-toggle-label">Month</span>
              <input
                type="month"
                className="recurring-date-input"
                value={month}
                max={currentYearMonth()}
                onChange={(e) => setMonth(e.target.value || currentYearMonth())}
              />
            </label>
          </div>
        </div>

        {isLoading && !hasLoaded ? (
          <div className="empty-state panel">
            <span className="loading-orbit" />
            <strong>Loading budgets</strong>
            <p>Calculating monthly spending progress...</p>
          </div>
        ) : budgets.length === 0 ? (
          <div className="empty-state panel">
            <span className="empty-icon">
              <DashboardIcon name="chart" size={22} />
            </span>
            <strong>No budgets set yet</strong>
            <p>Create monthly category limits to track spending and catch overspending early.</p>
          </div>
        ) : (
          <div className={`entity-list ${isRefreshing ? 'is-refreshing' : ''}`}>
            {budgets.map((budget) => {
              const clamped = Math.min(100, Math.max(0, budget.percentUsed));
              const tone =
                budget.percentUsed > 100 ? 'over' : budget.percentUsed >= 80 ? 'warn' : 'ok';
              return (
                <article className="panel budget-card" key={budget.id}>
                  <div className="budget-card-top">
                    <div>
                      <div className="entity-title-row">
                        <strong>{budget.categoryName}</strong>
                        <span
                          className={`status-pill ${tone === 'over' ? 'danger' : tone === 'warn' ? 'warn' : ''}`}
                        >
                          {budget.percentUsed.toFixed(1)}% used
                        </span>
                      </div>
                      <p className="entity-meta">
                        {formatMoney(budget.spentMinorUnits, budget.currency)} spent of{' '}
                        {formatMoney(budget.monthlyLimitMinorUnits, budget.currency)} ·{' '}
                        {budget.remainingMinorUnits >= 0
                          ? `${formatMoney(budget.remainingMinorUnits, budget.currency)} remaining`
                          : `${formatMoney(Math.abs(budget.remainingMinorUnits), budget.currency)} over budget`}
                      </p>
                    </div>
                    {canManage && (
                      <button
                        type="button"
                        className="account-footer-btn is-danger"
                        onClick={() => setPendingDelete(budget)}
                      >
                        <DashboardIcon name="trash" size={12} />
                        Remove
                      </button>
                    )}
                  </div>
                  <div className="budget-progress-track" aria-hidden="true">
                    <div
                      className={`budget-progress-fill ${tone}`}
                      style={{ width: `${clamped}%` }}
                    />
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={pendingDelete !== null}
        title={`Remove budget for ${pendingDelete?.categoryName ?? 'category'}?`}
        description="Your past transactions stay intact; this only removes the monthly target."
        confirmLabel="Remove budget"
        tone="danger"
        busy={isSubmitting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setPendingDelete(null)}
      />
      <FormDiscardDialog
        open={budgetDraft.confirmOpen}
        onConfirm={budgetDraft.confirmDiscard}
        onCancel={budgetDraft.cancelDiscard}
      />
    </div>
  );
}
