'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { DashboardIcon } from '@/components/dashboard-icon';
import { useToast } from '@/components/toast-provider';
import {
  AccountComparisonChart,
  CashFlowChart,
  DonutBreakdownChart,
  WeekdaySpendChart,
  type DonutSlice,
} from '@/components/bi-charts';
import { formatMoney } from '@/lib/format-money';
import type {
  CurrencyReport,
  FinancialReport,
  ReportFlowType,
  ReportGranularity,
  ReportPeriod,
} from './report-types';

const periodOptions: { value: ReportPeriod; label: string }[] = [
  { value: 'this-month', label: 'This month' },
  { value: 'last-3-months', label: 'Last 3 months' },
  { value: 'last-6-months', label: 'Last 6 months' },
  { value: 'last-12-months', label: 'Last 12 months' },
  { value: 'year-to-date', label: 'Year to date' },
  { value: 'custom', label: 'Custom range' },
];

const flowTypeOptions: { value: ReportFlowType; label: string }[] = [
  { value: 'income', label: 'Income' },
  { value: 'expense', label: 'Expenses' },
  { value: 'refund', label: 'Refunds' },
  { value: 'loan-payment', label: 'Loan payments' },
];

type BiLens = 'overview' | 'spending' | 'accounts';

function localDateString(date: Date): string {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

function defaultCustomStart(): string {
  const date = new Date();
  date.setDate(date.getDate() - 30);
  return localDateString(date);
}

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

function DeltaBadge({
  deltaPercent,
  invertGood = false,
}: {
  deltaPercent: number | null;
  invertGood?: boolean;
}) {
  if (deltaPercent === null) return null;
  const isUp = deltaPercent > 0;
  const isFlat = deltaPercent === 0;
  const isGood = isFlat ? true : invertGood ? !isUp : isUp;
  const sign = isUp ? '+' : '';
  return (
    <span className={`bi-delta-pill ${isFlat ? 'is-flat' : isGood ? 'is-good' : 'is-warn'}`}>
      {sign}
      {deltaPercent.toFixed(1)}% vs prior
    </span>
  );
}

function csvEscape(value: string): string {
  if (value.includes(',') || value.includes('"') || value.includes('\n')) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

function exportCurrencyCsv(report: FinancialReport, data: CurrencyReport) {
  const lines: string[] = [
    `FinTrack Analytics Export (${data.currency})`,
    `Range,${report.from} to ${report.through}`,
    '',
    'Period,Income,Net Expenses,Loan Payments,Net Cash Flow,Cumulative Net',
    ...data.series.map((row) =>
      [
        csvEscape(row.label),
        csvEscape(money(row.incomeMinorUnits, data.currency)),
        csvEscape(money(row.netExpenseMinorUnits, data.currency)),
        csvEscape(money(row.loanPaymentMinorUnits, data.currency)),
        csvEscape(money(row.netCashFlowMinorUnits, data.currency)),
        csvEscape(money(row.cumulativeNetMinorUnits, data.currency)),
      ].join(','),
    ),
    '',
    'Category Spending,Net Amount,Gross Amount,Refunds,Share %,Transactions',
    ...data.spendingByCategory.map((cat) =>
      [
        csvEscape(cat.categoryName),
        csvEscape(money(cat.amountMinorUnits, data.currency)),
        csvEscape(money(cat.grossExpenseMinorUnits, data.currency)),
        csvEscape(money(cat.refundMinorUnits, data.currency)),
        `${cat.sharePercent.toFixed(1)}%`,
        String(cat.transactionCount),
      ].join(','),
    ),
  ];

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `fintrack-analytics-${data.currency.toLowerCase()}-${report.from}-to-${report.through}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function CurrencySection({
  report,
  data,
  lens,
  selectedAccountIds,
  selectedCategoryIds,
  onToggleAccount,
  onToggleCategory,
  onExportCsv,
}: {
  report: FinancialReport;
  data: CurrencyReport;
  lens: BiLens;
  selectedAccountIds: string[];
  selectedCategoryIds: string[];
  onToggleAccount: (id: string) => void;
  onToggleCategory: (id: string) => void;
  onExportCsv: (currencyData: CurrencyReport) => void;
}) {
  const spendingSlices: DonutSlice[] = data.spendingByCategory.map((category) => ({
    id: category.categoryId,
    label: category.categoryName,
    amountMinorUnits: category.amountMinorUnits,
    sharePercent: category.sharePercent,
    count: category.transactionCount,
    color: category.color,
    sublabel:
      category.refundMinorUnits > 0
        ? `After ${money(category.refundMinorUnits, data.currency)} refunded`
        : `${category.transactionCount} ${category.transactionCount === 1 ? 'tx' : 'txs'}`,
  }));

  const incomeSlices: DonutSlice[] = data.incomeByCategory.map((category) => ({
    id: category.categoryId,
    label: category.categoryName,
    amountMinorUnits: category.amountMinorUnits,
    sharePercent: category.sharePercent,
    count: category.transactionCount,
    color: category.color,
    sublabel: `${category.transactionCount} ${category.transactionCount === 1 ? 'tx' : 'txs'}`,
  }));

  const balanceSlices: DonutSlice[] = (() => {
    const positiveAccounts = data.byAccount.filter((acc) => acc.currentBalanceMinorUnits > 0);
    const total = positiveAccounts.reduce((sum, acc) => sum + acc.currentBalanceMinorUnits, 0);
    return positiveAccounts.map((acc, index) => ({
      id: acc.accountId,
      label: acc.accountName,
      amountMinorUnits: acc.currentBalanceMinorUnits,
      sharePercent: total > 0 ? Math.round((acc.currentBalanceMinorUnits / total) * 1000) / 10 : 0,
      count: acc.transactionCount,
      color: ['green', 'blue', 'purple', 'orange', 'yellow', 'pink'][index % 6],
      sublabel: acc.accountType,
    }));
  })();

  const loanPrincipalShare =
    data.loanPaymentMinorUnits > 0
      ? Math.round((data.loanPrincipalMinorUnits / data.loanPaymentMinorUnits) * 100)
      : 0;

  return (
    <section className="report-currency-section" aria-labelledby={`report-${data.currency}`}>
      <div className="report-currency-heading">
        <div>
          <p className="eyebrow">CURRENCY WORKSPACE</p>
          <h2 id={`report-${data.currency}`}>
            {data.currency} <span>{currencyName(data.currency)}</span>
          </h2>
        </div>
        <div className="bi-currency-head-right">
          <div className="report-balance">
            <span>
              {selectedAccountIds.length > 0
                ? `Selected accounts balance (${selectedAccountIds.length})`
                : 'Current active account balance'}
            </span>
            <strong>{money(data.currentBalanceMinorUnits, data.currency)}</strong>
          </div>
          <button
            type="button"
            className="filter-button bi-export-btn"
            onClick={() => onExportCsv(data)}
            aria-label={`Export ${data.currency} analytics CSV`}
          >
            <DashboardIcon name="download" size={14} />
            Export CSV
          </button>
        </div>
      </div>

      {/* KPI Cards with Period-over-Period Deltas */}
      <div
        className="report-summary-grid bi-kpi-grid"
        aria-label={`${data.currency} report summary`}
      >
        <article className="report-metric income-card">
          <div className="bi-kpi-top">
            <span>Income</span>
            <DeltaBadge deltaPercent={data.comparison.incomeDeltaPercent} />
          </div>
          <strong>{money(data.incomeMinorUnits, data.currency)}</strong>
          <small>Prior: {money(data.comparison.previousIncomeMinorUnits, data.currency)}</small>
        </article>

        <article className="report-metric spending-card">
          <div className="bi-kpi-top">
            <span>Net expenses</span>
            <DeltaBadge deltaPercent={data.comparison.expenseDeltaPercent} invertGood />
          </div>
          <strong>{money(data.netExpenseMinorUnits, data.currency)}</strong>
          <small>
            Gross {money(data.grossExpenseMinorUnits, data.currency)}
            {data.refundMinorUnits > 0
              ? ` · −${money(data.refundMinorUnits, data.currency)} refunds`
              : ''}
          </small>
        </article>

        <article className="report-metric net-card">
          <div className="bi-kpi-top">
            <span>Net cash flow</span>
            <DeltaBadge deltaPercent={data.comparison.netCashFlowDeltaPercent} />
          </div>
          <strong>{money(data.netCashFlowMinorUnits, data.currency)}</strong>
          <small>
            {data.savingsRatePercent !== null
              ? `Savings rate: ${data.savingsRatePercent.toFixed(1)}%`
              : 'Income + refunds − expenses − loans'}
          </small>
        </article>

        <article className="report-metric loan-card-metric">
          <div className="bi-kpi-top">
            <span>Loan payments</span>
          </div>
          <strong>{money(data.loanPaymentMinorUnits, data.currency)}</strong>
          <small>
            Principal {money(data.loanPrincipalMinorUnits, data.currency)} · interest{' '}
            {money(data.loanInterestMinorUnits, data.currency)}
          </small>
        </article>

        <article className="report-metric refund-card">
          <div className="bi-kpi-top">
            <span>Spending pace</span>
          </div>
          <strong>{money(data.averageMonthlySpendMinorUnits, data.currency)}</strong>
          <small>
            Avg / month · {money(data.averageDailySpendMinorUnits, data.currency)} / day ·{' '}
            {data.transactionCount} tx
          </small>
        </article>
      </div>

      {/* Interactive Time-Series Chart */}
      {(lens === 'overview' || lens === 'spending') && (
        <article className="panel report-panel bi-hero-chart-panel">
          <div className="panel-heading">
            <div>
              <h3>Cash flow trends ({report.granularity})</h3>
              <p>
                Hover any period to inspect inflows, spending, loans, net cash flow, and cumulative
                running balance. Toggle chart modes or series below.
              </p>
            </div>
            <DashboardIcon name="chart" size={18} />
          </div>
          <CashFlowChart series={data.series} currency={data.currency} />
        </article>
      )}

      {/* Donut Charts Row: Spending Mix & Income Mix */}
      {(lens === 'overview' || lens === 'spending') && (
        <div className="report-detail-grid">
          <article className="panel report-panel">
            <div className="panel-heading">
              <div>
                <h3>Spending by category</h3>
                <p>Click any slice or category to cross-filter the dashboard.</p>
              </div>
              <DashboardIcon name="receipt" size={18} />
            </div>
            <DonutBreakdownChart
              slices={spendingSlices}
              currency={data.currency}
              totalLabel="Net spending"
              emptyMessage="No categorized expenses in this filtered range."
              selectedIds={selectedCategoryIds}
              onToggleSelect={onToggleCategory}
            />
          </article>

          <article className="panel report-panel">
            <div className="panel-heading">
              <div>
                <h3>Income sources</h3>
                <p>Click any source to isolate its inflows across all charts.</p>
              </div>
              <DashboardIcon name="briefcase" size={18} />
            </div>
            <DonutBreakdownChart
              slices={incomeSlices}
              currency={data.currency}
              totalLabel="Total income"
              emptyMessage="No categorized income in this filtered range."
              selectedIds={selectedCategoryIds}
              onToggleSelect={onToggleCategory}
            />
          </article>
        </div>
      )}

      {(lens === 'overview' || lens === 'spending') &&
        data.incomeBreakdown.deductionsByLabel.length > 0 && (
          <article className="panel report-panel">
            <div className="panel-heading">
              <div>
                <h3>Income taxes &amp; benefit contributions</h3>
                <p>
                  Gross {money(data.incomeBreakdown.grossIncomeMinorUnits, data.currency)} · Taxes{' '}
                  {money(data.incomeBreakdown.employeeTaxesMinorUnits, data.currency)} · Benefits{' '}
                  {money(data.incomeBreakdown.employeeBenefitsMinorUnits, data.currency)}
                  {data.incomeBreakdown.employerContributionsMinorUnits > 0
                    ? ` · Employer ${money(data.incomeBreakdown.employerContributionsMinorUnits, data.currency)}`
                    : ''}
                </p>
              </div>
              <DashboardIcon name="receipt" size={18} />
            </div>
            <div className="entity-list">
              {data.incomeBreakdown.deductionsByLabel.map((item) => (
                <div className="entity-row" key={`${item.payer}:${item.kind}:${item.label}`}>
                  <div className="entity-main">
                    <div className="entity-title-row">
                      <strong>{item.label}</strong>
                      <span className="status-pill">{item.kind}</span>
                      <span className="status-pill muted">
                        {item.payer === 'employer' ? 'Employer' : 'My share'}
                      </span>
                    </div>
                  </div>
                  <strong>{money(item.amountMinorUnits, data.currency)}</strong>
                </div>
              ))}
            </div>
          </article>
        )}

      {(lens === 'overview' || lens === 'spending') && data.spendingByMerchant.length > 0 && (
        <article className="panel report-panel">
          <div className="panel-heading">
            <div>
              <h3>Top merchants</h3>
              <p>Net spending by store after linked refunds.</p>
            </div>
            <DashboardIcon name="bag" size={18} />
          </div>
          <div className="entity-list">
            {data.spendingByMerchant.slice(0, 10).map((merchant) => (
              <div className="entity-row" key={merchant.merchantId}>
                <div className="entity-main">
                  <div>
                    <div className="entity-title-row">
                      <strong>{merchant.merchantName}</strong>
                      <span className="status-pill muted">{merchant.sharePercent.toFixed(1)}%</span>
                    </div>
                    <p className="entity-meta">
                      {merchant.transactionCount}{' '}
                      {merchant.transactionCount === 1 ? 'purchase' : 'purchases'}
                      {merchant.refundMinorUnits > 0
                        ? ` · Refunded ${money(merchant.refundMinorUnits, data.currency)}`
                        : ''}
                    </p>
                  </div>
                </div>
                <strong>{money(merchant.amountMinorUnits, data.currency)}</strong>
              </div>
            ))}
          </div>
        </article>
      )}

      {/* Spending Deep-Dive Row: Weekday Heatmap & Top Expenses */}
      {(lens === 'overview' || lens === 'spending') && (
        <div className="report-detail-grid">
          <article className="panel report-panel">
            <div className="panel-heading">
              <div>
                <h3>Spending by day of week</h3>
                <p>Discover which weekdays drive the most spending volume.</p>
              </div>
              <DashboardIcon name="calendar" size={18} />
            </div>
            <WeekdaySpendChart days={data.weekdaySpending} currency={data.currency} />
          </article>

          <article className="panel report-panel">
            <div className="panel-heading">
              <div>
                <h3>Top expenses</h3>
                <p>Largest individual outlays in the selected scope. Click to inspect details.</p>
              </div>
              <DashboardIcon name="activity" size={18} />
            </div>
            {data.topExpenses.length > 0 ? (
              <ul className="bi-top-expense-list">
                {data.topExpenses.map((tx) => (
                  <li key={tx.id}>
                    <Link href={`/transactions/${tx.id}`} className="bi-top-expense-row">
                      <div className="bi-top-expense-copy">
                        <strong>{tx.description}</strong>
                        <small>
                          {formatDate(tx.transactionDate)} · {tx.accountName}
                          {tx.categoryName ? ` · ${tx.categoryName}` : ''}
                        </small>
                      </div>
                      <span className="bi-top-expense-amount">
                        {money(tx.amountMinorUnits, data.currency)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="report-empty-inline">No expenses in this filtered range.</p>
            )}
          </article>
        </div>
      )}

      {/* Account Comparison & Balance Distribution */}
      {(lens === 'overview' || lens === 'accounts') && (
        <div className="report-detail-grid">
          <article className="panel report-panel">
            <div className="panel-heading">
              <div>
                <h3>Cash flow by account</h3>
                <p>
                  Compare inflows and outflows across accounts. Click an account name to filter.
                </p>
              </div>
              <DashboardIcon name="wallet" size={18} />
            </div>
            <AccountComparisonChart
              accounts={data.byAccount}
              currency={data.currency}
              selectedAccountIds={selectedAccountIds}
              onToggleAccount={onToggleAccount}
            />
          </article>

          <article className="panel report-panel">
            <div className="panel-heading">
              <div>
                <h3>Balance distribution</h3>
                <p>Positive balance allocation across selected {data.currency} accounts.</p>
              </div>
              <DashboardIcon name="credit-card" size={18} />
            </div>
            <DonutBreakdownChart
              slices={balanceSlices}
              currency={data.currency}
              totalLabel="Positive balances"
              emptyMessage="No positive account balances in this currency."
              selectedIds={selectedAccountIds}
              onToggleSelect={onToggleAccount}
            />
            {data.loanPaymentMinorUnits > 0 && (
              <div className="bi-loan-split-box">
                <div className="bi-loan-split-head">
                  <strong>Loan repayment split</strong>
                  <small>
                    {loanPrincipalShare}% principal · {100 - loanPrincipalShare}% interest
                  </small>
                </div>
                <div
                  className="bi-loan-split-track"
                  aria-label="Loan principal versus interest split"
                >
                  <i style={{ width: `${loanPrincipalShare}%` }} />
                </div>
              </div>
            )}
          </article>
        </div>
      )}

      {/* Monthly Cash Flow Audit Table */}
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
  const toast = useToast();
  const [period, setPeriod] = useState<ReportPeriod>('last-3-months');
  const [customFrom, setCustomFrom] = useState(defaultCustomStart);
  const [customTo, setCustomTo] = useState(() => localDateString(new Date()));
  const [granularity, setGranularity] = useState<ReportGranularity | 'auto'>('auto');
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [selectedTypes, setSelectedTypes] = useState<ReportFlowType[]>([]);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [selectedCurrency, setSelectedCurrency] = useState<string>('ALL');
  const [lens, setLens] = useState<BiLens>('overview');
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [report, setReport] = useState<FinancialReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    params.set('period', period);
    if (period === 'custom') {
      params.set('from', customFrom);
      params.set('to', customTo);
    }
    if (granularity !== 'auto') params.set('granularity', granularity);
    if (selectedAccountIds.length > 0) params.set('accountIds', selectedAccountIds.join(','));
    if (selectedCategoryIds.length > 0) params.set('categoryIds', selectedCategoryIds.join(','));
    if (selectedTypes.length > 0) params.set('types', selectedTypes.join(','));
    if (includeArchived) params.set('includeArchived', 'true');
    return params.toString();
  }, [
    period,
    customFrom,
    customTo,
    granularity,
    selectedAccountIds,
    selectedCategoryIds,
    selectedTypes,
    includeArchived,
  ]);

  useEffect(() => {
    const controller = new AbortController();
    async function loadReport() {
      setIsLoading(true);
      setError('');
      try {
        const response = await fetch(`/api/reports?${queryString}`, {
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
  }, [queryString]);

  function toggleAccount(id: string) {
    setSelectedAccountIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  function toggleCategory(id: string) {
    setSelectedCategoryIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  function toggleType(type: ReportFlowType) {
    setSelectedTypes((current) =>
      current.includes(type) ? current.filter((item) => item !== type) : [...current, type],
    );
  }

  async function handleTaxExportCsv() {
    const year = new Date().getFullYear();
    try {
      const response = await fetch('/api/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'tax-summary', year }),
      });
      if (!response.ok) throw new Error('Could not export tax summary.');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `fintrack-tax-summary-${year}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (exportError) {
      setError(
        exportError instanceof Error ? exportError.message : 'Could not export tax summary.',
      );
    }
  }

  function resetAllFilters() {
    setSelectedAccountIds([]);
    setSelectedCategoryIds([]);
    setSelectedTypes([]);
    setIncludeArchived(false);
    setGranularity('auto');
    setSelectedCurrency('ALL');
    toast.info({
      title: 'Filters reset',
      description: 'Showing all active sources and categories.',
    });
  }

  const activeFilterCount =
    selectedAccountIds.length +
    selectedCategoryIds.length +
    selectedTypes.length +
    (includeArchived ? 1 : 0) +
    (granularity !== 'auto' ? 1 : 0);

  const availableAccounts = useMemo(() => report?.availableAccounts ?? [], [report]);
  const availableCategories = useMemo(() => report?.availableCategories ?? [], [report]);
  const visibleCurrencies = useMemo(() => {
    if (!report) return [];
    if (selectedCurrency === 'ALL') return report.currencies;
    const match = report.currencies.filter((c) => c.currency === selectedCurrency);
    return match.length > 0 ? match : report.currencies;
  }, [report, selectedCurrency]);

  const accountNameById = useMemo(
    () => new Map(availableAccounts.map((a) => [a.id, a.name])),
    [availableAccounts],
  );
  const categoryNameById = useMemo(
    () => new Map(availableCategories.map((c) => [c.id, c.name])),
    [availableCategories],
  );

  return (
    <div className="management-page reports-page bi-page">
      <div className="management-heading reports-heading">
        <div>
          <p className="eyebrow">PERSONAL FINANCE BI STUDIO</p>
          <h1>Reports &amp; analytics</h1>
          <p className="heading-subtitle">
            Slice cash flow, spending trends, accounts, and categories with interactive charts and
            multi-source filters.
          </p>
        </div>
        <div className="bi-header-controls">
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
      </div>

      {/* BI Studio Toolbar: Lenses, Granularity, Custom Range, Multi-Source Filter Toggle */}
      <section className="panel bi-control-panel" aria-label="Analytics controls and filters">
        <div className="bi-control-row">
          <div className="segmented-tabs" role="tablist" aria-label="Dashboard view">
            {(
              [
                ['overview', 'Full overview'],
                ['spending', 'Spending deep-dive'],
                ['accounts', 'Account comparison'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={lens === id}
                className={`segmented-tab ${lens === id ? 'is-active' : ''}`}
                onClick={() => setLens(id)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="bi-control-right">
            <button
              type="button"
              className="filter-button"
              onClick={() => void handleTaxExportCsv()}
            >
              <DashboardIcon name="download" size={14} />
              Tax CSV
            </button>
            <div className="segmented-tabs" role="group" aria-label="Time granularity">
              {(
                [
                  ['auto', 'Auto'],
                  ['daily', 'Daily'],
                  ['weekly', 'Weekly'],
                  ['monthly', 'Monthly'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={`segmented-tab ${granularity === value ? 'is-active' : ''}`}
                  onClick={() => setGranularity(value)}
                >
                  {label}
                </button>
              ))}
            </div>

            {report && report.currencies.length > 1 && (
              <select
                aria-label="Filter by currency"
                className="bi-currency-select"
                value={selectedCurrency}
                onChange={(event) => setSelectedCurrency(event.target.value)}
              >
                <option value="ALL">All currencies ({report.currencies.length})</option>
                {report.currencies.map((c) => (
                  <option key={c.currency} value={c.currency}>
                    {c.currency}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              className={`transaction-filter-toggle bi-slicer-toggle ${filtersOpen || activeFilterCount > 0 ? 'is-active' : ''}`}
              aria-expanded={filtersOpen}
              onClick={() => setFiltersOpen((open) => !open)}
            >
              <DashboardIcon name="sliders" size={14} />
              Sources &amp; filters
              {activeFilterCount > 0 && (
                <span className="transaction-filter-count">{activeFilterCount}</span>
              )}
            </button>
          </div>
        </div>

        {period === 'custom' && (
          <div className="bi-custom-dates">
            <label className="form-field">
              <span>From date</span>
              <input
                type="date"
                value={customFrom}
                max={customTo}
                onChange={(event) => setCustomFrom(event.target.value)}
              />
            </label>
            <label className="form-field">
              <span>To date</span>
              <input
                type="date"
                value={customTo}
                min={customFrom}
                max={localDateString(new Date())}
                onChange={(event) => setCustomTo(event.target.value)}
              />
            </label>
          </div>
        )}

        {filtersOpen && (
          <div className="bi-slicer-drawer">
            <div className="bi-slicer-group">
              <div className="bi-slicer-group-head">
                <strong>Flow types</strong>
                {selectedTypes.length > 0 && (
                  <button
                    type="button"
                    className="transaction-filter-clear"
                    onClick={() => setSelectedTypes([])}
                  >
                    All types
                  </button>
                )}
              </div>
              <div className="bi-chip-grid">
                {flowTypeOptions.map((option) => {
                  const active = selectedTypes.includes(option.value);
                  return (
                    <button
                      key={option.value}
                      type="button"
                      className={`bi-filter-chip ${active ? 'is-selected' : ''}`}
                      aria-pressed={active}
                      onClick={() => toggleType(option.value)}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="bi-slicer-group">
              <div className="bi-slicer-group-head">
                <strong>Accounts ({selectedAccountIds.length || 'All'})</strong>
                <div className="bi-slicer-group-actions">
                  <label className="bi-inline-check">
                    <input
                      type="checkbox"
                      checked={includeArchived}
                      onChange={(event) => setIncludeArchived(event.target.checked)}
                    />
                    Include archived
                  </label>
                  {selectedAccountIds.length > 0 && (
                    <button
                      type="button"
                      className="transaction-filter-clear"
                      onClick={() => setSelectedAccountIds([])}
                    >
                      All accounts
                    </button>
                  )}
                </div>
              </div>
              <div className="bi-chip-grid">
                {availableAccounts
                  .filter((account) => includeArchived || !account.archived)
                  .map((account) => {
                    const active = selectedAccountIds.includes(account.id);
                    return (
                      <button
                        key={account.id}
                        type="button"
                        className={`bi-filter-chip ${active ? 'is-selected' : ''}`}
                        aria-pressed={active}
                        onClick={() => toggleAccount(account.id)}
                      >
                        <span>{account.name}</span>
                        <small>{account.currency}</small>
                      </button>
                    );
                  })}
                {availableAccounts.length === 0 && (
                  <span className="bi-slicer-empty">No accounts created yet.</span>
                )}
              </div>
            </div>

            <div className="bi-slicer-group">
              <div className="bi-slicer-group-head">
                <strong>Categories ({selectedCategoryIds.length || 'All'})</strong>
                {selectedCategoryIds.length > 0 && (
                  <button
                    type="button"
                    className="transaction-filter-clear"
                    onClick={() => setSelectedCategoryIds([])}
                  >
                    All categories
                  </button>
                )}
              </div>
              <div className="bi-chip-grid">
                {availableCategories
                  .filter((cat) => includeArchived || !cat.archived)
                  .map((category) => {
                    const active = selectedCategoryIds.includes(category.id);
                    return (
                      <button
                        key={category.id}
                        type="button"
                        className={`bi-filter-chip ${active ? 'is-selected' : ''}`}
                        aria-pressed={active}
                        onClick={() => toggleCategory(category.id)}
                      >
                        <span>{category.name}</span>
                        <small>{category.type}</small>
                      </button>
                    );
                  })}
              </div>
            </div>

            {activeFilterCount > 0 && (
              <div className="bi-slicer-footer">
                <button
                  type="button"
                  className="transaction-filter-clear"
                  onClick={resetAllFilters}
                >
                  Reset all filters
                </button>
              </div>
            )}
          </div>
        )}

        {/* Active Cross-Filter Chips */}
        {activeFilterCount > 0 && !filtersOpen && (
          <div className="bi-active-chips" aria-label="Active filters">
            {selectedAccountIds.map((id) => (
              <button
                key={`acc-${id}`}
                type="button"
                className="bi-active-chip"
                onClick={() => toggleAccount(id)}
              >
                Account: {accountNameById.get(id) ?? 'Selected'} ×
              </button>
            ))}
            {selectedCategoryIds.map((id) => (
              <button
                key={`cat-${id}`}
                type="button"
                className="bi-active-chip"
                onClick={() => toggleCategory(id)}
              >
                Category: {categoryNameById.get(id) ?? 'Selected'} ×
              </button>
            ))}
            {selectedTypes.map((t) => (
              <button
                key={`type-${t}`}
                type="button"
                className="bi-active-chip"
                onClick={() => toggleType(t)}
              >
                Type: {t} ×
              </button>
            ))}
            <button type="button" className="transaction-filter-clear" onClick={resetAllFilters}>
              Clear all
            </button>
          </div>
        )}
      </section>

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

      {isLoading && !report ? (
        <div className="empty-state panel" role="status">
          <span className="loading-orbit" />
          <strong>Preparing your report</strong>
          <p>Aggregating multi-source trends, categories, and period comparisons...</p>
        </div>
      ) : visibleCurrencies.length && report ? (
        <div className={`report-currency-list ${isLoading ? 'is-refreshing' : ''}`}>
          {visibleCurrencies.map((currency) => (
            <CurrencySection
              key={currency.currency}
              report={report}
              data={currency}
              lens={lens}
              selectedAccountIds={selectedAccountIds}
              selectedCategoryIds={selectedCategoryIds}
              onToggleAccount={toggleAccount}
              onToggleCategory={toggleCategory}
              onExportCsv={(currencyData) => {
                exportCurrencyCsv(report, currencyData);
                toast.success({
                  title: 'Analytics exported',
                  description: `Downloaded ${currencyData.currency} CSV for ${report.from} to ${report.through}.`,
                });
              }}
            />
          ))}
        </div>
      ) : (
        <div className="empty-state panel">
          <span className="empty-icon">
            <DashboardIcon name="chart" size={22} />
          </span>
          <strong>No matching analytics data</strong>
          <p>
            {activeFilterCount > 0
              ? 'No transactions or accounts matched your current filter selection.'
              : 'Add an account and record income, expenses, or loan payments to see your trends here.'}
          </p>
          {activeFilterCount > 0 && (
            <button type="button" className="primary-button" onClick={resetAllFilters}>
              Reset filters
            </button>
          )}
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
