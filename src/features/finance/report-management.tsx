'use client';

import { useEffect, useState } from 'react';
import { DashboardIcon } from '@/components/dashboard-icon';
import { formatMoney } from '@/lib/format-money';
import type { FinancialReport, ReportPeriod } from './report-types';

const periodOptions: { value: ReportPeriod; label: string }[] = [
  { value: 'this-month', label: 'This month' },
  { value: 'last-3-months', label: 'Last 3 months' },
  { value: 'last-12-months', label: 'Last 12 months' },
  { value: 'year-to-date', label: 'Year to date' },
];

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${value}T00:00:00.000Z`));
}

function formatMonth(value: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC',
  }).format(new Date(`${value}-01T00:00:00.000Z`));
}

function currencyName(currency: string): string {
  return new Intl.DisplayNames('en-US', { type: 'currency' }).of(currency) ?? currency;
}

function money(amount: number, currency: string): string {
  return formatMoney(amount, currency);
}

function CurrencySection({ data }: { data: FinancialReport['currencies'][number] }) {
  const topSpending = data.spendingByCategory.slice(0, 6);
  const topIncome = data.incomeByCategory.slice(0, 4);
  const maxSpending = Math.max(0, ...topSpending.map((category) => category.amountMinorUnits));

  return (
    <section className="report-currency-section" aria-labelledby={`report-${data.currency}`}>
      <div className="report-currency-heading">
        <div>
          <p className="eyebrow">CURRENCY REPORT</p>
          <h2 id={`report-${data.currency}`}>
            {data.currency} <span>{currencyName(data.currency)}</span>
          </h2>
        </div>
        <div className="report-balance">
          <span>Current active account balance</span>
          <strong>{money(data.currentBalanceMinorUnits, data.currency)}</strong>
        </div>
      </div>

      <div className="report-summary-grid" aria-label={`${data.currency} report summary`}>
        <article className="report-metric income-card">
          <span>Income</span>
          <strong>{money(data.incomeMinorUnits, data.currency)}</strong>
        </article>
        <article className="report-metric spending-card">
          <span>Gross expenses</span>
          <strong>{money(data.grossExpenseMinorUnits, data.currency)}</strong>
        </article>
        <article className="report-metric refund-card">
          <span>Refunds</span>
          <strong>{money(data.refundMinorUnits, data.currency)}</strong>
        </article>
        <article className="report-metric loan-card-metric">
          <span>Loan payments</span>
          <strong>{money(data.loanPaymentMinorUnits, data.currency)}</strong>
          <small>
            Principal {money(data.loanPrincipalMinorUnits, data.currency)} · interest{' '}
            {money(data.loanInterestMinorUnits, data.currency)}
          </small>
        </article>
        <article className="report-metric net-card">
          <span>Net cash flow</span>
          <strong>{money(data.netCashFlowMinorUnits, data.currency)}</strong>
          <small>Income + refunds − expenses − loan payments</small>
        </article>
      </div>

      <div className="report-detail-grid">
        <article className="panel report-panel">
          <div className="panel-heading">
            <div>
              <h3>Spending by category</h3>
              <p>Refunds are subtracted from the original expense category.</p>
            </div>
            <DashboardIcon name="chart" size={18} />
          </div>
          {topSpending.length ? (
            <div className="report-category-list">
              {topSpending.map((category) => (
                <div className="report-category" key={category.categoryId}>
                  <div className="report-category-label">
                    <span>{category.categoryName}</span>
                    <strong>{money(category.amountMinorUnits, data.currency)}</strong>
                  </div>
                  <div
                    className="report-category-track"
                    role="progressbar"
                    aria-label={`${category.categoryName} share of top category spending`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={
                      maxSpending > 0
                        ? Math.round((category.amountMinorUnits / maxSpending) * 100)
                        : 0
                    }
                  >
                    <i
                      style={{
                        width: `${maxSpending > 0 ? Math.max(0, (category.amountMinorUnits / maxSpending) * 100) : 0}%`,
                      }}
                    />
                  </div>
                  {category.refundMinorUnits > 0 && (
                    <small>
                      {money(category.grossExpenseMinorUnits, data.currency)} before{' '}
                      {money(category.refundMinorUnits, data.currency)} in refunds
                    </small>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="report-empty-inline">No categorized expenses in this period.</p>
          )}
        </article>

        <article className="panel report-panel">
          <div className="panel-heading">
            <div>
              <h3>Income sources</h3>
              <p>Income by category for the selected period.</p>
            </div>
            <DashboardIcon name="briefcase" size={18} />
          </div>
          {topIncome.length ? (
            <ul className="report-income-list">
              {topIncome.map((category) => (
                <li key={category.categoryId}>
                  <span>{category.categoryName}</span>
                  <strong>{money(category.amountMinorUnits, data.currency)}</strong>
                </li>
              ))}
            </ul>
          ) : (
            <p className="report-empty-inline">No categorized income in this period.</p>
          )}
        </article>
      </div>

      <article className="panel report-panel report-trend-panel">
        <div className="panel-heading">
          <div>
            <h3>Monthly cash flow</h3>
            <p>Account transfers are excluded. Loan payments include principal and interest.</p>
          </div>
          <DashboardIcon name="activity" size={18} />
        </div>
        <div className="report-table-wrap">
          <table className="report-table">
            <thead>
              <tr>
                <th scope="col">Month</th>
                <th scope="col">Income</th>
                <th scope="col">Net expenses</th>
                <th scope="col">Loan payments</th>
                <th scope="col">Net cash flow</th>
              </tr>
            </thead>
            <tbody>
              {data.monthly.map((month) => (
                <tr key={month.month}>
                  <th scope="row">{formatMonth(month.month)}</th>
                  <td>{money(month.incomeMinorUnits, data.currency)}</td>
                  <td>{money(month.expenseMinorUnits - month.refundMinorUnits, data.currency)}</td>
                  <td>{money(month.loanPaymentMinorUnits, data.currency)}</td>
                  <td
                    className={
                      month.netCashFlowMinorUnits < 0 ? 'report-negative' : 'report-positive'
                    }
                  >
                    {money(month.netCashFlowMinorUnits, data.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>
    </section>
  );
}

export function ReportManagement() {
  const [period, setPeriod] = useState<ReportPeriod>('this-month');
  const [report, setReport] = useState<FinancialReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    async function loadReport() {
      setIsLoading(true);
      setError('');
      try {
        const response = await fetch(`/api/reports?period=${period}`, {
          signal: controller.signal,
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error ?? 'Could not load your reports.');
        setReport(body as FinancialReport);
      } catch (loadError) {
        if (!controller.signal.aborted) {
          setError(loadError instanceof Error ? loadError.message : 'Could not load your reports.');
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }
    void loadReport();
    return () => controller.abort();
  }, [period]);

  return (
    <div className="management-page reports-page">
      <div className="management-heading reports-heading">
        <div>
          <p className="eyebrow">YOUR MONEY, IN CONTEXT</p>
          <h1>Reports &amp; analytics</h1>
          <p className="heading-subtitle">
            Understand income, spending, refunds, and loan payments without mixing currencies.
          </p>
        </div>
        <label className="report-period-select">
          <span>Reporting period</span>
          <select
            value={period}
            onChange={(event) => setPeriod(event.target.value as ReportPeriod)}
          >
            {periodOptions.map((option) => (
              <option value={option.value} key={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="management-note">
        <span className="sample-dot" />{' '}
        {isLoading || !report
          ? periodOptions.find((option) => option.value === period)?.label
          : `${formatDate(report.from)} – ${formatDate(report.through)}`}
        <span>|</span> Each currency is reported separately; no exchange-rate conversion is applied.
      </div>

      {error && (
        <p className="form-alert error-alert" role="alert">
          {error}
        </p>
      )}

      {isLoading ? (
        <div className="empty-state panel" role="status">
          <span className="loading-orbit" />
          <strong>Preparing your report</strong>
          <p>Summing ledger activity by currency and category...</p>
        </div>
      ) : report?.currencies.length ? (
        <div className="report-currency-list">
          {report.currencies.map((currency) => (
            <CurrencySection data={currency} key={currency.currency} />
          ))}
        </div>
      ) : (
        <div className="empty-state panel">
          <span className="empty-icon">
            <DashboardIcon name="chart" size={22} />
          </span>
          <strong>No account activity to report yet</strong>
          <p>
            Add an account and record income, expenses, or loan payments to see your trends here.
          </p>
        </div>
      )}

      {report && !isLoading && (
        <p className="report-disclaimer">
          Reports use posted entries only. Loan payments show the full cash outflow and separate
          principal from interest. Transfer entries are excluded from income and expenses.
        </p>
      )}
    </div>
  );
}
