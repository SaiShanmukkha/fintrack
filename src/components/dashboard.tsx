'use client';

import { useEffect, useMemo, useState } from 'react';
import { useSession } from 'next-auth/react';
import Link from 'next/link';
import { formatMoney } from '@/lib/format-money';
import type { FinancialReport, CurrencyReport } from '@/features/finance/report-types';
import type { RecurringScheduleRecord, TransactionRecord } from '@/features/finance/types';
import { DashboardIcon } from './dashboard-icon';
import { FinanceShell } from './finance-shell';
import { useBalanceVisibility } from './use-balance-visibility';

export type DashboardData = {
  report: FinancialReport;
  accountCount: number;
  recentTransactions: TransactionRecord[];
  upcomingSchedules: RecurringScheduleRecord[];
};

function money(amount: number, currency: string) {
  return formatMoney(amount, currency);
}

function monthLabel(date: string) {
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date.slice(0, 7)}-01T00:00:00.000Z`));
}

function dateLabel(date: string) {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00.000Z`));
}

function dueLabel(date: string) {
  const due = new Date(`${date}T00:00:00.000Z`);
  const now = new Date();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const days = Math.round((due.getTime() - today) / 86_400_000);
  if (days < 0) return `Overdue by ${Math.abs(days)} ${Math.abs(days) === 1 ? 'day' : 'days'}`;
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  return `Due in ${days} days`;
}

function transactionKind(transaction: TransactionRecord) {
  if (transaction.type === 'card-payment') return 'Card payment';
  if (transaction.type === 'loan-payment') return 'Loan payment';
  if (transaction.type === 'refund') return 'Refund';
  if (transaction.type === 'transfer')
    return `Transfer · ${transaction.destinationAccountName ?? 'account'}`;
  return transaction.categoryName ?? (transaction.type === 'income' ? 'Income' : 'Expense');
}

function transactionAmount(transaction: TransactionRecord) {
  const value = money(transaction.amountMinorUnits, transaction.currency);
  if (
    transaction.type === 'income' ||
    transaction.type === 'refund' ||
    transaction.type === 'card-payment'
  )
    return `+${value}`;
  if (transaction.type === 'expense' || transaction.type === 'loan-payment') return `−${value}`;
  return value;
}

function CurrencyAmounts({
  reports,
  select,
  showBalances = true,
  emptyLabel = 'No activity yet',
  className,
}: {
  reports: CurrencyReport[];
  select: (report: CurrencyReport) => number;
  showBalances?: boolean;
  emptyLabel?: string;
  className?: string;
}) {
  if (!reports.length) {
    return (
      <span className={[className, 'dashboard-no-value'].filter(Boolean).join(' ')}>
        {showBalances ? emptyLabel : 'Hidden'}
      </span>
    );
  }

  return (
    <span className={[className, 'dashboard-currency-values'].filter(Boolean).join(' ')}>
      {reports.map((report) => (
        <span className="dashboard-currency-value" key={report.currency}>
          {showBalances ? money(select(report), report.currency) : 'Hidden'}
          {reports.length > 1 && <small>{report.currency}</small>}
        </span>
      ))}
    </span>
  );
}

export function Dashboard({ initialData }: { initialData?: DashboardData } = {}) {
  const { data: session } = useSession();
  const [data, setData] = useState<DashboardData | null>(initialData ?? null);
  const [isLoading, setIsLoading] = useState(!initialData);
  const [error, setError] = useState('');
  const [showBalances, setShowBalances] = useBalanceVisibility();
  const canManage = session?.user.roles.includes('fintrack-admin') ?? false;
  const firstName = session?.user.name?.trim().split(/\s+/)[0];

  useEffect(() => {
    const controller = new AbortController();

    async function loadDashboard() {
      if (!initialData) {
        setIsLoading(true);
      }
      setError('');
      try {
        const response = await fetch('/api/dashboard', {
          cache: 'no-store',
          signal: controller.signal,
        });
        const result = (await response.json()) as DashboardData | { error?: string };
        if (!response.ok) {
          throw new Error('error' in result ? result.error : undefined);
        }
        setData(result as DashboardData);
      } catch (loadError) {
        if (!controller.signal.aborted && !initialData) {
          setError(
            loadError instanceof Error && loadError.message
              ? loadError.message
              : 'We could not load your overview. Please try again.',
          );
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }

    void loadDashboard();
    return () => controller.abort();
  }, [initialData]);

  const currentMonthLabel = data ? monthLabel(data.report.from) : 'this month';
  const spendingCategories = useMemo(
    () =>
      data?.report.currencies.flatMap((report) => {
        const categories = report.spendingByCategory
          .filter((category) => category.amountMinorUnits > 0)
          .slice(0, 5);
        const largest = Math.max(0, ...categories.map((category) => category.amountMinorUnits));
        return categories.map((category) => ({
          report,
          category,
          percent: largest ? (category.amountMinorUnits / largest) * 100 : 0,
        }));
      }) ?? [],
    [data],
  );
  const showSetupGuide = Boolean(data && data.accountCount === 0);
  const noActivity = Boolean(data && data.recentTransactions.length === 0);
  const primaryActionHref = data?.accountCount ? '/transactions' : '/accounts';
  const primaryActionLabel = data?.accountCount ? 'Record activity' : 'Add your first account';

  return (
    <FinanceShell>
      <div className="dashboard-content">
        <div className="dashboard-main" id="overview">
          <section className="page-heading">
            <div>
              <p className="eyebrow">YOUR FINANCES</p>
              <h1>Your monthly overview</h1>
              <p className="heading-subtitle">
                {firstName ? `${firstName}, here’s your picture` : 'Here’s your picture'} for{' '}
                {currentMonthLabel}.
              </p>
            </div>
            {canManage && !isLoading && !error && (
              <Link className="primary-button" href={primaryActionHref}>
                <DashboardIcon name="plus" size={18} />
                <span>{primaryActionLabel}</span>
              </Link>
            )}
          </section>

          {isLoading ? (
            <DashboardLoading />
          ) : error ? (
            <section className="panel dashboard-error" role="alert">
              <span className="empty-icon">
                <DashboardIcon name="activity" size={22} />
              </span>
              <strong>Your overview is taking a break</strong>
              <p>{error}</p>
              <button className="text-link" type="button" onClick={() => window.location.reload()}>
                Try again <span aria-hidden="true">›</span>
              </button>
            </section>
          ) : data ? (
            <>
              <section className="summary-grid" aria-label="Financial summary">
                <article className="balance-card">
                  <div className="balance-card-glow" />
                  <div className="balance-topline">
                    <div className="balance-label">
                      <span className="balance-icon">
                        <DashboardIcon name="wallet" size={18} />
                      </span>
                      <span>Total balance</span>
                    </div>
                    <button
                      className="balance-visibility"
                      type="button"
                      onClick={() => setShowBalances(!showBalances)}
                      aria-label={showBalances ? 'Hide balances' : 'Show balances'}
                      aria-pressed={!showBalances}
                    >
                      <DashboardIcon name="hide" size={17} />
                    </button>
                  </div>
                  <CurrencyAmounts
                    className="balance-amount"
                    reports={data.report.currencies}
                    select={(report) => report.currentBalanceMinorUnits}
                    showBalances={showBalances}
                    emptyLabel="No accounts yet"
                  />
                  <p className="balance-description">
                    {data.accountCount === 0
                      ? 'Add an account to see your balances here.'
                      : `${data.accountCount} active ${data.accountCount === 1 ? 'account' : 'accounts'} · shown by currency`}
                  </p>
                  <div className="balance-bottomline">
                    <span>
                      {data.accountCount
                        ? 'Balances update as you record activity.'
                        : 'Your first step starts here.'}
                    </span>
                  </div>
                </article>

                <MetricCard
                  className="income-card"
                  icon="arrow-down"
                  label="Income this month"
                  reports={data.report.currencies}
                  select={(report) => report.incomeMinorUnits}
                  showBalances={showBalances}
                />
                <MetricCard
                  className="spending-card"
                  icon="arrow-up"
                  label="Net spending"
                  reports={data.report.currencies}
                  select={(report) => report.netExpenseMinorUnits}
                  showBalances={showBalances}
                  help="Expenses after refunds; loan payments are shown in cash flow."
                />
                <MetricCard
                  className="savings-card"
                  icon="chart"
                  label="Net cash flow"
                  reports={data.report.currencies}
                  select={(report) => report.netCashFlowMinorUnits}
                  showBalances={showBalances}
                  help="Income + refunds − expenses − loan payments"
                />
              </section>

              {showSetupGuide && (
                <section className="dashboard-setup panel" aria-labelledby="dashboard-setup-title">
                  <span className="dashboard-setup-icon">
                    <DashboardIcon name="sparkle" size={20} />
                  </span>
                  <div>
                    <h2 id="dashboard-setup-title">Start with one small step</h2>
                    <p>
                      Add a checking, savings, or cash account. Then your balance and activity can
                      take shape here.
                    </p>
                  </div>
                  {canManage ? (
                    <Link className="primary-button" href="/accounts">
                      Add an account <span aria-hidden="true">›</span>
                    </Link>
                  ) : (
                    <p className="dashboard-setup-note">
                      Ask your finance administrator to add one.
                    </p>
                  )}
                </section>
              )}

              <section className="middle-grid" aria-label="Monthly activity">
                <article className="panel spending-panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Spending by category</h2>
                      <p>Net expenses recorded {currentMonthLabel}</p>
                    </div>
                    <Link className="text-link" href="/reports">
                      Reports <span aria-hidden="true">›</span>
                    </Link>
                  </div>
                  {spendingCategories.length > 0 ? (
                    <div className="category-list">
                      {spendingCategories.map(({ report, category, percent }) => (
                        <div
                          className="category-row"
                          key={`${report.currency}-${category.categoryId}`}
                        >
                          <div className="category-top">
                            <span>
                              <i className="category-dot forest" />
                              {category.categoryName}
                              {data.report.currencies.length > 1 && ` · ${report.currency}`}
                            </span>
                            <strong>
                              {showBalances
                                ? money(category.amountMinorUnits, report.currency)
                                : 'Hidden'}
                            </strong>
                          </div>
                          <div className="category-track">
                            <i
                              className="forest"
                              style={{
                                width: `${percent}%`,
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <EmptyPanel
                      icon="receipt"
                      title={
                        noActivity
                          ? 'Your spending picture starts here'
                          : 'No spending recorded yet'
                      }
                      description={
                        noActivity
                          ? 'When you record an expense, we’ll organize it by category and show where your money goes.'
                          : 'Record an expense to see it grouped by category. Refunds are deducted from spending.'
                      }
                      href={canManage ? '/transactions' : undefined}
                      action={canManage ? 'Record an expense' : undefined}
                    />
                  )}
                </article>

                <article className="panel next-step-panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Your next step</h2>
                      <p>Build a clearer picture at your pace</p>
                    </div>
                    <DashboardIcon name="sparkle" size={18} />
                  </div>
                  {data.accountCount === 0 ? (
                    <NextStep
                      number="1"
                      title="Add an account"
                      detail="Start with the balance you have today."
                      href={canManage ? '/accounts' : undefined}
                      action={canManage ? 'Set up account' : undefined}
                    />
                  ) : noActivity ? (
                    <NextStep
                      number="1"
                      title="Record your first transaction"
                      detail="Add income or spending to bring your monthly totals to life."
                      href={canManage ? '/transactions' : undefined}
                      action={canManage ? 'Add activity' : undefined}
                    />
                  ) : data.upcomingSchedules.length === 0 ? (
                    <NextStep
                      number="2"
                      title="Plan for a recurring bill"
                      detail="Keep rent, subscriptions, and regular income in view."
                      href={canManage ? '/recurring' : undefined}
                      action={canManage ? 'Set up a schedule' : undefined}
                    />
                  ) : (
                    <div className="dashboard-encouragement">
                      <span className="dashboard-setup-icon">
                        <DashboardIcon name="check" size={20} />
                      </span>
                      <strong>You’re building a useful money picture.</strong>
                      <p>
                        Keep recording activity as it happens. Your reports will get more helpful
                        over time.
                      </p>
                      <Link className="text-link" href="/reports">
                        Explore reports <span aria-hidden="true">›</span>
                      </Link>
                    </div>
                  )}
                </article>
              </section>

              <section className="bottom-grid" aria-label="Recent activity and upcoming payments">
                <article className="panel transactions-panel" id="recent-activity">
                  <div className="panel-heading">
                    <div>
                      <h2>Recent activity</h2>
                      <p>Your latest recorded transactions</p>
                    </div>
                    {data.recentTransactions.length > 0 && (
                      <Link className="text-link panel-link" href="/transactions">
                        See all <span aria-hidden="true">›</span>
                      </Link>
                    )}
                  </div>
                  {data.recentTransactions.length ? (
                    <div className="transaction-list">
                      {data.recentTransactions.map((transaction) => (
                        <div className="transaction-row" key={transaction.id}>
                          <span
                            className={`transaction-icon ${transaction.type === 'income' || transaction.type === 'refund' ? 'mint' : 'peach'}`}
                          >
                            <DashboardIcon
                              name={
                                transaction.type === 'income'
                                  ? 'arrow-down'
                                  : transaction.type === 'transfer'
                                    ? 'activity'
                                    : 'receipt'
                              }
                              size={17}
                            />
                          </span>
                          <span className="transaction-info">
                            <strong>{transaction.description}</strong>
                            <small>
                              {transactionKind(transaction)} <i>|</i>{' '}
                              {dateLabel(transaction.transactionDate)}
                            </small>
                          </span>
                          <span className="transaction-account">{transaction.accountName}</span>
                          <strong
                            className={`transaction-amount ${transaction.type === 'income' || transaction.type === 'refund' ? 'positive' : ''}`}
                          >
                            {transactionAmount(transaction)}
                          </strong>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <EmptyPanel
                      icon="activity"
                      title="Your ledger is ready when you are"
                      description="Add a paycheck, a grocery trip, or any first transaction. You can edit the details as your day goes on."
                      href={canManage && data.accountCount > 0 ? '/transactions' : undefined}
                      action={
                        canManage && data.accountCount > 0
                          ? 'Record your first transaction'
                          : undefined
                      }
                    />
                  )}
                </article>

                <article className="panel upcoming-panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Coming up</h2>
                      <p>Recurring income and payments</p>
                    </div>
                    {data.upcomingSchedules.length > 0 && (
                      <span className="upcoming-count">{data.upcomingSchedules.length}</span>
                    )}
                  </div>
                  {data.upcomingSchedules.length ? (
                    <div className="upcoming-list">
                      {data.upcomingSchedules.map((schedule) => (
                        <div className="upcoming-row" key={schedule.id}>
                          <span
                            className={`upcoming-icon ${schedule.type === 'income' ? 'mint' : 'lavender'}`}
                          >
                            <DashboardIcon
                              name={schedule.type === 'income' ? 'arrow-down' : 'calendar'}
                              size={16}
                            />
                          </span>
                          <span className="upcoming-info">
                            <strong>{schedule.name}</strong>
                            <small>{schedule.accountName}</small>
                          </span>
                          <span className="upcoming-due">
                            <strong>
                              {showBalances
                                ? money(schedule.amountMinorUnits, schedule.currency)
                                : 'Hidden'}
                            </strong>
                            <small>{dueLabel(schedule.nextDueDate)}</small>
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <EmptyPanel
                      icon="calendar"
                      title="Nothing scheduled yet"
                      description="Add rent, utilities, subscriptions, or regular income to keep future dates in view."
                      href={canManage && data.accountCount > 0 ? '/recurring' : undefined}
                      action={
                        canManage && data.accountCount > 0 ? 'Add a recurring item' : undefined
                      }
                    />
                  )}
                </article>
              </section>
              <p className="dashboard-disclaimer">
                Totals are based on recorded activity through {dateLabel(data.report.through)}.
                Balances and activity remain separate by currency.
              </p>
            </>
          ) : null}
        </div>
      </div>
    </FinanceShell>
  );
}

function MetricCard({
  className,
  icon,
  label,
  reports,
  select,
  showBalances,
  help,
}: {
  className: string;
  icon: 'arrow-down' | 'arrow-up' | 'chart';
  label: string;
  reports: CurrencyReport[];
  select: (report: CurrencyReport) => number;
  showBalances: boolean;
  help?: string;
}) {
  return (
    <article className={`metric-card ${className}`}>
      <div className="metric-heading">
        <span
          className={`metric-icon ${className === 'income-card' ? 'income-icon' : className === 'spending-card' ? 'spending-icon' : 'savings-icon'}`}
        >
          <DashboardIcon name={icon} size={17} />
        </span>
        <span>{label}</span>
      </div>
      <CurrencyAmounts
        className="metric-amount"
        reports={reports}
        select={select}
        showBalances={showBalances}
      />
      <div className="metric-foot">{help ?? 'Recorded so far this month'}</div>
    </article>
  );
}

function EmptyPanel({
  icon,
  title,
  description,
  href,
  action,
}: {
  icon: 'activity' | 'calendar' | 'receipt';
  title: string;
  description: string;
  href?: string;
  action?: string;
}) {
  return (
    <div className="dashboard-empty">
      <span className="empty-icon">
        <DashboardIcon name={icon} size={21} />
      </span>
      <strong>{title}</strong>
      <p>{description}</p>
      {href && action && (
        <Link className="text-link" href={href}>
          {action} <span aria-hidden="true">›</span>
        </Link>
      )}
    </div>
  );
}

function NextStep({
  number,
  title,
  detail,
  href,
  action,
}: {
  number: string;
  title: string;
  detail: string;
  href?: string;
  action?: string;
}) {
  return (
    <div className="dashboard-next-step">
      <span>{number}</span>
      <div>
        <strong>{title}</strong>
        <p>{detail}</p>
        {href && action && (
          <Link className="text-link" href={href}>
            {action} <span aria-hidden="true">›</span>
          </Link>
        )}
      </div>
    </div>
  );
}

function DashboardLoading() {
  return (
    <div className="dashboard-loading" aria-label="Loading your monthly overview" aria-busy="true">
      <div className="summary-grid">
        {Array.from({ length: 4 }, (_, index) => (
          <div className="dashboard-loading-card" key={index}>
            <i className="skeleton dashboard-loading-label" />
            <i className="skeleton dashboard-loading-value" />
            <i className="skeleton dashboard-loading-note" />
          </div>
        ))}
      </div>
      <div className="dashboard-loading-panels">
        <div className="dashboard-loading-card dashboard-loading-panel">
          <i className="skeleton dashboard-loading-label" />
          <i className="skeleton dashboard-loading-row" />
          <i className="skeleton dashboard-loading-row" />
          <i className="skeleton dashboard-loading-row" />
        </div>
        <div className="dashboard-loading-card dashboard-loading-panel">
          <i className="skeleton dashboard-loading-label" />
          <i className="skeleton dashboard-loading-row" />
          <i className="skeleton dashboard-loading-row" />
        </div>
      </div>
      <span className="sr-only">Loading your finance data…</span>
    </div>
  );
}
